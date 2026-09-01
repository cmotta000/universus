-- Recuperada de supabase_migrations.schema_migrations do projeto remoto,
-- que guarda o SQL de cada migration ja aplicada.

-- Funcoes auxiliares (SECURITY DEFINER) usadas nas policies.
-- Elas so respondem "o usuario logado e dono disso?", evitando recursao entre policies.

create or replace function public.is_quiz_owner(p_quiz uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.quizzes q where q.id = p_quiz and q.creator_id = auth.uid());
$$;

create or replace function public.is_pergunta_owner(p_pergunta uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.perguntas p where p.id = p_pergunta and p.professor_id = auth.uid());
$$;

create or replace function public.is_turma_owner(p_turma uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.turmas t where t.id = p_turma and t.professor_id = auth.uid());
$$;

create or replace function public.pertence_turma(p_turma uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.turma_alunos ta where ta.turma_id = p_turma and ta.aluno_id = auth.uid());
$$;

create or replace function public.is_competicao_owner(p_competicao uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.competicoes c where c.id = p_competicao and c.professor_id = auth.uid());
$$;

create or replace function public.is_equipe_owner(p_equipe uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.equipes e
    join public.competicoes c on c.id = e.competicao_id
    where e.id = p_equipe and c.professor_id = auth.uid()
  );
$$;

create or replace function public.is_attempt_owner(p_attempt uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.quiz_attempts a where a.id = p_attempt and a.student_id = auth.uid());
$$;

create or replace function public.attempt_visivel(p_attempt uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.quiz_attempts a
    join public.quizzes q on q.id = a.quiz_id
    where a.id = p_attempt and (a.student_id = auth.uid() or q.creator_id = auth.uid())
  );
$$;

create or replace function public.pergunta_em_quiz(p_pergunta uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.quiz_perguntas qp where qp.pergunta_id = p_pergunta);
$$;
