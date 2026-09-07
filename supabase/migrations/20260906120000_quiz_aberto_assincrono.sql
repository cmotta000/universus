-- =====================================================================
-- Quiz aberto (modo assincrono) - Universus
--
-- A partida ao vivo exige professor e turma na mesma hora. A P.O.
-- definiu que o quiz nao precisa ser em tempo real: o professor publica
-- e o aluno joga quando quiser, dentro de uma janela de tempo.
--
-- Em vez de um segundo modelo de dados, as MESMAS tabelas (salas,
-- sala_jogadores, sala_respostas) ganham uma coluna "modo". Assim
-- ranking_geral, meu_historico, meu_desempenho_temas,
-- partidas_do_professor e detalhe_sala_professor continuam valendo sem
-- uma linha de alteracao - todos leem dessas tres tabelas e nenhum
-- filtra por estado.
--
-- A diferenca de fundo entre os dois modos e de quem e o relogio: no ao
-- vivo quem avanca a pergunta e o anfitriao (salas.pergunta_index), no
-- assincrono cada aluno tem o proprio ponteiro
-- (sala_jogadores.pergunta_index) e o proprio cronometro
-- (sala_jogadores.pergunta_iniciada_em).
--
-- Contrato com o front: docs/CONTRATO-QUIZ-ABERTO.md
-- =====================================================================


-- ---------------------------------------------------------------------
-- Colunas novas
-- ---------------------------------------------------------------------

alter table public.salas add column if not exists modo     text not null default 'ao_vivo';
alter table public.salas add column if not exists abre_em  timestamptz;
alter table public.salas add column if not exists fecha_em timestamptz;

-- Constraint separada (e nao inline) para poder ser recriada num replay
-- da migration sem depender do nome que o Postgres inventaria.
alter table public.salas drop constraint if exists salas_modo_check;
alter table public.salas add constraint salas_modo_check
  check (modo in ('ao_vivo', 'assincrono'));

-- O CHECK de estado nasceu inline em partida_ao_vivo, entao o nome e o
-- gerado pelo Postgres: <tabela>_<coluna>_check.
alter table public.salas drop constraint if exists salas_estado_check;
alter table public.salas add constraint salas_estado_check
  check (estado in ('lobby', 'pergunta', 'revelacao', 'encerrada', 'aberta'));

alter table public.sala_jogadores
  add column if not exists pergunta_index int not null default 0;
alter table public.sala_jogadores
  add column if not exists pergunta_iniciada_em timestamptz;
alter table public.sala_jogadores
  add column if not exists finalizado_em timestamptz;

-- A vitrine do aluno e o fechamento preguicoso varrem sempre pelo mesmo
-- trio; sem o indice seria seq scan em salas a cada carga da tela.
create index if not exists salas_abertas_idx
  on public.salas (modo, estado, fecha_em);


-- ---------------------------------------------------------------------
-- RLS: sala_respostas deixa de ser leitura livre
--
-- A policy antiga era "using (true)": qualquer autenticado lia qualquer
-- resposta, inclusive as colunas correta e alternativa_id. No ao vivo
-- isso quase nao valia nada porque a turma inteira estava na mesma
-- pergunta. No assincrono vira vazamento de gabarito - quem entra
-- depois le as respostas de quem ja terminou, filtra correta = true e
-- sabe a alternativa certa antes de responder.
--
-- Sem risco de recursao: as policies de sala_jogadores e de salas sao
-- "using (true)", entao os EXISTS abaixo nao voltam para ca.
-- ---------------------------------------------------------------------

drop policy if exists sala_respostas_select on public.sala_respostas;
create policy sala_respostas_select on public.sala_respostas
  for select to authenticated
  using (
    exists (
      select 1 from public.sala_jogadores sj
       where sj.id = sala_respostas.jogador_id and sj.player_id = auth.uid()
    )
    or exists (
      select 1 from public.salas s
       where s.id = sala_respostas.sala_id and s.host_id = auth.uid()
    )
  );


-- ---------------------------------------------------------------------
-- RLS: alternativas para de entregar o gabarito (achado B3 de
-- docs/VISIBILIDADE-ALUNO.md, secao 6.2; contrato 1.4)
--
-- Apertar so sala_respostas fecha o caminho indireto (ler o que os
-- colegas marcaram) e deixa o direto escancarado. A policy antiga era
--
--   using (exists (select 1 from public.perguntas p where p.id = pergunta_id))
--
-- que e verdadeira para TODA alternativa cuja pergunta exista - um
-- using(true) disfarcado. Qualquer autenticado fazia
-- GET /rest/v1/alternativas?select=pergunta_id,correta e levava o
-- gabarito inteiro antes de responder. No ao vivo a janela era ~30s com
-- o professor na sala; no quiz aberto sao dias sem supervisao,
-- alimentando o MESMO ranking_geral e o MESMO XP.
--
-- O gabarito passa a sair so para quem ja nao pode colar com ele: o dono
-- da pergunta, quem ja respondeu aquela pergunta, ou quem joga numa sala
-- que ja revelou/encerrou.
-- ---------------------------------------------------------------------

