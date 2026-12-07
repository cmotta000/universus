-- =====================================================================
-- ADR 0007 — Chance exibida com o rotulo calibrado pelos dados reais
--
-- Problema (producao, 2026-12-07): a chance "antes" do quiz REDES saiu
-- 17% para quem acertou 71%. As 15 perguntas estavam rotuladas Dificil,
-- e a v1 trata o rotulo como verdade: Dificil = 20% de acerto. Na
-- plataforma, as perguntas Dificil tem 65% de acerto real (86 respostas).
-- Nas 7 tentativas com chance exibida: media prevista 35%, real 67%.
--
-- Correcao: na chance EXIBIDA, o rotulo vira uma estimativa que aprende.
-- O acerto esperado de um rotulo e o acerto real de todas as perguntas
-- com esse rotulo, suavizado para o valor fixo com 20 respostas virtuais:
--
--   acerto_rotulo = (soma obs_acertos + 20 * (1 - prior_erro))
--                 / (soma obs_n       + 20)
--
-- e a dificuldade da pergunta troca o prior fixo pelo calibrado, com o
-- mesmo peso de sempre (k_pergunta). Pergunta com muitas respostas
-- proprias quase nao muda; pergunta nova parte do rotulo calibrado.
--
-- O que NAO muda: a ordem (candidatos_ordem, prior_erro, p_stat), a v2/v3
-- (p_ml), private.chance_nivel e as fotos ja gravadas (sao historico).
-- Muda: p_nivel das fotos novas e a previa da fonte v1.
-- =====================================================================

create or replace function private.acerto_rotulo(p_dificuldade text)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select (coalesce(sum(pg.obs_acertos), 0) + 20 * (1 - private.prior_erro(p_dificuldade)))
         / (coalesce(sum(pg.obs_n), 0) + 20)
    from public.perguntas pg
   where pg.dificuldade = p_dificuldade
$$;

-- Mesma conta de private.chance_nivel, com d_pergunta recalculado com o
-- rotulo calibrado: d' = d + k (erro_calibrado - prior_erro) / (obs_n + k).
create or replace function private.chance_exibida(
  p_d_pergunta  numeric,
  p_dificuldade text,
  p_obs_n       numeric,
  p_taxa_topico numeric
)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select private.chance_nivel(
           least(1, greatest(0,
             p_d_pergunta
             + private.ordem_k('k_pergunta')
               * ((1 - private.acerto_rotulo(p_dificuldade)) - private.prior_erro(p_dificuldade))
               / (coalesce(p_obs_n, 0) + private.ordem_k('k_pergunta')))),
           p_taxa_topico)
$$;

revoke all on function private.acerto_rotulo(text) from public, anon, authenticated;
revoke all on function private.chance_exibida(numeric, text, numeric, numeric) from public, anon, authenticated;

-- Copias das versoes mais recentes, trocando chance_nivel por chance_exibida:
--   preencher_p_nivel (20261207120000) e probabilidade_acerto_previa (20261208120000).

create or replace function private.preencher_p_nivel()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.p_nivel is null then
    select round(private.chance_exibida(k.d_pergunta, k.dificuldade, k.obs_n, k.taxa_topico), 5)
      into new.p_nivel
      from private.candidatos_ordem(new.jogador_id) k
     where k.pergunta_id = new.pergunta_id;
  end if;
  return new;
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
           case when v_modelo.id is null then private.chance_exibida(k.d_pergunta, k.dificuldade, k.obs_n, k.taxa_topico)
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

notify pgrst, 'reload schema';
