-- =====================================================================
-- ADR 0007 — Chance de acerto considerando o NÍVEL DO ALUNO
--
-- Problema (visto com turma real): a chance exibida seguia só o rótulo
-- da pergunta (Fácil 80% / Médio 50% / Difícil 20%). O histórico do
-- aluno só entrava como "tópico x geral dele" (0,6·(geral − taxa_topico)),
-- que dá zero para quem só jogou um tópico. Um aluno com 15/15 e outro
-- com 0/15 recebiam a mesma chance. A v2 sintética reproduz isso.
--
-- Nova estimativa exibida (fonte 'v1', "pelo nível do aluno"), em log-odds:
--
--   logit(p) = logit(1 − d_pergunta) + logit(taxa_topico)
--
--   - 1 − d_pergunta: chance de um aluno médio (rótulo + respostas reais
--     da pergunta, a mesma conta de candidatos_ordem);
--   - taxa_topico: acerto do aluno no tópico, já suavizado para o geral
--     dele e, sem histórico, para a média da turma (cold start). Um aluno
--     de 50% não mexe na chance; acima de 50% ela sobe, abaixo desce.
--
-- O que NÃO muda: a ordem das perguntas (candidatos_ordem, p_stat,
-- posicao_*), a v2 (p_ml) e o relatório de promoção, que seguem
-- comparando p_stat x p_ml. A estimativa nova vai numa coluna própria
-- (p_nivel), preenchida por trigger no mesmo instante da foto.
--
-- Aditiva: 1 coluna anulável, 2 funções private, 1 trigger, e
-- create or replace das 2 RPCs de exibição (mesma assinatura).
-- =====================================================================


alter table public.sala_ordem_sombra
  add column if not exists p_nivel numeric(6,5);

comment on column public.sala_ordem_sombra.p_nivel is
  'ADR 0007. Chance exibida ao professor (fonte v1): logit(1-d_pergunta) + logit(taxa_topico), no inicio da tentativa. Null nas fotos anteriores a 20261207120000.';


create or replace function private.chance_nivel(p_d_pergunta numeric, p_taxa_topico numeric)
returns numeric
language sql
immutable
set search_path = pg_temp
as $$
  select 1 / (1 + exp(-(
           ln(q / (1 - q)) + ln(t / (1 - t))
         )))
    from (select least(0.99, greatest(0.01, 1 - p_d_pergunta)) as q,
                 least(0.99, greatest(0.01, p_taxa_topico))    as t) v
$$;

revoke all on function private.chance_nivel(numeric, numeric) from public, anon, authenticated;


-- Preenche p_nivel na hora da foto (registrar_sombra continua igual).
create or replace function private.preencher_p_nivel()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.p_nivel is null then
    select round(private.chance_nivel(k.d_pergunta, k.taxa_topico), 5)
      into new.p_nivel
      from private.candidatos_ordem(new.jogador_id) k
     where k.pergunta_id = new.pergunta_id;
  end if;
  return new;
end;
$$;

revoke all on function private.preencher_p_nivel() from public, anon, authenticated;

drop trigger if exists sala_ordem_sombra_p_nivel on public.sala_ordem_sombra;
create trigger sala_ordem_sombra_p_nivel
  before insert on public.sala_ordem_sombra
  for each row execute function private.preencher_p_nivel();


-- A estimativa pelo nível do aluno volta a ser a exibida por padrão: a v2
-- sintética ainda não considera o aluno (ADR 0007, revisão 2026-12-06).
-- O dono pode trocar para a v2 na tela.
alter table public.salas alter column chance_acerto_fonte set default 'v1';
update public.salas set chance_acerto_fonte = 'v1' where chance_acerto_fonte = 'v2_experimental';


-- "Depois": foto do início da tentativa. v1 = p_nivel (foto antiga sem
-- ele cai no p_stat). Resto igual a 20261206130000.
create or replace function public.probabilidade_acerto_sala(
  p_sala_id     uuid,
  p_pergunta_id uuid default null
)
returns table (
  aluno_id          uuid,
  nome              text,
  pergunta_id       uuid,
  tentativa         int,
  p_acerto          numeric,
  faixa             text,
  origem            text,
  exibir_percentual boolean,
  n_hist            int,
  cold_start        boolean,
  media_esperada    numeric,
  resultado         text,
  previsto_em       timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_fonte text;
  v_pct   boolean;
begin
  if auth.uid() is null or not private.pode_ver_sala(p_sala_id) then
    raise exception 'Essa sala nao e sua.' using errcode = '42501';
  end if;

  select s.chance_acerto_fonte into v_fonte from public.salas s where s.id = p_sala_id;
  v_pct := private.chance_exibe_percentual(v_fonte);

  return query
  with snap as (
    select distinct on (s.jogador_id, s.pergunta_id)
           s.jogador_id, s.tentativa, s.pergunta_id, s.p_stat, s.p_ml, s.p_nivel,
           s.n_hist, s.cold_start, s.criado_em, sj.player_id, sj.nome
      from public.sala_ordem_sombra s
      join public.sala_jogadores sj on sj.id = s.jogador_id
     where sj.sala_id = p_sala_id
       and (p_pergunta_id is null or s.pergunta_id = p_pergunta_id)
     order by s.jogador_id, s.pergunta_id, s.tentativa desc
  ), r as (
    select jogador_id, tentativa, pergunta_id, correta, pulou from public.sala_respostas
     where sala_id = p_sala_id
    union all
    select jogador_id, tentativa, pergunta_id, correta, pulou from public.sala_respostas_tentativas
     where sala_id = p_sala_id
  ), x as (
    select snap.*,
           case when v_fonte = 'v1' then coalesce(snap.p_nivel, snap.p_stat) else snap.p_ml end as p,
           case when r.jogador_id is null then 'pendente'
                when r.pulou then 'pulou'
                when r.correta then 'acertou'
                else 'errou' end as res
      from snap
      left join r on r.jogador_id = snap.jogador_id
                 and r.tentativa = snap.tentativa
                 and r.pergunta_id = snap.pergunta_id
  )
  select x.player_id, x.nome, x.pergunta_id, x.tentativa,
         round(x.p, 4),
         private.faixa_chance(x.p),
         case v_fonte when 'v1' then 'v1' when 'v2' then 'v2' else 'v2-experimental' end,
         v_pct,
         x.n_hist, x.cold_start,
         round(avg(x.p) over (partition by x.pergunta_id), 4),
         x.res,
         x.criado_em
    from x
   order by x.pergunta_id, x.p, x.nome;
end;
$$;

revoke all on function public.probabilidade_acerto_sala(uuid, uuid) from public, anon;
grant execute on function public.probabilidade_acerto_sala(uuid, uuid) to authenticated;


-- "Antes": prévia calculada agora. v1 = chance_nivel (mesma conta da
-- foto). Resto igual a 20261206150000.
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
                else private.prever_acerto(
                       v_modelo.coeficientes, k.d_pergunta, k.dificuldade, k.obs_n,
                       k.geral, k.taxa_topico, k.tent_topico)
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

notify pgrst, 'reload schema';
