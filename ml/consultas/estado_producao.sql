-- =====================================================================
-- Estado do ML em producao (ML-FASE-FINAL, item 0.2)
--
-- SO LEITURA: e uma unica consulta SELECT, que nao grava nada. (Sem
-- begin/rollback de proposito: o SQL Editor mostra o resultado da ultima
-- instrucao, e um rollback no fim deixaria a tela vazia.)
--
-- Como rodar no projeto UNIVERSUS:
--   Painel do Supabase > SQL Editor > cole o arquivo inteiro > Run.
--   O editor mostra uma tabela so: indicador | valor | detalhe.
--
-- O que responde
--   * quantas respostas validas existem (o treino pede >= 500);
--   * quantos alunos estao ativos;
--   * quantas salas usam a ordem adaptativa;
--   * se ha modelo em sombra e quantas previsoes ele ja registrou;
--   * quais migrations do ML ja foram aplicadas.
-- =====================================================================

with r as (
  select r.jogador_id, r.tentativa, r.pergunta_id, r.correta, r.respondida_em
    from public.sala_respostas r where not r.pulou
  union all
  select r.jogador_id, r.tentativa, r.pergunta_id, r.correta, r.respondida_em
    from public.sala_respostas_tentativas r where not r.pulou
), ra as (
  select r.*, sj.player_id
    from r join public.sala_jogadores sj on sj.id = r.jogador_id
), ml as (
  select version, name from supabase_migrations.schema_migrations
   where version in ('20261027190000', '20261028120000', '20261108120000', '20261121150000')
)
select ord, indicador, valor, detalhe from (
  select 1 as ord, 'respostas validas (total)' as indicador,
         count(*)::text as valor,
         'pulo nao conta; o treino exige >= 500' as detalhe
    from ra
  union all
  select 2, 'respostas validas (30 dias)', count(*)::text, 'desde ' || (current_date - 30)::text
    from ra where ra.respondida_em >= now() - interval '30 days'
  union all
  select 3, 'taxa de acerto geral', coalesce(round(avg(case when ra.correta then 1 else 0 end), 4)::text, '-'),
         'media de todas as respostas validas'
    from ra
  union all
  select 4, 'periodo das respostas',
         coalesce(min(ra.respondida_em)::date::text || ' a ' || max(ra.respondida_em)::date::text, '-'), ''
    from ra
  union all
  select 5, 'alunos ativos (total)', count(distinct ra.player_id)::text, 'com pelo menos 1 resposta valida'
    from ra
  union all
  select 6, 'alunos ativos (30 dias)', count(distinct ra.player_id)::text, ''
    from ra where ra.respondida_em >= now() - interval '30 days'
  union all
  select 7, 'perguntas respondidas', count(distinct ra.pergunta_id)::text, 'perguntas com pelo menos 1 resposta valida'
    from ra
  union all
  select 8, 'salas com ordem_adaptativa', count(*)::text,
         count(*) filter (where s.estado = 'aberta')::text || ' abertas, de ' ||
         (select count(*) from public.salas)::text || ' salas no total'
    from public.salas s where s.ordem_adaptativa
  union all
  select 9, 'tentativas com ordem propria', count(distinct (o.jogador_id, o.tentativa))::text,
         'linhas em sala_ordem_perguntas: ' || count(*)::text
    from public.sala_ordem_perguntas o
  union all
  select 10, 'modelos em modelo_ordem', count(*)::text,
         coalesce(string_agg(m.versao || ' (' || m.modo || ')', ', ' order by m.treinado_em desc), 'nenhum')
    from public.modelo_ordem m
  union all
  select 11, 'modelo em sombra agora',
         coalesce((select m.versao from public.modelo_ordem m where m.modo = 'sombra'), 'nenhum'), ''
  union all
  select 12, 'previsoes na sombra', count(*)::text,
         count(distinct (s.jogador_id, s.tentativa))::text || ' tentativas observadas'
    from public.sala_ordem_sombra s
  union all
  select 13, 'respostas casadas com a sombra', count(*)::text,
         'o que relatorio_modelo_sombra() usa para Brier e log loss'
    from public.sala_ordem_sombra s
    join r on r.jogador_id = s.jogador_id and r.tentativa = s.tentativa and r.pergunta_id = s.pergunta_id
  union all
  select 14, 'migrations do ML aplicadas', count(*)::text || ' de 4',
         coalesce(string_agg(ml.version, ', ' order by ml.version), 'nenhuma')
    from ml
) t
order by ord;
