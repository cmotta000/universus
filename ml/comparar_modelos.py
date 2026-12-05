#!/usr/bin/env python3
"""Compara v1, regressao logistica e Random Forest num dataset publico
(ML-FASE-FINAL, Semana 1, itens 4 e 5).

Usa o MESMO replay e as MESMAS 6 features de ml/treinar_modelo_ordem.py
(montar_exemplos), entao o que se mede aqui e o que o banco calcularia.

  * v1: a estatistica que ordena hoje (p = 1 - d_efetiva).
  * Logistica: a v2 que fica em sombra (mesmos hiperparametros do treino).
  * Random Forest: so para comparacao; nao vai para o banco.

Corte temporal 70/30 por inicio de sessao (tentativa): as 70% mais
antigas treinam, as 30% mais recentes medem. Metricas: AUC, Brier e log
loss, no geral e por faixa de historico do aluno no momento da resposta
(0, 1-5, 6-20, mais de 20 respostas anteriores).

Uso (PowerShell, da raiz do repositorio):
  python -I ml/preparar_dataset_publico.py
  python -I ml/comparar_modelos.py
Saida: ml/saida/comparacao_publico.md
"""
import argparse
import os
import sys
import time
from datetime import datetime, timezone

# -I nao poe a pasta do script no sys.path; o modulo de treino mora aqui.
AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)

import numpy as np  # noqa: E402
from sklearn.ensemble import RandomForestClassifier  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.metrics import brier_score_loss, log_loss, roc_auc_score  # noqa: E402

import treinar_modelo_ordem as treino  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

PADRAO = os.path.join(AQUI, "dados", "publico", "assistments_2009_universus.csv")
SAIDA = os.path.join(AQUI, "saida", "comparacao_publico.md")
FAIXAS = [("0", 0, 0), ("1 a 5", 1, 5), ("6 a 20", 6, 20), ("mais de 20", 21, 10**9)]


def medir(y, p):
    p = np.clip(p, 0.001, 0.999)
    auc = float(roc_auc_score(y, p)) if len(set(y.tolist())) == 2 else float("nan")
    return {"auc": auc, "brier": float(brier_score_loss(y, p)),
            "logloss": float(log_loss(y, p, labels=[0, 1]))}


def linha(nome, m, melhor=None):
    def f(chave, menor_melhor):
        v = m[chave]
        txt = "—" if v != v else f"{v:.4f}"
        if melhor and v == v and melhor[chave] == v:
            txt = f"**{txt}**"
        return txt
    return f"| {nome} | {f('auc', False)} | {f('brier', True)} | {f('logloss', True)} |"


def melhores(ms):
    return {
        "auc": max((m["auc"] for m in ms if m["auc"] == m["auc"]), default=None),
        "brier": min(m["brier"] for m in ms),
        "logloss": min(m["logloss"] for m in ms),
    }


