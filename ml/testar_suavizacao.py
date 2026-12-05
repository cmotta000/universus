#!/usr/bin/env python3
"""Testa a forca da suavizacao (m) no dataset publico (ML-FASE-FINAL,
Semana 2, item 1).

m e o numero de "respostas virtuais" que puxam uma estimativa com pouco
dado para o seu prior. No banco ha tres (private.ordem_k):
  k_pergunta = 5  (pergunta -> rotulo)
  k_aluno    = 4  (aluno e topico -> media da turma / acerto geral)
  k_turma    = 5  (turma -> 0,5)

Compara a configuracao atual com m = 2, 5 e 10 aplicado aos tres, pelo
mesmo replay de ml/treinar_modelo_ordem.py e o mesmo corte temporal
70/30 de ml/comparar_modelos.py. Para cada m mede a v1 (que ordena hoje
e usa m direto) e a logistica retreinada com as features daquele m.

A recomendacao sai do menor Brier da v1 nas respostas de alunos com
pouco historico (0 a 5 respostas anteriores), porque e a v1 que ordena
e e nela que m pesa mais; a logistica aparece para conferir que o mesmo
m nao a piora.

Uso: python -I ml/testar_suavizacao.py
Saida: ml/saida/suavizacao_publico.md
"""
import argparse
import os
import sys
from datetime import datetime, timezone

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)

import numpy as np  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402

import treinar_modelo_ordem as treino  # noqa: E402
from comparar_modelos import FAIXAS, PADRAO, medir  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

SAIDA = os.path.join(AQUI, "saida", "suavizacao_publico.md")
CONFIGS = [
    ("atual (5 / 4 / 5)", 5, 4, 5),
    ("m = 2", 2, 2, 2),
    ("m = 5", 5, 5, 5),
    ("m = 10", 10, 10, 10),
]
POUCO = (0, 5)  # faixa usada na recomendacao


def principal():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--csv", default=PADRAO)
    ap.add_argument("--saida", default=SAIDA)
    args = ap.parse_args()

    eventos = treino.carregar_eventos(args.csv)
    linhas = []      # (config, faixa, n, v1, logistica)
    pouco = {}       # config -> (brier v1, brier logistica) com 0 a 5 anteriores

    for nome, kp, ka, kt in CONFIGS:
        X, y, p_v1, sessao, hist = treino.montar_exemplos(eventos, kp, ka, kt)
        corte = np.quantile(sessao, 0.7)
        tr, te = sessao <= corte, sessao > corte
        p_lr = LogisticRegression(C=1.0, max_iter=2000).fit(X[tr], y[tr]).predict_proba(X)[:, 1]

        faixas = [("todas", 0, 10**9)] + FAIXAS
        for rotulo, lo, hi in faixas:
            sel = te & (hist >= lo) & (hist <= hi)
            linhas.append((nome, rotulo, int(sel.sum()), medir(y[sel], p_v1[sel]), medir(y[sel], p_lr[sel])))
        sel = te & (hist >= POUCO[0]) & (hist <= POUCO[1])
        pouco[nome] = (medir(y[sel], p_v1[sel])["brier"], medir(y[sel], p_lr[sel])["brier"], int(sel.sum()))
        print(f"{nome:18} pouco historico: Brier v1 {pouco[nome][0]:.4f} | logistica {pouco[nome][1]:.4f}")

    testados = [c for c in pouco if c.startswith("m =")]
    # Empate pratico: diferenca de Brier menor que 0,001 na v1. Entre os
    # empatados, desempata a logistica (o modelo da sombra).
    menor = min(pouco[c][0] for c in testados)
    empatados = [c for c in testados if pouco[c][0] - menor < 0.001]
    melhor = min(empatados, key=lambda c: pouco[c][1])
    if len(empatados) > 1:
        motivo = (f"Na v1, {' e '.join(empatados)} empatam (diferença de Brier < 0,001); "
                  f"entre eles, {melhor} tem o menor Brier da logística.")
    else:
        motivo = f"{melhor} tem o menor Brier da v1."

    md = [
        "# Suavização: m = 2, 5 e 10 no dataset público",
        "",
        f"Gerado por `ml/testar_suavizacao.py` em {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC, "
        "com o mesmo dataset e o mesmo corte temporal 70/30 de `ml/saida/comparacao_publico.md`.",
        "",
        "`m` = respostas virtuais que puxam uma estimativa com pouco dado para o prior. "
        "\"atual\" = o que está no banco: `k_pergunta` 5, `k_aluno` 4, `k_turma` 5. "
        "Nos outros, o mesmo m vale para os três.",
        "",
        f"## Recomendação: **{melhor}**",
        "",
        f"Medido nas {pouco[melhor][2]} respostas de alunos com 0 a 5 respostas anteriores "
        f"(a v1 é quem ordena hoje, e é nela que m pesa mais). {motivo}",
        "",
        "| Configuração | Brier v1 (0 a 5) | Brier logística (0 a 5) |",
        "| --- | --- | --- |",
    ] + [
        f"| {c}{' ←' if c == melhor else ''} | {pouco[c][0]:.4f} | {pouco[c][1]:.4f} |" for c in pouco
    ] + [
        "",
        "## Todas as faixas",
        "",
        "Histórico = respostas válidas anteriores do aluno. Menor Brier e log loss é melhor; maior AUC é melhor.",
        "",
        "| Configuração | Faixa | Respostas | v1 AUC | v1 Brier | v1 log loss | Log. AUC | Log. Brier | Log. log loss |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    anterior = None
    for nome, faixa, n, mv, ml in linhas:
        cab = nome if nome != anterior else ""
        anterior = nome
        auc = lambda m: "—" if m["auc"] != m["auc"] else f"{m['auc']:.4f}"  # noqa: E731
        md.append(f"| {cab} | {faixa} | {n} | {auc(mv)} | {mv['brier']:.4f} | {mv['logloss']:.4f} | "
                  f"{auc(ml)} | {ml['brier']:.4f} | {ml['logloss']:.4f} |")
    md += [
        "",
        "## Limitações",
        "",
        "- O dataset não tem dificuldade declarada: toda pergunta parte de 0,5, então `k_pergunta` aqui "
        "puxa para 0,5 e não para o rótulo, como no Universus.",
        "- Outro público e outros tópicos: o valor de m indicado aqui é uma referência para o Universus, "
        "não uma medida dele.",
        "",
    ]
    os.makedirs(os.path.dirname(args.saida), exist_ok=True)
    with open(args.saida, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(md))
    print("recomendacao:", melhor, "| arquivo:", args.saida)


if __name__ == "__main__":
    principal()
