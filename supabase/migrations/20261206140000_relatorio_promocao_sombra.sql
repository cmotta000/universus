-- =====================================================================
-- ADR 0007 / ADR 0005 - Relatorio de promocao da v2 com alunos reais
--
-- Le private.sombra_resultado (snapshot x resposta valida) e calcula,
-- por modelo em sombra, n, AUC, Brier e log loss da v1 e da v2 e o
-- status dos tres criterios de promocao propostos na ADR 0005:
--
--   volume    >= 500 respostas reais casadas com a sombra
--   ganho     Brier v2 < Brier v1 sem log loss pior, em 2 relatorios
--             semanais seguidos: avaliado com os dados ate o inicio
--             desta semana (segunda 00:00 UTC) E com os dados ate agora
--   paridade  o modelo foi treinado com a mesma conta de features do
--             banco: modelo_ordem.metricas->>'conta_features' igual a
--             ultima migration que mudou as features (20261121150000).
--             Modelos antigos sem essa chave (ex.: o sintetico de
--             2026-10-28, treinado antes do cold start) ficam em "nao".
--
-- Veredito: 'apto a promover' so com os tres; senao 'ainda nao promover'.
-- Promover continua sendo um passo explicito e separado (ADR 0007, F6).
--
-- AUC = Mann-Whitney com posto medio nos empates. Nada aqui grava.
-- =====================================================================

create or replace function private.metricas_sombra(p_ate timestamptz)
returns table (
  modelo_id  uuid,
  respostas  bigint,
  taxa       numeric,
  auc_v1     numeric,
  auc_v2     numeric,
  brier_v1   numeric,
  brier_v2   numeric,
  logloss_v1 numeric,
  logloss_v2 numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with x as (
    select r.modelo_id, r.p_v1, r.p_v2, r.acertou
      from private.sombra_resultado r
     where r.respondida_em < p_ate
  ), longo as (
    select x.modelo_id, 'v1' as f, least(0.999, greatest(0.001, x.p_v1)) as p, x.acertou as y from x
    union all
    select x.modelo_id, 'v2', least(0.999, greatest(0.001, x.p_v2)), x.acertou from x
  ), rk as (
    select l.*,
           rank() over (partition by l.modelo_id, l.f order by l.p)
             + (count(*) over (partition by l.modelo_id, l.f, l.p) - 1) / 2.0 as posto
      from longo l
  ), m as (
    select rk.modelo_id, rk.f, count(*) as n, avg(rk.y) as taxa,
           case when sum(rk.y) = 0 or sum(1 - rk.y) = 0 then null
                else (sum(rk.posto) filter (where rk.y = 1) - sum(rk.y) * (sum(rk.y) + 1) / 2.0)
                     / (sum(rk.y) * sum(1 - rk.y)) end as auc,
           avg((rk.p - rk.y) ^ 2) as brier,
           avg(-(rk.y * ln(rk.p) + (1 - rk.y) * ln(1 - rk.p))) as logloss
      from rk
     group by rk.modelo_id, rk.f
  )
  select a.modelo_id, a.n, round(a.taxa, 4),
         round(a.auc, 4), round(b.auc, 4),
         round(a.brier, 4), round(b.brier, 4),
         round(a.logloss, 4), round(b.logloss, 4)
    from m a
    join m b on b.modelo_id = a.modelo_id and b.f = 'v2'
   where a.f = 'v1'
$$;

revoke all on function private.metricas_sombra(timestamptz) from public, anon, authenticated;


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
           coalesce(m.metricas ->> 'conta_features' = '20261121150000', false) as paridade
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

revoke all on function private.relatorio_promocao() from public, anon, authenticated;