def principal():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--csv", default=PADRAO, help="arquivo de eventos (ml/preparar_dataset_publico.py)")
    ap.add_argument("--saida", default=SAIDA)
    ap.add_argument("--semente", type=int, default=42)
    args = ap.parse_args()

    eventos = treino.carregar_eventos(args.csv)
    X, y, p_v1, sessao, hist = treino.montar_exemplos(eventos)

    corte = np.quantile(sessao, 0.7)
    tr, te = sessao <= corte, sessao > corte

    t0 = time.time()
    logistica = LogisticRegression(C=1.0, max_iter=2000).fit(X[tr], y[tr])
    p_lr = logistica.predict_proba(X)[:, 1]
    rf = RandomForestClassifier(n_estimators=300, min_samples_leaf=50, max_features="sqrt",
                                n_jobs=-1, random_state=args.semente).fit(X[tr], y[tr])
    p_rf = rf.predict_proba(X)[:, 1]
    duracao = time.time() - t0

    modelos = [("v1 (estatística)", p_v1), ("Regressão logística", p_lr), ("Random Forest", p_rf)]
    geral = [medir(y[te], p[te]) for _, p in modelos]

    alunos = len({e["aluno"] for e in eventos})
    turmas = len({e["turma"] for e in eventos})
    sessoes = len({e["sessao"] for e in eventos})

    md = [
        "# Comparação no dataset público: v1 × regressão logística × Random Forest",
        "",
        f"Gerado por `ml/comparar_modelos.py` em {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC.",
        "",
        "## Dados",
        "",
        "- Fonte: ASSISTments 2009-2010 skill builder, versão corrigida "
        "(<https://sites.google.com/site/assistmentsdata/home/2009-2010-assistment-data/skill-builder-data-2009-2010>), "
        "convertido por `ml/preparar_dataset_publico.py`: só `original = 1`, amostra de alunos inteiros.",
        f"- {len(y)} respostas, {alunos} alunos, {turmas} turmas, {sessoes} sessões; acerto {y.mean():.4f}.",
        f"- Corte temporal 70/30 por início de sessão: {int(tr.sum())} respostas no treino, {int(te.sum())} no teste.",
        "- Features: as 6 de `private.prever_acerto` (mesmo replay de `ml/treinar_modelo_ordem.py`). "
        "O dataset não tem dificuldade declarada, então toda pergunta parte do rótulo Médio e "
        "`facilidade_rotulo` é constante.",
        f"- Random Forest: 300 árvores, `min_samples_leaf=50`, semente {args.semente}. "
        f"Tempo de treino dos dois modelos: {duracao:.0f} s.",
        "",
        "## Resultado no teste (30% mais recentes)",
        "",
        "Maior AUC é melhor; menor Brier e log loss é melhor. Em negrito, o melhor de cada coluna.",
        "",
        "| Modelo | AUC | Brier | Log loss |",
        "| --- | --- | --- | --- |",
    ]
    b = melhores(geral)
    md += [linha(nome, m, b) for (nome, _), m in zip(modelos, geral)]

    md += [
        "",
        "## Cold start: por histórico do aluno no momento da resposta",
        "",
        "Histórico = respostas válidas que o aluno já tinha dado antes desta, em qualquer sessão.",
        "",
        "| Respostas anteriores | Respostas no teste | Acerto | Modelo | AUC | Brier | Log loss |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    for rotulo, lo, hi in FAIXAS:
        sel = te & (hist >= lo) & (hist <= hi)
        n = int(sel.sum())
        if n == 0:
            md.append(f"| {rotulo} | 0 | — | — | — | — | — |")
            continue
        ms = [medir(y[sel], p[sel]) for _, p in modelos]
        bf = melhores(ms)
        for i, ((nome, _), m) in enumerate(zip(modelos, ms)):
            cab = f"| {rotulo} | {n} | {y[sel].mean():.4f} " if i == 0 else "| | | "
            md.append(cab + linha(nome, m, bf))

    coef = dict(zip(treino.FEATURES, logistica.coef_[0]))
    md += [
        "",
        "## Coeficientes da regressão logística (treino)",
        "",
        "| Feature | Peso |",
        "| --- | --- |",
        f"| intercepto | {logistica.intercept_[0]:.4f} |",
    ] + [f"| `{k}` | {v:.4f} |" for k, v in coef.items()] + [
        "",
        "## Limitações",
        "",
        "- Outro público (alunos americanos, matemática do ensino fundamental) e outros tópicos: "
        "o resultado prova o método, não o desempenho no Universus.",
        "- Sem dificuldade declarada e sem data: a ordem vem de `order_id`.",
        "- A ordem em que o aluno viu as perguntas influencia o acerto; por isso a v2 fica em sombra "
        "antes de ordenar.",
        "- O Random Forest é só referência: o banco aplica apenas a regressão logística.",
        "",
    ]

    os.makedirs(os.path.dirname(args.saida), exist_ok=True)
    with open(args.saida, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(md))
    print("\n".join(md[md.index("## Resultado no teste (30% mais recentes)"):]))
    print("arquivo:", args.saida)


if __name__ == "__main__":
    principal()
