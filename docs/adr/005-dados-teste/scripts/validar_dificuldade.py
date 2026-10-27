#!/usr/bin/env python3
"""Implementacao de REFERENCIA (so stdlib) do calculo de dificuldade da ADR 005.

Serve para: (1) mostrar que os dados sinteticos sao aprendiveis; (2) ser o oraculo
contra o qual a funcao SQL/Edge Function do UNIVERSUS e comparada.

Uso: python3 validar_dificuldade.py [dir_dados]
"""
import csv, os, sys
from collections import defaultdict

D = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "dados")
rd = lambda n: list(csv.DictReader(open(os.path.join(D, n), encoding="utf-8")))
gab, alunos, resp = rd("gabarito_questoes.csv"), rd("alunos.csv"), rd("respostas_simuladas.csv")

def rank(v):
    o = sorted(range(len(v)), key=lambda i: v[i]); r = [0.0] * len(v); i = 0
    while i < len(o):
        j = i
        while j + 1 < len(o) and v[o[j + 1]] == v[o[i]]: j += 1
        for k in range(i, j + 1): r[o[k]] = (i + j) / 2
        i = j + 1
    return r
def spearman(a, b):
    ra, rb = rank(a), rank(b); n = len(a); ma, mb = sum(ra) / n, sum(rb) / n
    c = sum((x - ma) * (y - mb) for x, y in zip(ra, rb))
    return c / (sum((x - ma) ** 2 for x in ra) * sum((y - mb) ** 2 for y in rb)) ** 0.5

# Dificuldade observada suavizada (Beta(a,b) a priori): (erros + K*prior) / (n + K)
K, PRIOR = 5, 0.5
def dif_obs(acertos, n, prior=PRIOR, k=K): return (n - acertos + k * prior) / (n + k)

# ---- 1. dificuldade observada por questao -------------------------------
por_q = defaultdict(lambda: [0, 0])
for r in resp:
    por_q[r["questao_id"]][0] += int(r["acertou"]); por_q[r["questao_id"]][1] += 1
obs = {q: dif_obs(a, n) for q, (a, n) in por_q.items()}
ids = [g["questao_id"] for g in gab]
rho = spearman([obs[i] for i in ids], [float(g["dificuldade_latente_b"]) for g in gab])
print(f"[1] Spearman(dificuldade_observada, latente) = {rho:.3f}   (esperado > 0.85)")
ordem = sorted(ids, key=lambda i: obs[i])
tercil = {q: ("facil", "medio", "dificil")[min(2, k * 3 // len(ordem))] for k, q in enumerate(ordem)}
des = [g for g in gab if g["dificuldade_declarada"] != g["dificuldade_latente_classe"]]
ok = sum(1 for g in des if tercil[g["questao_id"]] == g["dificuldade_latente_classe"])
print(f"[1b] Questoes com rotulo declarado errado: {len(des)}; recuperadas pelo observado (tercil): {ok}")
for g in des:
    q = g["questao_id"]; print(f"      {q}: declarada={g['dificuldade_declarada']:<7} latente={g['dificuldade_latente_classe']:<7} "
                              f"observada={obs[q]:.2f} ({tercil[q]})")

# ---- 2. drift: janela recente vs historico total ----------------------
print("\n[2] Drift (professor revisou o conteudo na semana 4) - erro semanas 1-3 vs 4-6:")
for q in ("M12", "P08"):
    a = [int(r["acertou"]) for r in resp if r["questao_id"] == q and int(r["semana"]) <= 3]
    b = [int(r["acertou"]) for r in resp if r["questao_id"] == q and int(r["semana"]) >= 4]
    print(f"      {q}: taxa de erro {1 - sum(a)/len(a):.2f} -> {1 - sum(b)/len(b):.2f}   (esperado: cai bastante)")

# ---- 3. proficiencia por aluno x subcategoria -------------------------
sub = {g["questao_id"]: g["subcategoria"] for g in gab}
cel = defaultdict(lambda: [0, 0])
for r in resp:
    c = cel[(r["aluno_id"], sub[r["questao_id"]])]; c[0] += int(r["acertou"]); c[1] += 1
subs = sorted({s for s in sub.values()})
prof_real, prof_est = [], []
for a in alunos:
    for s in subs:
        prof_real.append(float(a[f"theta_{s}"])); ac, n = cel[(a["aluno_id"], s)]; prof_est.append(ac / n)
print(f"\n[3] Spearman(acerto aluno x subcategoria, theta latente) = {spearman(prof_est, prof_real):.3f}   (esperado > 0.7)")
print("[3b] Pontos fracos injetados - o sistema deve identifica-los como a subcategoria de menor acerto da MATERIA:")
mat_de = {g["subcategoria"]: g["materia"] for g in gab}
hit = tot = 0
for a in alunos:
    if not a["ponto_fraco_injetado"]: continue
    s0 = a["ponto_fraco_injetado"]; irmas = [s for s in subs if mat_de[s] == mat_de[s0]]
    pior = min(irmas, key=lambda s: cel[(a["aluno_id"], s)][0] / cel[(a["aluno_id"], s)][1])
    tot += 1; hit += pior == s0
    print(f"      {a['aluno_id']} ({a['perfil']:<13}) fraco em {s0:<24} -> detectado: {pior:<24} {'OK' if pior == s0 else 'X'}")
print(f"      Acertos: {hit}/{tot}")
