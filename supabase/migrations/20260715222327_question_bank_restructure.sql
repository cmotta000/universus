-- Recuperada de supabase_migrations.schema_migrations do projeto remoto,
-- que guarda o SQL de cada migration ja aplicada.

-- Substitui a tabela "questions" (presa 1:1 a um quiz) por um banco de questões
-- reutilizável entre quizzes, com alternativas normalizadas (permite imagens,
-- explicação e busca/categorização - RF071, RF072, RF073, RF091, RF092)
DROP TABLE IF EXISTS public.questions CASCADE;

-- RF091, RF092, RF017, RF071, RF073: banco de perguntas
CREATE TABLE public.perguntas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  enunciado text NOT NULL,
  imagem_url text,
  explicacao text,
  categoria text,
  dificuldade text NOT NULL DEFAULT 'Facil' CHECK (dificuldade IN ('Facil','Medio','Dificil')),
  nivel integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- RF093: impede pergunta idêntica duplicada do mesmo professor
  UNIQUE (professor_id, enunciado)
);
ALTER TABLE public.perguntas ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_perguntas_categoria ON public.perguntas(categoria);
CREATE INDEX idx_perguntas_professor ON public.perguntas(professor_id);

-- RF068, RF069, RF072: alternativas de cada pergunta
CREATE TABLE public.alternativas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pergunta_id uuid NOT NULL REFERENCES public.perguntas(id) ON DELETE CASCADE,
  texto text NOT NULL,
  imagem_url text,
  correta boolean NOT NULL DEFAULT false,
  ordem integer NOT NULL DEFAULT 0
);
ALTER TABLE public.alternativas ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_alternativas_pergunta ON public.alternativas(pergunta_id);
-- RF069/decisão: no máximo 1 alternativa correta por pergunta (resposta única)
CREATE UNIQUE INDEX idx_uma_correta_por_pergunta ON public.alternativas(pergunta_id) WHERE correta = true;

-- RF012-018, RF091: liga perguntas do banco a um quiz específico, com ordem e override de tempo
CREATE TABLE public.quiz_perguntas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id uuid NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  pergunta_id uuid NOT NULL REFERENCES public.perguntas(id) ON DELETE CASCADE,
  ordem integer NOT NULL DEFAULT 0,
  tempo_limite integer, -- RF043: override do tempo padrão do quiz para essa pergunta
  UNIQUE (quiz_id, pergunta_id)
);
ALTER TABLE public.quiz_perguntas ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_quiz_perguntas_quiz ON public.quiz_perguntas(quiz_id);

-- RF035: tabelas de premiação configuráveis por professor
CREATE TABLE public.tabelas_premiacao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  nome text NOT NULL,
  niveis jsonb NOT NULL DEFAULT '[]'::jsonb, -- ex: [{"nivel":1,"valor":100}, ...]
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.tabelas_premiacao ENABLE ROW LEVEL SECURITY;

-- Extensões em quizzes
ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS game_mode text NOT NULL DEFAULT 'quiz_padrao'
  CHECK (game_mode IN ('quiz_padrao','show_do_milhao')); -- RF022, RF023
ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS visibilidade text NOT NULL DEFAULT 'privado'
  CHECK (visibilidade IN ('publico','privado')); -- RF059, RF060
ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS qtd_perguntas integer; -- RF029
ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS qr_code_url text; -- RF024
ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS tabela_premiacao_id uuid REFERENCES public.tabelas_premiacao(id); -- RF035
ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS config_ajudas jsonb NOT NULL DEFAULT
  '{"pular_pergunta":1,"cartas":1,"eliminar_alternativas":1}'::jsonb; -- RF039: máx. usos por tipo de ajuda

-- RF061: acesso restrito a quizzes privados (lista de autorizados)
CREATE TABLE public.quiz_autorizacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id uuid NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  aluno_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  UNIQUE (quiz_id, aluno_id)
);
ALTER TABLE public.quiz_autorizacoes ENABLE ROW LEVEL SECURITY;
