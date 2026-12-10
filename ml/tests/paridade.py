"""Paridade Python x SQL das probabilidades (ADR 0007, fase 2).

Os MESMOS eventos passam pelos dois lados:
  * Python: montar_exemplos de ml/treinar_modelo_ordem.py (o replay que
    o treino usa) da a foto do inicio de cada tentativa -> p_v1 e as 6
    features; p_v2 = logistica com coeficientes fixos.
  * SQL: as respostas sao gravadas por private.gravar_resposta (o mesmo
    caminho do jogo) e, no inicio de cada tentativa, private.candidatos_ordem
    + private.prever_acerto dao p_v1 e p_v2.

Este script NAO conecta no banco: imprime um script SQL (transacao +
rollback, como ml/tests/cold_start.sql) com os valores esperados do
Python embutidos. O SQL compara e falha (raise exception) se alguma
probabilidade diferir mais de 1e-6.

Rodar (stack do compose no ar), pelo orquestrador:
  python docker/supabase/orquestrar.py testar          (checagem ml/paridade)
ou na mao:
  docker compose -f docker/supabase/docker-compose.yml --profile ml run --rm -T ml \
      sh -c "pip install -q -r ml/requirements.txt && python -I ml/tests/paridade.py" \
    | docker exec -i universus-supabase-db-1 psql -U postgres -v ON_ERROR_STOP=1 -q
"""

import math
import os
import sys
import uuid

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from treinar_modelo_ordem import FEATURES, FEATURES_V3, FEATURES_V4, montar_exemplos  # noqa: E402

TOL = 1e-6
NS = uuid.UUID("6f1d2a7e-0007-4c0a-9a7e-000000000007")
COEF = {
    "intercepto": 0.31,
    "w": {
        "facilidade_pergunta": 0.83, "habilidade_geral": 0.77, "desvio_topico": 0.37,
        "log_n_pergunta": -0.26, "log_n_topico": 0.06, "facilidade_rotulo": 0.07,
    },
}
# v3 (20261208120000): o modelo em sombra deste teste, para o snapshot
# exercitar private.prever_ml -> prever_acerto_v3 com o Elo atualizado
# resposta a resposta por private.gravar_resposta.
COEF3 = {
    "intercepto": 0.21,
    "w": {**COEF["w"], "elo": 0.55, "recencia": 0.12, "facilidade_topico": -0.3},
}

# v4 (20261213120000): conceito e dificuldade da IA entram por cima da v3.
COEF4 = {
    "intercepto": 0.11,
    "w": {**COEF3["w"], "facilidade_ia": 0.4, "facilidade_conceito": 0.3, "desvio_conceito": 0.25},
}

# Perguntas do quiz: (chave, rotulo, subcategoria, conceito, dificuldade_ia).
# P4 sem topico; P3 sem conceito nem dificuldade da IA (cai no rotulo).
PERGUNTAS = [("P1", "Facil", "Algebra", "Equacao do 1o grau", 15),
             ("P2", "Medio", "Algebra", "Equacao do 1o grau", 55),
             ("P3", "Dificil", "Geometria", None, None),
             ("P4", "Medio", None, "Fracoes", 70)]

# Tentativas na ordem em que acontecem: (sessao, aluno, [(pergunta, acertou, pulou)])
SESSOES = [
    ("S1", "A1", [("P1", 1, False), ("P2", 1, False), ("P3", 0, False), ("P4", 1, False)]),
    ("S2", "A2", [("P1", 0, False), ("P2", 0, False), ("P3", 0, True), ("P4", 1, False)]),
    ("S3", "A1", [("P1", 1, False), ("P2", 0, False), ("P3", 1, False), ("P4", 0, False)]),
    ("S4", "A3", [("P1", 1, False), ("P2", 1, False), ("P3", 1, False), ("P4", 1, False)]),
    ("S5", "A2", [("P1", 1, False), ("P2", 1, False), ("P3", 0, False), ("P4", 0, False)]),
]


def u(nome):
    return str(uuid.uuid5(NS, nome))


def chave_topico(texto):
    t = (texto or "").lower().strip()
    return t or None


def sigmoide(z):
    z = max(-30.0, min(30.0, z))
    return 1 / (1 + math.exp(-z))


