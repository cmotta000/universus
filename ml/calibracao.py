#!/usr/bin/env python3
"""Calibracao por decil: previsto x observado (ADR 0007, fase 2).

Uma probabilidade e "calibrada" quando, entre as respostas em que o
modelo disse ~70%, cerca de 70% foram acertos. A tela do professor so
mostra percentual com calibracao boa; senao mostra so a faixa.

Fontes:
  1. Dataset publico (ASSISTments) no corte temporal 70/30, o MESMO
     replay, as MESMAS features e os mesmos hiperparametros do treino
     (ml/treinar_modelo_ordem.py), para a v1 e a logistica. Prova o
     metodo, NAO o desempenho no Universus.
  2. Sombra real (opcional, --db): os snapshots gravados no banco x as
     respostas reais (private.sombra_resultado). Le DATABASE_URL do
     ambiente; use um usuario de SELECT restrito. Nunca embuta a URL.

Uso (Docker, da raiz do repositorio):
  docker compose -f docker/supabase/docker-compose.yml --profile ml run --rm ml \\
    sh -c "pip install -q -r ml/requirements.txt && python -I ml/calibracao.py"
  (+ --db com ML_DATABASE_URL=... no ambiente para incluir a sombra real)
Saida: ml/saida/calibracao.md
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

PADRAO = os.path.join(AQUI, "dados", "publico", "assistments_2009_universus.csv")
SAIDA = os.path.join(AQUI, "saida", "calibracao.md")
LIMIAR = 0.10      # |previsto - observado| tolerado por decil
N_MINIMO = 30      # decil com menos respostas nao conta para o veredito


def decis(y, p):
    """Mesma regra de private.calibracao_sombra: ntile(10) pela previsao."""
    ordem = np.argsort(p, kind="stable")
    grupos = np.array_split(ordem, 10)
    return [(i + 1, len(g), float(np.mean(p[g])), float(np.mean(y[g])))
            for i, g in enumerate(grupos) if len(g)]


def tabela(titulo, y, p):
    linhas = decis(np.asarray(y, float), np.asarray(p, float))
    pior = max((abs(pr - ob) for _, n, pr, ob in linhas if n >= N_MINIMO), default=None)
    ok = pior is not None and pior <= LIMIAR and len(y) >= 500
    out = [f"### {titulo}", "",
           f"{len(y)} respostas. Maior |previsto − observado| em decil com n ≥ {N_MINIMO}: "
           f"{'—' if pior is None else f'{pior:.3f}'.replace('.', ',')} → "
           f"**{'calibrado (mostra %)' if ok else 'só faixa'}** (limiar {str(LIMIAR).replace('.', ',')}).", "",
           "| Decil | n | Previsto | Observado | Diferença |", "| ---: | ---: | ---: | ---: | ---: |"]
    for d, n, pr, ob in linhas:
        out.append(f"| {d} | {n} | {pr:.3f} | {ob:.3f} | {ob - pr:+.3f} |".replace(".", ","))
    return out + [""], ok, pior


def publico(caminho):
    eventos = treino.carregar_eventos(caminho)
    X, y, p_v1, sessao, _ = treino.montar_exemplos(eventos)
    corte = np.quantile(sessao, 0.7)
    tr, te = sessao <= corte, sessao > corte
    modelo = LogisticRegression(C=1.0, max_iter=2000).fit(X[tr], y[tr])
    return y[te], p_v1[te], modelo.predict_proba(X[te])[:, 1]


def sombra():
    import psycopg

    url = os.environ.get("DATABASE_URL")
    if not url:
        sys.exit("--db exige DATABASE_URL (ML_DATABASE_URL no compose).")
    with psycopg.connect(url) as con:
        linhas = con.execute(
            "select r.p_v1, r.p_v2, r.acertou, m.versao from private.sombra_resultado r "
            "join public.modelo_ordem m on m.id = r.modelo_id order by r.respondida_em"
        ).fetchall()
    return linhas


def principal():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--csv", default=PADRAO, help="eventos do dataset publico (preparar_dataset_publico.py)")
    ap.add_argument("--db", action="store_true", help="inclui a sombra real (DATABASE_URL)")
    args = ap.parse_args()

    md = ["# Calibração por decil (previsto × observado)", "",
          f"Gerado em {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC por `ml/calibracao.py`. "
          f"Decis pela previsão (igual a `private.calibracao_sombra`). Percentual só aparece na tela do "
          f"professor com ≥ 500 respostas e todo decil com n ≥ {N_MINIMO} dentro de "
          f"{str(LIMIAR).replace('.', ',')}. Limiar provisório: revisar com estes números.", ""]

    md += ["## 1. Dataset público (ASSISTments 2009-2010), teste do corte temporal 70/30", "",
           "Prova o método, **não** o desempenho no Universus (outro público, outros tópicos, sem "
           "dificuldade declarada). Estes coeficientes **não** vão para a sombra.", ""]
    if os.path.exists(args.csv):
        y, pv1, pv2 = publico(args.csv)
        t1, _, _ = tabela("v1 (estatística)", y, pv1)
        t2, _, _ = tabela("v2 (logística)", y, pv2)
        md += t1 + t2
    else:
        md += [f"Arquivo `{os.path.relpath(args.csv, AQUI)}` ausente: rode `ml/preparar_dataset_publico.py`.", ""]

    md += ["## 2. Sombra real (alunos do Universus)", ""]
    if args.db:
        linhas = sombra()
        if not linhas:
            md += ["Nenhuma resposta real casada com a sombra ainda.", ""]
        else:
            y = [r[2] for r in linhas]
            t1, _, _ = tabela("v1 (estatística) — sombra real", y, [float(r[0]) for r in linhas])
            t2, _, _ = tabela(f"v2 ({linhas[-1][3]}) — sombra real", y, [float(r[1]) for r in linhas])
            md += t1 + t2
    else:
        md += ["Não incluída nesta execução (rode com `--db`). A tela usa a mesma conta em SQL "
               "(`private.chance_exibe_percentual`).", ""]

    os.makedirs(os.path.dirname(SAIDA), exist_ok=True)
    open(SAIDA, "w", encoding="utf-8").write("\n".join(md))
    print("\n".join(md))


if __name__ == "__main__":
    principal()
