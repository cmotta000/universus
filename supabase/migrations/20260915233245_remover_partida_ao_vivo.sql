-- Remover a partida ao vivo - Universus (ADR 0004)
-- Versao aplicada no Supabase (fonte da verdade).

drop function if exists public.criar_sala(uuid, uuid);
drop function if exists public.criar_sala(uuid);
drop function if exists public.iniciar_partida(uuid);
drop function if exists public.revelar_resposta(uuid);
drop function if exists public.proxima_pergunta(uuid);
drop function if exists public.encerrar_partida(uuid);
drop function if exists public.responder_pergunta(uuid, uuid);
drop function if exists public.pergunta_da_sala(uuid);

create or replace function public.entrar_sala(p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_sala    public.salas;
  v_jogador public.sala_jogadores;
  v_nome    text;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para entrar em um quiz.';
  end if;

  select * into v_sala
    from public.salas
   where codigo = upper(trim(p_codigo));

  if v_sala.id is null then
    raise exception 'Quiz nao encontrado. Confira o codigo.';
  end if;

  if v_sala.estado = 'encerrada'
     or (v_sala.fecha_em is not null and v_sala.fecha_em <= now()) then
    raise exception 'Esse quiz ja foi encerrado.';
  end if;

  if v_sala.abre_em is not null and now() < v_sala.abre_em then
    raise exception 'Esse quiz ainda nao abriu. Ele abre em %.',
      to_char((v_sala.abre_em at time zone 'America/Sao_Paulo'), 'DD/MM/YYYY HH24:MI');
  end if;

  if v_sala.host_id = auth.uid() then
    raise exception 'Voce publicou esse quiz. Acompanhe pelo painel de resultados.';
  end if;

  select * into v_jogador
    from public.sala_jogadores
   where sala_id = v_sala.id and player_id = auth.uid();

  if v_jogador.id is null then
    select name into v_nome from public.profiles where id = auth.uid();

    insert into public.sala_jogadores (sala_id, player_id, nome)
    values (v_sala.id, auth.uid(), coalesce(nullif(trim(v_nome), ''), 'Explorador'))
    returning * into v_jogador;
  end if;

  return jsonb_build_object(
    'sala_id',    v_sala.id,
    'jogador_id', v_jogador.id,
    'codigo',     v_sala.codigo,
    'modo',       'assincrono',
    'estado',     v_sala.estado,
    'finalizado', v_jogador.finalizado_em is not null
  );
end;
$fn$;

revoke all on function public.entrar_sala(text) from public, anon;
grant execute on function public.entrar_sala(text) to authenticated;

create or replace function private.alternativa_revelada(p_alternativa uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select
    exists (
      select 1
        from public.alternativas a
        join public.sala_respostas sr on sr.pergunta_id = a.pergunta_id
        join public.sala_jogadores sj on sj.id = sr.jogador_id
       where a.id = p_alternativa and sj.player_id = auth.uid()
    )
    or exists (
      select 1
        from public.alternativas a
        join public.quiz_perguntas qp on qp.pergunta_id = a.pergunta_id
        join public.salas s           on s.quiz_id = qp.quiz_id
        join public.sala_jogadores sj on sj.sala_id = s.id
       where a.id = p_alternativa
         and sj.player_id = auth.uid()
         and s.estado = 'encerrada'
    );
$fn$;

revoke all on function private.alternativa_revelada(uuid) from public, anon;
grant execute on function private.alternativa_revelada(uuid) to authenticated;

update public.salas
   set estado = 'encerrada'
 where estado in ('lobby', 'pergunta', 'revelacao');

alter table public.salas drop column if exists pergunta_index;
alter table public.salas drop column if exists pergunta_iniciada_em;

alter table public.salas alter column modo   set default 'assincrono';
alter table public.salas alter column estado set default 'aberta';

alter table public.salas drop constraint if exists salas_estado_check;
alter table public.salas add constraint salas_estado_check
  check (estado in ('aberta', 'encerrada'));

comment on column public.salas.modo is
  'Sempre ''assincrono'' em salas novas. ''ao_vivo'' so aparece em salas arquivadas, anteriores a remocao do modo ao vivo (ADR 0004).';

comment on column public.salas.estado is
  '''aberta'' enquanto o aluno pode jogar, ''encerrada'' depois do prazo ou do encerramento pelo professor.';

do $do$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'salas'
  ) then
    alter publication supabase_realtime drop table public.salas;
  end if;

  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sala_jogadores'
  ) then
    alter publication supabase_realtime drop table public.sala_jogadores;
  end if;

  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sala_respostas'
  ) then
    alter publication supabase_realtime drop table public.sala_respostas;
  end if;
end
$do$;
