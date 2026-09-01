-- Recuperada de supabase_migrations.schema_migrations do projeto remoto,
-- que guarda o SQL de cada migration ja aplicada.

-- RF076-078, RF030: progresso e retomada de partida
ALTER TABLE public.quiz_attempts ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'em_andamento'
  CHECK (status IN ('em_andamento','concluido')); -- RF078
ALTER TABLE public.quiz_attempts ADD COLUMN IF NOT EXISTS pergunta_atual_index integer NOT NULL DEFAULT 0; -- RF077
ALTER TABLE public.quiz_attempts ADD COLUMN IF NOT EXISTS erros_consecutivos integer NOT NULL DEFAULT 0; -- RF030
ALTER TABLE public.quiz_attempts ADD COLUMN IF NOT EXISTS started_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.quiz_attempts ALTER COLUMN completed_at DROP NOT NULL;
-- "answers" (jsonb) é substituído pela tabela normalizada respostas_aluno abaixo
ALTER TABLE public.quiz_attempts DROP COLUMN IF EXISTS answers;

-- RF076 (impede reenvio), RF079-082 (relatórios por pergunta/categoria)
CREATE TABLE public.respostas_aluno (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id uuid NOT NULL REFERENCES public.quiz_attempts(id) ON DELETE CASCADE,
  pergunta_id uuid NOT NULL REFERENCES public.perguntas(id) ON DELETE CASCADE,
  alternativa_id uuid REFERENCES public.alternativas(id),
  correta boolean NOT NULL,
  tempo_resposta_segundos integer,
  respondida_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (attempt_id, pergunta_id) -- RF076: 1 resposta por pergunta por tentativa
);
ALTER TABLE public.respostas_aluno ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_respostas_pergunta ON public.respostas_aluno(pergunta_id);

-- RF036-040: uso de ajudas por partida
CREATE TABLE public.ajudas_utilizadas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id uuid NOT NULL REFERENCES public.quiz_attempts(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('pular_pergunta','cartas','eliminar_alternativas')),
  utilizada_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ajudas_utilizadas ENABLE ROW LEVEL SECURITY;

-- RF087: catálogo de itens cosméticos desbloqueáveis
CREATE TABLE public.itens_cosmeticos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  tipo text NOT NULL, -- rosto, cabelo, olhos, nariz, boca, vestimenta
  imagem_url text,
  nivel_necessario integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.itens_cosmeticos ENABLE ROW LEVEL SECURITY;

-- RF087: itens desbloqueados por usuário
CREATE TABLE public.inventario_usuario (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.itens_cosmeticos(id) ON DELETE CASCADE,
  desbloqueado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, item_id)
);
ALTER TABLE public.inventario_usuario ENABLE ROW LEVEL SECURITY;

-- RF088, RF089: conquistas/medalhas
CREATE TABLE public.conquistas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  descricao text,
  icone_url text,
  criterio jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.conquistas ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.usuario_conquistas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  conquista_id uuid NOT NULL REFERENCES public.conquistas(id) ON DELETE CASCADE,
  obtida_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, conquista_id)
);
ALTER TABLE public.usuario_conquistas ENABLE ROW LEVEL SECURITY;

-- RF048, RF094-097: competições
CREATE TABLE public.competicoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id uuid NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  professor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  nome text NOT NULL,
  modo_participacao text NOT NULL DEFAULT 'individual' CHECK (modo_participacao IN ('individual','equipe')), -- RF049
  max_participantes integer, -- RF097
  data_inicio timestamptz NOT NULL, -- RF094
  data_fim timestamptz NOT NULL, -- RF095
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.competicoes ENABLE ROW LEVEL SECURITY;

-- RF048, RF050: turmas participantes da competição
CREATE TABLE public.competicao_turmas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competicao_id uuid NOT NULL REFERENCES public.competicoes(id) ON DELETE CASCADE,
  turma_id uuid NOT NULL REFERENCES public.turmas(id) ON DELETE CASCADE,
  UNIQUE (competicao_id, turma_id)
);
ALTER TABLE public.competicao_turmas ENABLE ROW LEVEL SECURITY;

-- RF049: equipes dentro de uma competição
CREATE TABLE public.equipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competicao_id uuid NOT NULL REFERENCES public.competicoes(id) ON DELETE CASCADE,
  nome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.equipes ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.equipe_membros (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  equipe_id uuid NOT NULL REFERENCES public.equipes(id) ON DELETE CASCADE,
  aluno_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  UNIQUE (equipe_id, aluno_id)
);
ALTER TABLE public.equipe_membros ENABLE ROW LEVEL SECURITY;

-- RF099: participação de alunos em competições por turma
CREATE TABLE public.competicao_participantes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competicao_id uuid NOT NULL REFERENCES public.competicoes(id) ON DELETE CASCADE,
  aluno_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  turma_id uuid REFERENCES public.turmas(id),
  equipe_id uuid REFERENCES public.equipes(id),
  inscrito_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (competicao_id, aluno_id)
);
ALTER TABLE public.competicao_participantes ENABLE ROW LEVEL SECURITY;

-- RF033, RF034: ranking geral (view, dados derivados)
CREATE OR REPLACE VIEW public.vw_ranking_geral AS
SELECT p.id AS profile_id, p.name, MAX(qa.score) AS melhor_pontuacao,
       COUNT(qa.id) AS partidas_jogadas
FROM public.profiles p
JOIN public.quiz_attempts qa ON qa.student_id = p.id AND qa.status = 'concluido'
GROUP BY p.id, p.name;

-- RF050: ranking por turma
CREATE OR REPLACE VIEW public.vw_ranking_turma AS
SELECT ta.turma_id, p.id AS profile_id, p.name, MAX(qa.score) AS melhor_pontuacao
FROM public.turma_alunos ta
JOIN public.profiles p ON p.id = ta.aluno_id
JOIN public.quiz_attempts qa ON qa.student_id = p.id AND qa.status = 'concluido'
GROUP BY ta.turma_id, p.id, p.name;

-- RF051, RF079: desempenho médio por quiz
CREATE OR REPLACE VIEW public.vw_desempenho_quiz AS
SELECT quiz_id, AVG(score) AS pontuacao_media,
       AVG(correct_answers::numeric / NULLIF(total_questions,0)) AS taxa_acerto_media
FROM public.quiz_attempts
WHERE status = 'concluido'
GROUP BY quiz_id;

-- RF052, RF080: taxa de erro por pergunta
CREATE OR REPLACE VIEW public.vw_taxa_erro_pergunta AS
SELECT pergunta_id,
       COUNT(*) FILTER (WHERE NOT correta)::numeric / COUNT(*) AS taxa_erro,
       COUNT(*) AS total_respostas
FROM public.respostas_aluno
GROUP BY pergunta_id;

-- RF100: estatísticas gerais de participação
CREATE OR REPLACE VIEW public.vw_estatisticas_gerais AS
SELECT
  (SELECT COUNT(*) FROM public.quiz_attempts) AS total_tentativas_quiz,
  (SELECT COUNT(*) FROM public.competicao_participantes) AS total_participacoes_competicao,
  (SELECT COUNT(DISTINCT student_id) FROM public.quiz_attempts) AS alunos_ativos;
