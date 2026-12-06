-- =====================================================================
-- public.user_settings (tela Configuracoes)
--
-- A tabela existia so no Supabase em nuvem, criada pelo painel, fora das
-- migrations. Na stack da VPS (ADR 0009) ela faltava: a tela
-- Configuracoes falhava e o scripts/migrar-dados-nuvem.sh abortava com
-- 'relation "public.user_settings" does not exist'.
--
-- Mesmas colunas, defaults, checks, FK e policies da nuvem. Idempotente:
-- na nuvem, onde a tabela ja existe, so reafirma policies e grants.
-- Diferenca deliberada: anon nao recebe grant (a nuvem tinha o grant
-- padrao; o RLS ja barrava anon).
-- =====================================================================

create table if not exists public.user_settings (
  user_id               uuid        not null primary key references auth.users(id) on delete cascade,
  sound_enabled         boolean     not null default true,
  animations_enabled    boolean     not null default true,
  confirm_exit          boolean     not null default true,
  theme                 text        not null default 'dark' check (theme in ('dark', 'light')),
  notifications_enabled boolean     not null default true,
  public_profile        boolean     not null default true,
  public_ranking        boolean     not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

alter table public.user_settings enable row level security;

drop policy if exists "Users can view own settings" on public.user_settings;
create policy "Users can view own settings" on public.user_settings
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own settings" on public.user_settings;
create policy "Users can insert own settings" on public.user_settings
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own settings" on public.user_settings;
create policy "Users can update own settings" on public.user_settings
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on table public.user_settings from anon;
grant select, insert, update on table public.user_settings to authenticated;
grant all on table public.user_settings to service_role;
