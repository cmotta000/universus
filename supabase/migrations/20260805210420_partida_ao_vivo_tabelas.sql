create table if not exists public.salas (
  id                   uuid primary key default gen_random_uuid(),
  quiz_id              uuid not null references public.quizzes(id) on delete cascade,
  host_id              uuid not null references public.profiles(id) on delete cascade,
  codigo               text not null unique,
  estado               text not null default 'lobby'
                       check (estado in ('lobby', 'pergunta', 'revelacao', 'encerrada')),
  pergunta_index       int not null default 0,
  total_perguntas      int not null default 0,
  tempo_por_pergunta   int not null default 30,
  pergunta_iniciada_em timestamptz,
  created_at           timestamptz not null default now()
);

create index if not exists salas_codigo_idx on public.salas (codigo);

create table if not exists public.sala_jogadores (
  id            uuid primary key default gen_random_uuid(),
  sala_id       uuid not null references public.salas(id) on delete cascade,
  player_id     uuid not null references public.profiles(id) on delete cascade,
  nome          text not null,
  pontos        int not null default 0,
  acertos       int not null default 0,
  streak        int not null default 0,
  melhor_streak int not null default 0,
  entrou_em     timestamptz not null default now(),
  unique (sala_id, player_id)
);

create index if not exists sala_jogadores_sala_idx on public.sala_jogadores (sala_id);

create table if not exists public.sala_respostas (
  id             uuid primary key default gen_random_uuid(),
  sala_id        uuid not null references public.salas(id) on delete cascade,
  jogador_id     uuid not null references public.sala_jogadores(id) on delete cascade,
  pergunta_id    uuid not null references public.perguntas(id) on delete cascade,
  pergunta_index int not null,
  alternativa_id uuid references public.alternativas(id) on delete set null,
  correta        boolean not null default false,
  tempo_ms       int not null default 0,
  pontos         int not null default 0,
  respondida_em  timestamptz not null default now(),
  unique (jogador_id, pergunta_index)
);

create index if not exists sala_respostas_sala_idx on public.sala_respostas (sala_id, pergunta_index);

alter table public.salas          enable row level security;
alter table public.sala_jogadores enable row level security;
alter table public.sala_respostas enable row level security;

drop policy if exists salas_select on public.salas;
create policy salas_select on public.salas
  for select to authenticated using (true);

drop policy if exists salas_delete_host on public.salas;
create policy salas_delete_host on public.salas
  for delete to authenticated using (host_id = auth.uid());

drop policy if exists sala_jogadores_select on public.sala_jogadores;
create policy sala_jogadores_select on public.sala_jogadores
  for select to authenticated using (true);

drop policy if exists sala_respostas_select on public.sala_respostas;
create policy sala_respostas_select on public.sala_respostas
  for select to authenticated using (true);

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'salas'
  ) then
    alter publication supabase_realtime add table public.salas;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sala_jogadores'
  ) then
    alter publication supabase_realtime add table public.sala_jogadores;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sala_respostas'
  ) then
    alter publication supabase_realtime add table public.sala_respostas;
  end if;
end
$$;
