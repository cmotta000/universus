-- Recuperada de supabase_migrations.schema_migrations do projeto remoto,
-- que guarda o SQL de cada migration ja aplicada.

-- Remove schema legado duplicado (vazio, substituído por profiles/quizzes/questions/...)
DROP TABLE IF EXISTS public.quiz_resultados CASCADE;
DROP TABLE IF EXISTS public.quiz_perguntas CASCADE;
DROP TABLE IF EXISTS public.perguntas CASCADE;
DROP TABLE IF EXISTS public.quiz CASCADE;
DROP TABLE IF EXISTS public.aluno CASCADE;
DROP TABLE IF EXISTS public.professor CASCADE;
DROP TABLE IF EXISTS public.usuarios CASCADE;

-- RF085, RF086: gamificação - XP e nível do usuário
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS xp integer NOT NULL DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS nivel integer NOT NULL DEFAULT 1;

-- RF048, RF050, RF082, RF099: turmas (classes)
CREATE TABLE IF NOT EXISTS public.turmas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  nome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.turmas ENABLE ROW LEVEL SECURITY;

-- RF048, RF050, RF082, RF099: matrícula aluno <-> turma (N:N)
CREATE TABLE IF NOT EXISTS public.turma_alunos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL REFERENCES public.turmas(id) ON DELETE CASCADE,
  aluno_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (turma_id, aluno_id)
);
ALTER TABLE public.turma_alunos ENABLE ROW LEVEL SECURITY;
