#!/usr/bin/env python3
"""Compara a escala das 6 features entre o dataset publico e o Universus
(ML-FASE-FINAL, Semana 2, item 2).

Os coeficientes de uma regressao logistica so valem para features na
mesma escala em que ela foi treinada. Antes de sugerir publicar na
sombra um modelo treinado no dataset publico, confere se cada feature
tem distribuicao parecida nos dois lados.

Fontes (todas pelo mesmo replay de ml/treinar_modelo_ordem.py):
  * publico: ml/dados/publico/assistments_2009_universus.csv
  * sintetico: docs/adr/005-dados-teste/dados
  * banco: DATABASE_URL (padrao: o banco LOCAL do compose). Para medir
    com alunos reais, aponte DATABASE_URL para producao com um usuario
    so de leitura; este script so faz SELECT.

Regra de compatibilidade, por feature: a feature varia nos dois lados e
a diferenca padronizada das medias (SMD) e menor que 0,5. Todas
compativeis -> pode-se considerar o modelo publico; senao, fica o
sintetico.

Uso: python -I ml/comparar_escala_features.py
Saida: ml/saida/escala_features.md
"""
import argparse
import math
import os
import sys
from datetime import datetime, timezone

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
sys.path.insert(0, AQUI)

import numpy as np  # noqa: E402

import treinar_modelo_ordem as treino  # noqa: E402
from comparar_modelos import PADRAO  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

SAIDA = os.path.join(AQUI, "saida", "escala_features.md")
SINTETICO = os.path.join(RAIZ, "docs", "adr", "005-dados-teste", "dados")
LIMITE_SMD = 0.5


def resumo(X):
    return {
        "media": X.mean(axis=0), "dp": X.std(axis=0),
        "p10": np.percentile(X, 10, axis=0), "p50": np.percentile(X, 50, axis=0),
        "p90": np.percentile(X, 90, axis=0),
    }


def smd(a, b, i):
    dp = math.sqrt((a["dp"][i] ** 2 + b["dp"][i] ** 2) / 2)
    return float("inf") if dp == 0 else abs(a["media"][i] - b["media"][i]) / dp


def principal():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--csv", default=PADRAO)
    ap.add_argument("--saida", default=SAIDA)
    ap.add_argument("--sem-banco", action="store_true", help="nao le DATABASE_URL")
    args = ap.parse_args()

    fontes = [("público", treino.carregar_eventos(args.csv)),
              ("sintético", treino.carregar_eventos(SINTETICO))]
    nota_banco = ""
    if not args.sem_banco:
        host = treino.urlparse(treino.DATABASE_URL).hostname
        try:
            eventos = treino.eventos_db()
            rotulo = "banco local" if host in ("localhost", "127.0.0.1", "::1") else f"banco {host}"
            fontes.append((rotulo, eventos))
        except Exception as e:  # banco fora do ar nao impede o resto
            nota_banco = f"Banco ({host}) não lido: {type(e).__name__}."

    stats = {}
    for nome, eventos in fontes:
        X, y, *_ = treino.montar_exemplos(eventos)
        stats[nome] = (resumo(X), len(y))
        print(f"{nome}: {len(y)} respostas")

    pub = stats["público"][0]
    md = [
        "# Escala das features: dataset público × Universus",
        "",
        f"Gerado por `ml/comparar_escala_features.py` em {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC. "
        "Mesmo replay e mesmas 6 features de `private.prever_acerto`.",
        "",
        "Fontes: " + "; ".join(f"{n} ({stats[n][1]} respostas)" for n in stats) + ".",
    ]
    if nota_banco:
        md += ["", nota_banco]
    if "banco local" in stats:
        md += ["", "O banco local tem dados de teste, não os alunos reais de produção. "
               "Para medir com produção, rode com `DATABASE_URL` apontando para ela (usuário só de leitura)."]

    veredito = {}
    md += ["", "## Compatibilidade com o dataset público", "",
           f"SMD = diferença das médias em desvios-padrão. Compatível = a feature varia nos dois lados e SMD < {LIMITE_SMD}.",
           ""]
    outras = [n for n in stats if n != "público"]
    md += ["| Feature | " + " | ".join(f"SMD × {n}" for n in outras) + " |",
           "| --- | " + " | ".join("---" for _ in outras) + " |"]
    for i, f in enumerate(treino.FEATURES):
        celulas = []
        for n in outras:
            o = stats[n][0]
            if pub["dp"][i] == 0 or o["dp"][i] == 0:
                lado = "público" if pub["dp"][i] == 0 else n
                celulas.append(f"constante no {lado}")
                veredito.setdefault(n, []).append(f)
            else:
                v = smd(pub, o, i)
                celulas.append(f"{v:.2f}" + ("" if v < LIMITE_SMD else " (fora)"))
                if v >= LIMITE_SMD:
                    veredito.setdefault(n, []).append(f)
        md.append(f"| `{f}` | " + " | ".join(celulas) + " |")

    md += ["", "## Veredito", ""]
    for n in outras:
        ruins = veredito.get(n, [])
        if ruins:
            md.append(f"- **Público × {n}: não compatível.** Fora: " + ", ".join(f"`{f}`" for f in ruins) + ". "
                      "Não publicar coeficientes do público na sombra; fica o sintético.")
        else:
            md.append(f"- **Público × {n}: compatível** nas 6 features.")

    md += ["", "## Distribuições", "", "| Feature | Fonte | Média | DP | p10 | p50 | p90 |",
           "| --- | --- | --- | --- | --- | --- | --- |"]
    for i, f in enumerate(treino.FEATURES):
        for j, n in enumerate(stats):
            s = stats[n][0]
            md.append(f"| {'`' + f + '`' if j == 0 else ''} | {n} | {s['media'][i]:.3f} | {s['dp'][i]:.3f} | "
                      f"{s['p10'][i]:.3f} | {s['p50'][i]:.3f} | {s['p90'][i]:.3f} |")
    md.append("")

    os.makedirs(os.path.dirname(args.saida), exist_ok=True)
    with open(args.saida, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(md))
    print("\n".join(md[md.index("## Compatibilidade com o dataset público"):md.index("## Distribuições")]))
    print("arquivo:", args.saida)


if __name__ == "__main__":
    principal()
