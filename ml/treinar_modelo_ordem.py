#!/usr/bin/env python3
"""Treina o modelo de ordem da ADR 0005 (v2, em sombra).

O banco nao treina nada: ele so aplica uma regressao logistica cujos
coeficientes ficam em public.modelo_ordem (migration
20261028120000_modelo_ordem_sombra.sql). Este script:

  1. le o historico de respostas (CSV sintetico ou o banco);
  2. refaz, resposta a resposta e em ordem cronologica, os mesmos
     contadores que o SQL mantem (esquecimento da pergunta, proficiencia
     do aluno por topico). Cada exemplo de treino usa so o que o banco
     sabia quando a tentativa comecou - igual a hora de servir;
  3. treina nas tentativas mais antigas (70%) e mede nas mais recentes
     (30%), comparando com a previsao da v1 (estatistica); mede tambem em
     5 cortes temporais (cv: treina antes do corte, mede no bloco seguinte),
     mais estavel que um corte so quando ha poucas centenas de respostas;
  4. reajusta em todos os dados e grava ml/saida/modelo_<versao>.json e
     .sql (o INSERT que poe o modelo em sombra).

Uso:
  python -I ml/treinar_modelo_ordem.py --csv docs/adr/005-dados-teste/dados
  python -I ml/treinar_modelo_ordem.py --db              # DATABASE_URL
  ... --publicar   # aplica o .sql no banco LOCAL (sombra)

Poucos dados proprios: --apoio junta uma base publica ja no formato de
eventos (ml/preparar_dataset_publico.py) com peso menor, e --C regulariza.
Escolhidos em 08/12/2026 com 501 respostas reais (cv, 243 previsoes):
  C=1 so db:                AUC 0.605  Brier 0.231  acerto 63,4%
  C=0.1 + ASSISTments x0.5: AUC 0.640  Brier 0.229  acerto 66,7%
  python ml/treinar_modelo_ordem.py --csv ml/dados/producao/eventos_universus.csv --fonte db       --apoio ml/dados/publico/assistments_2009_universus.csv

Para producao, o .sql gerado passa por revisao do time; este script so
publica em banco local.

Dependencias: pip install -r ml/requirements.txt
"""
import argparse
import csv
import json
import math
import os
import sys
from collections import defaultdict
from datetime import datetime, timezone
from urllib.parse import urlparse

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, log_loss, roc_auc_score

# Mesmos parametros de private.ordem_k / private.prior_erro (SQL).
LAMBDA, K_PERGUNTA, K_ALUNO, PESO_TOPICO = 0.97, 5, 4, 0.6
PRIOR_ERRO = {"Facil": 0.2, "Medio": 0.5, "Dificil": 0.8}
# Ultima migration que mudou a conta das features (cold start pela turma).
CONTA_FEATURES = "20261121150000"
# Cold start (migration 20261121150000): o aluno sem historico parte da
# media da turma, espelho de private.media_turma.
K_TURMA, PRIOR_TURMA = 5, 0.5

# Mesma ordem e mesmos nomes de private.prever_acerto (SQL).
FEATURES = [
    "facilidade_pergunta", "habilidade_geral", "desvio_topico",
    "log_n_pergunta", "log_n_topico", "facilidade_rotulo",
]

# v3 (migration 20261208120000): as 6 da v2 + 3 de private.prever_acerto_v3.
#   elo                theta do aluno - beta da pergunta (Elo/Rasch online)
#   recencia           logit da media movel exponencial dos acertos do aluno
#   facilidade_topico  logit do acerto de todos no topico, suavizado para 0,5
FEATURES_V3 = FEATURES + ["elo", "recencia", "facilidade_topico"]
# Mesmos valores de private.ordem_k (SQL). K do Elo = ELO_A / (1 + ELO_B * n).
ELO_A, ELO_B, ALFA_RECENCIA, K_TOPICO_Q = 0.4, 0.2, 0.3, 5  # escolhidos em ml/experimento_features.py
CONTA_FEATURES_V3 = "20261208120000"

