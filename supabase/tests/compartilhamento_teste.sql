-- Teste do compartilhamento de quiz e de sala (ADR 0006, issue #51).
--
-- Roda tudo numa transacao e desfaz no fim: nao deixa usuario, quiz nem
-- sala no banco. Cada acao "como usuario" troca para o papel
-- authenticated com o JWT simulado, entao as policies de RLS valem como
-- no app.
--
--   docker exec -i <container-db> psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/compartilhamento_teste.sql
--   (ou: psql "$DATABASE_URL_LOCAL" -f supabase/tests/compartilhamento_teste.sql)
--
-- Sucesso = termina com "compartilhamento: OK" e ROLLBACK.

begin;

-- Troca o usuario da sessao (vale ate o fim da transacao ou do bloco).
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
  p1 uuid := pg_temp.usuario('dono.teste.0006@example.com', 'professor');
  p2 uuid := pg_temp.usuario('colega.teste.0006@example.com', 'professor');
  p3 uuid := pg_temp.usuario('outro.teste.0006@example.com', 'professor');
  al uuid := pg_temp.usuario('aluno.teste.0006@example.com', 'aluno');
  v_quiz uuid; v_copia uuid; v_turma uuid; v_sala uuid; v_sala2 uuid;
  v_ret jsonb; v_n int; v_msg text;
begin
  -- P1 cria o quiz (2 perguntas).
  perform pg_temp.como(p1);
  select id into v_quiz from public.criar_quiz_completo(
    'Quiz 0006', 'Matemática', 'Facil', 30,
    '[{"pergunta":"1+1?","alternativas":["1","2"],"correta":1},
      {"pergunta":"2+2?","alternativas":["4","5","6"],"correta":0}]'::jsonb);
  reset role;

  -- E-mail de aluno e e-mail inexistente sao recusados.
  begin
    perform pg_temp.como(p1);
    perform public.compartilhar_quiz(v_quiz, 'aluno.teste.0006@example.com');
    raise exception 'FALHOU: compartilhou com aluno';
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like '%e de um aluno%' then raise exception 'FALHOU (aluno): %', v_msg; end if;
  end;
  begin
    perform pg_temp.como(p1);
    perform public.compartilhar_quiz(v_quiz, 'ninguem.0006@example.com');
    raise exception 'FALHOU: compartilhou com e-mail inexistente';
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like 'Nenhum usuario%' then raise exception 'FALHOU (inexistente): %', v_msg; end if;
  end;

  -- Compartilhar duas vezes nao duplica (e-mail com caixa/espacos diferentes).
  perform pg_temp.como(p1);
  v_ret := public.compartilhar_quiz(v_quiz, 'colega.teste.0006@example.com');
  assert (v_ret->>'ja_tinha')::boolean = false, 'primeiro compartilhamento deveria ser novo';
  v_ret := public.compartilhar_quiz(v_quiz, '  COLEGA.teste.0006@example.com ');
  assert (v_ret->>'ja_tinha')::boolean = true, 'segundo compartilhamento deveria ser repetido';
  select count(*) into v_n from public.compartilhamentos_do_quiz(v_quiz);
  assert v_n = 1, 'compartilhamentos_do_quiz deveria ter 1 linha';
  reset role;

  -- Quem recebeu nao recompartilha.
  begin
    perform pg_temp.como(p2);
    perform public.compartilhar_quiz(v_quiz, 'outro.teste.0006@example.com');
    raise exception 'FALHOU: destinatario recompartilhou';
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like 'So o dono%' then raise exception 'FALHOU (recompartilhar): %', v_msg; end if;
  end;

  -- P2 ve o quiz e o gabarito; P3 (sem compartilhamento) nao ve o gabarito.
  perform pg_temp.como(p2);
  select count(*) into v_n from public.quizzes_compartilhados_comigo() where id = v_quiz;
  assert v_n = 1, 'P2 deveria ver o quiz em Compartilhados comigo';
  select count(*) into v_n from public.alternativas a
    join public.quiz_perguntas qp on qp.pergunta_id = a.pergunta_id
   where qp.quiz_id = v_quiz and a.correta;
  assert v_n = 2, 'P2 deveria ver as 2 alternativas corretas';
  reset role;

  perform pg_temp.como(p3);
  select count(*) into v_n from public.alternativas a
    join public.quiz_perguntas qp on qp.pergunta_id = a.pergunta_id
   where qp.quiz_id = v_quiz;
  assert v_n = 0, 'P3 nao deveria ver alternativas';
  reset role;

  -- Permissao 'usar': P2 nao altera nem exclui (validado no banco).
  perform pg_temp.como(p2);
  update public.quizzes set title = 'invadido' where id = v_quiz;
  update public.alternativas a set texto = 'x'
    from public.quiz_perguntas qp
   where qp.pergunta_id = a.pergunta_id and qp.quiz_id = v_quiz;
  reset role;
  select count(*) into v_n from public.quizzes where id = v_quiz and title = 'Quiz 0006';
  assert v_n = 1, 'P2 conseguiu alterar o titulo';
  select count(*) into v_n from public.alternativas a
    join public.quiz_perguntas qp on qp.pergunta_id = a.pergunta_id
   where qp.quiz_id = v_quiz and a.texto = 'x';
  assert v_n = 0, 'P2 conseguiu alterar alternativas';
  begin
    perform pg_temp.como(p2);
    perform public.excluir_quiz(v_quiz);
    raise exception 'FALHOU: P2 excluiu o quiz';
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like '%nao e o dono%' then raise exception 'FALHOU (excluir P2): %', v_msg; end if;
  end;

  -- P2 abre sala com o quiz numa turma dele; P3 nao consegue.
  perform pg_temp.como(p2);
  select id into v_turma from public.criar_turma('Turma P2');
  select id into v_sala from public.criar_sala_aberta(v_quiz, null, now() + interval '1 day', v_turma);
  assert v_sala is not null, 'P2 deveria abrir sala';
  reset role;
  begin
    perform pg_temp.como(p3);
    perform public.criar_sala_aberta(v_quiz, null, null, (select id from public.criar_turma('Turma P3')));
    raise exception 'FALHOU: P3 abriu sala sem compartilhamento';
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like 'Esse quiz e privado%' then raise exception 'FALHOU (P3 sala): %', v_msg; end if;
  end;

  -- Aluno nao passa a ver gabarito por causa das policies novas.
  perform pg_temp.como(al);
  select count(*) into v_n from public.alternativas a
    join public.quiz_perguntas qp on qp.pergunta_id = a.pergunta_id
   where qp.quiz_id = v_quiz;
  assert v_n = 0, 'aluno nao deveria ver alternativas';
  select count(*) into v_n from public.quiz_compartilhamentos;
  assert v_n = 0, 'aluno nao deveria ver compartilhamentos';
  reset role;

  -- Dono nao exclui quiz com sala de outro professor.
  begin
    perform pg_temp.como(p1);
    perform public.excluir_quiz(v_quiz);
    raise exception 'FALHOU: P1 excluiu quiz com sala de colega';
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like 'Outros professores%' then raise exception 'FALHOU (excluir P1): %', v_msg; end if;
  end;

  -- Duplicar para mim: copia independente, com gabarito igual.
  perform pg_temp.como(p2);
  select id into v_copia from public.duplicar_quiz(v_quiz);
  reset role;
  select count(*) into v_n from public.quizzes where id = v_copia and creator_id = p2 and visibilidade = 'privado';
  assert v_n = 1, 'copia deveria ser privada e do P2';
  select count(*) into v_n from public.quiz_perguntas qp join public.perguntas p on p.id = qp.pergunta_id
   where qp.quiz_id = v_copia and p.professor_id = p2;
  assert v_n = 2, 'copia deveria ter 2 perguntas do P2';
  select count(*) into v_n from public.quiz_perguntas qp join public.alternativas a on a.pergunta_id = qp.pergunta_id
   where qp.quiz_id = v_copia and a.correta;
  assert v_n = 2, 'copia deveria manter o gabarito';
  perform pg_temp.como(p2);
  update public.quizzes set title = 'Minha copia' where id = v_copia;
  reset role;
  select count(*) into v_n from public.quizzes where id = v_copia and title = 'Minha copia';
  assert v_n = 1, 'P2 deveria editar a propria copia';

  -- Compartilhar sala (leitura) com P3.
  perform pg_temp.como(p2);
  perform public.compartilhar_sala(v_sala, 'outro.teste.0006@example.com');
  reset role;
  perform pg_temp.como(p3);
  v_ret := public.detalhe_sala_professor(v_sala);
  assert (v_ret->'sala'->>'eh_dono')::boolean = false, 'P3 nao e dono da sala';
  perform public.tentativas_da_sala(v_sala);
  select count(*) into v_n from public.salas_compartilhadas_comigo() where sala_id = v_sala;
  assert v_n = 1, 'P3 deveria ver a sala em compartilhadas comigo';
  reset role;
  begin
    perform pg_temp.como(p3);
    perform public.definir_ordem_adaptativa(v_sala, true);
    raise exception 'FALHOU: P3 configurou a sala';
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg like 'FALHOU%' then raise; end if;
  end;
  begin
    perform pg_temp.como(p3);
    perform public.encerrar_sala_aberta(v_sala);
    raise exception 'FALHOU: P3 encerrou a sala';
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg like 'FALHOU%' then raise; end if;
  end;

  -- Dono da sala ve a propria sala com eh_dono = true.
  perform pg_temp.como(p2);
  v_ret := public.detalhe_sala_professor(v_sala);
  assert (v_ret->'sala'->>'eh_dono')::boolean = true, 'P2 e dono da sala';
  perform public.revogar_compartilhamento_sala(v_sala, p3);
  reset role;
  begin
    perform pg_temp.como(p3);
    perform public.detalhe_sala_professor(v_sala);
    raise exception 'FALHOU: P3 ainda ve a sala depois de revogar';
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg like 'FALHOU%' then raise; end if;
  end;

  -- Revogar o quiz: some da lista, a sala aberta continua, sala nova nao.
  perform pg_temp.como(p1);
  perform public.revogar_compartilhamento_quiz(v_quiz, p2);
  reset role;
  perform pg_temp.como(p2);
  select count(*) into v_n from public.quizzes_compartilhados_comigo();
  assert v_n = 0, 'quiz deveria sumir de Compartilhados comigo';
  v_ret := public.detalhe_sala_professor(v_sala);
  assert v_ret->'sala'->>'id' = v_sala::text, 'sala antiga deveria continuar visivel para P2';
  reset role;
  begin
    perform pg_temp.como(p2);
    select id into v_sala2 from public.criar_sala_aberta(v_quiz, null, null, v_turma);
    raise exception 'FALHOU: P2 abriu sala depois de revogado';
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like 'Esse quiz e privado%' then raise exception 'FALHOU (sala apos revogar): %', v_msg; end if;
  end;

  raise notice 'compartilhamento: OK';
end $$;

rollback;
