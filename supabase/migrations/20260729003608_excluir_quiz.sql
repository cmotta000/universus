-- Recuperada de supabase_migrations.schema_migrations do projeto remoto,
-- que guarda o SQL de cada migration ja aplicada.

-- Apagar o quiz sozinho deixaria as perguntas orfas (perguntas nao tem FK para quizzes).
-- Esta funcao remove o quiz e as perguntas que so pertenciam a ele.
create or replace function public.excluir_quiz(p_quiz uuid)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_perguntas uuid[];
begin
  if not exists (select 1 from quizzes q where q.id = p_quiz and q.creator_id = auth.uid()) then
    raise exception 'Quiz nao encontrado ou voce nao e o dono dele.';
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
