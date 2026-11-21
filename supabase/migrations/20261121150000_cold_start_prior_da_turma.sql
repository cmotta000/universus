-- =====================================================================
-- ADR 005 - Cold start: o aluno sem historico parte da media da TURMA
--
-- Antes desta migration, o acerto esperado de quem ainda nao jogou era um
-- numero fixo (private.ordem_k('prior_geral') = 0,6), igual para qualquer
-- turma. Agora e o acerto medio da turma em que a sala esta.
--
-- O que muda
--   1. private.media_turma(sala): acerto das respostas validas (pulo nao
--      conta) ja dadas em TODAS as salas da mesma turma, suavizado em
--      direcao a 0,5:
--        media_turma = (acertos + k_turma * 0,5) / (respostas + k_turma)
--      Turma sem nenhuma resposta -> exatamente 0,5. Sala antiga sem turma
--      (salas.turma_id nulo) -> so as respostas da propria sala.
--   2. private.candidatos_ordem usa essa media no lugar do prior fixo:
--        geral = (acertos_aluno + k_aluno * media_turma)
--                / (respostas_aluno + k_aluno)
--      O resto da conta e o mesmo da migration 20261028120000.
--
-- O que NAO muda
--   * Aluno sem nenhuma resposta continua recebendo a ordem da turma: o
--     ajuste pessoal e peso * (geral - acerto_no_topico), e sem historico
--     os dois valem media_turma, entao o ajuste e exatamente 0.
--   * Pergunta sem historico continua partindo do rotulo (Facil 0,2,
--     Medio 0,5, Dificil 0,8 em private.prior_erro). Decisao de 2026-11-21.
--   * k_pergunta = 5 e k_aluno = 4 continuam; o valor de m sai da
--     comparacao com dados publicos (ML-FASE-FINAL, Semana 2).
--   * Mesma assinatura de candidatos_ordem; nenhuma RPC do front muda.
--   * meus_temas_estudo (perfil) continua com prior_geral: nao e uma sala,
--     entao nao tem turma.
--
-- ml/treinar_modelo_ordem.py repete esta conta no replay (MEDIA_TURMA).
-- Mudou uma, muda a outra.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Parametros novos (os antigos continuam iguais)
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
    when 'prior_geral' then 0.6   -- acerto esperado fora de uma sala (perfil)
    when 'peso_topico' then 0.6   -- quanto o topico fraco/forte pesa na ordem
    when 'ruido'       then 0.08  -- sorteio entre perguntas de dificuldade parecida
    when 'k_turma'     then 5     -- "respostas virtuais" da media da turma
    when 'prior_turma' then 0.5   -- acerto esperado de turma sem nenhuma resposta
  end
$$;

revoke all on function private.ordem_k(text) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 2. Media da turma da sala
-- ---------------------------------------------------------------------

create or replace function private.media_turma(p_sala_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with alvo as (
    select s.id as sala_id, s.turma_id from public.salas s where s.id = p_sala_id
  ), salas_turma as (
    -- Mesma turma; sala sem turma conta so ela mesma.
    select s.id
      from public.salas s, alvo
     where (alvo.turma_id is not null and s.turma_id = alvo.turma_id)
        or s.id = alvo.sala_id
  ), r as (
    select r.correta from public.sala_respostas r
     where r.sala_id in (select id from salas_turma) and not r.pulou
    union all
    select r.correta from public.sala_respostas_tentativas r
     where r.sala_id in (select id from salas_turma) and not r.pulou
  )
  select (count(*) filter (where r.correta) + private.ordem_k('k_turma') * private.ordem_k('prior_turma'))
         / (count(*) + private.ordem_k('k_turma'))
    from r
$$;

revoke all on function private.media_turma(uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 3. candidatos_ordem: igual a 20261028120000, com a media da turma no
--    lugar de prior_geral
-- ---------------------------------------------------------------------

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
    select sj.player_id, sj.sala_id, s.quiz_id, s.total_perguntas
      from public.sala_jogadores sj
      join public.salas s on s.id = sj.sala_id
     where sj.id = p_jogador_id
  ), g as (
    select (coalesce(sum(ap.acertos), 0) + private.ordem_k('k_aluno') * private.media_turma(jog.sala_id))
           / (coalesce(sum(ap.tentativas), 0) + private.ordem_k('k_aluno')) as geral
      from jog
      left join public.aluno_proficiencia ap on ap.player_id = jog.player_id
     group by jog.sala_id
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