# v4 (migration 20261213120000): as 9 da v3 + o CONTEUDO da pergunta, que a
# IA marca ao gerar/importar (perguntas.conceito e perguntas.dificuldade_ia):
#   facilidade_ia        logit(1 - dificuldade_ia/100); sem marca, a do rotulo
#   facilidade_conceito  logit do acerto de todos no conceito, suavizado para 0,5
#   desvio_conceito      acerto do aluno no conceito (suavizado para a geral
#                        dele) menos a geral, em logit
FEATURES_V4 = FEATURES_V3 + ["facilidade_ia", "facilidade_conceito", "desvio_conceito"]
K_CONCEITO = 5  # mesmo valor de private.v3_k('k_conceito')
CONTA_FEATURES_V4 = "20261213120000"

# Sinal travado em >= 0 no ajuste: mais facil / aluno melhor nunca pode
# BAIXAR a chance. Sem a trava, com ~500 respostas, as features da pergunta
# se confundem entre si e o rotulo saiu negativo (Dificil "mais facil" que
# Facil). Os log_n so medem quanto ja se sabe: ficam livres.
FEATURES_POSITIVAS = {
    "facilidade_pergunta", "habilidade_geral", "desvio_topico", "facilidade_rotulo",
    "elo", "recencia", "facilidade_topico", "facilidade_ia", "facilidade_conceito",
    "desvio_conceito",
}

# Piso de peso: a dificuldade que a IA da a pergunta (0 a 100) e o que a
# ordem do quiz segue enquanto os dados nao contradizem. Com ~600 respostas
# o rotulo nao separava acerto de erro e o ajuste o zerava: a ordem virava
# so topico/aluno e o quiz nao ia do facil para o dificil. Com 0,5, uma
# pergunta 20 contra uma 80 ja tem ~30 pontos de chance de diferenca.
PISO_PESO = {"facilidade_ia": 0.5}

AQUI = os.path.dirname(os.path.abspath(__file__))
SAIDA = os.path.join(AQUI, "saida")
DATABASE_URL = os.environ.get("DATABASE_URL", "postgresql://postgres:postgres@127.0.0.1:54322/postgres")


def logit(p):
    p = min(0.999, max(0.001, p))
    return math.log(p / (1 - p))


def chave_topico(texto):
    """Espelho de private.chave_topico."""
    t = (texto or "").lower().translate(str.maketrans("áàâãäéèêëíìîïóòôõöúùûüç", "aaaaaeeeeiiiiooooouuuuc")).strip()
    return t or None


def media_turma(acertos, respostas, k_turma=K_TURMA):
    """Espelho de private.media_turma: acerto da turma suavizado para 0,5."""
    return (acertos + k_turma * PRIOR_TURMA) / (respostas + k_turma)


def sigmoide(z):
    """Espelho de private.sigmoide (com o mesmo corte em +-30)."""
    z = max(-30.0, min(30.0, z))
    return 1 / (1 + math.exp(-z))


def beta_inicial(rotulo):
    """Dificuldade Elo de uma pergunta sem respostas: a do rotulo."""
    return logit(PRIOR_ERRO.get(rotulo, 0.5))


# ---------------------------------------------------------------------------
# Fontes: cada uma devolve eventos {sessao, aluno, turma, questao, topico,
# rotulo, acertou, pulou} ja na ordem em que o banco os viu. `turma` e a
# chave da turma da sala (a propria sala quando ela nao tem turma).
# ---------------------------------------------------------------------------

def eventos_csv(pasta):
    ler = lambda n: list(csv.DictReader(open(os.path.join(pasta, n), encoding="utf-8")))
    gab = {g["questao_id"]: g for g in ler("gabarito_questoes.csv")}
    rotulo = {"facil": "Facil", "medio": "Medio", "dificil": "Dificil"}
    resp = ler("respostas_simuladas.csv")

    # Sessoes inteiras, na ordem de inicio: e assim que o replay
    # (adr005_replay_teste.mjs) as joga pelas RPCs.
    inicio = defaultdict(lambda: "9999")
    for r in resp:
        inicio[r["sessao_id"]] = min(inicio[r["sessao_id"]], r["respondido_em"])
    resp.sort(key=lambda r: (datetime.fromisoformat(inicio[r["sessao_id"]]), r["sessao_id"],
                             datetime.fromisoformat(r["respondido_em"])))

    return [
        {
            "sessao": r["sessao_id"],
            "aluno": r["aluno_id"],
            # O CSV sintetico nao tem turma: os 60 alunos sao uma turma so.
            "turma": "csv",
            "questao": r["questao_id"],
            "topico": chave_topico(gab[r["questao_id"]]["subcategoria"]),
            "rotulo": rotulo[gab[r["questao_id"]]["dificuldade_declarada"]],
            "acertou": int(r["acertou"]),
            "pulou": False,
            "conceito": None,
            "dificuldade_ia": None,
        }
        for r in resp
    ]


