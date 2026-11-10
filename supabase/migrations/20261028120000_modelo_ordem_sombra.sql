-- =====================================================================
-- ADR 005 v2 - Modelo de ML da ordem, em SOMBRA
--
-- O que esta migration faz
--   1. Guarda os coeficientes de um modelo treinado OFFLINE
--      (ml/treinar_modelo_ordem.py) em public.modelo_ordem. O banco nao
--      treina nada: so aplica uma regressao logistica.
--   2. Em toda tentativa que comeca, se houver um modelo em modo
--      'sombra', grava em sala_ordem_sombra o que o modelo preveria
--      (probabilidade de acerto e posicao) ao lado do que a estatistica
--      da v1 preve. Vale para todas as salas, com a chave ligada ou nao.
--   3. relatorio_modelo_sombra() compara as duas previsoes com as
--      respostas reais (Brier e log loss).
--
-- O que NAO muda
--   * A ordem que o aluno ve continua sendo a da v1 (estatistica). O
--     modelo so observa. Promover o modelo exige outra migration.
--   * Erro no modelo nunca derruba o jogo: registrar_sombra engole a
--     excecao e so emite um WARNING.
--
-- garantir_ordem_perguntas e recriada para ler os candidatos de
-- private.candidatos_ordem, a mesma funcao que alimenta a sombra: a
-- previsao "estatistica" registrada e exatamente a que ordena o aluno.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Tabelas
-- ---------------------------------------------------------------------

create table if not exists public.modelo_ordem (
  id           uuid primary key default gen_random_uuid(),
  versao       text not null unique,
  modo         text not null default 'sombra' check (modo in ('desligado', 'sombra')),
  -- {"intercepto": n, "w": {<feature>: n, ...}}; as features sao as de
  -- private.prever_acerto e do treino (ml/treinar_modelo_ordem.py).
  coeficientes jsonb not null check (
    coeficientes ? 'intercepto'
    and (coeficientes -> 'w') ?& array[
      'facilidade_pergunta', 'habilidade_geral', 'desvio_topico',
      'log_n_pergunta', 'log_n_topico', 'facilidade_rotulo'
    ]
  ),
  metricas     jsonb not null default '{}'::jsonb,
  treinado_em  timestamptz not null default now()
);

comment on table public.modelo_ordem is
  'ADR 005 v2. Coeficientes do modelo de ordem treinado offline. No maximo um em modo sombra. Fechada: so as funcoes do jogo leem.';

-- No maximo um modelo observando por vez.
create unique index if not exists modelo_ordem_um_em_sombra
  on public.modelo_ordem ((true)) where modo = 'sombra';

alter table public.modelo_ordem enable row level security;
revoke all on public.modelo_ordem from anon, authenticated;

create table if not exists public.sala_ordem_sombra (
  jogador_id   uuid not null references public.sala_jogadores(id) on delete cascade,
  tentativa    int  not null check (tentativa >= 1),
  pergunta_id  uuid not null references public.perguntas(id) on delete cascade,
  modelo_id    uuid not null references public.modelo_ordem(id) on delete cascade,
  posicao_ml   int  not null,
  posicao_stat int  not null,
  p_ml         numeric(6,5) not null,
  p_stat       numeric(6,5) not null,
  criado_em    timestamptz not null default now(),
  primary key (jogador_id, tentativa, pergunta_id)
);

comment on table public.sala_ordem_sombra is
  'ADR 005 v2. Previsao do modelo (p_ml) e da estatistica v1 (p_stat) no inicio de cada tentativa. So observacao: nao muda o jogo.';

create index if not exists sala_ordem_sombra_modelo on public.sala_ordem_sombra (modelo_id);

alter table public.sala_ordem_sombra enable row level security;
revoke all on public.sala_ordem_sombra from anon, authenticated;


-- ---------------------------------------------------------------------
-- 2. Candidatos da tentativa (uma fonte so para v1 e sombra)
-- ---------------------------------------------------------------------

