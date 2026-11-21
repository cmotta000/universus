#!/usr/bin/env python3
"""Converte o ASSISTments 2009-2010 (skill builder) para o formato de
eventos do Universus (ML-FASE-FINAL, Semana 1, item 2).

Entrada: o CSV corrigido da pagina oficial (fica fora do git, em
ml/dados/publico/):
  https://sites.google.com/site/assistmentsdata/home/2009-2010-assistment-data/skill-builder-data-2009-2010

Saida: um CSV com uma linha por resposta, na ordem cronologica, com as
mesmas colunas que ml/treinar_modelo_ordem.py le de --csv <arquivo>:

  sessao   aluno:assignment  (uma tentativa do Universus)
  aluno    user_id
  turma    student_class_id  (para a media da turma do cold start)
  questao  problem_id
  topico   skill_id          (vazio = sem topico; "1_13" = duas skills,
                              tratado como um topico so, para nao contar
                              a mesma resposta duas vezes)
  rotulo   Medio             (o ASSISTments nao tem dificuldade declarada;
                              todas partem de 0,5, como uma pergunta Media)
  acertou  correct (0/1)
  pulou    0                 (o ASSISTments nao tem pulo)
  ordem    order_id          (cronologico; o dataset nao tem data)

Tratamentos:
  * so original = 1: as linhas original = 0 sao subperguntas de tutoria
    que aparecem depois de um erro, e nao existem no Universus;
  * amostra de ALUNOS INTEIROS (--alunos, padrao 2000, semente fixa),
    nunca respostas soltas.

Uso (PowerShell, da raiz do repositorio):
  python -I ml/preparar_dataset_publico.py
  python -I ml/preparar_dataset_publico.py --alunos 0      # todos
"""
import argparse
import csv
import os
import random
from collections import Counter

AQUI = os.path.dirname(os.path.abspath(__file__))
ENTRADA = os.path.join(AQUI, "dados", "publico", "skill_builder_data_corrected_collapsed.csv")
SAIDA = os.path.join(AQUI, "dados", "publico", "assistments_2009_universus.csv")
COLUNAS = ["sessao", "aluno", "turma", "questao", "topico", "rotulo", "acertou", "pulou", "ordem"]


def principal():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--entrada", default=ENTRADA)
    ap.add_argument("--saida", default=SAIDA)
    ap.add_argument("--alunos", type=int, default=2000, help="alunos inteiros na amostra (0 = todos)")
    ap.add_argument("--semente", type=int, default=42)
    args = ap.parse_args()

    # O arquivo oficial nao e UTF-8 (tem bytes cp1252 em answer_text).
    with open(args.entrada, encoding="latin-1", newline="") as f:
        linhas = [r for r in csv.DictReader(f) if r["original"] == "1"]

    alunos = sorted({r["user_id"] for r in linhas}, key=int)
    if args.alunos and args.alunos < len(alunos):
        alunos = set(random.Random(args.semente).sample(alunos, args.alunos))
        linhas = [r for r in linhas if r["user_id"] in alunos]

    linhas.sort(key=lambda r: int(r["order_id"]))

    # Sem skill vem como o texto "NA". Algumas skills tem id e nao tem
    # nome: valem como topico mesmo assim.
    for r in linhas:
        r["skill_id"] = "" if r["skill_id"].strip().upper() in ("", "NA") else r["skill_id"].strip()

    os.makedirs(os.path.dirname(args.saida), exist_ok=True)
    with open(args.saida, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(COLUNAS)
        for r in linhas:
            w.writerow([
                f"{r['user_id']}:{r['assignment_id']}",
                r["user_id"],
                r["student_class_id"],
                r["problem_id"],
                r["skill_id"].strip(),
                "Medio",
                1 if r["correct"] == "1" else 0,
                0,
                r["order_id"],
            ])

    topicos = Counter(r["skill_id"].strip() for r in linhas)
    print(f"respostas {len(linhas)} | alunos {len({r['user_id'] for r in linhas})} | "
          f"turmas {len({r['student_class_id'] for r in linhas})} | "
          f"perguntas {len({r['problem_id'] for r in linhas})} | "
          f"topicos {len([t for t in topicos if t])} | sem topico {topicos['']}")
    print(f"acerto {sum(r['correct'] == '1' for r in linhas) / len(linhas):.4f}")
    print("arquivo:", args.saida)


if __name__ == "__main__":
    principal()