def eventos_arquivo(caminho):
    """CSV de eventos ja no formato do Universus, na ordem cronologica
    (o que ml/preparar_dataset_publico.py gera a partir de um dataset
    publico): sessao, aluno, turma, questao, topico, rotulo, acertou, pulou."""
    with open(caminho, encoding="utf-8", newline="") as f:
        return [
            {
                "sessao": r["sessao"],
                "aluno": r["aluno"],
                "turma": r["turma"] or r["sessao"],
                "questao": r["questao"],
                "topico": chave_topico(r["topico"]),
                "rotulo": r["rotulo"] or "Medio",
                "acertou": int(r["acertou"]),
                "pulou": r["pulou"] == "1",
                # v4: colunas opcionais (a base publica nao tem).
                "conceito": chave_topico(r.get("conceito")),
                "dificuldade_ia": int(r["dificuldade_ia"]) if (r.get("dificuldade_ia") or "").strip() else None,
            }
            for r in csv.DictReader(f)
        ]


def carregar_eventos(csv_caminho=None):
    """--csv aceita a pasta do sintetico ou um arquivo de eventos; sem ele, o banco."""
    if csv_caminho is None:
        return eventos_db()
    if os.path.isdir(csv_caminho):
        return eventos_csv(csv_caminho)
    return eventos_arquivo(csv_caminho)


def eventos_db():
    import psycopg

    with psycopg.connect(DATABASE_URL) as con:
        linhas = con.execute("""
            select r.jogador_id::text || ':' || r.tentativa, sj.player_id::text,
                   coalesce(s.turma_id, s.id)::text, r.pergunta_id::text,
                   private.chave_topico(coalesce(nullif(btrim(pg.subcategoria), ''), q.subcategoria)),
                   private.normalizar_dificuldade(pg.dificuldade), r.correta, r.pulou,
                   private.chave_topico(pg.conceito), pg.dificuldade_ia
              from (select jogador_id, tentativa, pergunta_id, correta, pulou, respondida_em from public.sala_respostas
                    union all
                    select jogador_id, tentativa, pergunta_id, correta, pulou, respondida_em from public.sala_respostas_tentativas) r
              join public.sala_jogadores sj on sj.id = r.jogador_id
              join public.salas s           on s.id  = sj.sala_id
              join public.quizzes q         on q.id  = s.quiz_id
              join public.perguntas pg      on pg.id = r.pergunta_id
             order by r.respondida_em, r.jogador_id, r.tentativa
        """).fetchall()

    return [
        {"sessao": s, "aluno": a, "turma": tu, "questao": q, "topico": t, "rotulo": d,
         "acertou": int(bool(c)), "pulou": bool(p), "conceito": co, "dificuldade_ia": di}
        for s, a, tu, q, t, d, c, p, co, di in linhas
    ]


# ---------------------------------------------------------------------------
# Replay dos contadores (espelho de private.gravar_resposta e
# private.candidatos_ordem)
# ---------------------------------------------------------------------------