-- O conjunto jogado (as primeiras total_perguntas na ordem manual) com os
-- numeros que a v1 usa. d_efetiva e a dificuldade da v1 PARA ESTE ALUNO.
create or replace function private.candidatos_ordem(p_jogador_id uuid)
returns table (
  pergunta_id  uuid,
  dificuldade  text,
  d_pergunta   numeric,
  obs_n        numeric,
  geral        numeric,
  taxa_topico  numeric,
  tent_topico  int,
  d_efetiva    numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with jog as (
    select sj.player_id, s.quiz_id, s.total_perguntas
      from public.sala_jogadores sj
      join public.salas s on s.id = sj.sala_id
     where sj.id = p_jogador_id
  ), g as (
    select (coalesce(sum(ap.acertos), 0) + private.ordem_k('k_aluno') * private.ordem_k('prior_geral'))
           / (coalesce(sum(ap.tentativas), 0) + private.ordem_k('k_aluno')) as geral
      from public.aluno_proficiencia ap, jog
     where ap.player_id = jog.player_id
  ), c as (
    select qp.pergunta_id, pg.obs_n, pg.obs_acertos, pg.dificuldade,
           private.chave_topico(coalesce(nullif(btrim(pg.subcategoria), ''), q.subcategoria)) as topico,
           row_number() over (order by qp.ordem, pg.created_at, qp.pergunta_id) as rn
      from jog
      join public.quiz_perguntas qp on qp.quiz_id = jog.quiz_id
      join public.perguntas pg      on pg.id = qp.pergunta_id
      join public.quizzes q         on q.id  = qp.quiz_id
  ), d as (
    select c.pergunta_id, c.dificuldade, c.obs_n, g.geral,
           ((c.obs_n - c.obs_acertos) + private.ordem_k('k_pergunta') * private.prior_erro(c.dificuldade))
             / (c.obs_n + private.ordem_k('k_pergunta')) as d_pergunta,
           (coalesce(ap.acertos, 0) + private.ordem_k('k_aluno') * g.geral)
             / (coalesce(ap.tentativas, 0) + private.ordem_k('k_aluno')) as taxa_topico,
           coalesce(ap.tentativas, 0) as tent_topico
      from c
     cross join g
     cross join jog
      left join public.aluno_proficiencia ap
             on ap.player_id = jog.player_id and ap.subcategoria = c.topico
     where c.rn <= greatest(1, coalesce(jog.total_perguntas, c.rn))
  )
  select d.pergunta_id, d.dificuldade, d.d_pergunta, d.obs_n, d.geral, d.taxa_topico, d.tent_topico,
         least(1, greatest(0, d.d_pergunta + private.ordem_k('peso_topico') * (d.geral - d.taxa_topico)))
    from d
$$;

revoke all on function private.candidatos_ordem(uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 3. O modelo
-- ---------------------------------------------------------------------

create or replace function private.logit(p numeric)
returns numeric
language sql
immutable
set search_path = pg_temp
as $$
  select ln(least(0.999, greatest(0.001, p)) / (1 - least(0.999, greatest(0.001, p))))
$$;

revoke all on function private.logit(numeric) from public, anon, authenticated;

-- Regressao logistica com as MESMAS features de ml/treinar_modelo_ordem.py.
-- Mudou uma aqui, muda la (e vice-versa).
create or replace function private.prever_acerto(
  p_coef        jsonb,
  p_d_pergunta  numeric,
  p_dificuldade text,
  p_obs_n       numeric,
  p_geral       numeric,
  p_taxa_topico numeric,
  p_tent_topico int
)
returns numeric
language sql
immutable
set search_path = public, pg_temp
as $$
  select 1 / (1 + exp(-least(30, greatest(-30,
           (p_coef ->> 'intercepto')::numeric
         + (p_coef -> 'w' ->> 'facilidade_pergunta')::numeric * private.logit(1 - p_d_pergunta)
         + (p_coef -> 'w' ->> 'habilidade_geral')::numeric    * private.logit(p_geral)
         + (p_coef -> 'w' ->> 'desvio_topico')::numeric       * (private.logit(p_taxa_topico) - private.logit(p_geral))
         + (p_coef -> 'w' ->> 'log_n_pergunta')::numeric      * ln(1 + p_obs_n)
         + (p_coef -> 'w' ->> 'log_n_topico')::numeric        * ln(1 + p_tent_topico)
         + (p_coef -> 'w' ->> 'facilidade_rotulo')::numeric   * private.logit(1 - private.prior_erro(p_dificuldade))
         ))))
$$;

revoke all on function private.prever_acerto(jsonb, numeric, text, numeric, numeric, numeric, int)
  from public, anon, authenticated;


-- Registra a previsao do modelo em sombra (uma vez por tentativa, antes
-- da primeira resposta). Nunca levanta erro.
create or replace function private.registrar_sombra(p_jogador_id uuid, p_tentativa int)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_modelo public.modelo_ordem;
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

  insert into public.sala_ordem_sombra (
    jogador_id, tentativa, pergunta_id, modelo_id,
    posicao_ml, posicao_stat, p_ml, p_stat
  )
  select p_jogador_id, p_tentativa, x.pergunta_id, v_modelo.id,
         (row_number() over (order by x.p_ml desc, x.pergunta_id) - 1)::int,
         (row_number() over (order by x.d_efetiva, x.pergunta_id) - 1)::int,
         round(x.p_ml, 5),
         round(1 - x.d_efetiva, 5)
    from (
      select c.pergunta_id, c.d_efetiva,
             private.prever_acerto(
               v_modelo.coeficientes, c.d_pergunta, c.dificuldade, c.obs_n,
               c.geral, c.taxa_topico, c.tent_topico
             ) as p_ml
        from private.candidatos_ordem(p_jogador_id) c
    ) x
  on conflict do nothing;
exception when others then
  raise warning 'ADR 005 sombra: modelo % falhou: %', v_modelo.versao, sqlerrm;
end;
$$;

revoke all on function private.registrar_sombra(uuid, int) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 4. garantir_ordem_perguntas: registra a sombra e le os candidatos da
--    funcao comum (mesma regra da migration 20261027190000)
-- ---------------------------------------------------------------------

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
  v_ruido numeric := private.ordem_k('ruido');
begin
  -- FOR UPDATE: duas abas abrindo a pergunta ao mesmo tempo serializam
  -- aqui, e a segunda enxerga a ordem que a primeira gravou.
  select * into v_jog from public.sala_jogadores where id = p_jogador_id for update;

  if v_jog.id is null then
    return;
  end if;

  -- v2: o modelo observa todas as tentativas, com a chave ligada ou nao.
  perform private.registrar_sombra(p_jogador_id, p_tentativa);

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

  insert into public.sala_ordem_perguntas (jogador_id, tentativa, posicao, pergunta_id)
  select p_jogador_id,
         p_tentativa,
         (row_number() over (order by x.d_efetiva + x.sorteio, x.pergunta_id) - 1)::int,
         x.pergunta_id
    from (
      select c.pergunta_id, c.d_efetiva, random() * v_ruido as sorteio
        from private.candidatos_ordem(p_jogador_id) c
    ) x
  on conflict do nothing;
end;
$$;

revoke all on function private.garantir_ordem_perguntas(uuid, int) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 5. Relatorio: modelo x estatistica nas respostas reais
-- ---------------------------------------------------------------------

-- Brier (erro quadratico da probabilidade; menor e melhor) e log loss
-- de cada modelo que ja observou alguma tentativa. Pulo nao conta.
-- So professor chama; devolve so agregados.
create or replace function public.relatorio_modelo_sombra()
returns table (
  versao        text,
  modo          text,
  respostas     bigint,
  taxa_acerto   numeric,
  brier_modelo  numeric,
  brier_v1      numeric,
  logloss_modelo numeric,
  logloss_v1    numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with r as (
    select jogador_id, tentativa, pergunta_id, correta from public.sala_respostas where not pulou
    union all
    select jogador_id, tentativa, pergunta_id, correta from public.sala_respostas_tentativas where not pulou
  ), x as (
    select m.versao, m.modo, m.treinado_em,
           case when r.correta then 1 else 0 end as y,
           least(0.999, greatest(0.001, s.p_ml))   as pm,
           least(0.999, greatest(0.001, s.p_stat)) as ps
      from public.sala_ordem_sombra s
      join r on r.jogador_id = s.jogador_id and r.tentativa = s.tentativa and r.pergunta_id = s.pergunta_id
      join public.modelo_ordem m on m.id = s.modelo_id
  )
  select x.versao, x.modo, count(*),
         round(avg(x.y), 4),
         round(avg((x.pm - x.y) ^ 2), 4),
         round(avg((x.ps - x.y) ^ 2), 4),
         round(avg(-(x.y * ln(x.pm) + (1 - x.y) * ln(1 - x.pm))), 4),
         round(avg(-(x.y * ln(x.ps) + (1 - x.y) * ln(1 - x.ps))), 4)
    from x
   where exists (
     select 1 from public.profiles p where p.id = auth.uid() and p.role = 'professor'
   )
   group by x.versao, x.modo, x.treinado_em
   order by x.treinado_em desc
$$;

revoke all on function public.relatorio_modelo_sombra() from public, anon;
grant execute on function public.relatorio_modelo_sombra() to authenticated;
