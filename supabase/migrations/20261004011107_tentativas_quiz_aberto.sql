-- =====================================================================
-- Tentativas no quiz aberto - Universus
--
-- Regra de negocio (docs/TENTATIVAS-QUIZ-ABERTO.md):
--
--   * o aluno pode jogar o mesmo quiz aberto ate 3 vezes
--     (salas.max_tentativas, default 3);
--   * o professor ve UMA nota por aluno: a maior tentativa ou a media das
--     tentativas finalizadas (salas.criterio_nota, 'maior' | 'media'),
--     e pode trocar o criterio a qualquer momento;
--   * XP so e creditado sobre o que a nota oficial SUPERA o que ja foi
--     creditado - repetir o quiz nao vira fazenda de XP.
--
-- Decisao de modelagem: sala_jogadores continua com UMA linha por aluno
-- por sala, e as colunas pontos / acertos / melhor_streak passam a
-- significar "nota oficial" (a que o professor e o ranking veem). O
-- placar da tentativa em andamento mudou para colunas proprias
-- (tentativa_*). Do mesmo jeito, sala_respostas guarda so as respostas
-- da tentativa oficial; as outras ficam em sala_respostas_tentativas.
--
-- Com isso ranking_geral, meu_historico, detalhe_sala_professor,
-- partidas_do_professor, resumo_professor, alunos_do_professor,
-- membros_da_turma, desempenho/dificuldade por tema etc. continuam
-- valendo sem uma linha de alteracao: todos leem pontos/acertos de
-- sala_jogadores e as respostas de sala_respostas.
--
-- Mudam so as funcoes de jogo (pergunta_aberta, responder_aberta,
-- pular_questao_aberta, private.finalizar_jogador), as duas vitrines
-- (ganham minha_tentativa / max_tentativas) e minhas_salas_abertas
-- (quem esta refazendo continua contando como finalizado).
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Colunas novas
-- ---------------------------------------------------------------------

alter table public.salas
  add column if not exists max_tentativas int  not null default 3,
  add column if not exists criterio_nota  text not null default 'maior';

alter table public.salas drop constraint if exists salas_max_tentativas_check;
alter table public.salas add constraint salas_max_tentativas_check
  check (max_tentativas between 1 and 10);

alter table public.salas drop constraint if exists salas_criterio_nota_check;
alter table public.salas add constraint salas_criterio_nota_check
  check (criterio_nota in ('maior', 'media'));

comment on column public.salas.max_tentativas is
  'Quantas vezes o mesmo aluno pode jogar esta sala. Regra de negocio: 3.';