def montar_exemplos(eventos, k_pergunta=K_PERGUNTA, k_aluno=K_ALUNO, k_turma=K_TURMA,
                    v3=False, elo_a=ELO_A, elo_b=ELO_B, alfa=ALFA_RECENCIA, v4=False):
    """Os k padrao sao os do banco (private.ordem_k); outros valores so
    servem para testar a suavizacao (ml/testar_suavizacao.py).

    v3=True acrescenta as 3 colunas de FEATURES_V3 (espelho dos contadores
    que private.gravar_resposta mantem desde a 20261208120000).
    v4=True (implica v3) acrescenta as 3 de FEATURES_V4 (20261213120000)."""
    v3 = v3 or v4
    theta, n_aluno, ema = defaultdict(float), defaultdict(int), {}
    beta, n_q = {}, defaultdict(int)
    top_a, top_n = defaultdict(int), defaultdict(int)
    obs_n, obs_a = defaultdict(float), defaultdict(float)
    prof = defaultdict(lambda: [0, 0])      # (aluno, topico) -> [acertos, tentativas]
    geral = defaultdict(lambda: [0, 0])     # aluno -> soma de prof (so topicos nao nulos)
    turma = defaultdict(lambda: [0, 0])     # turma -> [acertos, respostas validas] (com ou sem topico)
    rotulo = {e["questao"]: e["rotulo"] for e in eventos}
    # v4: o conceito e a dificuldade da IA sao da pergunta (o valor de hoje).
    conceito_de = {e["questao"]: e.get("conceito") for e in eventos}
    dif_ia_de = {e["questao"]: e.get("dificuldade_ia") for e in eventos}
    con_a, con_n = defaultdict(int), defaultdict(int)
    prof_con = defaultdict(lambda: [0, 0])  # (aluno, conceito) -> [acertos, respostas]
    topico_de = {e["questao"]: e["topico"] for e in eventos}
    questoes_da_sessao = defaultdict(set)
    for e in eventos:
        questoes_da_sessao[e["sessao"]].add(e["questao"])

    foto = {}            # sessao -> {questao: (features, p_v1)}
    ordem_sessao = {}    # sessao -> indice de inicio (para o corte temporal)
    respondidas = defaultdict(int)  # aluno -> respostas validas ate agora (cold start)
    X, y, p_v1, sessao_de, historico = [], [], [], [], []

    for e in eventos:
        s, aluno = e["sessao"], e["aluno"]

        if s not in foto:
            # Inicio da tentativa: o que o banco sabe AGORA.
            ordem_sessao[s] = len(ordem_sessao)
            ac, te = geral[aluno]
            g = (ac + k_aluno * media_turma(*turma[e["turma"]], k_turma)) / (te + k_aluno)
            foto[s] = {}
            for q in questoes_da_sessao[s]:
                topico = topico_de[q]
                n, a = obs_n[q], obs_a[q]
                prior = PRIOR_ERRO.get(rotulo[q], 0.5)
                d_q = ((n - a) + k_pergunta * prior) / (n + k_pergunta)
                pa, pt = prof[(aluno, topico)] if topico else (0, 0)
                taxa = (pa + k_aluno * g) / (pt + k_aluno)
                d_ef = min(1, max(0, d_q + PESO_TOPICO * (g - taxa)))
                feats = [
                    logit(1 - d_q), logit(g), logit(taxa) - logit(g),
                    math.log(1 + n), math.log(1 + pt), logit(1 - prior),
                ]
                if v3:
                    # Aluno sem resposta: recencia = media da turma (cold start).
                    rec = ema.get(aluno, media_turma(*turma[e["turma"]], k_turma))
                    ft = ((top_a[topico] + K_TOPICO_Q * 0.5) / (top_n[topico] + K_TOPICO_Q)
                          if topico else 0.5)
                    feats += [theta[aluno] - beta.get(q, beta_inicial(rotulo[q])), logit(rec), logit(ft)]
                if v4:
                    di = dif_ia_de.get(q)
                    fia = logit(1 - prior) if di is None else logit(1 - di / 100)
                    con = conceito_de.get(q)
                    if con:
                        fc = (con_a[con] + K_CONCEITO * 0.5) / (con_n[con] + K_CONCEITO)
                        ca, cn = prof_con[(aluno, con)]
                        dc = logit((ca + k_aluno * g) / (cn + k_aluno)) - logit(g)
                    else:
                        fc, dc = 0.5, 0.0
                    feats += [fia, logit(fc), dc]
                foto[s][q] = (feats, 1 - d_ef)

        if e["pulou"]:
            continue  # pulo nao e erro nem acerto

        feats, pv1 = foto[s][e["questao"]]
        X.append(feats)
        y.append(e["acertou"])
        p_v1.append(pv1)
        sessao_de.append(ordem_sessao[s])
        historico.append(respondidas[aluno])
        respondidas[aluno] += 1

        q = e["questao"]
        if v3:
            acerto = e["acertou"]
            b = beta.get(q, beta_inicial(rotulo[q]))
            erro = acerto - sigmoide(theta[aluno] - b)
            theta[aluno] += elo_a / (1 + elo_b * n_aluno[aluno]) * erro
            beta[q] = b - elo_a / (1 + elo_b * n_q[q]) * erro
            n_aluno[aluno] += 1
            n_q[q] += 1
            ema[aluno] = acerto if aluno not in ema else (1 - alfa) * ema[aluno] + alfa * acerto
            if e["topico"]:
                top_a[e["topico"]] += acerto
                top_n[e["topico"]] += 1
        if v4 and conceito_de.get(q):
            con = conceito_de[q]
            con_a[con] += e["acertou"]
            con_n[con] += 1
            prof_con[(aluno, con)][0] += e["acertou"]
            prof_con[(aluno, con)][1] += 1
        obs_n[q] = obs_n[q] * LAMBDA + 1
        obs_a[q] = obs_a[q] * LAMBDA + e["acertou"]
        turma[e["turma"]][0] += e["acertou"]
        turma[e["turma"]][1] += 1
        if e["topico"]:
            prof[(aluno, e["topico"])][0] += e["acertou"]
            prof[(aluno, e["topico"])][1] += 1
            geral[aluno][0] += e["acertou"]
            geral[aluno][1] += 1

    return np.array(X), np.array(y), np.array(p_v1), np.array(sessao_de), np.array(historico)