def esperado():
    rotulo = {k: r for k, r, *_ in PERGUNTAS}
    topico = {k: chave_topico(s) for k, _, s, *_ in PERGUNTAS}
    conceito = {k: chave_topico(c) for k, _, _, c, _ in PERGUNTAS}
    dif_ia = {k: d for k, *_, d in PERGUNTAS}
    eventos = [
        {"sessao": s, "aluno": a, "turma": "T", "questao": q, "topico": topico[q],
         "rotulo": rotulo[q], "acertou": ac, "pulou": pu,
         "conceito": conceito[q], "dificuldade_ia": dif_ia[q]}
        for s, a, resp in SESSOES for q, ac, pu in resp
    ]
    X, _, p_v1, _, _ = montar_exemplos(eventos, v4=True)
    validos = [e for e in eventos if not e["pulou"]]
    out = []
    for e, feats, pv1 in zip(validos, X, p_v1):
        z2 = COEF["intercepto"] + sum(COEF["w"][f] * x for f, x in zip(FEATURES, feats))
        z3 = COEF3["intercepto"] + sum(COEF3["w"][f] * x for f, x in zip(FEATURES_V3, feats))
        z4 = COEF4["intercepto"] + sum(COEF4["w"][f] * x for f, x in zip(FEATURES_V4, feats))
        out.append((e["sessao"], e["questao"], float(pv1), sigmoide(z2), sigmoide(z3), sigmoide(z4)))
    return out


