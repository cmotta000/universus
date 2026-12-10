#!/usr/bin/env python3
"""Retreino automatico do modelo de ordem (workflow .github/workflows/retreino-ml.yml).

Decide se um modelo novo substitui o modelo vigente em producao:

  1. Pula se houver menos de --min-novas respostas novas desde o treino
     do modelo vigente (metricas.respostas): sem dado novo, nao ha o que
     ganhar e trocar de modelo so gera ruido.
  2. Separa as tentativas mais recentes (--holdout, padrao 20%) como
     teste. Treina um CANDIDATO no resto (mesma receita de producao:
     C=0.1 + base de apoio x0.5) e aplica o modelo VIGENTE (coeficientes
     do banco) nas mesmas respostas.
  3. O candidato so e aprovado se errar menos (log loss menor) e nao
     perder AUC (tolerancia --tolerancia-auc). A comparacao favorece o
     vigente (ele pode ter visto parte do teste no treino): se mesmo
     assim o candidato ganha, ganha de verdade.
  4. Aprovado: treina com TODAS as respostas (ml/treinar_modelo_ordem.py)
     e devolve o .sql de publicacao. O SQL herda o modo do vigente
     (ativo continua ativo).

Saida: JSON de decisao em --saida (publicar, motivo, metricas, sql) e
codigo 0 sempre que a decisao for tomada (publicar ou nao).

Uso:
  python ml/retreino_automatico.py --csv eventos.csv --apoio assistments.csv \\
      --vigente vigente.json --saida decisao.json
"""
import argparse
import json
import os
import subprocess
import sys

import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import treinar_modelo_ordem as t  # noqa: E402


def prever_coeficientes(coef, X):
    """Aplica coeficientes do banco (mesma conta de private.prever_ml).
    X vem com as 12 colunas da v4; v3 e v2 usam o comeco (mesma ordem)."""
    w = coef["w"]
    nomes = t.FEATURES_V4 if "facilidade_ia" in w else t.FEATURES_V3 if "elo" in w else t.FEATURES
    z = float(coef["intercepto"]) + X[:, : len(nomes)] @ np.array([float(w[n]) for n in nomes])
    return 1 / (1 + np.exp(-z))


def sinais_invertidos(coef):
    """Features que so podem subir a chance (t.FEATURES_POSITIVAS) com peso
    negativo: o modelo ordenaria do dificil para o facil nessas features."""
    return sorted(n for n, v in (coef or {}).get("w", {}).items()
                  if n in t.FEATURES_POSITIVAS and float(v) < -1e-6)


def decidir(X, y, sessao, apoio, vigente, holdout, min_novas, tolerancia_auc, C, peso_apoio):
    respostas_vigente = int((vigente or {}).get("metricas", {}).get("respostas", 0))
    novas = len(y) - respostas_vigente
    base = {"respostas": int(len(y)), "respostas_vigente": respostas_vigente, "novas": int(novas)}

    invertidos = sinais_invertidos((vigente or {}).get("coeficientes"))
    if invertidos:
        base["vigente_invertido"] = invertidos

    if vigente and novas < min_novas and not invertidos:
        return {**base, "publicar": False,
                "motivo": f"so {novas} respostas novas desde o modelo vigente (minimo {min_novas})"}

    corte = np.quantile(sessao, 1 - holdout)
    treino, teste = sessao <= corte, sessao > corte
    if teste.sum() < 30 or len(set(y[teste])) < 2:
        return {**base, "publicar": False, "motivo": f"teste pequeno demais ({int(teste.sum())} respostas)"}

    candidato = t.ajustar(X[treino], y[treino], C, apoio, peso_apoio)
    m_cand = t.medir(y[teste], candidato.predict_proba(X[teste])[:, 1])
    base.update({"teste": int(teste.sum()), "candidato": m_cand})

    if not vigente:
        return {**base, "publicar": True, "motivo": "nao ha modelo vigente"}

    m_vig = t.medir(y[teste], prever_coeficientes(vigente["coeficientes"], X[teste]))
    base["vigente"] = {"versao": vigente.get("versao"), **m_vig}

    # Vigente com sinal invertido (ex.: rotulo Dificil subindo a chance) erra
    # a ordem mesmo com log loss bom: o candidato (sinais travados) entra se
    # nao for claramente pior.
    if invertidos and m_cand["auc"] >= m_vig["auc"] - 0.03 and m_cand["logloss"] <= m_vig["logloss"] + 0.05:
        return {**base, "publicar": True,
                "motivo": f"vigente com sinal invertido em {', '.join(invertidos)}; candidato com sinais "
                          f"travados: logloss {m_cand['logloss']} x {m_vig['logloss']}, AUC {m_cand['auc']} x {m_vig['auc']}"}

    melhor_logloss = m_cand["logloss"] < m_vig["logloss"]
    auc_ok = m_cand["auc"] >= m_vig["auc"] - tolerancia_auc
    if melhor_logloss and auc_ok:
        motivo = (f"candidato melhor: logloss {m_cand['logloss']} < {m_vig['logloss']}, "
                  f"AUC {m_cand['auc']} x {m_vig['auc']}")
        return {**base, "publicar": True, "motivo": motivo}
    motivo = (f"vigente segue: logloss candidato {m_cand['logloss']} x vigente {m_vig['logloss']}, "
              f"AUC {m_cand['auc']} x {m_vig['auc']}")
    return {**base, "publicar": False, "motivo": motivo}