def medir(y, p):
    p = np.clip(p, 0.001, 0.999)
    return {
        "auc": round(float(roc_auc_score(y, p)), 4),
        "brier": round(float(brier_score_loss(y, p)), 4),
        "logloss": round(float(log_loss(y, p)), 4),
        "acerto": round(float(np.mean((p >= 0.5) == (y == 1))), 4),
    }


def nomes_das_features(n_colunas):
    return {len(FEATURES): FEATURES, len(FEATURES_V3): FEATURES_V3, len(FEATURES_V4): FEATURES_V4}[n_colunas]


class RegressaoRestrita:
    """Regressao logistica com L2 (a mesma perda do LogisticRegression do
    sklearn: 0,5*|w|^2 + C*soma(logloss ponderada)) e os pesos de
    FEATURES_POSITIVAS travados em >= 0 (L-BFGS-B com limites)."""

    def __init__(self, C, nomes):
        self.C, self.nomes = C, nomes

    def fit(self, X, y, sample_weight):
        from scipy.optimize import minimize

        X1 = np.hstack([X, np.ones((len(X), 1))])
        sw = sample_weight * self.C

        def perda(theta):
            z = X1 @ theta
            p = 1 / (1 + np.exp(-np.clip(z, -30, 30)))
            ll = np.sum(sw * (np.logaddexp(0, z) - y * z))
            grad = X1.T @ (sw * (p - y))
            grad[:-1] += theta[:-1]
            return ll + 0.5 * theta[:-1] @ theta[:-1], grad

        limites = [(PISO_PESO.get(n, 0), None) if n in FEATURES_POSITIVAS else (None, None)
                   for n in self.nomes] + [(None, None)]
        r = minimize(perda, np.zeros(X1.shape[1]), jac=True, method="L-BFGS-B", bounds=limites,
                     options={"maxiter": 5000})
        self.coef_ = r.x[None, :-1]
        self.intercept_ = r.x[-1:]
        return self

    def predict_proba(self, X):
        p = 1 / (1 + np.exp(-np.clip(X @ self.coef_[0] + self.intercept_[0], -30, 30)))
        return np.column_stack([1 - p, p])


def ajustar(X, y, C, apoio=None, peso_apoio=0.0, restrito=True):
    """Regressao logistica nos dados proprios + (opcional) base de apoio.
    O peso TOTAL do apoio e peso_apoio vezes o dos dados proprios: com 0.5,
    a base publica pesa metade, por maior que seja. restrito=True trava o
    sinal das features de FEATURES_POSITIVAS (ver la)."""
    w = np.ones(len(y))
    if apoio is not None and peso_apoio > 0:
        Xa, ya = apoio
        X, y = np.vstack([X, Xa]), np.concatenate([y, ya])
        w = np.concatenate([w, np.full(len(ya), peso_apoio * len(w) / len(ya))])
    if restrito:
        return RegressaoRestrita(C, nomes_das_features(X.shape[1])).fit(X, y, sample_weight=w)
    return LogisticRegression(C=C, max_iter=3000).fit(X, y, sample_weight=w)