create or replace function private.alternativa_revelada(p_alternativa uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    -- assincrono: este aluno ja respondeu esta pergunta
    exists (
      select 1
        from public.alternativas a
        join public.sala_respostas sr on sr.pergunta_id = a.pergunta_id
        join public.sala_jogadores sj on sj.id = sr.jogador_id
       where a.id = p_alternativa and sj.player_id = auth.uid()
    )
    -- ao vivo: a sala em que ele joga ja revelou ou encerrou
    or exists (
      select 1
        from public.alternativas a
        join public.quiz_perguntas qp on qp.pergunta_id = a.pergunta_id
        join public.salas s           on s.quiz_id = qp.quiz_id
        join public.sala_jogadores sj on sj.sala_id = s.id
       where a.id = p_alternativa
         and sj.player_id = auth.uid()
         and s.estado in ('revelacao', 'encerrada')
    );
$$;

-- Diferenca proposital em relacao ao contrato 1.4, que manda revogar
-- tambem de "authenticated": uma expressao de policy roda com os
-- privilegios de QUEM faz a consulta, nao do dono da tabela. Sem EXECUTE
-- para authenticated a policy inteira morreria com "permission denied
-- for function" e ninguem leria alternativa nenhuma. Nao ha risco de
-- endpoint: o schema "private" nao esta em supabase/config.toml
-- (schemas = ["public", "graphql_public"]), entao nao vira
-- /rest/v1/rpc/..., e mesmo se virasse a funcao so devolve um booleano
-- sobre uma alternativa que o proprio chamador ja pode ver.
revoke all on function private.alternativa_revelada(uuid) from public, anon;
grant execute on function private.alternativa_revelada(uuid) to authenticated;

drop policy if exists alternativas_select on public.alternativas;
create policy alternativas_select on public.alternativas
  for select to authenticated
  using (
    private.is_pergunta_owner(pergunta_id)
    or private.alternativa_revelada(id)
  );


-- ---------------------------------------------------------------------
-- private.finalizar_jogador: fecha a participacao de UM aluno.
--
-- Existe para que so haja um lugar no banco que credita XP. Antes a
-- conta vivia solta dentro de encerrar_partida; agora tres caminhos
-- diferentes chegam nela (ultima pergunta respondida, botao "encerrar e
-- ver resultado", fechamento da janela) e nenhum deles pode pagar duas
-- vezes.
--
-- A guarda e finalizado_em, lida com FOR UPDATE: duas abas do mesmo
-- aluno clicando junto serializam na linha de sala_jogadores, a segunda
-- enxerga o carimbo da primeira e sai sem creditar nada nem gravar um
-- segundo quiz_attempts.
-- ---------------------------------------------------------------------

create or replace function private.finalizar_jogador(p_jogador_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_jog         public.sala_jogadores;
  v_sala        public.salas;
  v_respondidas int;
  v_xp          int;
  v_xp_total    int;
  v_nivel       int;
begin
  select * into v_jog
    from public.sala_jogadores
   where id = p_jogador_id
     for update;

  if v_jog.id is null then
    return jsonb_build_object('ok', false, 'ja_finalizado', false);
  end if;

  select * into v_sala from public.salas where id = v_jog.sala_id;

  select count(*)::int into v_respondidas
    from public.sala_respostas
   where jogador_id = v_jog.id;

  if v_jog.finalizado_em is not null then
    select p.xp, p.nivel into v_xp_total, v_nivel
      from public.profiles p
     where p.id = v_jog.player_id;

    return jsonb_build_object(
      'ok',              true,
      'ja_finalizado',   true,
      'pontos',          v_jog.pontos,
      'acertos',         v_jog.acertos,
      'total_perguntas', coalesce(v_sala.total_perguntas, 0),
      'respondidas',     v_respondidas,
      -- repeticao nao ganha XP; xp_total/nivel vem do perfil so para a
      -- tela conseguir se desenhar igual depois de um F5
      'xp_ganho',        0,
      'xp_total',        v_xp_total,
      'nivel',           v_nivel
    );
  end if;

  v_xp := greatest(0, round(v_jog.pontos / 10.0)::int);

  insert into public.quiz_attempts (
    quiz_id, student_id, score, total_questions, correct_answers,
    status, pergunta_atual_index, completed_at
  )
  values (
    v_sala.quiz_id, v_jog.player_id, v_jog.pontos,
    coalesce(v_sala.total_perguntas, 0), v_jog.acertos,
    'concluido', v_respondidas, now()
  );

  update public.profiles
     set xp    = xp + v_xp,
         nivel = greatest(1, floor((xp + v_xp) / 500.0)::int + 1)
   where id = v_jog.player_id
  returning xp, nivel into v_xp_total, v_nivel;

  update public.sala_jogadores
     set finalizado_em = now()
   where id = v_jog.id;

  return jsonb_build_object(
    'ok',              true,
    'ja_finalizado',   false,
    'pontos',          v_jog.pontos,
    'acertos',         v_jog.acertos,
    'total_perguntas', coalesce(v_sala.total_perguntas, 0),
    'respondidas',     v_respondidas,
    'xp_ganho',        v_xp,
    'xp_total',        v_xp_total,
    'nivel',           v_nivel
  );
end;
$$;

revoke all on function private.finalizar_jogador(uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- Fechamento preguicoso
--
-- Nao ha cron nem worker no projeto. Uma sala cuja fecha_em ja passou e
-- fechada pela primeira chamada que encostar nela. Fechar = finalizar
-- quem ficou pelo caminho (para o aluno que abandonou no meio ainda
-- receber o XP do que fez) e por estado = 'encerrada'.
--
-- DETECTAR E FECHAR SAO COISAS DIFERENTES (contrato 6.1). Um
-- raise exception aborta a transacao inteira da RPC, inclusive o
-- fechamento que ela mesma acabou de gravar. Por isso so chamam esta
-- funcao os caminhos que RETORNAM normalmente - pergunta_aberta,
-- finalizar_participacao, salas_abertas, minhas_salas_abertas. Em
-- entrar_sala e responder_aberta, que terminam em raise, o teste e feito
-- inline (estado/fecha_em) e o fechamento fica para a proxima chamada
-- que retorne. Antes nao era assim: os dois rodavam o trabalho e o
-- desfaziam no raise seguinte, e a sala vencida ficava eternamente
-- 'aberta' por mais que a turma inteira batesse nela.
-- ---------------------------------------------------------------------

create or replace function private.fechar_sala_vencida(p_sala_id uuid)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_jog record;
  v_qtd int := 0;
begin
  -- Reivindica a sala ANTES de trabalhar. Serve a tres coisas:
  --
  --  1. so uma sessao faz o trabalho. 30 alunos abrindo a vitrine no
  --     minuto em que 3 salas vencem antes serializavam num "for update"
  --     sobre todos os jogadores das 3 salas; agora as 29 seguintes
  --     esbarram no estado ja 'encerrada' e saem em 0 linha;
  --  2. quem entrar no meio do laco ja encontra a sala encerrada e e
  --     barrado por entrar_sala, em vez de virar jogador sem
  --     finalizado_em numa sala encerrada - orfao que nenhuma varredura
  --     futura pegaria (a sala nao esta mais 'aberta');
  --  3. o update e a propria checagem: se nao casou, nao ha o que fazer.
  update public.salas
     set estado = 'encerrada'
   where id = p_sala_id
     and modo = 'assincrono'
     and estado = 'aberta'
     and fecha_em is not null
     and fecha_em <= now();

  if not found then
    return 0;
  end if;

  for v_jog in
    -- ordem estavel: duas sessoes que porventura cheguem juntas pegam os
    -- locks de sala_jogadores na mesma sequencia, sem deadlock
    select sj.id as jogador_id
      from public.sala_jogadores sj
     where sj.sala_id = p_sala_id and sj.finalizado_em is null
     order by sj.id
  loop
    perform private.finalizar_jogador(v_jog.jogador_id);
    v_qtd := v_qtd + 1;
  end loop;

  return v_qtd;
end;
$$;

revoke all on function private.fechar_sala_vencida(uuid) from public, anon, authenticated;


-- Versao em lote para as duas listagens.
--
-- A assinatura antiga era fechar_salas_vencidas(p_host_id uuid default
-- null), com null querendo dizer "varre as salas de TODO MUNDO". Isso
-- confunde ausencia de sessao com escopo global: bastava um auth.uid()
-- nulo chegar ali para a varredura virar global sem ninguem pedir. Agora
-- o escopo e explicito e o anfitriao e obrigatorio quando o escopo e
-- 'host'.
drop function if exists private.fechar_salas_vencidas(uuid);

create or replace function private.fechar_salas_vencidas(
  p_escopo  text,
  p_host_id uuid default null
)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala record;
  v_qtd  int := 0;
begin
  if p_escopo is null or p_escopo not in ('host', 'todas') then
    raise exception 'Escopo invalido para o fechamento preguicoso: %.', p_escopo;
  end if;

  if p_escopo = 'host' and p_host_id is null then
    raise exception 'Fechamento por anfitriao exige um anfitriao.';
  end if;

  for v_sala in
    select s.id as sala_id
      from public.salas s
     where s.modo = 'assincrono'
       and s.estado = 'aberta'
       and s.fecha_em is not null
       and s.fecha_em <= now()
       and (p_escopo = 'todas' or s.host_id = p_host_id)
     order by s.id
  loop
    v_qtd := v_qtd + private.fechar_sala_vencida(v_sala.sala_id);
  end loop;

  return v_qtd;
end;
$$;

revoke all on function private.fechar_salas_vencidas(text, uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- private.pergunta_do_indice: qual pergunta esta na posicao N do quiz.
--
-- pergunta_aberta e responder_aberta PRECISAM concordar sobre isso: se
-- as duas ordenassem diferente, o aluno leria a pergunta 3 e o gabarito
-- conferido seria o da 4. Um unico helper garante a mesma ordem para as
-- duas para sempre.
-- ---------------------------------------------------------------------

create or replace function private.pergunta_do_indice(p_quiz_id uuid, p_index int)
returns table (
  pergunta_id  uuid,
  enunciado    text,
  explicacao   text,
  imagem_url   text,
  tempo_limite int
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select qp.pergunta_id, pg.enunciado, pg.explicacao, pg.imagem_url, qp.tempo_limite
    from public.quiz_perguntas qp
    join public.perguntas pg on pg.id = qp.pergunta_id
   where qp.quiz_id = p_quiz_id
   order by qp.ordem, pg.created_at, qp.pergunta_id
  offset greatest(0, coalesce(p_index, 0))
   limit 1
$$;

revoke all on function private.pergunta_do_indice(uuid, int) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- criar_sala_aberta: o professor publica o quiz com uma janela.
--
-- Mesmas regras de dono/visibilidade de criar_sala, porque e a mesma
-- pergunta ("posso usar esse quiz?") - o que muda e so o modo da sala.
-- ---------------------------------------------------------------------

create or replace function public.criar_sala_aberta(
  p_quiz_id  uuid,
  p_abre_em  timestamptz default null,
  p_fecha_em timestamptz default null
)
returns public.salas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_quiz       public.quizzes;
  v_sala       public.salas;
  v_codigo     text;
  v_total      int;
  v_tentativas int := 0;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para publicar um quiz.';
  end if;

  select * into v_quiz from public.quizzes where id = p_quiz_id;

  if v_quiz.id is null then
    raise exception 'Quiz nao encontrado.';
  end if;

  if v_quiz.creator_id <> auth.uid() and v_quiz.visibilidade <> 'publico' then
    raise exception 'Esse quiz e privado. Peca ao criador para publicar.';
  end if;

  select count(*) into v_total
    from public.quiz_perguntas
   where quiz_id = p_quiz_id;

  if v_total = 0 then
    raise exception 'Esse quiz ainda nao tem perguntas.';
  end if;

  if p_fecha_em is not null and p_fecha_em <= now() then
    raise exception 'A data de fechamento precisa ser no futuro.';
  end if;

  if p_fecha_em is not null and p_abre_em is not null and p_fecha_em <= p_abre_em then
    raise exception 'A data de fechamento precisa ser depois da abertura.';
  end if;

  -- Codigo de 6 caracteres sem letras/numeros ambiguos (0/O, 1/I),
  -- mesmo alfabeto de criar_sala: o aluno digita os dois no mesmo campo.
  loop
    v_tentativas := v_tentativas + 1;

    select string_agg(
             substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
                    floor(random() * 32 + 1)::int, 1), '')
      into v_codigo
      from generate_series(1, 6);

    exit when not exists (select 1 from public.salas where codigo = v_codigo);

    if v_tentativas > 50 then
      raise exception 'Nao foi possivel gerar um codigo de sala. Tente de novo.';
    end if;
  end loop;

  insert into public.salas (
    quiz_id, host_id, codigo, estado, modo,
    total_perguntas, tempo_por_pergunta, abre_em, fecha_em
  )
  values (
    p_quiz_id, auth.uid(), v_codigo, 'aberta', 'assincrono',
    v_total, coalesce(v_quiz.time_per_question, 30), p_abre_em, p_fecha_em
  )
  returning * into v_sala;

  return v_sala;
end;
$$;

revoke all on function public.criar_sala_aberta(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.criar_sala_aberta(uuid, timestamptz, timestamptz) to authenticated;


-- ---------------------------------------------------------------------
-- atualizar_janela_sala: esticar ou antecipar o prazo sem republicar o
-- quiz (o codigo ja circulou na turma, trocar de sala perderia quem ja
-- comecou).
--
-- Uma janela ja vencida NAO pode ser esticada aqui: a sala continua com
-- estado = 'aberta' so porque ninguem encostou nela ainda, e deixar o
-- update passar ressuscitaria uma janela morta - alunos que ja deviam
-- estar finalizados voltariam a jogar. Como esta funcao termina em raise
-- nesse caso, ela apenas DETECTA (contrato 6.1); o fechamento de fato
-- acontece na proxima minhas_salas_abertas.
-- ---------------------------------------------------------------------

create or replace function public.atualizar_janela_sala(
  p_sala_id  uuid,
  p_abre_em  timestamptz,
  p_fecha_em timestamptz
)
returns public.salas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala public.salas;
begin
  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  -- auth.uid() nunca pode ser comparado sozinho: com uid nulo o "<>"
  -- devolve NULL e "if NULL then" nao dispara, ou seja, quem chama sem
  -- token passaria direto pela verificacao de dono (contrato 6.3).
  if auth.uid() is null or v_sala.host_id <> auth.uid() then
    raise exception 'Essa sala nao e sua.';
  end if;

  if v_sala.modo <> 'assincrono' then
    raise exception 'Essa sala nao e um quiz aberto.';
  end if;

  if v_sala.estado <> 'aberta'
     or (v_sala.fecha_em is not null and v_sala.fecha_em <= now()) then
    raise exception 'Esse quiz ja foi encerrado.';
  end if;

  if p_fecha_em is not null and p_fecha_em <= now() then
    raise exception 'A data de fechamento precisa ser no futuro.';
  end if;

  if p_fecha_em is not null and p_abre_em is not null and p_fecha_em <= p_abre_em then
    raise exception 'A data de fechamento precisa ser depois da abertura.';
  end if;

  update public.salas
     set abre_em  = p_abre_em,
         fecha_em = p_fecha_em
   where id = p_sala_id
  returning * into v_sala;

  return v_sala;
end;
$$;

revoke all on function public.atualizar_janela_sala(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.atualizar_janela_sala(uuid, timestamptz, timestamptz) to authenticated;


-- ---------------------------------------------------------------------
-- encerrar_sala_aberta: fecha antes do prazo. Quem estava no meio e
-- finalizado com o que ja fez - a alternativa seria descartar a
-- participacao inteira de quem nao terminou.
-- ---------------------------------------------------------------------

create or replace function public.encerrar_sala_aberta(p_sala_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala public.salas;
  v_jog  record;
  v_qtd  int := 0;
begin
  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  if auth.uid() is null or v_sala.host_id <> auth.uid() then
    raise exception 'So quem publicou o quiz pode encerrar.';
  end if;

  if v_sala.modo <> 'assincrono' then
    raise exception 'Essa sala nao e um quiz aberto.';
  end if;

  -- Encerra PRIMEIRO, itera depois. Na ordem inversa, o aluno que
  -- entrasse entre o snapshot e o update virava jogador sem
  -- finalizado_em numa sala ja encerrada: nunca receberia XP e nenhuma
  -- varredura futura o pegaria, porque fechar_sala_vencida so olha salas
  -- 'aberta'. O update tambem e o teste de idempotencia.
  update public.salas
     set estado = 'encerrada'
   where id = p_sala_id
     and estado <> 'encerrada';

  if not found then
    return jsonb_build_object('ok', true, 'finalizados', 0, 'ja_encerrada', true);
  end if;

  for v_jog in
    select sj.id as jogador_id
      from public.sala_jogadores sj
     where sj.sala_id = p_sala_id and sj.finalizado_em is null
     order by sj.id
  loop
    perform private.finalizar_jogador(v_jog.jogador_id);
    v_qtd := v_qtd + 1;
  end loop;

  return jsonb_build_object('ok', true, 'finalizados', v_qtd, 'ja_encerrada', false);
end;
$$;

revoke all on function public.encerrar_sala_aberta(uuid) from public, anon;
grant execute on function public.encerrar_sala_aberta(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- minhas_salas_abertas: painel do professor.
--
-- Volatile de proposito (nao e "stable"): a primeira coisa que faz e o
-- fechamento preguicoso das proprias salas vencidas, senao o professor
-- veria como "aberta" uma sala cujo prazo terminou ontem.
-- ---------------------------------------------------------------------

create or replace function public.minhas_salas_abertas(p_limite int default 50)
returns table (
  sala_id              uuid,
  codigo               text,
  quiz_id              uuid,
  quiz_titulo          text,
  categoria            text,
  subcategoria         text,
  dificuldade          text,
  estado               text,
  abre_em              timestamptz,
  fecha_em             timestamptz,
  total_perguntas      int,
  participantes        int,
  finalizados          int,
  media_pontos         int,
  media_aproveitamento int,
  created_at           timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Sem sessao nao ha painel - e, mais importante, nao ha como o escopo
  -- 'host' escorregar para uma varredura global por um uid nulo.
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para ver seus quizzes abertos.';
  end if;

  perform private.fechar_salas_vencidas('host', auth.uid());

  return query
    select
      s.id,
      s.codigo,
      s.quiz_id,
      q.title,
      q.category,
      nullif(btrim(coalesce(q.subcategoria, '')), ''),
      q.difficulty,
      s.estado,
      s.abre_em,
      s.fecha_em,
      s.total_perguntas,
      coalesce(j.qtd, 0),
      coalesce(j.fin, 0),
      coalesce(round(j.media_pts)::int, 0),
      case when coalesce(r.qtd, 0) > 0
           then round(r.ok * 100.0 / r.qtd)::int
           else 0 end,
      s.created_at
    from public.salas s
    join public.quizzes q on q.id = s.quiz_id
    left join lateral (
      select count(*)::int                                              as qtd,
             count(*) filter (where sj.finalizado_em is not null)::int  as fin,
             avg(sj.pontos)                                             as media_pts
        from public.sala_jogadores sj
       where sj.sala_id = s.id
    ) j on true
    left join lateral (
      select count(*)::int                              as qtd,
             count(*) filter (where sr.correta)::int    as ok
        from public.sala_respostas sr
       where sr.sala_id = s.id
    ) r on true
    where s.host_id = auth.uid()
      and s.modo = 'assincrono'
    order by s.created_at desc
    limit greatest(1, least(coalesce(p_limite, 50), 200));
end;
$$;

revoke all on function public.minhas_salas_abertas(int) from public, anon;
grant execute on function public.minhas_salas_abertas(int) to authenticated;


-- ---------------------------------------------------------------------
-- salas_abertas: vitrine do aluno.
--
-- Devolve tambem as agendadas (abre_em no futuro) - quem decide se
-- mostra "abre sexta" ou esconde e a tela, o banco nao adivinha. As
-- vencidas nunca aparecem porque o fechamento preguicoso roda antes do
-- select.
-- ---------------------------------------------------------------------

-- "create or replace" nao muda a lista de colunas de um RETURNS TABLE
-- (sao parametros OUT); num replay da migration o create abaixo falharia
-- com "cannot change return type of existing function".
drop function if exists public.salas_abertas(int);

create or replace function public.salas_abertas(p_limite int default 60)
returns table (
  sala_id              uuid,
  codigo               text,
  quiz_id              uuid,
  quiz_titulo          text,
  categoria            text,
  subcategoria         text,
  dificuldade          text,
  total_perguntas      int,
  tempo_por_pergunta   int,
  abre_em              timestamptz,
  fecha_em             timestamptz,
  professor            text,
  participantes        int,
  meu_status           text,
  meus_pontos          int,
  minha_pergunta_index int,
  -- Sem isso o professor ve os proprios quizzes na vitrine com um botao
  -- "Jogar" que sempre falha ("Voce e o anfitriao dessa sala").
  sou_anfitriao        boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para ver os quizzes abertos.';
  end if;

  -- Unico ponto do sistema que varre a lista inteira, e por isso o
  -- escopo vai escrito por extenso.
  perform private.fechar_salas_vencidas('todas');

  return query
    select
      s.id,
      s.codigo,
      s.quiz_id,
      q.title,
      q.category,
      nullif(btrim(coalesce(q.subcategoria, '')), ''),
      q.difficulty,
      s.total_perguntas,
      s.tempo_por_pergunta,
      s.abre_em,
      s.fecha_em,
      coalesce(nullif(btrim(pr.name), ''), 'Professor')::text,
      coalesce(pt.qtd, 0),
      (case
         when eu.id is null                 then 'nao_comecou'
         when eu.finalizado_em is not null  then 'finalizado'
         else 'em_andamento'
       end)::text,
      coalesce(eu.pontos, 0),
      coalesce(eu.pergunta_index, 0),
      (s.host_id = auth.uid())
    from public.salas s
    join public.quizzes q on q.id = s.quiz_id
    left join public.profiles pr on pr.id = s.host_id
    left join lateral (
      select count(*)::int as qtd
        from public.sala_jogadores sj
       where sj.sala_id = s.id
    ) pt on true
    left join public.sala_jogadores eu
      on eu.sala_id = s.id and eu.player_id = auth.uid()
    where s.modo = 'assincrono'
      and s.estado = 'aberta'
    -- o que fecha primeiro na frente; sem prazo por ultimo
    order by s.fecha_em asc nulls last, s.created_at desc
    limit greatest(1, least(coalesce(p_limite, 60), 200));
end;
$$;

revoke all on function public.salas_abertas(int) from public, anon;
grant execute on function public.salas_abertas(int) to authenticated;


-- ---------------------------------------------------------------------
-- entrar_sala: continua sendo a UNICA porta de entrada por codigo, para
-- os dois modos - o aluno digita o codigo sem saber de que tipo e a
-- sala, entao quem descobre isso e o banco.
--
-- O retorno so ganhou campos (modo, estado, finalizado). Nada saiu, e o
-- caminho do ao vivo esta identico ao de antes.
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
    raise exception 'Voce precisa estar logado para entrar em uma sala.';
  end if;

  select * into v_sala
    from public.salas
   where codigo = upper(trim(p_codigo));

  if v_sala.id is null then
    raise exception 'Sala nao encontrada. Confira o codigo.';
  end if;

  if v_sala.modo = 'assincrono' then
    -- Aqui so DETECTA a janela vencida, nunca fecha (contrato 6.1). A
    -- versao anterior chamava private.fechar_sala_vencida e logo depois
    -- levantava o erro: o raise abortava a transacao e revertia o
    -- fechamento que acabara de acontecer. Resultado, uma sala vencida na
    -- sexta seguia 'aberta' na segunda, sem ninguem finalizado e sem XP,
    -- por mais que 30 alunos batessem nela. O fechamento de verdade fica
    -- com quem retorna normalmente (pergunta_aberta, salas_abertas,
    -- minhas_salas_abertas, finalizar_participacao).
    if v_sala.estado = 'encerrada'
       or (v_sala.fecha_em is not null and v_sala.fecha_em <= now()) then
      raise exception 'Esse quiz ja foi encerrado.';
    end if;

    if v_sala.abre_em is not null and now() < v_sala.abre_em then
      raise exception 'Esse quiz ainda nao abriu. Ele abre em %.',
        to_char((v_sala.abre_em at time zone 'America/Sao_Paulo'), 'DD/MM/YYYY HH24:MI');
    end if;

    if v_sala.host_id = auth.uid() then
      raise exception 'Voce e o anfitriao dessa sala. Use a tela de controle.';
    end if;

    select * into v_jogador
      from public.sala_jogadores
     where sala_id = v_sala.id and player_id = auth.uid();

    -- Nao existe "a partida ja comecou": entrar tarde e reentrar sao a
    -- mesma coisa, o aluno retoma do proprio pergunta_index.
    if v_jogador.id is null then
      select name into v_nome from public.profiles where id = auth.uid();

      insert into public.sala_jogadores (sala_id, player_id, nome)
      values (v_sala.id, auth.uid(), coalesce(nullif(trim(v_nome), ''), 'Explorador'))
      returning * into v_jogador;
    end if;
  else
    if v_sala.estado = 'encerrada' then
      raise exception 'Essa partida ja foi encerrada.';
    end if;

    if v_sala.host_id = auth.uid() then
      raise exception 'Voce e o anfitriao dessa sala. Use a tela de controle.';
    end if;

    select * into v_jogador
      from public.sala_jogadores
     where sala_id = v_sala.id and player_id = auth.uid();

    if v_jogador.id is null then
      if v_sala.estado <> 'lobby' then
        raise exception 'A partida ja comecou. Peca uma nova sala ao professor.';
      end if;

      select name into v_nome from public.profiles where id = auth.uid();

      insert into public.sala_jogadores (sala_id, player_id, nome)
      values (v_sala.id, auth.uid(), coalesce(nullif(trim(v_nome), ''), 'Explorador'))
      returning * into v_jogador;
    end if;
  end if;

  return jsonb_build_object(
    'sala_id',    v_sala.id,
    'jogador_id', v_jogador.id,
    'codigo',     v_sala.codigo,
    'modo',       v_sala.modo,
    'estado',     v_sala.estado,
    'finalizado', v_jogador.finalizado_em is not null
  );
end;
$$;

-- entrar_sala nasceu em partida_ao_vivo.sql sem nenhum revoke/grant, ou
-- seja, com EXECUTE para PUBLIC (anon inclusive). Ela ja se defende com
-- o "auth.uid() is null" logo no comeco, mas a permissao fica correta
-- aqui junto com a de encerrar_partida (contrato 6.3).
revoke all on function public.entrar_sala(text) from public, anon;
grant execute on function public.entrar_sala(text) to authenticated;


-- ---------------------------------------------------------------------
-- pergunta_aberta: serve a tela inteira do aluno com UMA chamada -
-- sala, placar dele e a pergunta em que ele parou.
--
-- E aqui que o cronometro individual comeca: na primeira entrega do
-- indice atual grava pergunta_iniciada_em. Nas seguintes devolve o mesmo
-- carimbo, senao dar F5 zeraria o relogio e o bonus de tempo viraria
-- cliquezinho de graca.
--
-- As alternativas NUNCA trazem "correta" e a pergunta NUNCA traz
-- "explicacao": no assincrono nao existe o momento de revelacao coletiva
-- do ao vivo, entao o gabarito so sai por responder_aberta, depois de a
-- resposta estar gravada.
-- ---------------------------------------------------------------------

create or replace function public.pergunta_aberta(p_sala_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala     public.salas;
  v_jog      public.sala_jogadores;
  v_quiz     record;
  v_qp       record;
  v_status   text;
  v_iniciada timestamptz;
  v_tempo    int;
  v_pergunta jsonb := null;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para jogar.';
  end if;

  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  if v_sala.modo <> 'assincrono' then
    raise exception 'Essa sala nao e um quiz aberto.';
  end if;

  select * into v_jog
    from public.sala_jogadores
   where sala_id = p_sala_id and player_id = auth.uid();

  if v_jog.id is null then
    raise exception 'Voce nao esta neste quiz.';
  end if;

  -- O fechamento preguicoso so acontece DEPOIS dos raises acima: daqui
  -- para baixo a funcao retorna normalmente e o commit persiste o
  -- trabalho (contrato 6.1). Feito antes, um "Voce nao esta neste quiz."
  -- desfaria o fechamento que ele mesmo acabou de gravar.
  if v_sala.fecha_em is not null and v_sala.fecha_em <= now() then
    perform private.fechar_sala_vencida(p_sala_id);

    select * into v_sala from public.salas where id = p_sala_id;
    select * into v_jog  from public.sala_jogadores where id = v_jog.id;
  end if;

  -- Rede de seguranca: se o ponteiro passou do fim sem ninguem ter
  -- fechado a participacao (queda no meio da ultima resposta), fecha
  -- agora - senao esse aluno nunca receberia o XP.
  if v_jog.finalizado_em is null
     and v_jog.pergunta_index >= v_sala.total_perguntas then
    perform private.finalizar_jogador(v_jog.id);

    select * into v_jog from public.sala_jogadores where id = v_jog.id;
  end if;

  if v_jog.finalizado_em is not null then
    v_status := 'finalizado';
  elsif v_sala.estado <> 'aberta' then
    v_status := 'fechada';
  elsif v_sala.abre_em is not null and now() < v_sala.abre_em then
    -- So entrar_sala checava abre_em. Se o professor adiasse a abertura
    -- com atualizar_janela_sala DEPOIS de a turma ter entrado, quem ja
    -- tinha linha em sala_jogadores continuava jogando por esta porta.
    v_status := 'agendada';
  else
    v_status := 'em_andamento';
  end if;

  select q.title, q.category, q.subcategoria, q.difficulty
    into v_quiz
    from public.quizzes q
   where q.id = v_sala.quiz_id;

  if v_status = 'em_andamento' then
    select * into v_qp
      from private.pergunta_do_indice(v_sala.quiz_id, v_jog.pergunta_index);

    if v_qp.pergunta_id is null then
      -- salas.total_perguntas e um retrato da publicacao, mas
      -- pergunta_do_indice le quiz_perguntas ao vivo. Se o professor
      -- apagar perguntas com a sala aberta, o indice do aluno passa do
      -- fim do quiz sem nunca alcancar total_perguntas: a rede de
      -- seguranca acima nao dispara e a tela recebia
      -- {"status":"em_andamento","pergunta":null} para sempre - tela em
      -- branco, sem avancar, sem finalizar, sem XP. Acabaram as
      -- perguntas = acabou a participacao.
      perform private.finalizar_jogador(v_jog.id);

      select * into v_jog from public.sala_jogadores where id = v_jog.id;

      v_status := 'finalizado';
    else
      v_tempo := coalesce(v_qp.tempo_limite, v_sala.tempo_por_pergunta);

      if v_jog.pergunta_iniciada_em is null then
        update public.sala_jogadores
           set pergunta_iniciada_em = now()
         where id = v_jog.id
        returning pergunta_iniciada_em into v_iniciada;
      else
        v_iniciada := v_jog.pergunta_iniciada_em;
      end if;

      v_pergunta := jsonb_build_object(
        'pergunta_id',  v_qp.pergunta_id,
        'index',        v_jog.pergunta_index,
        'total',        v_sala.total_perguntas,
        'enunciado',    v_qp.enunciado,
        'imagem_url',   v_qp.imagem_url,
        'tempo',        v_tempo,
        'iniciada_em',  v_iniciada,
        'alternativas', coalesce((
          select jsonb_agg(
                   jsonb_build_object(
                     'id',    a.id,
                     'texto', a.texto,
                     'ordem', a.ordem
                   )
                   order by a.ordem
                 )
            from public.alternativas a
           where a.pergunta_id = v_qp.pergunta_id
        ), '[]'::jsonb)
      );
    end if;
  end if;

  return jsonb_build_object(
    'status', v_status,
    'sala', jsonb_build_object(
      'id',                 v_sala.id,
      'codigo',             v_sala.codigo,
      'estado',             v_sala.estado,
      'modo',               v_sala.modo,
      'abre_em',            v_sala.abre_em,
      'fecha_em',           v_sala.fecha_em,
      'total_perguntas',    v_sala.total_perguntas,
      'tempo_por_pergunta', v_sala.tempo_por_pergunta,
      'quiz_titulo',        v_quiz.title,
      'categoria',          v_quiz.category,
      'subcategoria',       nullif(btrim(coalesce(v_quiz.subcategoria, '')), ''),
      'dificuldade',        v_quiz.difficulty
    ),
    'jogador', jsonb_build_object(
      'id',             v_jog.id,
      'pontos',         v_jog.pontos,
      'acertos',        v_jog.acertos,
      'streak',         v_jog.streak,
      'melhor_streak',  v_jog.melhor_streak,
      'pergunta_index', v_jog.pergunta_index,
      'finalizado_em',  v_jog.finalizado_em
    ),
    'pergunta', v_pergunta
  );
end;
$$;

revoke all on function public.pergunta_aberta(uuid) from public, anon;
grant execute on function public.pergunta_aberta(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- responder_aberta: unica porta de escrita da resposta no modo aberto.
--
-- Pontuacao identica a de responder_pergunta (base 100, bonus de tempo
-- de ate +100, combo de 1.0x a 2.0x). Tem que ser identica: os dois
-- modos caem no MESMO ranking, e uma formula mais generosa de um lado
-- inflaria o ranking inteiro.
--
-- A unica diferenca e de onde sai o relogio - aqui e o
-- pergunta_iniciada_em DO ALUNO, nao o da sala.
--
-- Estourar o tempo nao trava a participacao: zera a pontuacao mas
-- avanca o indice, senao quem fechou o navegador no meio ficaria preso
-- para sempre na mesma pergunta.
--
-- O carimbo pergunta_iniciada_em e OBRIGATORIO. A versao anterior fazia
-- coalesce(v_jog.pergunta_iniciada_em, now()), e como o carimbo nasce
-- NULL e volta a NULL depois de cada resposta, quem chamasse
-- responder_aberta direto - sem passar por pergunta_aberta - tinha
-- v_ms = 0 e levava o bonus de tempo MAXIMO: 400 pontos por pergunta com
-- o combo em 2.0x, contra ~150-250 de quem joga honesto, no mesmo
-- ranking_geral dos dois modos. O mesmo coalesce quebrava o aluno
-- honesto: duas abas respondendo perguntas do meio faziam a segunda
-- gravar a resposta da pergunta N na pergunta N+1, com 0 ponto.
--
-- p_pergunta_index e a segunda trava contra isso: quando a tela informa
-- em que pergunta ela acha que esta e o numero nao bate com o
-- sala_jogadores.pergunta_index, a funcao recusa em vez de gravar a
-- resposta na pergunta errada.
-- ---------------------------------------------------------------------

-- A assinatura ganhou um parametro. Sem o drop, o "create or replace"
-- criaria uma SOBRECARGA e a chamada antiga de dois argumentos ficaria
-- ambigua para o PostgREST.
drop function if exists public.responder_aberta(uuid, uuid);

create or replace function public.responder_aberta(
  p_sala_id        uuid,
  p_alternativa_id uuid,
  p_pergunta_index int default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala           public.salas;
  v_jog            public.sala_jogadores;
  v_qp             record;
  v_index          int;
  v_alternativa_id uuid := null;
  v_tempo          int;
  v_limite_ms      int;
  v_ms             int;
  v_correta        boolean := false;
  v_correta_id     uuid;
  v_bonus          int := 0;
  v_mult           numeric := 1;
  v_pontos         int := 0;
  v_streak         int;
  v_proximo        int;
  v_finalizado     boolean := false;
  v_fim            jsonb := null;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para jogar.';
  end if;

  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  if v_sala.modo <> 'assincrono' then
    raise exception 'Essa sala nao e um quiz aberto.';
  end if;

  -- So DETECTA a janela vencida; nao chama o fechamento preguicoso,
  -- porque o raise logo abaixo reverteria o fechamento junto com o resto
  -- da transacao e a sala nunca sairia de 'aberta' (contrato 6.1).
  if v_sala.estado <> 'aberta'
     or (v_sala.fecha_em is not null and v_sala.fecha_em <= now()) then
    raise exception 'Esse quiz ja foi encerrado.';
  end if;

  -- O professor pode ter adiado a abertura depois de a turma ja ter
  -- entrado; sem esta checagem quem ja tinha linha em sala_jogadores
  -- continuava respondendo.
  if v_sala.abre_em is not null and now() < v_sala.abre_em then
    raise exception 'Esse quiz ainda nao abriu.';
  end if;

  select * into v_jog
    from public.sala_jogadores
   where sala_id = p_sala_id and player_id = auth.uid()
     for update;

  if v_jog.id is null then
    raise exception 'Voce nao esta neste quiz.';
  end if;

  if v_jog.finalizado_em is not null then
    raise exception 'Voce ja terminou esse quiz.';
  end if;

  v_index := v_jog.pergunta_index;

  -- A tela manda em que pergunta ela acha que esta. Quando nao bate, o
  -- certo e recusar: gravar mesmo assim poria a resposta da pergunta N
  -- na pergunta N+1 e o aluno perderia uma questao que nunca viu.
  if p_pergunta_index is not null and p_pergunta_index <> v_index then
    raise exception
      'Essa nao e a sua pergunta atual. Recarregue a tela.';
  end if;

  -- Sem carimbo nao ha relogio, e aceitar a resposta daria bonus de
  -- tempo maximo para quem pula pergunta_aberta.
  if v_jog.pergunta_iniciada_em is null then
    raise exception 'Abra a pergunta antes de responder.';
  end if;

  if exists (
    select 1 from public.sala_respostas
     where jogador_id = v_jog.id and pergunta_index = v_index
  ) then
    raise exception 'Voce ja respondeu esta pergunta.';
  end if;

  select * into v_qp from private.pergunta_do_indice(v_sala.quiz_id, v_index);

  if v_qp.pergunta_id is null then
    -- Acabaram as perguntas (o professor apagou perguntas com a sala
    -- aberta). Antes isto era 'Pergunta nao encontrada.' para sempre: o
    -- aluno nunca avancava, nunca finalizava, nunca recebia XP. Vira fim
    -- de participacao.
    v_fim := private.finalizar_jogador(v_jog.id);

    return jsonb_build_object(
      'status',          'finalizado',
      'correta',         false,
      'pontos',          0,
      'bonus_tempo',     0,
      'multiplicador',   1,
      'streak',          v_jog.streak,
      'correta_id',      null,
      'explicacao',      null,
      'tempo_ms',        0,
      'total_pontos',    v_jog.pontos,
      'acertos',         v_jog.acertos,
      'proximo_index',   v_index,
      'total_perguntas', v_sala.total_perguntas,
      'finalizado',      true,
      'xp_ganho',        v_fim -> 'xp_ganho',
      'xp_total',        v_fim -> 'xp_total',
      'nivel',           v_fim -> 'nivel'
    );
  end if;

  select a.id into v_correta_id
    from public.alternativas a
   where a.pergunta_id = v_qp.pergunta_id and a.correta
   limit 1;

  v_tempo     := coalesce(v_qp.tempo_limite, v_sala.tempo_por_pergunta);
  v_limite_ms := greatest(1, v_tempo) * 1000;
  -- Sem coalesce: pergunta_iniciada_em ja foi exigido acima.
  v_ms := greatest(
    0,
    (extract(epoch from (now() - v_jog.pergunta_iniciada_em)) * 1000)::int
  );

  -- So grava o alternativa_id quando ele pertence MESMO a pergunta
  -- atual. Um id de outra pergunta (aba velha, chamada forjada) ficava
  -- gravado em sala_respostas e o relatorio do aluno mostrava como
  -- "minha resposta" uma alternativa de outra questao. Nao pertencendo,
  -- vale como passada em branco.
  if p_alternativa_id is not null then
    select a.id, a.correta
      into v_alternativa_id, v_correta
      from public.alternativas a
     where a.id = p_alternativa_id and a.pergunta_id = v_qp.pergunta_id;

    v_correta := coalesce(v_correta, false);
  end if;

  -- 1,5s de tolerancia para latencia de rede; passou disso nao pontua.
  if v_ms > v_limite_ms + 1500 then
    v_correta := false;
  end if;

  if v_correta then
    v_bonus  := round(100.0 * (v_limite_ms - least(v_ms, v_limite_ms)) / v_limite_ms)::int;
    v_mult   := least(2.0, 1.0 + 0.2 * v_jog.streak);
    v_pontos := round((100 + v_bonus) * v_mult)::int;
    v_streak := v_jog.streak + 1;
  else
    v_streak := 0;
  end if;

  insert into public.sala_respostas (
    sala_id, jogador_id, pergunta_id, pergunta_index,
    alternativa_id, correta, tempo_ms, pontos
  )
  values (
    p_sala_id, v_jog.id, v_qp.pergunta_id, v_index,
    v_alternativa_id, v_correta, v_ms, v_pontos
  );

  v_proximo := v_index + 1;

  update public.sala_jogadores
     set pontos               = pontos + v_pontos,
         acertos              = acertos + case when v_correta then 1 else 0 end,
         streak               = v_streak,
         melhor_streak        = greatest(melhor_streak, v_streak),
         pergunta_index       = v_proximo,
         -- zerado para a proxima chamada de pergunta_aberta carimbar o
         -- inicio do cronometro da pergunta seguinte
         pergunta_iniciada_em = null
   where id = v_jog.id;

  if v_proximo >= v_sala.total_perguntas then
    v_fim := private.finalizar_jogador(v_jog.id);
    v_finalizado := true;
  end if;

  return jsonb_build_object(
    'status',          case when v_finalizado then 'finalizado' else 'respondida' end,
    'correta',         v_correta,
    'pontos',          v_pontos,
    'bonus_tempo',     v_bonus,
    'multiplicador',   v_mult,
    'streak',          v_streak,
    'correta_id',      v_correta_id,
    'explicacao',      v_qp.explicacao,
    'tempo_ms',        v_ms,
    'total_pontos',    v_jog.pontos + v_pontos,
    'acertos',         v_jog.acertos + (case when v_correta then 1 else 0 end),
    'proximo_index',   v_proximo,
    'total_perguntas', v_sala.total_perguntas,
    'finalizado',      v_finalizado,
    'xp_ganho',        v_fim -> 'xp_ganho',
    'xp_total',        v_fim -> 'xp_total',
    'nivel',           v_fim -> 'nivel'
  );
end;
$$;

revoke all on function public.responder_aberta(uuid, uuid, int) from public, anon;
grant execute on function public.responder_aberta(uuid, uuid, int) to authenticated;


-- ---------------------------------------------------------------------
-- finalizar_participacao: o aluno entrega o que fez e vai ver o
-- resultado sem responder o resto. Idempotente pelo helper, entao o
-- duplo clique no botao nao credita XP duas vezes.
-- ---------------------------------------------------------------------

create or replace function public.finalizar_participacao(p_sala_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala public.salas;
  v_jog  public.sala_jogadores;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para jogar.';
  end if;

  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  if v_sala.modo <> 'assincrono' then
    raise exception 'Essa sala nao e um quiz aberto.';
  end if;

  select * into v_jog
    from public.sala_jogadores
   where sala_id = p_sala_id and player_id = auth.uid();

  if v_jog.id is null then
    raise exception 'Voce nao esta neste quiz.';
  end if;

  -- Fechamento depois dos raises, pelo mesmo motivo de pergunta_aberta.
  -- Se a janela venceu, fechar_sala_vencida ja finaliza este aluno junto
  -- com os outros e o finalizar_jogador abaixo devolve o resultado dele
  -- pela via idempotente.
  if v_sala.fecha_em is not null and v_sala.fecha_em <= now() then
    perform private.fechar_sala_vencida(p_sala_id);
  end if;

  return private.finalizar_jogador(v_jog.id);
end;
$$;

revoke all on function public.finalizar_participacao(uuid) from public, anon;
grant execute on function public.finalizar_participacao(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- encerrar_partida (ao vivo): mesmo comportamento de antes, mas o
-- credito de XP agora passa por private.finalizar_jogador.
--
-- De quebra o encerramento vira idempotente por jogador: antes, se a
-- funcao rodasse duas vezes (retry do front, dois cliques), cada aluno
-- ganhava dois quiz_attempts e o XP dobrado. A guarda de estado sozinha
-- nao cobria isso porque o update do estado so acontece no fim.
-- ---------------------------------------------------------------------

create or replace function public.encerrar_partida(p_sala_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala public.salas;
  v_jog  record;
begin
  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  -- Com auth.uid() nulo, "v_sala.host_id <> auth.uid()" vale NULL e
  -- "if NULL then" nao dispara: a guarda passava direto. Somado a
  -- partida_ao_vivo.sql nunca ter revogado o EXECUTE de PUBLIC, um
  -- POST /rest/v1/rpc/encerrar_partida so com a apikey anon, sem
  -- Authorization, encerrava a partida de qualquer professor no meio da
  -- aula. O "auth.uid() is null" abaixo e o revoke/grant no fim fecham
  -- as duas metades disso (contrato 6.3).
  if auth.uid() is null or v_sala.host_id <> auth.uid() then
    raise exception 'So quem abriu a sala pode encerrar a partida.';
  end if;

  -- Encerra primeiro, itera depois: quem entrasse entre o snapshot e o
  -- update virava jogador sem finalizado_em numa sala encerrada, sem XP
  -- e sem nenhuma varredura futura para pega-lo. O update tambem e o
  -- teste de idempotencia.
  update public.salas
     set estado = 'encerrada'
   where id = p_sala_id
     and estado <> 'encerrada';

  if not found then
    return jsonb_build_object('ok', true, 'ja_encerrada', true);
  end if;

  for v_jog in
    select sj.id as jogador_id
      from public.sala_jogadores sj
     where sj.sala_id = p_sala_id
     order by sj.id
  loop
    perform private.finalizar_jogador(v_jog.jogador_id);
  end loop;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.encerrar_partida(uuid) from public, anon;
grant execute on function public.encerrar_partida(uuid) to authenticated;
