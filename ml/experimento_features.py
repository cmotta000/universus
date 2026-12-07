#!/usr/bin/env python3
"""Modelo v3: escolhe os parametros do Elo e mede o ganho sobre a v2.

Usa o MESMO replay do treino (treinar_modelo_ordem.montar_exemplos com
v3=True), que e o espelho do que private.gravar_resposta mantem no banco
desde a migration 20261208120000. Nada de conta paralela.

Tres fatias no tempo (por tentativa, como o treino):
  ajuste    tentativas ate 50%     treina cada candidato
  validacao de 50% a 70%           escolhe ELO_A / ELO_B / alfa
  teste     ultimos 30%            so no fim: v1, v2 e v3 com os escolhidos

O teste nao participa da escolha. IC 95% da diferenca v3 - v2 por
bootstrap de ALUNOS (as respostas de um aluno nao sao independentes).
Saida: ml/saida/modelo_v3_publico.md

Uso:
  python -I ml/experimento_features.py                     # ASSISTments
  python -I ml/experimento_features.py --csv <eventos.csv> # outro arquivo
"""
import argparse
import itertools
import os
import sys
from concurrent.futures import ProcessPoolExecutor

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)

import numpy as np  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.metrics import brier_score_loss, log_loss, roc_auc_score  # noqa: E402

import treinar_modelo_ordem as treino  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

PADRAO = os.path.join(AQUI, "dados", "publico", "assistments_2009_universus.csv")
SAIDA = os.path.join(AQUI, "saida", "modelo_v3_publico.md")
GRADE = {"elo_a": [0.4, 0.8, 1.2], "elo_b": [0.05, 0.1, 0.2], "alfa": [0.3]}


def metricas(y, p):
    p = np.clip(p, 0.001, 0.999)
    auc = roc_auc_score(y, p) if len(set(y.tolist())) == 2 else float("nan")
    return {"auc": auc, "brier": brier_score_loss(y, p), "logloss": log_loss(y, p, labels=[0, 1])}


def ajustar(X, y, tr):
    return LogisticRegression(C=1.0, max_iter=3000).fit(X[tr], y[tr])


def avaliar_candidato(args):
    """Treina na fatia de ajuste e mede na validacao (roda em processo proprio)."""
    caminho, elo_a, elo_b, alfa = args
    eventos = treino.carregar_eventos(caminho)
    X, y, _, sessao, _ = treino.montar_exemplos(eventos, v3=True, elo_a=elo_a, elo_b=elo_b, alfa=alfa)
    q50, q70 = np.quantile(sessao, [0.5, 0.7])
    aj, val = sessao <= q50, (sessao > q50) & (sessao <= q70)
    m = metricas(y[val], ajustar(X, y, aj).predict_proba(X[val])[:, 1])
    return (elo_a, elo_b, alfa), m


def bootstrap(y, pa, pb, grupos, n, semente=42):
    """IC 95% de (metrica_b - metrica_a), reamostrando alunos inteiros."""
    rng = np.random.default_rng(semente)
    ids = np.unique(grupos)
    idx = {g: np.flatnonzero(grupos == g) for g in ids}
    pa, pb = np.clip(pa, 0.001, 0.999), np.clip(pb, 0.001, 0.999)
    br = (y - pb) ** 2 - (y - pa) ** 2
    ll = (-(y * np.log(pb) + (1 - y) * np.log(1 - pb))) - (-(y * np.log(pa) + (1 - y) * np.log(1 - pa)))
    db, dl = [], []
    for _ in range(n):
        amostra = np.concatenate([idx[g] for g in rng.choice(ids, len(ids))])
        db.append(br[amostra].mean())
        dl.append(ll[amostra].mean())
    return np.percentile(db, [2.5, 97.5]), np.percentile(dl, [2.5, 97.5])


