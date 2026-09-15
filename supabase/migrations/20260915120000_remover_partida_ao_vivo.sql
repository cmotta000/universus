-- =====================================================================
-- Remover a partida ao vivo - Universus
--
-- Decisao da P.O. (ADR 0004): o Universus passa a ter UM modo de jogo
-- so, o quiz aberto (assincrono). O modo ao vivo - aquele em que o
-- professor virava orquestrador, projetava o codigo, esperava a turma no
-- lobby e avancava a pergunta para todo mundo ao mesmo tempo - sai
-- inteiro: telas, RPCs, estados de sala e Realtime.
--
-- O que esta migration NAO faz: apagar historico. As salas ao vivo que
-- ja rodaram continuam em public.salas com suas respostas e seus
-- jogadores, porque elas alimentam ranking_geral, meu_historico e os
-- relatorios do professor. Apagar essas linhas mudaria o ranking de
-- quem jogou. Elas viram arquivo morto: da para ler, nao da para criar
-- mais nenhuma.
--
-- Ordem: primeiro as funcoes (que ainda leem as colunas), depois os
-- dados pendurados, depois as colunas e o Realtime.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. As RPCs do anfitriao e da partida sincrona
--
-- criar_sala        - abria a sala ao vivo
-- iniciar_partida   - tirava a turma do lobby
-- revelar_resposta  - mostrava o gabarito para todos de uma vez
-- proxima_pergunta  - avancava o ponteiro da SALA
-- encerrar_partida  - fechava e creditava o XP de todo mundo
-- responder_pergunta- resposta do aluno no relogio da sala
-- pergunta_da_sala  - pergunta do indice da SALA
--
-- Nenhuma outra funcao do banco chama qualquer uma delas (conferido em
-- pg_proc.prosrc antes de derrubar), entao o drop e direto, sem cascade.
-- ---------------------------------------------------------------------

drop function if exists public.criar_sala(uuid, uuid);
drop function if exists public.criar_sala(uuid);
drop function if exists public.iniciar_partida(uuid);
drop function if exists public.revelar_resposta(uuid);
drop function if exists public.proxima_pergunta(uuid);
drop function if exists public.encerrar_partida(uuid);
drop function if exists public.responder_pergunta(uuid, uuid);
drop function if exists public.pergunta_da_sala(uuid);


-- ---------------------------------------------------------------------
-- 2. entrar_sala: sem o galho do ao vivo
--
-- Continua sendo a unica porta de entrada por codigo, mas agora so
-- existe um tipo de sala para entrar. O retorno mantem a chave `modo`
-- por compatibilidade com quem ja le esse JSON - ela sai sempre
-- 'assincrono'.
--
-- Uma sala ao vivo arquivada esta sempre em 'encerrada', entao cai na
-- primeira guarda e devolve "Esse quiz ja foi encerrado." - que e
-- exatamente o que ela e hoje.
-- ---------------------------------------------------------------------

create or replace function public.entrar_sala(p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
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
$$;

revoke all on function public.entrar_sala(text) from public, anon;
grant execute on function public.entrar_sala(text) to authenticated;


-- ---------------------------------------------------------------------
-- 3. private.alternativa_revelada: 'revelacao' nao existe mais
--
-- O segundo galho do helper liberava o gabarito para quem jogava numa
-- sala em 'revelacao' ou 'encerrada'. Sem o ao vivo, 'revelacao' nunca
-- mais acontece; fica so 'encerrada', que e a revisao pos-jogo.
-- ---------------------------------------------------------------------

create or replace function private.alternativa_revelada(p_alternativa uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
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
$$;

revoke all on function private.alternativa_revelada(uuid) from public, anon;
grant execute on function private.alternativa_revelada(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- 4. Salas ao vivo que ficaram no ar
--
-- Sem iniciar_partida / proxima_pergunta / encerrar_partida, uma sala em
-- 'lobby', 'pergunta' ou 'revelacao' nao tem mais como andar nem como
-- fechar: ficaria pendurada para sempre na listagem do professor. Fecha
-- aqui, preservando pontos e respostas de quem chegou a jogar.
--
-- Nao credita XP nem grava quiz_attempts: essas partidas nunca chegaram
-- ao fim de verdade, e inventar um resultado agora sujaria o historico.
-- ---------------------------------------------------------------------

update public.salas
   set estado = 'encerrada'
 where estado in ('lobby', 'pergunta', 'revelacao');


-- ---------------------------------------------------------------------
-- 5. Colunas e defaults
--
-- salas.pergunta_index e salas.pergunta_iniciada_em eram o relogio do
-- anfitriao. No assincrono o relogio e de cada aluno
-- (sala_jogadores.pergunta_index / .pergunta_iniciada_em), entao as duas
-- colunas ficam sem dono e saem.
--
-- salas.modo fica, mas so como marcador de arquivo: toda sala nova nasce
-- 'assincrono' e nada mais consegue escrever 'ao_vivo'. Nao ha policy de
-- INSERT em salas, e a unica funcao que insere e criar_sala_aberta, que
-- grava o valor fixo. O CHECK segue aceitando os dois valores de
-- proposito - apertar para 'assincrono' faria QUALQUER update numa linha
-- antiga falhar, inclusive o mover_sala_para_turma que o professor usa
-- para arquivar sala velha.
-- ---------------------------------------------------------------------

alter table public.salas drop column if exists pergunta_index;
alter table public.salas drop column if exists pergunta_iniciada_em;

alter table public.salas alter column modo   set default 'assincrono';
alter table public.salas alter column estado set default 'aberta';

-- Agora que ninguem esta mais em lobby/pergunta/revelacao, o CHECK de
-- estado pode valer so para os dois estados que sobraram.
alter table public.salas drop constraint if exists salas_estado_check;
alter table public.salas add constraint salas_estado_check
  check (estado in ('aberta', 'encerrada'));

comment on column public.salas.modo is
  'Sempre ''assincrono'' em salas novas. ''ao_vivo'' so aparece em salas '
  'arquivadas, anteriores a remocao do modo ao vivo (ADR 0004).';

comment on column public.salas.estado is
  '''aberta'' enquanto o aluno pode jogar, ''encerrada'' depois do prazo '
  'ou do encerramento pelo professor.';


-- ---------------------------------------------------------------------
-- 6. Realtime
--
-- As tres tabelas estavam na publicacao supabase_realtime por causa do
-- hook useSala, que mantinha lobby e placar sincronizados durante a
-- partida ao vivo. O quiz aberto nao tem nada para transmitir: cada
-- aluno joga sozinho e pede a proxima pergunta por RPC. Sair da
-- publicacao para de escrever WAL logico a toa.
-- ---------------------------------------------------------------------

do $$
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
$$;
