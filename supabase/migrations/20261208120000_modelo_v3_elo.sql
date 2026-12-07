-- =====================================================================
-- Modelo v3 em sombra: Elo + recencia + acerto do topico
--
-- A v2 (20261028120000) usa 6 features. A v3 soma tres, todas calculaveis
-- na foto do inicio da tentativa, como as outras:
--   elo                theta do aluno - beta da pergunta. Elo/Rasch online:
--                      p = sigmoide(theta - beta); depois de cada resposta
--                      theta += K_a (y - p), beta -= K_q (y - p), com
--                      K = elo_a / (1 + elo_b * n). Beta inicial = logit do
--                      erro esperado pelo rotulo (Facil 0,2 ... Dificil 0,8).
--   recencia           media movel exponencial (alfa) dos acertos do aluno;
--                      sem resposta, a media da turma (cold start).
--   facilidade_topico  acerto de todos no topico, suavizado para 0,5 (k).
--
-- Espelho exato de ml/treinar_modelo_ordem.py (montar_exemplos, v3=True);
-- parametros escolhidos em ml/experimento_features.py (fatia de validacao
-- do ASSISTments). Paridade em ml/tests/paridade.py.
--
-- O que NAO muda:
--   * a ordem que o aluno ve (v1) e a v2: um modelo sem a chave w.elo
--     continua em private.prever_acerto, igual a antes;
--   * assinatura de qualquer funcao usada pelo front.
-- O jogo nao depende da v3: private.atualizar_estado_v3 transforma erro
-- em WARNING. Backfill no fim: refaz o estado a partir do historico.
-- =====================================================================

-- Estado ---------------------------------------------------------------

alter table public.perguntas
  add column if not exists elo_beta double precision,
  add column if not exists elo_n    int not null default 0;

create table if not exists public.aluno_modelo (
  player_id     uuid primary key references public.profiles(id) on delete cascade,
  elo_theta     double precision not null default 0,
  elo_n         int not null default 0,
  recencia      double precision,
  atualizado_em timestamptz not null default now()
);

create table if not exists public.topico_estatistica (
  topico    text primary key,
  acertos   int not null default 0 check (acertos >= 0),
  respostas int not null default 0 check (respostas >= acertos)
);

-- So as funcoes security definer leem e gravam: sem policy, sem grant.
alter table public.aluno_modelo enable row level security;
alter table public.topico_estatistica enable row level security;
revoke all on table public.aluno_modelo, public.topico_estatistica from anon, authenticated;

-- Parametros e contas -------------------------------------------------

create or replace function private.v3_k(p_nome text)
returns double precision
language sql
immutable
set search_path = pg_temp
as $$
  select case p_nome
    when 'elo_a'    then 0.4  -- passo do Elo para quem tem 0 respostas
    when 'elo_b'    then 0.2  -- quanto o passo encolhe a cada resposta
    when 'alfa'     then 0.3  -- peso da resposta mais nova na recencia
    when 'k_topico' then 5    -- "respostas virtuais" de 0,5 no topico
  end
$$;

create or replace function private.sigmoide(z double precision)
returns double precision
language sql
immutable
set search_path = pg_temp
as $$
  select 1 / (1 + exp(-least(30, greatest(-30, z))))
$$;

create or replace function private.beta_inicial(p_dificuldade text)
returns double precision
language sql
immutable
set search_path = public, pg_temp
as $$
  select private.logit(private.prior_erro(p_dificuldade))::double precision
$$;