def sql(linhas):
    coef = str(COEF).replace("'", '"')
    coef3 = str(COEF3).replace("'", '"')
    coef4 = str(COEF4).replace("'", '"')
    p = []
    w = p.append
    w("begin;")
    # O acerto do topico (v3) e global: os outros testes ja gravaram respostas
    # nesses topicos. O replay do Python comeca do zero; aqui tambem (rollback no fim).
    w("delete from public.topico_estatistica;")
    w("delete from public.conceito_estatistica;")
    w(f"insert into auth.users (id, email, raw_user_meta_data) values ('{u('PROF')}', 'prof-par-{u('PROF')}@teste.local', "
      "'{\"nome\":\"Prof Par\",\"tipo\":\"professor\"}');")
    for a in sorted({a for _, a, _ in SESSOES}):
        w(f"insert into auth.users (id, email, raw_user_meta_data) values ('{u(a)}', '{a.lower()}-par-{u(a)}@teste.local', "
          f"'{{\"nome\":\"{a}\",\"tipo\":\"aluno\"}}');")
    w(f"insert into public.turmas (id, professor_id, nome, codigo) values ('{u('T')}', '{u('PROF')}', 'Turma paridade', "
      "upper(substr(md5(random()::text), 1, 8)));")
    w(f"insert into public.quizzes (id, creator_id, title, category, difficulty, subcategoria) values "
      f"('{u('Q')}', '{u('PROF')}', 'Quiz paridade', 'Teste', 'Medio', null);")
    for i, (k, r, s, c, d) in enumerate(PERGUNTAS):
        sub = "null" if s is None else f"'{s}'"
        con = "null" if c is None else f"'{c}'"
        dia = "null" if d is None else str(d)
        w(f"insert into public.perguntas (id, professor_id, enunciado, dificuldade, subcategoria, conceito, dificuldade_ia) "
          f"values ('{u(k)}', '{u('PROF')}', '{k}', '{r}', {sub}, {con}, {dia});")
        w(f"insert into public.quiz_perguntas (quiz_id, pergunta_id, ordem) values ('{u('Q')}', '{u(k)}', {i});")
    w("update public.modelo_ordem set modo = 'desligado' where modo in ('sombra', 'ativo');")
    w(f"insert into public.modelo_ordem (id, versao, modo, coeficientes) values ('{u('M')}', 'teste-paridade-' || gen_random_uuid(), "
      f"'sombra', '{coef3}');")
    w("create temp table obtido (sessao text, pergunta_id uuid, p_v1 numeric, p_v2 numeric, p_v3 numeric, p_v4 numeric) on commit drop;")
    w("create temp table esperado (sessao text, pergunta_id uuid, p_v1 numeric, p_v2 numeric, p_v3 numeric, p_v4 numeric) on commit drop;")

    for s, a, resp in SESSOES:
        sala, jog = u("SALA" + s), u("JOG" + s)
        w(f"insert into public.salas (id, quiz_id, host_id, codigo, turma_id, modo, ordem_adaptativa, total_perguntas) values "
          f"('{sala}', '{u('Q')}', '{u('PROF')}', upper(substr(md5(random()::text), 1, 6)), '{u('T')}', 'assincrono', false, "
          f"{len(PERGUNTAS)});")
        w(f"insert into public.sala_jogadores (id, sala_id, player_id, nome) values ('{jog}', '{sala}', '{u(a)}', '{a}');")
        # Foto do inicio da tentativa, sem arredondar.
        w(f"insert into obtido select '{s}', c.pergunta_id, 1 - c.d_efetiva, private.prever_acerto("
          f"'{coef}'::jsonb, c.d_pergunta, c.dificuldade, c.obs_n, "
          f"c.geral, c.taxa_topico, c.tent_topico), private.prever_acerto_v3("
          f"'{coef3}'::jsonb, '{u(a)}', '{sala}', c.pergunta_id, c.d_pergunta, c.dificuldade, c.obs_n, "
          f"c.geral, c.taxa_topico, c.tent_topico), private.prever_acerto_v3("
          f"'{coef4}'::jsonb, '{u(a)}', '{sala}', c.pergunta_id, c.d_pergunta, c.dificuldade, c.obs_n, "
          f"c.geral, c.taxa_topico, c.tent_topico) from private.candidatos_ordem('{jog}') c;")
        w(f"select private.garantir_ordem_perguntas('{jog}', 1);")
        for i, (q, ac, pu) in enumerate(resp):
            w(f"select private.gravar_resposta(sj, '{u(q)}', {i}, null, {'true' if ac else 'false'}, 0, 0, "
              f"{'true' if pu else 'false'}) from public.sala_jogadores sj where sj.id = '{jog}';")

    for s, q, pv1, pv2, pv3, pv4 in linhas:
        w(f"insert into esperado values ('{s}', '{u(q)}', {pv1!r}, {pv2!r}, {pv3!r}, {pv4!r});")

    w(f"""do $$
declare
  v_n int;
  r record;
begin
  select count(*) into v_n from esperado;
  if v_n <> {len(linhas)} then raise exception 'paridade: esperava {len(linhas)} linhas do Python, vieram %', v_n; end if;
  for r in select e.*, o.p_v1 as o_v1, o.p_v2 as o_v2, o.p_v3 as o_v3, o.p_v4 as o_v4 from esperado e
             left join obtido o on o.sessao = e.sessao and o.pergunta_id = e.pergunta_id loop
    if r.o_v1 is null then raise exception 'paridade: sessao % pergunta % sem previsao no SQL', r.sessao, r.pergunta_id; end if;
    if abs(r.o_v1 - r.p_v1) > {TOL} then
      raise exception 'paridade v1: sessao % pergunta %: python % x sql %', r.sessao, r.pergunta_id, r.p_v1, r.o_v1;
    end if;
    if abs(r.o_v2 - r.p_v2) > {TOL} then
      raise exception 'paridade v2: sessao % pergunta %: python % x sql %', r.sessao, r.pergunta_id, r.p_v2, r.o_v2;
    end if;
    if abs(r.o_v3 - r.p_v3) > {TOL} then
      raise exception 'paridade v3: sessao % pergunta %: python % x sql %', r.sessao, r.pergunta_id, r.p_v3, r.o_v3;
    end if;
    if abs(r.o_v4 - r.p_v4) > {TOL} then
      raise exception 'paridade v4: sessao % pergunta %: python % x sql %', r.sessao, r.pergunta_id, r.p_v4, r.o_v4;
    end if;
  end loop;
  raise notice 'ok caso 1: % probabilidades v1, v2, v3 e v4 iguais (tolerancia {TOL})', v_n;

end;
$$;""")
    # Snapshot x conta sem arredondar, por sessao.
    casos = " union all ".join(
        f"select '{s}' as sessao, '{u('JOG' + s)}'::uuid as jog" for s, _, _ in SESSOES)
    w(f"""do $$
declare v_n int;
begin
  select count(*) into v_n
    from ({casos}) m
    join obtido o on o.sessao = m.sessao
    join public.sala_ordem_sombra s on s.jogador_id = m.jog and s.tentativa = 1 and s.pergunta_id = o.pergunta_id
   where abs(s.p_ml - round(o.p_v3, 5)) > 1e-9 or abs(s.p_stat - round(o.p_v1, 5)) > 1e-9;
  if v_n <> 0 then raise exception 'paridade: % snapshots diferem da conta', v_n; end if;
  select count(*) into v_n
    from ({casos}) m join public.sala_ordem_sombra s on s.jogador_id = m.jog;
  if v_n <> {len(SESSOES) * len(PERGUNTAS)} then
    raise exception 'paridade: esperava {len(SESSOES) * len(PERGUNTAS)} snapshots, vieram %', v_n;
  end if;
  raise notice 'ok caso 2: snapshot gravado (modelo v3 em sombra) = conta do SQL (5 casas) em todas as tentativas';
end;
$$;""")
    w("rollback;")
    return "\n".join(p) + "\n"


if __name__ == "__main__":
    sys.stdout.write(sql(esperado()))
