-- =====================================================================
-- ADR 0007 — Chance de acerto ANTES de o aluno começar ("prévia")
--
-- Até aqui o professor só via a chance depois que o aluno abria a 1ª
-- pergunta: é quando private.registrar_sombra tira a foto oficial
-- (sala_ordem_sombra), a que valida o modelo. Agora ele também vê uma
-- PRÉVIA, calculada na hora, para os alunos da turma da sala que ainda
-- não começaram.
--
-- A prévia é só exibição:
--   - não grava nada e não entra na validação do modelo (essa continua
--     sendo a foto do início da tentativa);
--   - usa exatamente a mesma conta de private.candidatos_ordem, com o
--     aluno + a sala no lugar do sala_jogadores (que só existe depois que
--     ele entra). ml/tests/chance_previa.sql confere que as duas batem.
--
-- Aditiva: 1 função private nova e 1 RPC pública nova. Nada existente
-- muda. Mesmas regras da probabilidade_acerto_sala: só dono ou professor
-- com quem a sala foi compartilhada (private.pode_ver_sala); aluno nunca.
-- =====================================================================


-- Pedido do professor: ver a chance do modelo (v2 em sombra) por padrão,
-- não a v1. Continua com o selo "em validação" até a promoção (ADR 0005),
-- e o dono pode voltar para a v1 na tela (definir_fonte_chance).
alter table public.salas alter column chance_acerto_fonte set default 'v2_experimental';
update public.salas set chance_acerto_fonte = 'v2_experimental' where chance_acerto_fonte = 'v1';


-- Mesma conta de private.candidatos_ordem (20261121150000), mas a partir
-- de (sala, aluno). Mantenha as duas iguais.
create or replace function private.candidatos_previa(p_sala_id uuid, p_player_id uuid)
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
    select p_player_id as player_id, s.id as sala_id, s.quiz_id, s.total_perguntas
      from public.salas s
     where s.id = p_sala_id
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

revoke all on function private.candidatos_previa(uuid, uuid) from public, anon, authenticated;


-- Prévia por aluno x pergunta: alunos da turma da sala + quem já entrou.
-- `ja_iniciou` diz se já existe a foto oficial (aí a tela usa a foto).
-- `ordem` e `enunciado` deixam a tela montar o card de uma pergunta que
-- ainda não teve resposta (o detalhe da sala só lista as respondidas).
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

  -- v2 só se a sala pediu e houver modelo; senão a prévia é v1.
  if v_fonte <> 'v1' then
    select * into v_modelo from public.modelo_ordem where modo = 'sombra';
  end if;

  return query
  with alunos as (
    -- Quem já entrou fica com o nome usado na sala.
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
           case when v_modelo.id is null then 1 - k.d_efetiva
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