comment on column public.salas.criterio_nota is
  '''maior'' = nota oficial e a melhor tentativa; ''media'' = media das tentativas finalizadas.';

alter table public.sala_jogadores
  add column if not exists tentativa               int not null default 1,
  add column if not exists tentativa_pontos        int not null default 0,
  add column if not exists tentativa_acertos       int not null default 0,
  add column if not exists tentativa_melhor_streak int not null default 0,
  add column if not exists tentativa_oficial       int not null default 1,
  add column if not exists xp_creditado            int not null default 0;

comment on column public.sala_jogadores.pontos is
  'Nota oficial (pontos) segundo salas.criterio_nota. Na 1a tentativa ainda em andamento acompanha o placar ao vivo.';
comment on column public.sala_jogadores.tentativa is
  'Numero da tentativa atual (1..salas.max_tentativas).';
comment on column public.sala_jogadores.tentativa_pontos is
  'Placar da tentativa atual. E o que a tela de jogo mostra.';
comment on column public.sala_jogadores.tentativa_oficial is
  'Qual tentativa esta em sala_respostas (a de maior pontuacao).';
comment on column public.sala_jogadores.xp_creditado is
  'XP ja pago por esta sala. Nova tentativa so credita o que passar disso.';

-- Backfill: ate aqui toda participacao era a tentativa 1, entao o placar
-- da tentativa e a propria nota. Quem ja finalizou ja recebeu o XP.
update public.sala_jogadores
   set tentativa_pontos        = pontos,
       tentativa_acertos       = acertos,
       tentativa_melhor_streak = melhor_streak,
       xp_creditado            = case when finalizado_em is not null
                                      then greatest(0, round(pontos / 10.0)::int)
                                      else 0 end
 where tentativa = 1
   and tentativa_pontos = 0
   and xp_creditado = 0;

alter table public.sala_respostas
  add column if not exists tentativa int not null default 1;


-- ---------------------------------------------------------------------
-- 2. sala_tentativas: uma linha por tentativa FINALIZADA
-- ---------------------------------------------------------------------

create table if not exists public.sala_tentativas (
  id              uuid primary key default gen_random_uuid(),
  sala_id         uuid not null references public.salas(id) on delete cascade,
  jogador_id      uuid not null references public.sala_jogadores(id) on delete cascade,
  player_id       uuid not null references public.profiles(id) on delete cascade,
  numero          int  not null check (numero >= 1),
  pontos          int  not null default 0,
  acertos         int  not null default 0,
  melhor_streak   int  not null default 0,
  respondidas     int  not null default 0,
  total_perguntas int  not null default 0,
  finalizada_em   timestamptz not null default now(),
  unique (jogador_id, numero)
);

create index if not exists sala_tentativas_sala_idx on public.sala_tentativas (sala_id);

alter table public.sala_tentativas enable row level security;

drop policy if exists sala_tentativas_select on public.sala_tentativas;
create policy sala_tentativas_select on public.sala_tentativas
  for select to authenticated
  using (
    player_id = auth.uid()
    or exists (
      select 1 from public.salas s
       where s.id = sala_tentativas.sala_id and s.host_id = auth.uid()
    )
  );

-- Quem ja tinha finalizado ganha a tentativa 1 no historico.
insert into public.sala_tentativas (
  sala_id, jogador_id, player_id, numero, pontos, acertos, melhor_streak,
  respondidas, total_perguntas, finalizada_em
)
select sj.sala_id, sj.id, sj.player_id, 1, sj.pontos, sj.acertos, sj.melhor_streak,
       (select count(*)::int from public.sala_respostas sr where sr.jogador_id = sj.id),
       coalesce(s.total_perguntas, 0), sj.finalizado_em
  from public.sala_jogadores sj
  join public.salas s on s.id = sj.sala_id
 where sj.finalizado_em is not null
on conflict (jogador_id, numero) do nothing;


-- ---------------------------------------------------------------------
-- 3. sala_respostas_tentativas: respostas que NAO sao da tentativa
--    oficial (a em andamento, quando ela nao e a 1a, e as que perderam)
-- ---------------------------------------------------------------------

create table if not exists public.sala_respostas_tentativas (
  id             uuid primary key,
  sala_id        uuid not null references public.salas(id) on delete cascade,
  jogador_id     uuid not null references public.sala_jogadores(id) on delete cascade,
  pergunta_id    uuid not null references public.perguntas(id) on delete cascade,
  pergunta_index int  not null,
  alternativa_id uuid references public.alternativas(id) on delete set null,
  correta        boolean not null default false,
  tempo_ms       int  not null default 0,
  pontos         int  not null default 0,
  pulou          boolean not null default false,
  respondida_em  timestamptz not null default now(),
  tentativa      int  not null,
  unique (jogador_id, tentativa, pergunta_index)
);

create index if not exists sala_respostas_tentativas_sala_idx
  on public.sala_respostas_tentativas (sala_id);

alter table public.sala_respostas_tentativas enable row level security;

drop policy if exists sala_respostas_tentativas_select on public.sala_respostas_tentativas;
create policy sala_respostas_tentativas_select on public.sala_respostas_tentativas
  for select to authenticated
  using (
    exists (
      select 1 from public.sala_jogadores sj
       where sj.id = sala_respostas_tentativas.jogador_id and sj.player_id = auth.uid()
    )
    or exists (
      select 1 from public.salas s
       where s.id = sala_respostas_tentativas.sala_id and s.host_id = auth.uid()
    )
  );


-- ---------------------------------------------------------------------
-- 4. Helpers de resposta: as duas tabelas vistas como uma so, filtrando
--    pela tentativa
-- ---------------------------------------------------------------------

create or replace function private.resposta_existe(
  p_jogador_id uuid,
  p_tentativa  int,
  p_index      int
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
           select 1 from public.sala_respostas
            where jogador_id = p_jogador_id
              and tentativa = p_tentativa
              and pergunta_index = p_index
         )
      or exists (
           select 1 from public.sala_respostas_tentativas
            where jogador_id = p_jogador_id
              and tentativa = p_tentativa
              and pergunta_index = p_index
         );
$$;

revoke all on function private.resposta_existe(uuid, int, int) from public, anon, authenticated;


create or replace function private.contar_respostas(p_jogador_id uuid, p_tentativa int)
returns int
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select (
    (select count(*) from public.sala_respostas
      where jogador_id = p_jogador_id and tentativa = p_tentativa)
    +
    (select count(*) from public.sala_respostas_tentativas
      where jogador_id = p_jogador_id and tentativa = p_tentativa)
  )::int;
$$;

revoke all on function private.contar_respostas(uuid, int) from public, anon, authenticated;


-- Grava a resposta da tentativa atual. Vai para sala_respostas so quando
-- a tentativa atual E a oficial - na pratica, so na 1a tentativa. Da 2a
-- em diante a oficial continua intacta em sala_respostas (o professor
-- segue vendo a nota antiga) e a nova so troca de lugar com ela no fim,
-- se ganhar (private.promover_tentativa).
create or replace function private.gravar_resposta(
  p_jogador        public.sala_jogadores,
  p_pergunta_id    uuid,
  p_index          int,
  p_alternativa_id uuid,
  p_correta        boolean,
  p_tempo_ms       int,
  p_pontos         int,
  p_pulou          boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_jogador.tentativa = p_jogador.tentativa_oficial then
    insert into public.sala_respostas (
      sala_id, jogador_id, pergunta_id, pergunta_index,
      alternativa_id, correta, tempo_ms, pontos, pulou, tentativa
    )
    values (
      p_jogador.sala_id, p_jogador.id, p_pergunta_id, p_index,
      p_alternativa_id, p_correta, p_tempo_ms, p_pontos, p_pulou, p_jogador.tentativa
    );
  else
    insert into public.sala_respostas_tentativas (
      id, sala_id, jogador_id, pergunta_id, pergunta_index,
      alternativa_id, correta, tempo_ms, pontos, pulou, tentativa
    )
    values (
      gen_random_uuid(), p_jogador.sala_id, p_jogador.id, p_pergunta_id, p_index,
      p_alternativa_id, p_correta, p_tempo_ms, p_pontos, p_pulou, p_jogador.tentativa
    );
  end if;
end;
$$;

revoke all on function private.gravar_resposta(
  public.sala_jogadores, uuid, int, uuid, boolean, int, int, boolean
) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 5. Nota oficial
-- ---------------------------------------------------------------------

-- Recalcula pontos / acertos / melhor_streak de sala_jogadores a partir
-- das tentativas FINALIZADAS, segundo o criterio da sala. Sem tentativa
-- finalizada nao mexe em nada (na 1a tentativa a nota e o placar ao
-- vivo, como sempre foi).
create or replace function private.consolidar_nota(p_jogador_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_criterio text;
  v_pontos   int;
  v_acertos  int;
  v_streak   int;
begin
  select s.criterio_nota into v_criterio
    from public.sala_jogadores sj
    join public.salas s on s.id = sj.sala_id
   where sj.id = p_jogador_id;

  if not exists (select 1 from public.sala_tentativas where jogador_id = p_jogador_id) then
    return;
  end if;

  select max(t.melhor_streak) into v_streak
    from public.sala_tentativas t
   where t.jogador_id = p_jogador_id;

  if v_criterio = 'media' then
    select round(avg(t.pontos))::int, round(avg(t.acertos))::int
      into v_pontos, v_acertos
      from public.sala_tentativas t
     where t.jogador_id = p_jogador_id;
  else
    select t.pontos, t.acertos
      into v_pontos, v_acertos
      from public.sala_tentativas t
     where t.jogador_id = p_jogador_id
     order by t.pontos desc, t.acertos desc, t.numero asc
     limit 1;
  end if;

  update public.sala_jogadores
     set pontos        = v_pontos,
         acertos       = v_acertos,
         melhor_streak = v_streak
   where id = p_jogador_id;
end;
$$;

revoke all on function private.consolidar_nota(uuid) from public, anon, authenticated;


-- Garante que sala_respostas tenha as respostas da MELHOR tentativa
-- finalizada (desempate: mais acertos, depois a mais antiga). Vale para
-- os dois criterios: com 'media' nao existe uma "tentativa media" para
-- mostrar pergunta a pergunta, entao o detalhe fica com a melhor.
create or replace function private.promover_tentativa(p_jogador_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_oficial int;
  v_melhor  int;
begin
  select tentativa_oficial into v_oficial
    from public.sala_jogadores
   where id = p_jogador_id;

  select t.numero into v_melhor
    from public.sala_tentativas t
   where t.jogador_id = p_jogador_id
   order by t.pontos desc, t.acertos desc, t.numero asc
   limit 1;

  if v_melhor is null or v_melhor = v_oficial then
    return;
  end if;

  -- a oficial antiga vai para o arquivo...
  insert into public.sala_respostas_tentativas (
    id, sala_id, jogador_id, pergunta_id, pergunta_index,
    alternativa_id, correta, tempo_ms, pontos, pulou, respondida_em, tentativa
  )
  select id, sala_id, jogador_id, pergunta_id, pergunta_index,
         alternativa_id, correta, tempo_ms, pontos, pulou, respondida_em, tentativa
    from public.sala_respostas
   where jogador_id = p_jogador_id;

  delete from public.sala_respostas where jogador_id = p_jogador_id;

  -- ...e a nova melhor sai dele
  insert into public.sala_respostas (
    id, sala_id, jogador_id, pergunta_id, pergunta_index,
    alternativa_id, correta, tempo_ms, pontos, pulou, respondida_em, tentativa
  )
  select id, sala_id, jogador_id, pergunta_id, pergunta_index,
         alternativa_id, correta, tempo_ms, pontos, pulou, respondida_em, tentativa
    from public.sala_respostas_tentativas
   where jogador_id = p_jogador_id and tentativa = v_melhor;

  delete from public.sala_respostas_tentativas
   where jogador_id = p_jogador_id and tentativa = v_melhor;

  update public.sala_jogadores
     set tentativa_oficial = v_melhor
   where id = p_jogador_id;
end;
$$;

revoke all on function private.promover_tentativa(uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 6. private.finalizar_jogador: fecha a TENTATIVA atual de um aluno.
--
-- Continua sendo o unico lugar que credita XP e continua idempotente por
-- finalizado_em (FOR UPDATE na linha do jogador). O que mudou:
--
--   * grava a tentativa em sala_tentativas;
--   * recalcula a nota oficial e promove a melhor tentativa;
--   * XP = o quanto round(nota / 10) passou de xp_creditado. Na 1a
--     tentativa xp_creditado e 0, entao a conta e a mesma de antes.
--     Com criterio 'media' a nota pode cair: o XP nao e devolvido.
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
  v_nota        int;
  v_nota_ok     int;
  v_xp_alvo     int;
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

  v_respondidas := private.contar_respostas(v_jog.id, v_jog.tentativa);

  if v_jog.finalizado_em is not null then
    select p.xp, p.nivel into v_xp_total, v_nivel
      from public.profiles p
     where p.id = v_jog.player_id;

    return jsonb_build_object(
      'ok',              true,
      'ja_finalizado',   true,
      'pontos',          v_jog.tentativa_pontos,
      'acertos',         v_jog.tentativa_acertos,
      'total_perguntas', coalesce(v_sala.total_perguntas, 0),
      'respondidas',     v_respondidas,
      'tentativa',       v_jog.tentativa,
      'max_tentativas',  v_sala.max_tentativas,
      'criterio_nota',   v_sala.criterio_nota,
      'nota_pontos',     v_jog.pontos,
      'nota_acertos',    v_jog.acertos,
      'xp_ganho',        0,
      'xp_total',        v_xp_total,
      'nivel',           v_nivel
    );
  end if;

  insert into public.sala_tentativas (
    sala_id, jogador_id, player_id, numero, pontos, acertos, melhor_streak,
    respondidas, total_perguntas, finalizada_em
  )
  values (
    v_jog.sala_id, v_jog.id, v_jog.player_id, v_jog.tentativa,
    v_jog.tentativa_pontos, v_jog.tentativa_acertos, v_jog.tentativa_melhor_streak,
    v_respondidas, coalesce(v_sala.total_perguntas, 0), now()
  )
  on conflict (jogador_id, numero) do nothing;

  -- quiz_attempts segue sendo o log do que o aluno jogou: uma linha por
  -- tentativa, com o placar daquela tentativa.
  insert into public.quiz_attempts (
    quiz_id, student_id, score, total_questions, correct_answers,
    status, pergunta_atual_index, completed_at
  )
  values (
    v_sala.quiz_id, v_jog.player_id, v_jog.tentativa_pontos,
    coalesce(v_sala.total_perguntas, 0), v_jog.tentativa_acertos,
    'concluido', v_respondidas, now()
  );

  perform private.consolidar_nota(v_jog.id);
  perform private.promover_tentativa(v_jog.id);

  select pontos, acertos into v_nota, v_nota_ok
    from public.sala_jogadores
   where id = v_jog.id;

  v_xp_alvo := greatest(0, round(v_nota / 10.0)::int);
  v_xp      := greatest(0, v_xp_alvo - v_jog.xp_creditado);

  update public.profiles
     set xp    = xp + v_xp,
         nivel = greatest(1, floor((xp + v_xp) / 500.0)::int + 1)
   where id = v_jog.player_id
  returning xp, nivel into v_xp_total, v_nivel;

  update public.sala_jogadores
     set finalizado_em = now(),
         xp_creditado  = greatest(xp_creditado, v_xp_alvo)
   where id = v_jog.id;

  return jsonb_build_object(
    'ok',              true,
    'ja_finalizado',   false,
    'pontos',          v_jog.tentativa_pontos,
    'acertos',         v_jog.tentativa_acertos,
    'total_perguntas', coalesce(v_sala.total_perguntas, 0),
    'respondidas',     v_respondidas,
    'tentativa',       v_jog.tentativa,
    'max_tentativas',  v_sala.max_tentativas,
    'criterio_nota',   v_sala.criterio_nota,
    'nota_pontos',     v_nota,
    'nota_acertos',    v_nota_ok,
    'xp_ganho',        v_xp,
    'xp_total',        v_xp_total,
    'nivel',           v_nivel
  );
end;
$$;

revoke all on function private.finalizar_jogador(uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 7. pergunta_aberta: mesma tela, agora com o bloco "tentativas".
--
-- jogador.pontos / acertos / melhor_streak passam a ser o placar da
-- TENTATIVA atual (e o que a tela de jogo e a de resultado mostram). A
-- nota oficial vai em tentativas.nota_pontos / nota_acertos.
-- jogador.congelamento_usado entra porque a tela ja o lia (e recebia
-- undefined): sem ele o botao voltava a aparecer depois de um F5.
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
  v_pode     boolean;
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

  -- Fechamento preguicoso so depois dos raises (contrato 6.1).
  if v_sala.fecha_em is not null and v_sala.fecha_em <= now() then
    perform private.fechar_sala_vencida(p_sala_id);

    select * into v_sala from public.salas where id = p_sala_id;
    select * into v_jog  from public.sala_jogadores where id = v_jog.id;
  end if;

  -- Rede de seguranca: ponteiro passou do fim sem ninguem finalizar.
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
      -- Acabaram as perguntas (o professor apagou perguntas com a sala
      -- aberta): acabou a tentativa.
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

  v_pode := v_status = 'finalizado'
            and v_sala.estado = 'aberta'
            and (v_sala.fecha_em is null or v_sala.fecha_em > now())
            and (v_sala.abre_em is null or v_sala.abre_em <= now())
            and v_jog.tentativa < v_sala.max_tentativas;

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
      'dificuldade',        v_quiz.difficulty,
      'max_tentativas',     v_sala.max_tentativas,
      'criterio_nota',      v_sala.criterio_nota
    ),
    'jogador', jsonb_build_object(
      'id',                 v_jog.id,
      'pontos',             v_jog.tentativa_pontos,
      'acertos',            v_jog.tentativa_acertos,
      'streak',             v_jog.streak,
      'melhor_streak',      v_jog.tentativa_melhor_streak,
      'pergunta_index',     v_jog.pergunta_index,
      'pulo_usado',         v_jog.pulo_usado,
      'congelamento_usado', v_jog.congelamento_usado,
      'finalizado_em',      v_jog.finalizado_em,
      'tentativa',          v_jog.tentativa
    ),
    'tentativas', jsonb_build_object(
      'atual',                v_jog.tentativa,
      'maximo',               v_sala.max_tentativas,
      'restantes',            greatest(0, v_sala.max_tentativas - v_jog.tentativa),
      'criterio_nota',        v_sala.criterio_nota,
      'nota_pontos',          v_jog.pontos,
      'nota_acertos',         v_jog.acertos,
      'pode_jogar_novamente', v_pode,
      'historico', coalesce((
        select jsonb_agg(
                 jsonb_build_object(
                   'numero',        t.numero,
                   'pontos',        t.pontos,
                   'acertos',       t.acertos,
                   'respondidas',   t.respondidas,
                   'finalizada_em', t.finalizada_em
                 )
                 order by t.numero
               )
          from public.sala_tentativas t
         where t.jogador_id = v_jog.id
      ), '[]'::jsonb)
    ),
    'pergunta', v_pergunta
  );
end;
$$;

revoke all on function public.pergunta_aberta(uuid) from public, anon;
grant execute on function public.pergunta_aberta(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- 8. responder_aberta: mesma pontuacao e mesmas guardas; muda onde o
--    placar e a resposta sao gravados.
-- ---------------------------------------------------------------------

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
  v_acerto         int;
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

  -- So DETECTA a janela vencida (contrato 6.1).
  if v_sala.estado <> 'aberta'
     or (v_sala.fecha_em is not null and v_sala.fecha_em <= now()) then
    raise exception 'Esse quiz ja foi encerrado.';
  end if;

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

  if p_pergunta_index is not null and p_pergunta_index <> v_index then
    raise exception
      'Essa nao e a sua pergunta atual. Recarregue a tela.';
  end if;

  if v_jog.pergunta_iniciada_em is null then
    raise exception 'Abra a pergunta antes de responder.';
  end if;

  if private.resposta_existe(v_jog.id, v_jog.tentativa, v_index) then
    raise exception 'Voce ja respondeu esta pergunta.';
  end if;

  select * into v_qp from private.pergunta_do_indice(v_sala.quiz_id, v_index);

  if v_qp.pergunta_id is null then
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
      'total_pontos',    v_jog.tentativa_pontos,
      'acertos',         v_jog.tentativa_acertos,
      'proximo_index',   v_index,
      'total_perguntas', v_sala.total_perguntas,
      'finalizado',      true,
      'tentativa',       v_jog.tentativa,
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
  v_ms := greatest(
    0,
    (extract(epoch from (now() - v_jog.pergunta_iniciada_em)) * 1000)::int
  );

  if p_alternativa_id is not null then
    select a.id, a.correta
      into v_alternativa_id, v_correta
      from public.alternativas a
     where a.id = p_alternativa_id and a.pergunta_id = v_qp.pergunta_id;

    v_correta := coalesce(v_correta, false);
  end if;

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

  v_acerto := case when v_correta then 1 else 0 end;

  perform private.gravar_resposta(
    v_jog, v_qp.pergunta_id, v_index, v_alternativa_id,
    v_correta, v_ms, v_pontos, false
  );

  v_proximo := v_index + 1;

  -- Na 1a tentativa a nota oficial acompanha o placar ao vivo (como
  -- sempre foi). Da 2a em diante ela so muda quando a tentativa termina.
  update public.sala_jogadores
     set tentativa_pontos        = tentativa_pontos + v_pontos,
         tentativa_acertos       = tentativa_acertos + v_acerto,
         tentativa_melhor_streak = greatest(tentativa_melhor_streak, v_streak),
         pontos        = case when tentativa = 1 then pontos + v_pontos else pontos end,
         acertos       = case when tentativa = 1 then acertos + v_acerto else acertos end,
         melhor_streak = case when tentativa = 1 then greatest(melhor_streak, v_streak)
                              else melhor_streak end,
         streak               = v_streak,
         pergunta_index       = v_proximo,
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
    'total_pontos',    v_jog.tentativa_pontos + v_pontos,
    'acertos',         v_jog.tentativa_acertos + v_acerto,
    'proximo_index',   v_proximo,
    'total_perguntas', v_sala.total_perguntas,
    'finalizado',      v_finalizado,
    'tentativa',       v_jog.tentativa,
    'xp_ganho',        v_fim -> 'xp_ganho',
    'xp_total',        v_fim -> 'xp_total',
    'nivel',           v_fim -> 'nivel'
  );
end;
$$;

revoke all on function public.responder_aberta(uuid, uuid, int) from public, anon;
grant execute on function public.responder_aberta(uuid, uuid, int) to authenticated;


-- ---------------------------------------------------------------------
-- 9. pular_questao_aberta: mesmas regras do pulo; mesma troca de onde
--    grava.
-- ---------------------------------------------------------------------

create or replace function public.pular_questao_aberta(
  p_sala_id        uuid,
  p_pergunta_index int default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala       public.salas;
  v_jog        public.sala_jogadores;
  v_qp         record;
  v_index      int;
  v_pontos     int := 0;
  v_mult       numeric := 1;
  v_proximo    int;
  v_finalizado boolean := false;
  v_fim        jsonb := null;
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

  if v_sala.estado <> 'aberta'
     or (v_sala.fecha_em is not null and v_sala.fecha_em <= now()) then
    raise exception 'Esse quiz ja foi encerrado.';
  end if;

  if v_sala.abre_em is not null and now() < v_sala.abre_em then
    raise exception 'Esse quiz ainda nao abriu.';
  end if;

  -- FOR UPDATE: dois cliques seguidos serializam e o segundo enxerga
  -- pulo_usado = true.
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

  if v_jog.pulo_usado then
    raise exception 'Voce ja usou o pulo neste quiz.';
  end if;

  v_index := v_jog.pergunta_index;

  if p_pergunta_index is not null and p_pergunta_index <> v_index then
    raise exception
      'Essa nao e a sua pergunta atual. Recarregue a tela.';
  end if;

  if v_jog.pergunta_iniciada_em is null then
    raise exception 'Abra a pergunta antes de pular.';
  end if;

  if private.resposta_existe(v_jog.id, v_jog.tentativa, v_index) then
    raise exception 'Voce ja respondeu esta pergunta.';
  end if;

  select * into v_qp from private.pergunta_do_indice(v_sala.quiz_id, v_index);

  if v_qp.pergunta_id is null then
    v_fim := private.finalizar_jogador(v_jog.id);

    return jsonb_build_object(
      'status',          'finalizado',
      'pulou',           true,
      'pontos',          0,
      'bonus_tempo',     0,
      'multiplicador',   1,
      'streak',          v_jog.streak,
      'total_pontos',    v_jog.tentativa_pontos,
      'acertos',         v_jog.tentativa_acertos,
      'proximo_index',   v_index,
      'total_perguntas', v_sala.total_perguntas,
      'finalizado',      true,
      'pulo_usado',      true,
      'tentativa',       v_jog.tentativa,
      'xp_ganho',        v_fim -> 'xp_ganho',
      'xp_total',        v_fim -> 'xp_total',
      'nivel',           v_fim -> 'nivel'
    );
  end if;

  -- Pontuacao cheia (bonus maximo), com o combo de antes do pulo.
  v_mult   := least(2.0, 1.0 + 0.2 * v_jog.streak);
  v_pontos := round((100 + 100) * v_mult)::int;

  perform private.gravar_resposta(
    v_jog, v_qp.pergunta_id, v_index, null, false, 0, v_pontos, true
  );

  v_proximo := v_index + 1;

  update public.sala_jogadores
     set tentativa_pontos     = tentativa_pontos + v_pontos,
         pontos               = case when tentativa = 1 then pontos + v_pontos else pontos end,
         streak               = 0,
         pergunta_index       = v_proximo,
         pergunta_iniciada_em = null,
         pulo_usado           = true
   where id = v_jog.id;

  if v_proximo >= v_sala.total_perguntas then
    v_fim := private.finalizar_jogador(v_jog.id);
    v_finalizado := true;
  end if;

  return jsonb_build_object(
    'status',          case when v_finalizado then 'finalizado' else 'pulada' end,
    'pulou',           true,
    'correta',         false,
    'pontos',          v_pontos,
    'bonus_tempo',     100,
    'multiplicador',   v_mult,
    'streak',          0,
    'correta_id',      null,
    'explicacao',      v_qp.explicacao,
    'tempo_ms',        0,
    'total_pontos',    v_jog.tentativa_pontos + v_pontos,
    'acertos',         v_jog.tentativa_acertos,
    'proximo_index',   v_proximo,
    'total_perguntas', v_sala.total_perguntas,
    'finalizado',      v_finalizado,
    'pulo_usado',      true,
    'tentativa',       v_jog.tentativa,
    'xp_ganho',        v_fim -> 'xp_ganho',
    'xp_total',        v_fim -> 'xp_total',
    'nivel',           v_fim -> 'nivel'
  );
end;
$$;

revoke all on function public.pular_questao_aberta(uuid, int) from public, anon;
grant execute on function public.pular_questao_aberta(uuid, int) to authenticated;


-- ---------------------------------------------------------------------
-- 10. jogar_novamente: o aluno abre a proxima tentativa.
--
-- So depois de finalizar a atual, so com a janela aberta e so enquanto
-- tentativa < max_tentativas. Zera o placar da tentativa, o ponteiro, o
-- relogio e as ajudas (pulo, cartas, congelar sao "uma vez por
-- partida", e cada tentativa e uma partida). A nota oficial NAO muda
-- aqui: o professor continua vendo a anterior ate a nova terminar.
-- ---------------------------------------------------------------------

create or replace function public.jogar_novamente(p_sala_id uuid)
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

  -- So detecta (contrato 6.1): a funcao termina em raise.
  if v_sala.estado <> 'aberta'
     or (v_sala.fecha_em is not null and v_sala.fecha_em <= now()) then
    raise exception 'Esse quiz ja foi encerrado.';
  end if;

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

  if v_jog.finalizado_em is null then
    raise exception 'Termine a tentativa atual antes de jogar de novo.';
  end if;

  if v_jog.tentativa >= v_sala.max_tentativas then
    raise exception 'Voce ja usou as % tentativas desse quiz.', v_sala.max_tentativas;
  end if;

  update public.sala_jogadores
     set tentativa                = tentativa + 1,
         pergunta_index           = 0,
         pergunta_iniciada_em     = null,
         finalizado_em            = null,
         streak                   = 0,
         tentativa_pontos         = 0,
         tentativa_acertos        = 0,
         tentativa_melhor_streak  = 0,
         pulo_usado               = false,
         cartas_usadas            = false,
         cartas_pergunta_index    = null,
         cartas_eliminadas        = '[]'::jsonb,
         congelamento_usado       = false,
         congelamento_iniciado_em = null,
         congelamento_ate         = null
   where id = v_jog.id
  returning * into v_jog;

  return jsonb_build_object(
    'ok',             true,
    'tentativa',      v_jog.tentativa,
    'max_tentativas', v_sala.max_tentativas,
    'restantes',      greatest(0, v_sala.max_tentativas - v_jog.tentativa)
  );
end;
$$;

revoke all on function public.jogar_novamente(uuid) from public, anon;
grant execute on function public.jogar_novamente(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- 11. Professor: criterio da nota e tentativas por aluno
-- ---------------------------------------------------------------------

-- Troca o criterio e recalcula a nota oficial de todo mundo que ja tem
-- tentativa finalizada. Vale com a sala aberta ou encerrada: e so uma
-- forma de LER as tentativas. XP nao e mexido (nem pago, nem devolvido).
create or replace function public.definir_criterio_nota(
  p_sala_id  uuid,
  p_criterio text
)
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
    raise exception 'So quem publicou o quiz pode mudar o criterio da nota.';
  end if;

  if p_criterio is null or p_criterio not in ('maior', 'media') then
    raise exception 'Criterio invalido. Use maior ou media.';
  end if;

  update public.salas
     set criterio_nota = p_criterio
   where id = p_sala_id;

  for v_jog in
    select sj.id
      from public.sala_jogadores sj
     where sj.sala_id = p_sala_id
       and exists (select 1 from public.sala_tentativas t where t.jogador_id = sj.id)
     order by sj.id
  loop
    perform private.consolidar_nota(v_jog.id);
    v_qtd := v_qtd + 1;
  end loop;

  return jsonb_build_object('ok', true, 'criterio_nota', p_criterio, 'recalculados', v_qtd);
end;
$$;

revoke all on function public.definir_criterio_nota(uuid, text) from public, anon;
grant execute on function public.definir_criterio_nota(uuid, text) to authenticated;


-- Complemento de detalhe_sala_professor: criterio da sala e, por aluno,
-- em que tentativa ele esta e o placar de cada tentativa finalizada.
create or replace function public.tentativas_da_sala(p_sala_id uuid)
returns jsonb
language plpgsql
stable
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

  if auth.uid() is null or v_sala.host_id <> auth.uid() then
    raise exception 'So quem publicou o quiz ve as tentativas.';
  end if;

  return jsonb_build_object(
    'criterio_nota',  v_sala.criterio_nota,
    'max_tentativas', v_sala.max_tentativas,
    'alunos', coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'player_id',       sj.player_id,
                 'tentativa_atual', sj.tentativa,
                 'em_andamento',    sj.finalizado_em is null,
                 'tentativas', coalesce((
                   select jsonb_agg(
                            jsonb_build_object(
                              'numero',        t.numero,
                              'pontos',        t.pontos,
                              'acertos',       t.acertos,
                              'respondidas',   t.respondidas,
                              'finalizada_em', t.finalizada_em
                            )
                            order by t.numero
                          )
                     from public.sala_tentativas t
                    where t.jogador_id = sj.id
                 ), '[]'::jsonb)
               )
             )
        from public.sala_jogadores sj
       where sj.sala_id = p_sala_id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.tentativas_da_sala(uuid) from public, anon;
grant execute on function public.tentativas_da_sala(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- 12. minhas_salas_abertas: quem esta refazendo continua "finalizado"
--     para o professor (tentativa > 1 implica uma tentativa ja entregue).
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
      select count(*)::int as qtd,
             count(*) filter (
               where sj.finalizado_em is not null or sj.tentativa > 1
             )::int as fin,
             avg(sj.pontos) as media_pts
        from public.sala_jogadores sj
       where sj.sala_id = s.id
    ) j on true
    left join lateral (
      select count(*)::int                           as qtd,
             count(*) filter (where sr.correta)::int as ok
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
-- 13. Vitrines: ganham minha_tentativa e max_tentativas, para o card
--     oferecer "Jogar de novo (2 de 3)". RETURNS TABLE nao muda de
--     colunas com "create or replace", dai o drop.
-- ---------------------------------------------------------------------

drop function if exists public.quizzes_da_turma(uuid);

create or replace function public.quizzes_da_turma(p_turma_id uuid)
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
  sou_anfitriao        boolean,
  minha_tentativa      int,
  max_tentativas       int
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para ver os quizzes da turma.';
  end if;

  if not private.turma_visivel(p_turma_id) then
    raise exception 'Essa turma e privada. Peca o convite ao professor.';
  end if;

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
      (s.host_id = auth.uid()),
      coalesce(eu.tentativa, 0),
      s.max_tentativas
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
    where s.turma_id = p_turma_id
      and s.modo = 'assincrono'
      and s.estado = 'aberta'
    order by s.fecha_em asc nulls last, s.created_at desc;
end;
$$;

revoke all on function public.quizzes_da_turma(uuid) from public, anon;
grant execute on function public.quizzes_da_turma(uuid) to authenticated;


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
  sou_anfitriao        boolean,
  turma_id             uuid,
  turma_nome           text,
  minha_tentativa      int,
  max_tentativas       int
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para ver os quizzes abertos.';
  end if;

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
      (s.host_id = auth.uid()),
      s.turma_id,
      tu.nome,
      coalesce(eu.tentativa, 0),
      s.max_tentativas
    from public.salas s
    join public.quizzes q on q.id = s.quiz_id
    left join public.profiles pr on pr.id = s.host_id
    left join public.turmas tu on tu.id = s.turma_id
    left join lateral (
      select count(*)::int as qtd
        from public.sala_jogadores sj
       where sj.sala_id = s.id
    ) pt on true
    left join public.sala_jogadores eu
      on eu.sala_id = s.id and eu.player_id = auth.uid()
    where s.modo = 'assincrono'
      and s.estado = 'aberta'
      and (
        s.turma_id is null
        or tu.visibilidade = 'publica'
        or s.host_id = auth.uid()
        or exists (
          select 1 from public.turma_alunos ta
           where ta.turma_id = s.turma_id and ta.aluno_id = auth.uid()
        )
      )
    order by s.fecha_em asc nulls last, s.created_at desc
    limit greatest(1, least(coalesce(p_limite, 60), 200));
end;
$$;

revoke all on function public.salas_abertas(int) from public, anon;
grant execute on function public.salas_abertas(int) to authenticated;


-- ---------------------------------------------------------------------
-- 14. Gabarito: quem respondeu a pergunta numa tentativa arquivada
--     tambem ja viu a resposta certa (responder_aberta devolve
--     correta_id). Sem este ramo, depois de uma troca de tentativa
--     oficial o aluno perderia acesso a alternativas que ja viu.
-- ---------------------------------------------------------------------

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
        join public.sala_respostas_tentativas st on st.pergunta_id = a.pergunta_id
        join public.sala_jogadores sj            on sj.id = st.jogador_id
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

notify pgrst, 'reload schema';