-- Atualiza o estado da v3 depois de uma resposta valida (pulo nao chega
-- aqui). Mesma ordem do replay: le theta e beta, calcula o erro, grava.
create or replace function private.atualizar_estado_v3(
  p_player_id   uuid,
  p_pergunta_id uuid,
  p_topico      text,
  p_acertou     boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_y     double precision := case when p_acertou then 1 else 0 end;
  v_theta double precision;
  v_na    int;
  v_rec   double precision;
  v_beta  double precision;
  v_nq    int;
  v_erro  double precision;
begin
  select am.elo_theta, am.elo_n, am.recencia
    into v_theta, v_na, v_rec
    from public.aluno_modelo am
   where am.player_id = p_player_id
     for update;

  select coalesce(pg.elo_beta, private.beta_inicial(pg.dificuldade)), pg.elo_n
    into v_beta, v_nq
    from public.perguntas pg
   where pg.id = p_pergunta_id
     for update;

  if v_nq is null then
    return;
  end if;

  v_theta := coalesce(v_theta, 0);
  v_na    := coalesce(v_na, 0);
  v_erro  := v_y - private.sigmoide(v_theta - v_beta);

  insert into public.aluno_modelo as am (player_id, elo_theta, elo_n, recencia)
  values (
    p_player_id,
    v_theta + private.v3_k('elo_a') / (1 + private.v3_k('elo_b') * v_na) * v_erro,
    v_na + 1,
    case when v_rec is null then v_y
         else (1 - private.v3_k('alfa')) * v_rec + private.v3_k('alfa') * v_y end
  )
  on conflict (player_id) do update
     set elo_theta     = excluded.elo_theta,
         elo_n         = excluded.elo_n,
         recencia      = excluded.recencia,
         atualizado_em = now();

  update public.perguntas
     set elo_beta = v_beta - private.v3_k('elo_a') / (1 + private.v3_k('elo_b') * v_nq) * v_erro,
         elo_n    = v_nq + 1
   where id = p_pergunta_id;

  if p_topico is not null then
    insert into public.topico_estatistica as te (topico, acertos, respostas)
    values (p_topico, v_y::int, 1)
    on conflict (topico) do update
       set acertos   = te.acertos + excluded.acertos,
           respostas = te.respostas + 1;
  end if;
exception when others then
  raise warning 'modelo v3: estado nao atualizado (pergunta %): %', p_pergunta_id, sqlerrm;
end;
$$;

-- Regressao logistica com as 9 features de FEATURES_V3 (mesma ordem e
-- nomes). As 6 primeiras sao exatamente as de private.prever_acerto.
create or replace function private.prever_acerto_v3(
  p_coef        jsonb,
  p_player_id   uuid,
  p_sala_id     uuid,
  p_pergunta_id uuid,
  p_d_pergunta  numeric,
  p_dificuldade text,
  p_obs_n       numeric,
  p_geral       numeric,
  p_taxa_topico numeric,
  p_tent_topico int
)
returns numeric
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  w       jsonb := p_coef -> 'w';
  v_theta double precision;
  v_rec   double precision;
  v_beta  double precision;
  v_top   text;
  v_ft    double precision;
  v_z     double precision;
begin
  select am.elo_theta, am.recencia into v_theta, v_rec
    from public.aluno_modelo am where am.player_id = p_player_id;

  v_theta := coalesce(v_theta, 0);
  v_rec   := coalesce(v_rec, private.media_turma(p_sala_id)::double precision);

  select coalesce(pg.elo_beta, private.beta_inicial(pg.dificuldade)),
         private.chave_topico(coalesce(nullif(btrim(pg.subcategoria), ''), q.subcategoria))
    into v_beta, v_top
    from public.perguntas pg
    join public.salas s   on s.id = p_sala_id
    join public.quizzes q on q.id = s.quiz_id
   where pg.id = p_pergunta_id;

  v_ft := 0.5;
  if v_top is not null then
    select (te.acertos + private.v3_k('k_topico') * 0.5) / (te.respostas + private.v3_k('k_topico'))
      into v_ft
      from public.topico_estatistica te where te.topico = v_top;
    v_ft := coalesce(v_ft, 0.5);
  end if;

  v_z := (p_coef ->> 'intercepto')::double precision
       + (w ->> 'facilidade_pergunta')::double precision * private.logit(1 - p_d_pergunta)::double precision
       + (w ->> 'habilidade_geral')::double precision    * private.logit(p_geral)::double precision
       + (w ->> 'desvio_topico')::double precision       * (private.logit(p_taxa_topico) - private.logit(p_geral))::double precision
       + (w ->> 'log_n_pergunta')::double precision      * ln(1 + p_obs_n)::double precision
       + (w ->> 'log_n_topico')::double precision        * ln(1 + p_tent_topico)::double precision
       + (w ->> 'facilidade_rotulo')::double precision   * private.logit(1 - private.prior_erro(p_dificuldade))::double precision
       + (w ->> 'elo')::double precision                 * (v_theta - coalesce(v_beta, private.beta_inicial(p_dificuldade)))
       + (w ->> 'recencia')::double precision            * private.logit(v_rec::numeric)::double precision
       + (w ->> 'facilidade_topico')::double precision   * private.logit(v_ft::numeric)::double precision;

  return private.sigmoide(v_z)::numeric;
end;
$$;

-- Um ponto so para quem usa o modelo em sombra: coeficientes com w.elo
-- sao v3; os outros seguem na v2, sem mudanca nenhuma.
create or replace function private.prever_ml(
  p_coef        jsonb,
  p_player_id   uuid,
  p_sala_id     uuid,
  p_pergunta_id uuid,
  p_d_pergunta  numeric,
  p_dificuldade text,
  p_obs_n       numeric,
  p_geral       numeric,
  p_taxa_topico numeric,
  p_tent_topico int
)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when (p_coef -> 'w') ? 'elo' then
      private.prever_acerto_v3(p_coef, p_player_id, p_sala_id, p_pergunta_id, p_d_pergunta,
                               p_dificuldade, p_obs_n, p_geral, p_taxa_topico, p_tent_topico)
    else
      private.prever_acerto(p_coef, p_d_pergunta, p_dificuldade, p_obs_n, p_geral, p_taxa_topico, p_tent_topico)
  end
$$;

revoke all on function private.v3_k(text) from public, anon, authenticated;
revoke all on function private.sigmoide(double precision) from public, anon, authenticated;
revoke all on function private.beta_inicial(text) from public, anon, authenticated;
revoke all on function private.atualizar_estado_v3(uuid, uuid, text, boolean) from public, anon, authenticated;
revoke all on function private.prever_acerto_v3(jsonb, uuid, uuid, uuid, numeric, text, numeric, numeric, numeric, int)
  from public, anon, authenticated;
revoke all on function private.prever_ml(jsonb, uuid, uuid, uuid, numeric, text, numeric, numeric, numeric, int)
  from public, anon, authenticated;

-- Quem grava e quem le --------------------------------------------------
-- Copias das versoes mais recentes, com so estas mudancas:
--   gravar_resposta (20261108120000): chama atualizar_estado_v3;
--   registrar_sombra (20261206120000): p_ml via prever_ml;
--   probabilidade_acerto_previa (20261207120000): p via prever_ml;
--   relatorio_promocao (20261206140000): paridade aceita a conta da v3.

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

    -- v3 (20261208120000): Elo do aluno e da pergunta, recencia do aluno e
    -- acerto do topico. Nunca levanta erro (o jogo nao depende disso).
    perform private.atualizar_estado_v3(p_jogador.player_id, p_pergunta_id, v_topico, coalesce(p_correta, false));

    if v_topico is not null then
      insert into public.aluno_proficiencia as ap (player_id, subcategoria, acertos, tentativas)
      values (p_jogador.player_id, v_topico, case when p_correta then 1 else 0 end, 1)
      on conflict (player_id, subcategoria) do update
         set acertos       = ap.acertos + excluded.acertos,
             tentativas    = ap.tentativas + 1,
             atualizado_em = now();
    end if;

    -- ADR 005 v1.1: errou (ou estourou o tempo) -> a proxima do mesmo
    -- topico sobe para a posicao seguinte. Sem ordem propria, nao faz nada.
    if not coalesce(p_correta, false) and v_topico is not null then
      perform private.reforcar_topico(p_jogador, p_pergunta_id, p_index);
    end if;
  end if;
end;
$$;

create or replace function private.registrar_sombra(p_jogador_id uuid, p_tentativa int)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_modelo public.modelo_ordem;
  v_n_hist int;
  v_media  numeric;
  v_player uuid;
  v_sala   uuid;
begin
  select * into v_modelo from public.modelo_ordem where modo = 'sombra';

  if v_modelo.id is null then
    return;
  end if;

  if exists (
       select 1 from public.sala_ordem_sombra
        where jogador_id = p_jogador_id and tentativa = p_tentativa
     ) then
    return;
  end if;

  if private.contar_respostas(p_jogador_id, p_tentativa) > 0 then
    return;
  end if;

  select coalesce(sum(ap.tentativas), 0)::int, private.media_turma(sj.sala_id), sj.player_id, sj.sala_id
    into v_n_hist, v_media, v_player, v_sala
    from public.sala_jogadores sj
    left join public.aluno_proficiencia ap on ap.player_id = sj.player_id
   where sj.id = p_jogador_id
   group by sj.sala_id, sj.player_id;

  insert into public.sala_ordem_sombra (
    jogador_id, tentativa, pergunta_id, modelo_id,
    posicao_ml, posicao_stat, p_ml, p_stat,
    n_hist, cold_start, media_turma
  )
  select p_jogador_id, p_tentativa, x.pergunta_id, v_modelo.id,
         (row_number() over (order by x.p_ml desc, x.pergunta_id) - 1)::int,
         (row_number() over (order by x.d_efetiva, x.pergunta_id) - 1)::int,
         round(x.p_ml, 5),
         round(1 - x.d_efetiva, 5),
         v_n_hist,
         v_n_hist = 0,
         round(v_media, 5)
    from (
      select c.pergunta_id, c.d_efetiva,
             private.prever_ml(
               v_modelo.coeficientes, v_player, v_sala, c.pergunta_id,
               c.d_pergunta, c.dificuldade, c.obs_n, c.geral, c.taxa_topico, c.tent_topico
             ) as p_ml
        from private.candidatos_ordem(p_jogador_id) c
    ) x
  on conflict do nothing;
exception when others then
  raise warning 'ADR 005 sombra: modelo % falhou: %', v_modelo.versao, sqlerrm;
end;
$$;

create or replace function public.probabilidade_acerto_previa(
  p_sala_id     uuid,
  p_pergunta_id uuid default null
)
returns table (
  aluno_id          uuid,
  nome              text,
  pergunta_id       uuid,
  ordem             int,
  enunciado         text,
  p_acerto          numeric,
  faixa             text,
  origem            text,
  exibir_percentual boolean,
  n_hist            int,
  cold_start        boolean,
  media_esperada    numeric,
  ja_iniciou        boolean,
  calculado_em      timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_fonte  text;
  v_pct    boolean;
  v_modelo public.modelo_ordem;
begin
  if auth.uid() is null or not private.pode_ver_sala(p_sala_id) then
    raise exception 'Essa sala nao e sua.' using errcode = '42501';
  end if;

  select s.chance_acerto_fonte into v_fonte from public.salas s where s.id = p_sala_id;
  v_pct := private.chance_exibe_percentual(v_fonte);

  if v_fonte <> 'v1' then
    select * into v_modelo from public.modelo_ordem where modo = 'sombra';
  end if;

  return query
  with alunos as (
    select distinct on (a.player_id) a.player_id, a.nome
      from (
        select sj.player_id, sj.nome, 0 as prioridade
          from public.sala_jogadores sj
         where sj.sala_id = p_sala_id
        union all
        select ta.aluno_id, pr.name, 1
          from public.salas s
          join public.turma_alunos ta on ta.turma_id = s.turma_id
          join public.profiles pr     on pr.id = ta.aluno_id
         where s.id = p_sala_id
      ) a
     order by a.player_id, a.prioridade
  ), hist as (
    select a.player_id, coalesce(sum(ap.tentativas), 0)::int as n
      from alunos a
      left join public.aluno_proficiencia ap on ap.player_id = a.player_id
     group by a.player_id
  ), iniciou as (
    select distinct sj.player_id
      from public.sala_jogadores sj
      join public.sala_ordem_sombra so on so.jogador_id = sj.id
     where sj.sala_id = p_sala_id
  ), x as (
    select a.player_id, a.nome, k.pergunta_id,
           case when v_modelo.id is null then private.chance_nivel(k.d_pergunta, k.taxa_topico)
                else private.prever_ml(
                       v_modelo.coeficientes, a.player_id, p_sala_id, k.pergunta_id,
                       k.d_pergunta, k.dificuldade, k.obs_n, k.geral, k.taxa_topico, k.tent_topico)
           end as p
      from alunos a
     cross join lateral private.candidatos_previa(p_sala_id, a.player_id) k
     where p_pergunta_id is null or k.pergunta_id = p_pergunta_id
  )
  select x.player_id, x.nome, x.pergunta_id,
         qp.ordem, pg.enunciado,
         round(x.p, 4),
         private.faixa_chance(x.p),
         case when v_modelo.id is null then 'v1'
              when v_fonte = 'v2' then 'v2'
              else 'v2-experimental' end,
         v_pct,
         h.n, h.n = 0,
         round(avg(x.p) over (partition by x.pergunta_id), 4),
         i.player_id is not null,
         now()
    from x
    join hist h on h.player_id = x.player_id
    join public.perguntas pg on pg.id = x.pergunta_id
    join public.salas s on s.id = p_sala_id
    join public.quiz_perguntas qp on qp.quiz_id = s.quiz_id and qp.pergunta_id = x.pergunta_id
    left join iniciou i on i.player_id = x.player_id
   order by qp.ordem, x.p, x.nome;
end;
$$;

revoke all on function public.probabilidade_acerto_previa(uuid, uuid) from public, anon;
grant execute on function public.probabilidade_acerto_previa(uuid, uuid) to authenticated;

create or replace function private.relatorio_promocao()
returns table (
  versao            text,
  modo              text,
  respostas         bigint,
  taxa_acerto       numeric,
  auc_v1            numeric,
  auc_v2            numeric,
  brier_v1          numeric,
  brier_v2          numeric,
  dif_brier         numeric,
  logloss_v1        numeric,
  logloss_v2        numeric,
  dif_logloss       numeric,
  crit_volume       boolean,
  crit_ganho_semana_passada boolean,
  crit_ganho_agora  boolean,
  crit_paridade     boolean,
  veredito          text,
  linha_md          text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with agora as (
    select * from private.metricas_sombra(now())
  ), antes as (
    select * from private.metricas_sombra(date_trunc('week', now()))
  ), c as (
    select m.versao, m.modo, m.treinado_em, a.*,
           a.respostas >= 500 as volume,
           coalesce(b.brier_v2 < b.brier_v1 and b.logloss_v2 <= b.logloss_v1 and b.respostas >= 500, false) as ganho_antes,
           coalesce(a.brier_v2 < a.brier_v1 and a.logloss_v2 <= a.logloss_v1, false) as ganho_agora,
           coalesce(m.metricas ->> 'conta_features' in ('20261121150000', '20261208120000'), false) as paridade
      from agora a
      join public.modelo_ordem m on m.id = a.modelo_id
      left join antes b on b.modelo_id = a.modelo_id
  )
  select c.versao, c.modo, c.respostas, c.taxa,
         c.auc_v1, c.auc_v2, c.brier_v1, c.brier_v2, c.brier_v2 - c.brier_v1,
         c.logloss_v1, c.logloss_v2, c.logloss_v2 - c.logloss_v1,
         c.volume, c.ganho_antes, c.ganho_agora, c.paridade,
         case when c.volume and c.ganho_antes and c.ganho_agora and c.paridade
              then 'apto a promover' else 'ainda nao promover' end,
         format('| %s | %s | %s | %s | %s | %s | %s | %s | %s/%s/%s → %s |',
                to_char(current_date, 'YYYY-MM-DD'), c.versao, c.respostas,
                replace(c.brier_v2::text, '.', ','), replace(c.brier_v1::text, '.', ','),
                replace(c.logloss_v2::text, '.', ','), replace(c.logloss_v1::text, '.', ','),
                case when c.ganho_agora then 'sim' else 'não' end,
                'volume ' || case when c.volume then 'ok' else 'não' end,
                '2 semanas ' || case when c.ganho_antes and c.ganho_agora then 'ok' else 'não' end,
                'paridade ' || case when c.paridade then 'ok' else 'não' end,
                case when c.volume and c.ganho_antes and c.ganho_agora and c.paridade
                     then 'apto a promover' else 'ainda não promover' end)
    from c
   order by c.treinado_em desc
$$;

-- Backfill ----------------------------------------------------------------
-- Refaz o estado da v3 a partir do historico, na mesma ordem do replay de
-- ml/treinar_modelo_ordem.py (eventos_db). Idempotente: zera antes.
do $$
declare
  r record;
begin
  update public.perguntas set elo_beta = null, elo_n = 0 where elo_beta is not null or elo_n <> 0;
  delete from public.aluno_modelo;
  delete from public.topico_estatistica;

  for r in
    select sj.player_id, x.pergunta_id, coalesce(x.correta, false) as correta,
           private.chave_topico(coalesce(nullif(btrim(pg.subcategoria), ''), q.subcategoria)) as topico
      from (select jogador_id, tentativa, pergunta_id, correta, pulou, respondida_em from public.sala_respostas
            union all
            select jogador_id, tentativa, pergunta_id, correta, pulou, respondida_em from public.sala_respostas_tentativas) x
      join public.sala_jogadores sj on sj.id = x.jogador_id
      join public.salas s           on s.id  = sj.sala_id
      join public.quizzes q         on q.id  = s.quiz_id
      join public.perguntas pg      on pg.id = x.pergunta_id
     where not coalesce(x.pulou, false)
     order by x.respondida_em, x.jogador_id, x.tentativa
  loop
    perform private.atualizar_estado_v3(r.player_id, r.pergunta_id, r.topico, r.correta);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