def principal():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--csv", default=PADRAO)
    ap.add_argument("--bootstrap", type=int, default=500)
    ap.add_argument("--saida", default=SAIDA)
    args = ap.parse_args()

    candidatos = [(args.csv, a, b, al) for a, b, al in itertools.product(*GRADE.values())]
    with ProcessPoolExecutor() as ex:
        grade = list(ex.map(avaliar_candidato, candidatos))
    grade.sort(key=lambda r: (r[1]["brier"], r[1]["logloss"]))
    (elo_a, elo_b, alfa), _ = grade[0]
    print(f"escolhido na validacao: ELO_A={elo_a} ELO_B={elo_b} alfa={alfa}")

    eventos = treino.carregar_eventos(args.csv)
    X, y, p_v1, sessao, hist = treino.montar_exemplos(eventos, v3=True, elo_a=elo_a, elo_b=elo_b, alfa=alfa)
    alunos = np.array([e["aluno"] for e in eventos if not e["pulou"]])
    q70 = np.quantile(sessao, 0.7)
    tr, te = sessao <= q70, sessao > q70
    n6 = len(treino.FEATURES)
    p_v2 = ajustar(X[:, :n6], y, tr).predict_proba(X[te][:, :n6])[:, 1]
    p_v3 = ajustar(X, y, tr).predict_proba(X[te])[:, 1]
    res = {"v1": metricas(y[te], p_v1[te]), "v2 (6)": metricas(y[te], p_v2), "v3 (9)": metricas(y[te], p_v3)}
    (b0, b1), (l0, l1) = bootstrap(y[te], p_v2, p_v3, alunos[te], args.bootstrap)

    faixas = [("0", 0, 0), ("1 a 5", 1, 5), ("6 a 20", 6, 20), ("mais de 20", 21, 10**9)]
    linhas_faixa = []
    for nome, lo, hi in faixas:
        f = (hist[te] >= lo) & (hist[te] <= hi)
        if f.sum() < 30:
            continue
        m2, m3 = metricas(y[te][f], p_v2[f]), metricas(y[te][f], p_v3[f])
        linhas_faixa.append(f"| {nome} | {int(f.sum())} | {m2['brier']:.4f} | {m3['brier']:.4f} | "
                            f"{m2['auc']:.3f} | {m3['auc']:.3f} |")

    md = [
        "# Modelo v3 no dataset publico",
        "",
        f"Arquivo: `{os.path.basename(args.csv)}`. {len(y)} respostas; teste = ultimos 30% das tentativas "
        f"({int(te.sum())} respostas, {len(np.unique(alunos[te]))} alunos). Gerado por `ml/experimento_features.py`.",
        "",
        "## Escolha dos parametros (fatia de validacao, 50% a 70%; o teste nao participa)",
        "",
        "| ELO_A | ELO_B | alfa | Brier | Log loss | AUC |",
        "| --- | --- | --- | --- | --- | --- |",
        *[f"| {a} | {b} | {al} | {m['brier']:.4f} | {m['logloss']:.4f} | {m['auc']:.4f} |"
          for (a, b, al), m in grade],
        "",
        f"Escolhido: **ELO_A = {elo_a}, ELO_B = {elo_b}, alfa = {alfa}** (menor Brier na validacao).",
        "",
        "## Teste",
        "",
        "| Modelo | AUC | Brier | Log loss |",
        "| --- | --- | --- | --- |",
        *[f"| {k} | {m['auc']:.4f} | {m['brier']:.4f} | {m['logloss']:.4f} |" for k, m in res.items()],
        "",
        f"IC 95% de v3 - v2 (bootstrap de {args.bootstrap} por aluno; negativo = v3 melhor): "
        f"Brier [{b0:+.4f}, {b1:+.4f}], log loss [{l0:+.4f}, {l1:+.4f}].",
        "",
        "## Por historico do aluno (teste)",
        "",
        "| Respostas anteriores | n | Brier v2 | Brier v3 | AUC v2 | AUC v3 |",
        "| --- | --- | --- | --- | --- | --- |",
        *linhas_faixa,
        "",
    ]
    os.makedirs(os.path.dirname(args.saida), exist_ok=True)
    open(args.saida, "w", encoding="utf-8").write("\n".join(md))
    print("\n".join(md))


if __name__ == "__main__":
    principal()
