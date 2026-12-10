-- Teste das funcoes do assistente do professor (20261214120000).
--
-- Roda numa transacao e desfaz no fim.
--   docker exec -i <container-db> psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/assistente_professor_teste.sql
--
-- Sucesso = termina com "assistente: OK" e ROLLBACK.

begin;

create function pg_temp.como(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function pg_temp.usuario(p_email text, p_role text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          p_email, json_build_object('name', split_part(p_email, '@', 1), 'role', p_role), now(), now());
  return v;
end $$;

do $$
declare
  prof  uuid := pg_temp.usuario('prof.assist@example.com', 'professor');
  outro uuid := pg_temp.usuario('outro.assist@example.com', 'professor');
  ana   uuid := pg_temp.usuario('ana.assist@example.com', 'aluno');
  bia   uuid := pg_temp.usuario('bia.assist@example.com', 'aluno');
  v_quiz uuid; v_turma uuid; v_sala uuid; v_p1 uuid; v_p2 uuid;
  v_j uuid; v_ret jsonb; v_msg text;
  a_certa1 uuid; a_errada1 uuid; a_certa2 uuid; a_errada2 uuid;
begin
  perform pg_temp.como(prof);
  select id into v_quiz from public.criar_quiz_completo(
    'Quiz assistente', 'Matemática', 'Facil', 30,
    '[{"pergunta":"1+1?","alternativas":["1","2"],"correta":1,"subcategoria":"Soma"},
      {"pergunta":"2x3?","alternativas":["5","6"],"correta":1,"subcategoria":"Multiplicacao"}]'::jsonb);
  select id into v_turma from public.criar_turma('Turma assistente');
  select id into v_sala from public.criar_sala_aberta(v_quiz, null, now() + interval '1 day', v_turma);
  reset role;

  select qp.pergunta_id into v_p1 from public.quiz_perguntas qp where qp.quiz_id = v_quiz order by qp.ordem limit 1;
  select qp.pergunta_id into v_p2 from public.quiz_perguntas qp where qp.quiz_id = v_quiz order by qp.ordem offset 1 limit 1;
  select id into a_certa1 from public.alternativas where pergunta_id = v_p1 and correta;
  select id into a_errada1 from public.alternativas where pergunta_id = v_p1 and not correta;
  select id into a_certa2 from public.alternativas where pergunta_id = v_p2 and correta;
  select id into a_errada2 from public.alternativas where pergunta_id = v_p2 and not correta;

  -- Ana acerta as duas; Bia erra a de multiplicacao.
  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_sala, ana, 'ana') returning id into v_j;
  insert into public.sala_respostas (sala_id, jogador_id, pergunta_id, pergunta_index, alternativa_id, correta)
  values (v_sala, v_j, v_p1, 0, a_certa1, true), (v_sala, v_j, v_p2, 1, a_certa2, true);
  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_sala, bia, 'bia') returning id into v_j;
  insert into public.sala_respostas (sala_id, jogador_id, pergunta_id, pergunta_index, alternativa_id, correta)
  values (v_sala, v_j, v_p1, 0, a_certa1, true), (v_sala, v_j, v_p2, 1, a_errada2, false);

  -- Dono ve os dois alunos, pior primeiro.
  perform pg_temp.como(prof);
  v_ret := public.assistente_alunos(v_turma, null, 10);
  if jsonb_array_length(v_ret) <> 2 or v_ret->0->>'nome' <> 'bia.assist' or (v_ret->0->>'aproveitamento')::int <> 50 then
    raise exception 'FALHOU alunos: %', v_ret;
  end if;

  v_ret := public.assistente_topicos(v_turma, null, null, 'subcategoria');
  if v_ret->0->>'topico' <> 'Multiplicacao' or (v_ret->0->>'aproveitamento')::int <> 50 then
    raise exception 'FALHOU topicos: %', v_ret;
  end if;

  v_ret := public.assistente_aluno('BIA');
  if not (v_ret->>'encontrado')::boolean or jsonb_array_length(v_ret->'quizzes') <> 1 then
    raise exception 'FALHOU aluno: %', v_ret;
  end if;

  v_ret := public.assistente_respostas(v_sala);
  if jsonb_array_length(v_ret) <> 4 then
    raise exception 'FALHOU respostas: %', v_ret;
  end if;

  v_ret := public.assistente_evolucao(v_turma, null, 'quiz');
  if jsonb_array_length(v_ret) <> 1 or (v_ret->0->>'aproveitamento')::int <> 75 then
    raise exception 'FALHOU evolucao: %', v_ret;
  end if;

  v_ret := public.assistente_distribuicao(v_turma, null);
  if (v_ret->2->>'alunos')::int <> 1 or (v_ret->4->>'alunos')::int <> 1 then
    raise exception 'FALHOU distribuicao: %', v_ret;
  end if;

  v_ret := public.assistente_visao_geral();
  if jsonb_array_length(v_ret->'quizzes_aplicados') <> 1 then
    raise exception 'FALHOU visao geral: %', v_ret;
  end if;
  reset role;

  -- Outro professor nao enxerga nada deste.
  perform pg_temp.como(outro);
  if jsonb_array_length(public.assistente_alunos(null, null, 10)) <> 0
     or jsonb_array_length(public.assistente_alunos(v_turma, v_sala, 10)) <> 0
     or jsonb_array_length(public.assistente_topicos(null, v_sala, null, 'subcategoria')) <> 0
     or jsonb_array_length(public.assistente_visao_geral()->'quizzes_aplicados') <> 0
     or (public.assistente_aluno('ana')->>'encontrado')::boolean
     or jsonb_array_length(public.assistente_evolucao(null, null, 'quiz')) <> 0
     or jsonb_array_length(public.assistente_engajamento(v_turma, v_sala)->'quizzes') <> 0
     or jsonb_array_length(public.assistente_engajamento(v_turma, null)->'matriculados_sem_jogar') <> 0
     or jsonb_array_length(public.assistente_comparar_turmas()) <> 0
     or jsonb_array_length(public.assistente_respostas(v_sala)) <> 0 then
    raise exception 'FALHOU: outro professor viu dados alheios';
  end if;
  reset role;

  -- Aluno nao usa o assistente.
  perform pg_temp.como(ana);
  begin
    perform public.assistente_visao_geral();
    raise exception 'FALHOU: aluno usou o assistente';
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like 'So professores%' then raise exception 'FALHOU (aluno): %', v_msg; end if;
  end;
  reset role;

  raise notice 'assistente: OK';
end $$;

rollback;
