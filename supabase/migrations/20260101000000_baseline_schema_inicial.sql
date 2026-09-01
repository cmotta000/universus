-- =====================================================================
-- Baseline do schema inicial - Universus
--
-- As quatro primeiras tabelas do projeto (profiles, quizzes,
-- quiz_attempts, quiz_sessions) nasceram no editor SQL do painel do
-- Supabase, antes de o time comecar a usar migrations. Elas nunca
-- foram versionadas: existiam so dentro do projeto remoto.
--
-- Isso e o que impedia qualquer pessoa de subir o banco do zero - a
-- primeira migration versionada (001_cleanup_legacy_and_core_extensions)
-- ja faz ALTER TABLE em profiles, e a segunda referencia quizzes.
--
-- Este arquivo reconstitui esse estado inicial a partir do catalogo do
-- banco remoto: colunas, constraints, RLS e policies como estavam antes
-- de 001, com a data 2026-01-01 para ordenar na frente de tudo.
--
-- Duas coisas propositais aqui:
--   * quiz_attempts.answers (jsonb) entra mesmo tendo sido removida
--     depois, porque 003 faz DROP COLUMN nela;
--   * public.questions NAO entra: 002 a substitui pelo banco de
--     perguntas e ja usa DROP TABLE IF EXISTS, entao o passo vira um
--     no-op num banco novo.
-- =====================================================================


-- ---------------------------------------------------------------------
-- Perfis. Espelha auth.users - o id e o mesmo, e o cadastro popula a
-- linha pelo trigger no fim deste arquivo.
-- ---------------------------------------------------------------------

create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  name          text not null,
  email         text not null,
  role          text not null check (role in ('professor', 'aluno')),
  avatar_config jsonb default '{}'::jsonb,
  created_at    timestamptz default now()
);

alter table public.profiles enable row level security;


-- ---------------------------------------------------------------------
-- Quizzes. access_code e o codigo que o aluno digita para entrar.
-- ---------------------------------------------------------------------

create table if not exists public.quizzes (
  id                uuid primary key default gen_random_uuid(),
  creator_id        uuid not null references public.profiles(id) on delete cascade,
  title             text not null,
  description       text default ''::text,
  category          text not null,
  difficulty        text not null check (difficulty in ('Facil', 'Medio', 'Dificil')),
  time_per_question integer default 30,
  access_code       text unique,
  is_active         boolean default false,
  created_at        timestamptz default now()
);

alter table public.quizzes enable row level security;


-- ---------------------------------------------------------------------
-- Tentativas. answers guardava as respostas em jsonb; a migration 003
-- troca isso pela tabela normalizada respostas_aluno e remove a coluna.
-- ---------------------------------------------------------------------

create table if not exists public.quiz_attempts (
  id              uuid primary key default gen_random_uuid(),
  quiz_id         uuid not null references public.quizzes(id) on delete cascade,
  student_id      uuid not null references public.profiles(id) on delete cascade,
  score           integer default 0,
  total_questions integer default 0,
  correct_answers integer default 0,
  answers         jsonb,
  completed_at    timestamptz not null default now()
);

alter table public.quiz_attempts enable row level security;


-- ---------------------------------------------------------------------
-- Sessoes. Primeira tentativa de multiplayer, anterior a partida ao
-- vivo (salas). Continua no banco, sem uso pelo front.
-- ---------------------------------------------------------------------

create table if not exists public.quiz_sessions (
  id           uuid primary key default gen_random_uuid(),
  quiz_id      uuid not null references public.quizzes(id) on delete cascade,
  student_id   uuid references public.profiles(id) on delete set null,
  student_name text not null,
  joined_at    timestamptz default now(),
  status       text default 'waiting' check (status in ('waiting', 'playing', 'finished'))
);

alter table public.quiz_sessions enable row level security;


-- ---------------------------------------------------------------------
-- Policies originais.
--
-- Sem clausula "to": nascem valendo para o papel public, e as
-- migrations de 2026-07-29 em diante e que passam a escrever
-- "to authenticated". Ficam como estao para o replay bater com o
-- banco remoto.
-- ---------------------------------------------------------------------

create policy "Usuarios podem ver proprio perfil"
  on public.profiles for select
  using (auth.uid() = id);

create policy "Usuarios podem inserir proprio perfil"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "Usuarios podem atualizar proprio perfil"
  on public.profiles for update
  using (auth.uid() = id);

create policy "Todos podem ver quizzes"
  on public.quizzes for select
  using (true);

create policy "Professores podem criar quizzes"
  on public.quizzes for insert
  with check (auth.uid() = creator_id);

create policy "Professores podem atualizar proprios quizzes"
  on public.quizzes for update
  using (auth.uid() = creator_id);

create policy "Professores podem deletar proprios quizzes"
  on public.quizzes for delete
  using (auth.uid() = creator_id);

-- O dono do quiz tambem le as tentativas dele: e o que sustenta o
-- painel do professor.
create policy "Usuarios podem ver proprias tentativas"
  on public.quiz_attempts for select
  using (
    auth.uid() = student_id
    or exists (
      select 1 from public.quizzes
      where quizzes.id = quiz_attempts.quiz_id
        and quizzes.creator_id = auth.uid()
    )
  );

create policy "Alunos podem registrar tentativas"
  on public.quiz_attempts for insert
  with check (auth.uid() = student_id);

create policy "Todos podem ver sessoes"
  on public.quiz_sessions for select
  using (true);

create policy "Usuarios podem entrar em sessoes"
  on public.quiz_sessions for insert
  with check (true);

create policy "Usuarios podem sair de sessoes"
  on public.quiz_sessions for delete
  using (auth.uid() = student_id);


-- ---------------------------------------------------------------------
-- Cadastro: cada usuario novo em auth.users ganha uma linha em profiles.
--
-- O corpo original desta funcao nao foi preservado em lugar nenhum -
-- a primeira migration versionada (20260618191547) ja e um
-- CREATE OR REPLACE dela. O corpo abaixo e o dessa migration, para que
-- um banco parado neste ponto ainda tenha um cadastro funcional; as
-- duas migrations seguintes o substituem de novo.
-- ---------------------------------------------------------------------

create or replace function public.novo_usuario()
returns trigger
language plpgsql
security definer
as $$
begin
  insert into public.profiles (id, name, email, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'name', new.raw_user_meta_data->>'full_name', 'Usuario'),
    new.email,
    coalesce(new.raw_user_meta_data->>'role', 'professor')
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.novo_usuario();
