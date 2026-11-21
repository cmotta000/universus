-- =====================================================================
-- Relatorio semanal da sombra (ML-FASE-FINAL, Semana 2, item 3)
--
-- Uma unica consulta SELECT: nao grava nada. Rode uma vez por semana no
-- projeto UNIVERSUS: Painel do Supabase > SQL Editor > cole o arquivo >
-- Run.
--
-- E a mesma conta de public.relatorio_modelo_sombra() (migration
-- 20261028120000), repetida aqui porque a funcao so responde para
-- professor logado, e no SQL Editor nao ha usuario logado. Mudou a
-- funcao, mude aqui. Logado como professor no app, o resultado e o mesmo
-- de: select * from public.relatorio_modelo_sombra();
--
-- A coluna `linha_md` vem no formato da tabela de
-- docs/decisoes/0005-acompanhamento-sombra.md: copie e cole no fim dela
-- (troque o "—" da observacao se quiser comentar algo).
--
-- Ganhou? = "sim" quando o modelo tem Brier E log loss menores que a v1.
-- =====================================================================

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
), rel as (
  select x.versao, x.modo, x.treinado_em, count(*) as respostas,
         round(avg(x.y), 4) as taxa_acerto,
         round(avg((x.pm - x.y) ^ 2), 4) as brier_modelo,
         round(avg((x.ps - x.y) ^ 2), 4) as brier_v1,
         round(avg(-(x.y * ln(x.pm) + (1 - x.y) * ln(1 - x.pm))), 4) as logloss_modelo,
         round(avg(-(x.y * ln(x.ps) + (1 - x.y) * ln(1 - x.ps))), 4) as logloss_v1
    from x
   group by x.versao, x.modo, x.treinado_em
)
select rel.versao, rel.modo, rel.respostas, rel.taxa_acerto,
       rel.brier_modelo, rel.brier_v1, rel.logloss_modelo, rel.logloss_v1,
       g.ganhou,
       format('| %s | %s | %s | %s | %s | %s | %s | %s | — |',
              to_char(current_date, 'YYYY-MM-DD'), rel.versao, rel.respostas,
              replace(rel.brier_modelo::text, '.', ','), replace(rel.brier_v1::text, '.', ','),
              replace(rel.logloss_modelo::text, '.', ','), replace(rel.logloss_v1::text, '.', ','),
              g.ganhou) as linha_md
  from rel
 cross join lateral (
   select case when rel.brier_modelo < rel.brier_v1 and rel.logloss_modelo < rel.logloss_v1
               then 'sim' else 'não' end as ganhou
 ) g
 order by rel.treinado_em desc;