def validar_cortes(X, y, p_v1, sessao, ajuste, cortes=(0.5, 0.6, 0.7, 0.8, 0.9)):
    """Treina antes de cada corte, preve o bloco seguinte e mede tudo junto."""
    limites = np.quantile(sessao, list(cortes) + [1.0])
    pm, pv, ys = [], [], []
    for a, b in zip(limites[:-1], limites[1:]):
        tr, te = sessao <= a, (sessao > a) & (sessao <= b)
        if te.sum() == 0 or len(set(y[tr])) < 2:
            continue
        pm.append(ajuste(X[tr], y[tr]).predict_proba(X[te])[:, 1])
        pv.append(p_v1[te]); ys.append(y[te])
    ys = np.concatenate(ys)
    return medir(ys, np.concatenate(pm)), medir(ys, np.concatenate(pv)), int(len(ys))


def principal():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    fonte = ap.add_mutually_exclusive_group(required=True)
    fonte.add_argument("--csv", help="pasta do sintetico (gabarito_questoes.csv + respostas_simuladas.csv) "
                                     "ou arquivo de eventos de ml/preparar_dataset_publico.py")
    fonte.add_argument("--db", action="store_true", help="le sala_respostas(+_tentativas) de DATABASE_URL")
    ap.add_argument("--publicar", action="store_true", help="aplica o modelo em sombra no banco LOCAL")
    ap.add_argument("--minimo", type=int, default=500, help="respostas minimas para treinar")
    ap.add_argument("--modelo", choices=["v2", "v3", "v4"], default="v4",
                    help="v4 = 12 features, com o conteudo da pergunta (exige 20261213120000); "
                         "v3 = 9 (20261208120000); v2 = as 6 antigas")
    ap.add_argument("--C", type=float, default=0.1,
                    help="regularizacao da regressao (menor = mais forte); padrao 0.1")
    ap.add_argument("--apoio", help="arquivo de eventos de uma base publica para juntar ao treino")
    ap.add_argument("--peso-apoio", type=float, default=0.5,
                    help="peso total do apoio em relacao aos dados proprios (padrao 0.5)")
    ap.add_argument("--amostra-apoio", type=int, default=30000,
                    help="respostas sorteadas do apoio (padrao 30000)")
    ap.add_argument("--fonte", help="rotulo da fonte na versao (padrao: csv, publico ou db); "
                                    "use 'db' para um export do banco lido com --csv")
    args = ap.parse_args()

    v4 = args.modelo == "v4"
    v3 = args.modelo in ("v3", "v4")
    nomes = FEATURES_V4 if v4 else FEATURES_V3 if v3 else FEATURES
    eventos = carregar_eventos(args.csv)
    X, y, p_v1, sessao, _ = montar_exemplos(eventos, v3=v3, v4=v4)

    if len(y) < args.minimo:
        sys.exit(f"So {len(y)} respostas (minimo {args.minimo}). Junte mais dados antes de treinar.")

    apoio = None
    if args.apoio:
        Xa, ya, *_ = montar_exemplos(carregar_eventos(args.apoio), v3=v3, v4=v4)
        idx = np.random.default_rng(0).choice(len(ya), size=min(args.amostra_apoio, len(ya)), replace=False)
        apoio = (Xa[idx], ya[idx])

    def ajuste(Xt, yt):
        return ajustar(Xt, yt, args.C, apoio, args.peso_apoio)

    # Corte temporal: as 70% tentativas mais antigas treinam, o resto mede.
    corte = np.quantile(sessao, 0.7)
    treino, teste = sessao <= corte, sessao > corte

    modelo = ajuste(X[treino], y[treino])
    metricas = {
        # Versao da conta de features (ultima migration que a mudou). O
        # relatorio de promocao exige que bata com a do banco (paridade).
        "conta_features": CONTA_FEATURES_V4 if v4 else CONTA_FEATURES_V3 if v3 else CONTA_FEATURES,
        "modelo": args.modelo,
        "fonte": args.fonte or (("csv" if os.path.isdir(args.csv) else "publico") if args.csv else "db"),
        "respostas": int(len(y)),
        "treino": int(treino.sum()),
        "teste": int(teste.sum()),
        "modelo_teste": medir(y[teste], modelo.predict_proba(X[teste])[:, 1]),
        "v1_teste": medir(y[teste], p_v1[teste]),
        "C": args.C,
        "apoio": ({"arquivo": os.path.basename(args.apoio), "peso": args.peso_apoio,
                   "respostas": int(len(apoio[1]))} if apoio else None),
    }
    metricas["modelo_cv"], metricas["v1_cv"], metricas["cv_respostas"] = validar_cortes(
        X, y, p_v1, sessao, ajuste)

    # Modelo publicado: reajustado em tudo (as metricas acima sao do corte).
    final = ajuste(X, y)
    metricas["modelo_tudo"] = medir(y, final.predict_proba(X)[:, 1])
    metricas["v1_tudo"] = medir(y, p_v1)

    if v3:
        metricas["parametros"] = {"elo_a": ELO_A, "elo_b": ELO_B, "alfa_recencia": ALFA_RECENCIA,
                                  "k_topico_q": K_TOPICO_Q, **({"k_conceito": K_CONCEITO} if v4 else {})}
    metricas["sinais_travados"] = True
    versao = f"{args.modelo}-{metricas['fonte']}-{datetime.now(timezone.utc):%Y%m%d%H%M}"
    coef = {
        "intercepto": round(float(final.intercept_[0]), 6),
        "w": {f: round(float(c), 6) for f, c in zip(nomes, final.coef_[0])},
    }

    os.makedirs(SAIDA, exist_ok=True)
    base = os.path.join(SAIDA, f"modelo_{versao}")
    json.dump({"versao": versao, "coeficientes": coef, "metricas": metricas},
              open(base + ".json", "w", encoding="utf-8"), indent=2, ensure_ascii=False)

    # O novo modelo herda modo e `ordena` do modelo vigente (migrations
    # 20261211130000 e 20261211140000): retreinar um modelo ATIVO deixa o
    # novo ativo; sem modelo vigente, o novo entra em sombra.
    sql = (
        "begin;\n"
        "create temp table _vigente on commit drop as\n"
        "  select coalesce(max(modo), 'sombra') as modo, coalesce(bool_or(ordena), false) as ordena\n"
        "    from public.modelo_ordem where modo in ('sombra', 'ativo');\n"
        "update public.modelo_ordem set modo = 'desligado' where modo in ('sombra', 'ativo');\n"
        "insert into public.modelo_ordem (versao, modo, ordena, coeficientes, metricas)\n"
        f"select '{versao}', modo, ordena, '{json.dumps(coef)}'::jsonb, '{json.dumps(metricas)}'::jsonb from _vigente;\n"
        "commit;\n"
    )
    open(base + ".sql", "w", encoding="utf-8").write(sql)

    print(f"versao {versao}: {metricas['respostas']} respostas ({metricas['treino']} treino / {metricas['teste']} teste)")
    print(f"{'':14}{'AUC':>8}{'Brier':>8}{'LogLoss':>9}{'Acerto':>8}")
    for nome, m in (("modelo teste", metricas["modelo_teste"]), ("v1 teste", metricas["v1_teste"]),
                    ("modelo cv", metricas["modelo_cv"]), ("v1 cv", metricas["v1_cv"]),
                    ("modelo tudo", metricas["modelo_tudo"]), ("v1 tudo", metricas["v1_tudo"])):
        print(f"{nome:14}{m['auc']:>8.4f}{m['brier']:>8.4f}{m['logloss']:>9.4f}{m['acerto']:>8.3f}")
    print(f"cv: {metricas['cv_respostas']} previsoes em 5 cortes temporais")
    print("coeficientes:", json.dumps(coef, ensure_ascii=False))
    print("arquivos:", base + ".json", base + ".sql")

    if args.publicar:
        host = urlparse(DATABASE_URL).hostname
        if host not in ("localhost", "127.0.0.1", "::1"):
            sys.exit(f"Recusado: {host} nao e local. Aplique {base}.sql com revisao do time.")
        import psycopg
        with psycopg.connect(DATABASE_URL, autocommit=True) as con:
            con.execute(sql)
        print(f"publicado em sombra em {host}")


if __name__ == "__main__":
    principal()
