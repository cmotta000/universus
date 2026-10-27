-- =====================================================================
-- ADR 005 - Ordem adaptativa das perguntas (por aluno e por topico)
--
-- O que esta migration faz
--   1. Cada pergunta passa a carregar uma estatistica de acerto com
--      ESQUECIMENTO (perguntas.obs_n / obs_acertos): a cada resposta o
--      passado e multiplicado por 0,97 antes de somar a resposta nova.
--      E o que faz a dificuldade "em tempo real" acompanhar a turma
--      (ex.: o professor revisou o conteudo e a pergunta ficou facil).
--   2. Cada aluno ganha uma proficiencia por subcategoria
--      (aluno_proficiencia), atualizada a cada resposta.
--   3. A sala ganha um interruptor (salas.ordem_adaptativa, desligado por
--      padrao). Ligado, cada tentativa do aluno recebe uma ordem propria,
--      gravada em sala_ordem_perguntas: da pergunta mais facil PARA ELE
--      ate a mais dificil, com um pouco de sorteio entre as parecidas.
--   4. private.pergunta_do_indice ganha uma versao que le essa ordem. As
--      funcoes que descobrem "qual e a pergunta N do aluno" passam a usa-la.
--
-- O que NAO muda
--   * Sala com o interruptor desligado: ordem manual (quiz_perguntas.ordem),
--     exatamente como antes.
--   * Nenhuma funcao devolve alternativas.correta.
--   * Sem Machine Learning (ADR 0001 continua valendo): e contagem.
--
-- Funcoes recriadas (CREATE OR REPLACE, mesma assinatura): pergunta_aberta,
-- responder_aberta, pular_questao_aberta, congelar_tempo_aberta,
-- usar_cartas, tentativas_da_sala e private.gravar_resposta. Cada uma
-- parte da definicao vigente e muda so o necessario para usar a ordem do
-- aluno.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Parametros (um lugar so para ajustar)
-- ---------------------------------------------------------------------

create or replace function private.ordem_k(p_nome text)
returns numeric
language sql
immutable
set search_path = pg_temp
as $$
  select case p_nome
    when 'lambda'      then 0.97  -- esquecimento por resposta (janela efetiva ~33 respostas)
    when 'k_pergunta'  then 5     -- "respostas virtuais" do rotulo da pergunta
    when 'k_aluno'     then 4     -- "respostas virtuais" da media geral do aluno
    when 'prior_geral' then 0.6   -- acerto esperado de quem ainda nao jogou
    when 'peso_topico' then 0.6   -- quanto o topico fraco/forte pesa na ordem
    when 'ruido'       then 0.08  -- sorteio entre perguntas de dificuldade parecida
  end
$$;

revoke all on function private.ordem_k(text) from public, anon, authenticated;

-- Taxa de erro esperada a partir do rotulo (centro das faixas do ADR 0001:
-- p >= 0,70 facil, 0,40-0,69 medio, < 0,40 dificil).
create or replace function private.prior_erro(p_dificuldade text)
returns numeric
language sql
immutable
set search_path = public, pg_temp
as $$
  select case private.normalizar_dificuldade(p_dificuldade)
    when 'Facil'   then 0.2
    when 'Dificil' then 0.8
    else 0.5
  end
$$;

revoke all on function private.prior_erro(text) from public, anon, authenticated;

