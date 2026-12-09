-- Teste do apelido do aluno no quiz (20261212120000_apelido_no_quiz).
--
-- Roda numa transacao e desfaz no fim: nao deixa usuario, quiz nem sala.
--
--   docker exec -i <container-db> psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/apelido_teste.sql
--
-- Sucesso = termina com "apelido: OK" e ROLLBACK.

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
  prof uuid := pg_temp.usuario('prof.apelido@example.com', 'professor');
  a1   uuid := pg_temp.usuario('ana.apelido@example.com', 'aluno');
  a2   uuid := pg_temp.usuario('bia.apelido@example.com', 'aluno');
  a3   uuid := pg_temp.usuario('caio.apelido@example.com', 'aluno');
  v_quiz uuid; v_turma uuid; v_sala uuid; v_sala2 uuid; v_codigo text; v_codigo2 text;
  v_ret jsonb; v_msg text; v_nomes text[];
begin
  perform pg_temp.como(prof);
  select id into v_quiz from public.criar_quiz_completo(
    'Quiz apelido', 'Matemática', 'Facil', 30,
    '[{"pergunta":"1+1?","alternativas":["1","2"],"correta":1}]'::jsonb);
  select id into v_turma from public.criar_turma('Turma apelido');
  select id into v_sala from public.criar_sala_aberta(v_quiz, null, now() + interval '1 day', v_turma);
  select id into v_sala2 from public.criar_sala_aberta(v_quiz, null, now() + interval '1 day', v_turma);
  reset role;

  select codigo into v_codigo from public.salas where id = v_sala;
  select codigo into v_codigo2 from public.salas where id = v_sala2;
  insert into public.turma_alunos (turma_id, aluno_id) values (v_turma, a1), (v_turma, a2), (v_turma, a3);

  -- Ana entra: ainda sem apelido e sem sugestao.
  perform pg_temp.como(a1);
  v_ret := public.entrar_sala(v_codigo);
  if v_ret->>'apelido' is not null or v_ret->>'apelido_sugerido' is not null then
    raise exception 'FALHOU: apelido ja veio preenchido: %', v_ret;
  end if;

  -- Apelido invalido e recusado.
  begin
    perform public.definir_apelido(v_sala, 'x');
    raise exception 'FALHOU: aceitou apelido de 1 letra';
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like '%2 a 20%' then raise exception 'FALHOU (curto): %', v_msg; end if;
  end;

  if public.definir_apelido(v_sala, '  Fênix   Azul ') <> 'Fênix Azul' then
    raise exception 'FALHOU: nao normalizou espacos';
  end if;
  reset role;

  -- Bia nao pode repetir o apelido (sem diferenciar maiusculas).
  perform pg_temp.como(a2);
  perform public.entrar_sala(v_codigo);
  begin
    perform public.definir_apelido(v_sala, 'fênix azul');
    raise exception 'FALHOU: aceitou apelido repetido';
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like '%ja usa esse apelido%' then raise exception 'FALHOU (repetido): %', v_msg; end if;
  end;
  perform public.definir_apelido(v_sala, 'Coruja');
  reset role;

  -- Na sala seguinte, Ana recebe o ultimo apelido como sugestao.
  perform pg_temp.como(a1);
  v_ret := public.entrar_sala(v_codigo2);
  if v_ret->>'apelido' is not null or v_ret->>'apelido_sugerido' <> 'Fênix Azul' then
    raise exception 'FALHOU: sugestao errada: %', v_ret;
  end if;
  reset role;

  -- Professor recebe o apelido E o nome real (rastreabilidade); a tela
  -- decide qual mostrar.
  perform pg_temp.como(prof);
  select array_agg(coalesce(j->>'apelido', '-') || '=' || (j->>'nome') order by j->>'apelido') into v_nomes
    from jsonb_array_elements(public.detalhe_sala_professor(v_sala)->'jogadores') j;
  if v_nomes <> array['Coruja=bia.apelido', 'Fênix Azul=ana.apelido'] then
    raise exception 'FALHOU: detalhe mostrou %', v_nomes;
  end if;

  select array_agg(distinct coalesce(apelido, '-') || '=' || nome order by coalesce(apelido, '-') || '=' || nome)
    into v_nomes
    from public.probabilidade_acerto_previa(v_sala);
  if v_nomes <> array['-=caio.apelido', 'Coruja=bia.apelido', 'Fênix Azul=ana.apelido'] then
    raise exception 'FALHOU: previa mostrou %', v_nomes;
  end if;
  reset role;

  raise notice 'apelido: OK';
end $$;

rollback;