def principal():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--csv", required=True, help="eventos de producao (ml/exportar_eventos_vps.sh)")
    ap.add_argument("--apoio", required=True, help="base publica no formato de eventos")
    ap.add_argument("--vigente", required=True, help="JSON do modelo vigente (versao, coeficientes, metricas) ou {}")
    ap.add_argument("--saida", required=True, help="onde gravar o JSON da decisao")
    ap.add_argument("--holdout", type=float, default=0.2)
    ap.add_argument("--min-novas", type=int, default=30)
    ap.add_argument("--minimo", type=int, default=500)
    ap.add_argument("--tolerancia-auc", type=float, default=0.01)
    ap.add_argument("--C", type=float, default=0.1)
    ap.add_argument("--peso-apoio", type=float, default=0.5)
    args = ap.parse_args()

    with open(args.vigente, encoding="utf-8") as f:
        vigente = json.load(f) or None

    X, y, _, sessao, _ = t.montar_exemplos(t.carregar_eventos(args.csv), v4=True)
    if len(y) < args.minimo:
        decisao = {"publicar": False, "respostas": int(len(y)),
                   "motivo": f"so {len(y)} respostas (minimo {args.minimo})"}
    else:
        Xa, ya, *_ = t.montar_exemplos(t.carregar_eventos(args.apoio), v4=True)
        idx = np.random.default_rng(0).choice(len(ya), size=min(30000, len(ya)), replace=False)
        decisao = decidir(X, y, sessao, (Xa[idx], ya[idx]), vigente, args.holdout,
                          args.min_novas, args.tolerancia_auc, args.C, args.peso_apoio)

    if decisao["publicar"]:
        # Modelo publicado: treinado com tudo, pela mesma receita.
        saida = subprocess.run(
            [sys.executable, os.path.join(AQUI, "treinar_modelo_ordem.py"), "--csv", args.csv,
             "--fonte", "db", "--minimo", str(args.minimo), "--apoio", args.apoio,
             "--C", str(args.C), "--peso-apoio", str(args.peso_apoio), "--modelo", "v4"],
            capture_output=True, text=True, check=True,
        ).stdout
        print(saida)
        # 1a linha: "versao <versao>: N respostas (...)"
        versao = next(l for l in saida.splitlines() if l.startswith("versao ")).split()[1].rstrip(":")
        decisao["versao"] = versao
        decisao["sql"] = os.path.join(t.SAIDA, f"modelo_{versao}.sql")

    with open(args.saida, "w", encoding="utf-8") as f:
        json.dump(decisao, f, indent=2, ensure_ascii=False)
    print(json.dumps(decisao, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    principal()