-- Chave de comparacao de topicos ("Funcoes" = "funcões " = "FUNCOES").
create or replace function private.chave_topico(p_texto text)
returns text
language sql
immutable
set search_path = pg_temp
as $$
  select nullif(
    btrim(translate(lower(coalesce(p_texto, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')),
    ''
  )
$$;

revoke all on function private.chave_topico(text) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 2. Colunas e tabelas
-- ---------------------------------------------------------------------

alter table public.salas
  add column if not exists ordem_adaptativa boolean not null default false;

comment on column public.salas.ordem_adaptativa is
  'ADR 005. Ligado: cada tentativa do aluno recebe uma ordem propria (facil -> dificil PARA ELE). Desligado: ordem manual do quiz.';

alter table public.perguntas
  add column if not exists obs_n       numeric(14,6) not null default 0,
  add column if not exists obs_acertos numeric(14,6) not null default 0;

comment on column public.perguntas.obs_n is
  'ADR 005. Respostas validas (pulo nao conta) com esquecimento exponencial: n = n * 0,97 + 1.';
comment on column public.perguntas.obs_acertos is
  'ADR 005. Acertos com o mesmo esquecimento de obs_n. Taxa de erro observada = (obs_n - obs_acertos) / obs_n.';

create table if not exists public.aluno_proficiencia (
  player_id     uuid not null references public.profiles(id) on delete cascade,
  subcategoria  text not null,
  acertos       int  not null default 0 check (acertos >= 0),
  tentativas    int  not null default 0 check (tentativas >= acertos),
  atualizado_em timestamptz not null default now(),
  primary key (player_id, subcategoria)
);

comment on table public.aluno_proficiencia is
  'ADR 005. Acertos e respostas do aluno por topico (chave = private.chave_topico). So as funcoes do jogo escrevem.';

alter table public.aluno_proficiencia enable row level security;

revoke all on public.aluno_proficiencia from anon, authenticated;
grant select on public.aluno_proficiencia to authenticated;

drop policy if exists aluno_proficiencia_select on public.aluno_proficiencia;
create policy aluno_proficiencia_select on public.aluno_proficiencia
  for select to authenticated
  using (player_id = (select auth.uid()));

create table if not exists public.sala_ordem_perguntas (
  jogador_id  uuid not null references public.sala_jogadores(id) on delete cascade,
  tentativa   int  not null check (tentativa >= 1),
  posicao     int  not null check (posicao >= 0),
  pergunta_id uuid not null references public.perguntas(id) on delete cascade,
  primary key (jogador_id, tentativa, posicao),
  unique (jogador_id, tentativa, pergunta_id)
);

comment on table public.sala_ordem_perguntas is
  'ADR 005. A ordem em que UM aluno ve as perguntas numa tentativa. Sem linhas = ordem manual do quiz. Fechada: so as funcoes do jogo leem.';

alter table public.sala_ordem_perguntas enable row level security;

-- RLS ligado e nenhuma policy: ninguem le nem escreve direto.
revoke all on public.sala_ordem_perguntas from anon, authenticated;


-- ---------------------------------------------------------------------
-- 3. Backfill a partir das respostas que ja existem
--    (mesma conta do incremento: sum(lambda^k), k = 0 na mais recente)
-- ---------------------------------------------------------------------

with r as (
  select pergunta_id, correta, respondida_em
    from public.sala_respostas where not pulou
  union all
  select pergunta_id, correta, respondida_em
    from public.sala_respostas_tentativas where not pulou
), t as (
  select pergunta_id, correta,
         row_number() over (partition by pergunta_id order by respondida_em desc) - 1 as k
    from r
), s as (
  select pergunta_id,
         sum(power(0.97, k))                                        as n,
         sum(case when correta then power(0.97, k) else 0 end)      as a
    from t
   group by pergunta_id
)
update public.perguntas p
   set obs_n = s.n, obs_acertos = s.a
  from s
 where s.pergunta_id = p.id;

with r as (
  select jogador_id, pergunta_id, correta
    from public.sala_respostas where not pulou
  union all
  select jogador_id, pergunta_id, correta
    from public.sala_respostas_tentativas where not pulou
)
insert into public.aluno_proficiencia (player_id, subcategoria, acertos, tentativas)
select sj.player_id,
       k.chave,
       count(*) filter (where r.correta)::int,
       count(*)::int
  from r
  join public.sala_jogadores sj on sj.id = r.jogador_id
  join public.salas s           on s.id  = sj.sala_id
  join public.quizzes q         on q.id  = s.quiz_id
  join public.perguntas pg      on pg.id = r.pergunta_id
 cross join lateral (
   select private.chave_topico(coalesce(nullif(btrim(pg.subcategoria), ''), q.subcategoria)) as chave
 ) k
 where k.chave is not null
 group by sj.player_id, k.chave
on conflict (player_id, subcategoria) do nothing;


-- ---------------------------------------------------------------------
-- 4. Gravacao incremental (private.gravar_resposta e o UNICO ponto por
--    onde uma resposta entra - promover_tentativa so MOVE linhas, entao
--    um trigger de INSERT contaria em dobro)
-- ---------------------------------------------------------------------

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
declare
  v_topico text;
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

  -- ADR 005: pulo nao e erro, nao entra na estatistica. Tempo esgotado
  -- (sem alternativa, sem pulo) entra como erro.
  if not coalesce(p_pulou, false) then
    update public.perguntas
       set obs_n       = obs_n * private.ordem_k('lambda') + 1,
           obs_acertos = obs_acertos * private.ordem_k('lambda')
                         + case when p_correta then 1 else 0 end
     where id = p_pergunta_id;

    select private.chave_topico(coalesce(nullif(btrim(pg.subcategoria), ''), q.subcategoria))
      into v_topico
      from public.perguntas pg
      join public.salas s   on s.id = p_jogador.sala_id
      join public.quizzes q on q.id = s.quiz_id
     where pg.id = p_pergunta_id;

    if v_topico is not null then
      insert into public.aluno_proficiencia as ap (player_id, subcategoria, acertos, tentativas)
      values (p_jogador.player_id, v_topico, case when p_correta then 1 else 0 end, 1)
      on conflict (player_id, subcategoria) do update
         set acertos       = ap.acertos + excluded.acertos,
             tentativas    = ap.tentativas + 1,
             atualizado_em = now();
    end if;
  end if;
end;
$$;

revoke all on function private.gravar_resposta(
  public.sala_jogadores, uuid, int, uuid, boolean, int, int, boolean
) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 5. A ordem do aluno
-- ---------------------------------------------------------------------

-- Gera (uma vez por tentativa) a ordem do aluno. Sem efeito quando:
--   * a sala esta com o interruptor desligado;
--   * a tentativa ja tem ordem;
--   * a tentativa ja tem respostas (interruptor ligado no meio do jogo
--     nao pode reembaralhar quem ja esta jogando: o indice mudaria de
--     pergunta e o aluno veria repetidas).
--
-- dificuldade efetiva (0 = trivial, 1 = impossivel) PARA ESTE ALUNO:
--   d_pergunta = (erros + k * erro_do_rotulo) / (n + k)      [esquecimento]
--   ajuste     = peso * (acerto_geral - acerto_no_topico)
--   d_efetiva  = clamp(d_pergunta + ajuste, 0, 1)
-- O ajuste e RELATIVO ao proprio aluno: quem e bom em tudo continua com a
-- mesma ordem; so muda a posicao dos topicos em que ele vai pior (ou
-- melhor) do que na media dele.
create or replace function private.garantir_ordem_perguntas(
  p_jogador_id uuid,
  p_tentativa  int
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_jog   public.sala_jogadores;
  v_sala  public.salas;
  v_geral numeric;
  v_kp    numeric := private.ordem_k('k_pergunta');
  v_ka    numeric := private.ordem_k('k_aluno');
  v_peso  numeric := private.ordem_k('peso_topico');
  v_ruido numeric := private.ordem_k('ruido');
begin
  -- FOR UPDATE: duas abas abrindo a pergunta ao mesmo tempo serializam
  -- aqui, e a segunda enxerga a ordem que a primeira gravou.
  select * into v_jog from public.sala_jogadores where id = p_jogador_id for update;

  if v_jog.id is null then
    return;
  end if;

  select * into v_sala from public.salas where id = v_jog.sala_id;

  if v_sala.id is null or not coalesce(v_sala.ordem_adaptativa, false) then
    return;
  end if;

  if exists (
       select 1 from public.sala_ordem_perguntas
        where jogador_id = p_jogador_id and tentativa = p_tentativa
     ) then
    return;
  end if;

  if private.contar_respostas(p_jogador_id, p_tentativa) > 0 then
    return;
  end if;

  select (coalesce(sum(ap.acertos), 0) + v_ka * private.ordem_k('prior_geral'))
         / (coalesce(sum(ap.tentativas), 0) + v_ka)
    into v_geral
    from public.aluno_proficiencia ap
   where ap.player_id = v_jog.player_id;

  insert into public.sala_ordem_perguntas (jogador_id, tentativa, posicao, pergunta_id)
  select p_jogador_id,
         p_tentativa,
         (row_number() over (order by x.d_efetiva + x.sorteio, x.pergunta_id) - 1)::int,
         x.pergunta_id
    from (
      select c.pergunta_id,
             least(1, greatest(0,
               ((c.obs_n - c.obs_acertos) + v_kp * private.prior_erro(c.dificuldade))
                 / (c.obs_n + v_kp)
               + v_peso * (v_geral
                   - (coalesce(ap.acertos, 0) + v_ka * v_geral)
                     / (coalesce(ap.tentativas, 0) + v_ka))
             )) as d_efetiva,
             random() * v_ruido as sorteio
        from (
          -- o conjunto jogado = as primeiras total_perguntas na ordem manual
          select qp.pergunta_id, pg.obs_n, pg.obs_acertos, pg.dificuldade,
                 private.chave_topico(
                   coalesce(nullif(btrim(pg.subcategoria), ''), q.subcategoria)
                 ) as topico,
                 row_number() over (order by qp.ordem, pg.created_at, qp.pergunta_id) as rn
            from public.quiz_perguntas qp
            join public.perguntas pg on pg.id = qp.pergunta_id
            join public.quizzes q    on q.id  = qp.quiz_id
           where qp.quiz_id = v_sala.quiz_id
        ) c
        left join public.aluno_proficiencia ap
               on ap.player_id = v_jog.player_id and ap.subcategoria = c.topico
       where c.rn <= greatest(1, coalesce(v_sala.total_perguntas, c.rn))
    ) x
  on conflict do nothing;
end;
$$;

revoke all on function private.garantir_ordem_perguntas(uuid, int) from public, anon, authenticated;


-- Qual pergunta esta na posicao N DESTE aluno nesta tentativa. Sem ordem
-- gravada, cai na ordem manual (a funcao de 2 argumentos, que continua
-- existindo e sem alteracao).
create or replace function private.pergunta_do_indice(
  p_quiz_id    uuid,
  p_index      int,
  p_jogador_id uuid,
  p_tentativa  int
)
returns table (
  pergunta_id  uuid,
  enunciado    text,
  explicacao   text,
  imagem_url   text,
  tempo_limite int
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  return query
  select o.pergunta_id, pg.enunciado, pg.explicacao, pg.imagem_url, qp.tempo_limite
    from public.sala_ordem_perguntas o
    join public.perguntas pg      on pg.id = o.pergunta_id
    join public.quiz_perguntas qp on qp.quiz_id = p_quiz_id and qp.pergunta_id = o.pergunta_id
   where o.jogador_id = p_jogador_id
     and o.tentativa  = p_tentativa
     and o.posicao    = greatest(0, coalesce(p_index, 0));

  -- So cai na ordem manual quando a tentativa NAO tem ordem propria. Com
  -- ordem gravada e a posicao faltando (pergunta apagada no meio do jogo),
  -- nao devolve nada: o chamador finaliza a tentativa. Cair na ordem manual
  -- aqui poderia repetir uma pergunta que o aluno ja respondeu.
  if not found and not exists (
       select 1 from public.sala_ordem_perguntas o
        where o.jogador_id = p_jogador_id and o.tentativa = p_tentativa
     ) then
    return query select * from private.pergunta_do_indice(p_quiz_id, p_index);
  end if;
end;
$$;

revoke all on function private.pergunta_do_indice(uuid, int, uuid, int) from public, anon, authenticated;


-- =====================================================================
-- 6. Funcoes do jogo recriadas (definicao vigente + uso da ordem do aluno)
-- =====================================================================

-- ---------------------------------------------------------------------
-- pergunta_aberta: a pergunta da vez vem da ordem do aluno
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
    -- ADR 005: gera a ordem do aluno no inicio da tentativa (no-op se desligado).
    perform private.garantir_ordem_perguntas(v_jog.id, v_jog.tentativa);

    select * into v_qp
      from private.pergunta_do_indice(
        v_sala.quiz_id, v_jog.pergunta_index, v_jog.id, v_jog.tentativa
      );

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


-- ---------------------------------------------------------------------
-- responder_aberta: confere a resposta contra a pergunta da ordem do aluno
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
  v_dificuldade    text;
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

  select * into v_qp
    from private.pergunta_do_indice(
      v_sala.quiz_id, v_index, v_jog.id, v_jog.tentativa
    );

  if v_qp.pergunta_id is null then
    v_fim := private.finalizar_jogador(v_jog.id);

    return jsonb_build_object(
      'status',          'finalizado',
      'correta',         false,
      'pontos',          0,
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

  select pg.dificuldade into v_dificuldade
    from public.perguntas pg
   where pg.id = v_qp.pergunta_id;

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

  -- Tempo so serve de limite; o acerto vale pela dificuldade e mais nada.
  if v_correta then
    v_pontos := private.pontos_da_dificuldade(v_dificuldade);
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
    'dificuldade',     private.normalizar_dificuldade(v_dificuldade),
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


-- ---------------------------------------------------------------------
-- pular_questao_aberta: confere a resposta contra a pergunta da ordem do aluno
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
  v_pontos      int := 0;
  v_dificuldade text;
  v_proximo     int;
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

  select * into v_qp
    from private.pergunta_do_indice(
      v_sala.quiz_id, v_index, v_jog.id, v_jog.tentativa
    );

  if v_qp.pergunta_id is null then
    v_fim := private.finalizar_jogador(v_jog.id);

    return jsonb_build_object(
      'status',          'finalizado',
      'pulou',           true,
      'pontos',          0,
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

  -- Pontuacao cheia: o valor da dificuldade da pergunta pulada.
  select pg.dificuldade into v_dificuldade
    from public.perguntas pg
   where pg.id = v_qp.pergunta_id;

  v_pontos := private.pontos_da_dificuldade(v_dificuldade);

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
    'dificuldade',     private.normalizar_dificuldade(v_dificuldade),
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


-- ---------------------------------------------------------------------
-- congelar_tempo_aberta: tempo da pergunta atual do aluno
-- ---------------------------------------------------------------------

create or replace function public.congelar_tempo_aberta(p_sala_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'private'
as $function$DECLARE
  v_jog sala_jogadores%ROWTYPE;
  v_sala salas%ROWTYPE;
  v_q record;

  v_tempo numeric;
  v_decorrido numeric;

  -- Duração fixa da ajuda
  v_duracao_segundos constant integer := 5;
BEGIN

  -- =======================================================
  -- 1. VERIFICAÇÃO DE AUTENTICAÇÃO
  -- =======================================================

  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado';
  END IF;


  -- =======================================================
  -- 2. BUSCA A SALA
  -- =======================================================

  SELECT *
  INTO v_sala
  FROM public.salas
 WHERE id = p_sala_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sala não encontrada';
  END IF;


  -- =======================================================
  -- 3. GARANTE QUE É UM QUIZ ABERTO
  -- =======================================================

  IF v_sala.modo <> 'assincrono' THEN
  RAISE EXCEPTION 'Esta sala não é um quiz aberto';
END IF;


  -- =======================================================
  -- 4. BUSCA O JOGADOR
  -- =======================================================

  SELECT *
  INTO v_jog
  FROM public.sala_jogadores
 WHERE sala_id = p_sala_id
   AND player_id = auth.uid()
 FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Jogador não encontrado na sala';
  END IF;


  -- =======================================================
  -- 5. VERIFICA SE A PARTIDA JÁ FOI FINALIZADA
  -- =======================================================

  IF v_jog.finalizado_em IS NOT NULL THEN
    RAISE EXCEPTION 'A partida já foi finalizada';
  END IF;


  -- =======================================================
  -- 6. VERIFICA SE A AJUDA JÁ FOI UTILIZADA
  -- =======================================================

  IF v_jog.congelamento_usado THEN
    RAISE EXCEPTION 'Congelar o Tempo já foi utilizado nesta partida';
  END IF;


  -- =======================================================
  -- 7. VERIFICA SE EXISTE UMA PERGUNTA ATIVA
  -- =======================================================

  IF v_jog.pergunta_iniciada_em IS NULL THEN
    RAISE EXCEPTION 'Não existe uma pergunta ativa';
  END IF;


  -- =======================================================
  -- 8. BUSCA A PERGUNTA ATUAL
  -- =======================================================

  SELECT *
    INTO v_q
    FROM private.pergunta_do_indice(
      v_sala.quiz_id,
      v_jog.pergunta_index,
      v_jog.id,
      v_jog.tentativa
    );

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pergunta atual não encontrada';
  END IF;


  -- =======================================================
  -- 9. DESCOBRE O TEMPO DA PERGUNTA
  -- =======================================================

  v_tempo := COALESCE(
    v_q.tempo_limite,
    v_sala.tempo_por_pergunta
  );


  -- =======================================================
  -- 10. VERIFICA QUANTO TEMPO JÁ PASSOU
  -- =======================================================

  v_decorrido := EXTRACT(
    EPOCH FROM (
      now() - v_jog.pergunta_iniciada_em
    )
  );


  -- Evita congelar uma pergunta que já expirou.
  IF v_decorrido > v_tempo + 1.5 THEN
    RAISE EXCEPTION 'O tempo da pergunta já expirou';
  END IF;


  -- =======================================================
  -- 11. REGISTRA O CONGELAMENTO
  -- =======================================================

  UPDATE public.sala_jogadores
   SET congelamento_usado = true,
       congelamento_iniciado_em = now(),
       congelamento_ate = now() + make_interval(
         secs => v_duracao_segundos
       )
 WHERE id = v_jog.id;


  -- =======================================================
  -- 12. RETORNO
  -- =======================================================

  RETURN jsonb_build_object(
    'ok', true,
    'duracao', v_duracao_segundos,
    'congelamento_iniciado_em', now(),
    'congelamento_ate',
      now() + make_interval(secs => v_duracao_segundos)
  );

END;$function$;


-- ---------------------------------------------------------------------
-- usar_cartas: elimina alternativas da pergunta que esta na tela
-- ---------------------------------------------------------------------

create or replace function public.usar_cartas(
  p_pergunta_index integer,
  p_quantidade integer,
  p_sala_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala public.salas;
  v_jogador public.sala_jogadores;
  v_pergunta_id uuid;
  v_quantidade integer;
  v_ids jsonb;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para usar as cartas.';
  end if;

  select * into v_jogador
    from public.sala_jogadores
   where sala_id = p_sala_id
     and player_id = auth.uid()
   for update;

  if v_jogador.id is null then
    raise exception 'Voce nao esta nesta sala.';
  end if;

  select * into v_sala
    from public.salas
   where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  if v_sala.modo is distinct from 'assincrono'
     or v_sala.estado is distinct from 'aberta'
     or (v_sala.fecha_em is not null and v_sala.fecha_em <= now())
     or v_jogador.finalizado_em is not null then
    raise exception 'O quiz nao esta aberto para ajudas.';
  end if;

  if v_jogador.cartas_usadas then
    raise exception 'A ajuda das cartas ja foi utilizada.';
  end if;

  if p_pergunta_index is distinct from v_jogador.pergunta_index then
    raise exception 'A pergunta mudou. Tente novamente.';
  end if;

  v_quantidade := greatest(0, least(coalesce(p_quantidade, 0), 3));

  -- ADR 005: a pergunta da vez DESTE aluno (antes lia a ordem manual direto,
  -- o que sortearia alternativas de outra pergunta com a ordem adaptativa).
  select pd.pergunta_id into v_pergunta_id
    from private.pergunta_do_indice(
           v_sala.quiz_id, v_jogador.pergunta_index, v_jogador.id, v_jogador.tentativa
         ) pd;

  if v_pergunta_id is null then
    raise exception 'Pergunta nao encontrada.';
  end if;

  select coalesce(jsonb_agg(sorteada.id::text), '[]'::jsonb)
    into v_ids
    from (
      select a.id
        from public.alternativas a
       where a.pergunta_id = v_pergunta_id
         and a.correta is false
       order by random()
       limit v_quantidade
    ) sorteada;

  update public.sala_jogadores
     set cartas_usadas = true,
         cartas_pergunta_index = v_jogador.pergunta_index,
         cartas_eliminadas = v_ids
   where id = v_jogador.id
     and cartas_usadas is false;

  if not found then
    raise exception 'A ajuda das cartas ja foi utilizada.';
  end if;

  return jsonb_build_object(
    'quantidade', jsonb_array_length(v_ids),
    'eliminadas', v_ids
  );
end;
$$;


-- ---------------------------------------------------------------------
-- tentativas_da_sala: devolve tambem o interruptor da ordem adaptativa
-- ---------------------------------------------------------------------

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
    'ordem_adaptativa', v_sala.ordem_adaptativa,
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



-- =====================================================================
-- 7. RPCs novas
-- =====================================================================

-- O professor liga/desliga a ordem adaptativa da sala dele. Quem ja esta
-- no meio de uma tentativa continua na ordem que tinha (ver
-- garantir_ordem_perguntas); vale a partir da proxima tentativa.
create or replace function public.definir_ordem_adaptativa(
  p_sala_id uuid,
  p_ativa   boolean
)
returns jsonb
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

  if auth.uid() is null or v_sala.host_id <> auth.uid() then
    raise exception 'So quem publicou o quiz pode mudar a ordem das perguntas.';
  end if;

  if p_ativa is null then
    raise exception 'Informe se a ordem adaptativa fica ligada ou desligada.';
  end if;

  update public.salas set ordem_adaptativa = p_ativa where id = p_sala_id;

  return jsonb_build_object('ok', true, 'ordem_adaptativa', p_ativa);
end;
$$;

revoke all on function public.definir_ordem_adaptativa(uuid, boolean) from public, anon;
grant execute on function public.definir_ordem_adaptativa(uuid, boolean) to authenticated;


-- Proficiencia do proprio aluno por topico, ja suavizada (mesma conta da
-- ordem). `desvio` > 0 = vai melhor no topico do que na media dele.
create or replace function public.minha_proficiencia()
returns table (
  subcategoria text,
  acertos      int,
  tentativas   int,
  taxa         numeric,
  desvio       numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with geral as (
    select (coalesce(sum(ap.acertos), 0) + private.ordem_k('k_aluno') * private.ordem_k('prior_geral'))
           / (coalesce(sum(ap.tentativas), 0) + private.ordem_k('k_aluno')) as g
      from public.aluno_proficiencia ap
     where ap.player_id = auth.uid()
  )
  select ap.subcategoria,
         ap.acertos,
         ap.tentativas,
         round((ap.acertos + private.ordem_k('k_aluno') * geral.g)
               / (ap.tentativas + private.ordem_k('k_aluno')), 3) as taxa,
         round((ap.acertos + private.ordem_k('k_aluno') * geral.g)
               / (ap.tentativas + private.ordem_k('k_aluno')) - geral.g, 3) as desvio
    from public.aluno_proficiencia ap, geral
   where ap.player_id = auth.uid()
   order by desvio asc, ap.tentativas desc
$$;

revoke all on function public.minha_proficiencia() from public, anon;
grant execute on function public.minha_proficiencia() to authenticated;

