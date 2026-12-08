-- =====================================================================
-- Teste: o modelo de ML ordena as perguntas (migration 20261211130000)
--
-- Mesmo padrao de ml/tests/snapshot_chance.sql: tudo numa transacao,
-- conferido e desfeito (rollback).
--
--   caso 1: sala nova nasce com ordem_adaptativa ligada
--   caso 2: modelo com ordena -> a ordem segue o modelo, mesmo quando ele
--           discorda da v1 (aqui o modelo poe a Dificil primeiro)
--   caso 3: modelo sem ordena -> a ordem e a da v1 (Facil primeiro)
--   caso 4: modelo que falha -> nao grava foto e a ordem cai na v1
--   caso 5: embaralhamento -> com chances iguais, alunos diferentes
--           recebem ordens diferentes
--
-- Rodar: python docker/supabase/orquestrar.py testar   (checagem ml/ordena)
-- =====================================================================

begin;

do $$
declare
  v_prof  uuid := gen_random_uuid();
  v_turma uuid;
  v_quiz  uuid;
  v_quiz5 uuid;
  v_p1 uuid; v_p2 uuid; v_p3 uuid;
  v_sala  uuid;
  v_sala5 uuid;
  v_aluno uuid;
  v_jog   uuid;
  v_prim  uuid;
  v_ordens text[] := '{}';
  v_ordem text;
  v_q uuid;
  i int;
  -- v3 com todas as features em 0, menos o rotulo: o sinal de
  -- facilidade_rotulo decide (positivo = Facil primeiro, como a v1;
  -- negativo = Dificil primeiro, o contrario da v1).
  v_w text := '"facilidade_pergunta": 0, "habilidade_geral": 0, "desvio_topico": 0,
               "log_n_pergunta": 0, "log_n_topico": 0, "elo": 0, "recencia": 0, "facilidade_topico": 0';
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_prof, 'prof-ord-' || v_prof || '@teste.local', '{"nome":"Prof Ord","tipo":"professor"}');

  insert into public.turmas (professor_id, nome, codigo)
  values (v_prof, 'Turma ordena', upper(substr(md5(random()::text), 1, 8)))
  returning id into v_turma;

  insert into public.quizzes (creator_id, title, category, difficulty)
  values (v_prof, 'Quiz ordena', 'Teste', 'Medio') returning id into v_quiz;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_prof, 'ORD P1 facil', 'Facil', 'Topico Ord') returning id into v_p1;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_prof, 'ORD P2 medio', 'Medio', 'Topico Ord') returning id into v_p2;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_prof, 'ORD P3 dificil', 'Dificil', 'Topico Ord') returning id into v_p3;
  insert into public.quiz_perguntas (quiz_id, pergunta_id, ordem) values
    (v_quiz, v_p1, 0), (v_quiz, v_p2, 1), (v_quiz, v_p3, 2);

  -- caso 1: sem informar ordem_adaptativa, a sala nasce com ela ligada
  insert into public.salas (quiz_id, host_id, codigo, turma_id, modo, total_perguntas)
  values (v_quiz, v_prof, upper(substr(md5(random()::text), 1, 6)), v_turma, 'assincrono', 3)
  returning id into v_sala;
  if not (select ordem_adaptativa from public.salas where id = v_sala) then
    raise exception 'caso 1: sala nova nasceu sem ordem adaptativa';
  end if;
  raise notice 'ok caso 1: sala nova nasce com ordem adaptativa';

  -- caso 2: modelo que ordena e discorda da v1 -> Dificil primeiro
  update public.modelo_ordem set modo = 'desligado' where modo in ('sombra', 'ativo');
  insert into public.modelo_ordem (versao, modo, ordena, coeficientes)
  values ('teste-ordena-' || gen_random_uuid(), 'sombra', true,
          ('{"intercepto": 0, "w": {' || v_w || ', "facilidade_rotulo": -6}}')::jsonb);

  v_aluno := gen_random_uuid();
  insert into auth.users (id, email, raw_user_meta_data)
  values (v_aluno, 'al-ord-' || v_aluno || '@teste.local', '{"nome":"Aluno","tipo":"aluno"}');
  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_sala, v_aluno, 'Aluno 2')
  returning id into v_jog;
  perform private.garantir_ordem_perguntas(v_jog, 1);

  select pergunta_id into v_prim from public.sala_ordem_perguntas
   where jogador_id = v_jog and tentativa = 1 and posicao = 0;
  if v_prim is distinct from v_p3 then
    raise exception 'caso 2: com ordena, a primeira devia ser a do modelo (Dificil), veio %', v_prim;
  end if;
  if (select count(*) from public.sala_ordem_perguntas where jogador_id = v_jog and tentativa = 1) <> 3 then
    raise exception 'caso 2: a ordem devia ter as 3 perguntas';
  end if;
  raise notice 'ok caso 2: modelo que ordena decide a ordem';

  -- caso 3: mesmo modelo sem ordena -> v1 (Facil primeiro)
  update public.modelo_ordem set ordena = false where modo = 'sombra';
  v_aluno := gen_random_uuid();
  insert into auth.users (id, email, raw_user_meta_data)
  values (v_aluno, 'al-ord-' || v_aluno || '@teste.local', '{"nome":"Aluno","tipo":"aluno"}');
  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_sala, v_aluno, 'Aluno 3')
  returning id into v_jog;
  perform private.garantir_ordem_perguntas(v_jog, 1);

  select pergunta_id into v_prim from public.sala_ordem_perguntas
   where jogador_id = v_jog and tentativa = 1 and posicao = 0;
  if v_prim is distinct from v_p1 then
    raise exception 'caso 3: sem ordena, a primeira devia ser a da v1 (Facil), veio %', v_prim;
  end if;
  raise notice 'ok caso 3: sem ordena vale a v1';

  -- caso 4: modelo que falha (peso que nao e numero: a conta da erro, a foto
  -- nao e gravada) -> v1, sem erro
  update public.modelo_ordem set modo = 'desligado' where modo in ('sombra', 'ativo');
  insert into public.modelo_ordem (versao, modo, ordena, coeficientes)
  values ('teste-ordena-falha-' || gen_random_uuid(), 'sombra', true,
          ('{"intercepto": 0, "w": {' || replace(v_w, '"recencia": 0', '"recencia": "quebrado"') || ', "facilidade_rotulo": -6}}')::jsonb);
  v_aluno := gen_random_uuid();
  insert into auth.users (id, email, raw_user_meta_data)
  values (v_aluno, 'al-ord-' || v_aluno || '@teste.local', '{"nome":"Aluno","tipo":"aluno"}');
  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_sala, v_aluno, 'Aluno 4')
  returning id into v_jog;
  perform private.garantir_ordem_perguntas(v_jog, 1);

  if exists (select 1 from public.sala_ordem_sombra where jogador_id = v_jog) then
    raise exception 'caso 4: o modelo quebrado nao devia gravar foto';
  end if;
  select pergunta_id into v_prim from public.sala_ordem_perguntas
   where jogador_id = v_jog and tentativa = 1 and posicao = 0;
  if v_prim is distinct from v_p1 then
    raise exception 'caso 4: com o modelo falhando, a ordem devia cair na v1 (Facil primeiro), veio %', v_prim;
  end if;
  raise notice 'ok caso 4: modelo que falha cai na v1';

  -- caso 5: embaralhamento. Quiz de 8 perguntas de mesmo rotulo e modelo
  -- que da a mesma chance a todas: so o sorteio decide. 15 alunos nao
  -- podem receber todos a mesma ordem.
  update public.modelo_ordem set modo = 'desligado' where modo in ('sombra', 'ativo');
  insert into public.modelo_ordem (versao, modo, ordena, coeficientes)
  values ('teste-ordena-emb-' || gen_random_uuid(), 'sombra', true,
          ('{"intercepto": 0, "w": {' || v_w || ', "facilidade_rotulo": 0}}')::jsonb);

  insert into public.quizzes (creator_id, title, category, difficulty)
  values (v_prof, 'Quiz embaralha', 'Teste', 'Medio') returning id into v_quiz5;
  for i in 0..7 loop
    insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
    values (v_prof, 'EMB ' || i || ' ' || gen_random_uuid(), 'Medio', 'Topico Emb') returning id into v_q;
    insert into public.quiz_perguntas (quiz_id, pergunta_id, ordem) values (v_quiz5, v_q, i);
  end loop;
  insert into public.salas (quiz_id, host_id, codigo, turma_id, modo, total_perguntas)
  values (v_quiz5, v_prof, upper(substr(md5(random()::text), 1, 6)), v_turma, 'assincrono', 8)
  returning id into v_sala5;

  for i in 1..15 loop
    v_aluno := gen_random_uuid();
    insert into auth.users (id, email, raw_user_meta_data)
    values (v_aluno, 'al-emb-' || v_aluno || '@teste.local', '{"nome":"Aluno","tipo":"aluno"}');
    insert into public.sala_jogadores (sala_id, player_id, nome) values (v_sala5, v_aluno, 'Emb ' || i)
    returning id into v_jog;
    perform private.garantir_ordem_perguntas(v_jog, 1);
    select string_agg(pergunta_id::text, ',' order by posicao) into v_ordem
      from public.sala_ordem_perguntas where jogador_id = v_jog and tentativa = 1;
    if v_ordem is null then
      raise exception 'caso 5: aluno % ficou sem ordem', i;
    end if;
    v_ordens := v_ordens || v_ordem;
  end loop;
  if (select count(distinct o) from unnest(v_ordens) o) < 2 then
    raise exception 'caso 5: 15 alunos receberam a mesma ordem (sem embaralhamento)';
  end if;
  raise notice 'ok caso 5: embaralhamento (% ordens diferentes em 15 alunos)',
    (select count(distinct o) from unnest(v_ordens) o);

  raise notice 'modelo_ordena: OK';
end $$;

rollback;
