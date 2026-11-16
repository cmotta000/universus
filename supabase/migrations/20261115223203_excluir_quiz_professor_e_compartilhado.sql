-- excluir_quiz com as DUAS guardas.
--
-- Duas migrations reescreveram excluir_quiz, cada uma com uma guarda so:
--   - 20261027140000_somente_professor_cria_quiz (issue #49): so professor exclui;
--   - 20261115222721_compartilhar_quiz_e_sala (ADR 0006): o dono nao exclui
--     quiz com sala aberta por outro professor (a cascata apagaria os
--     resultados das turmas dele).
-- Quem rodasse por ultimo apagava a guarda da outra. Esta versao junta as
-- duas e precisa vir depois de ambas.

create or replace function public.excluir_quiz(p_quiz uuid)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_perguntas uuid[];
begin
  if not private.eh_professor() then
    raise exception 'Apenas professores podem excluir quizzes.';
  end if;

  if not exists (select 1 from quizzes q where q.id = p_quiz and q.creator_id = auth.uid()) then
    raise exception 'Quiz nao encontrado ou voce nao e o dono dele.';
  end if;

  if exists (select 1 from salas s where s.quiz_id = p_quiz and s.host_id <> auth.uid()) then
    raise exception 'Outros professores ja abriram salas com esse quiz. Excluir apagaria os resultados das turmas deles; tire o compartilhamento para ninguem abrir salas novas.';
  end if;

  select array_agg(qp.pergunta_id) into v_perguntas
  from quiz_perguntas qp
  where qp.quiz_id = p_quiz;

  delete from quizzes where id = p_quiz;

  -- so remove as perguntas que nao ficaram vinculadas a nenhum outro quiz
  if v_perguntas is not null then
    delete from perguntas p
    where p.id = any(v_perguntas)
      and p.professor_id = auth.uid()
      and not exists (select 1 from quiz_perguntas qp where qp.pergunta_id = p.id);
  end if;
end;
$$;

revoke all on function public.excluir_quiz(uuid) from public, anon;
grant execute on function public.excluir_quiz(uuid) to authenticated;
