-- =====================================================================
-- ADR 0007 - Chance de acerto, camada B (EXIBICAO para o professor)
--
-- O que esta migration faz
--   1. salas.chance_acerto_fonte: de onde vem a chance exibida na sala.
--        'v1'              estatistica da ordem adaptativa (PADRAO)
--        'v2_experimental' modelo em sombra, com selo "em validacao"
--        'v2'              modelo promovido (so depois do criterio da
--                          ADR 0005; troca por UPDATE, sem deploy)
--   2. private.calibracao_sombra(fonte): previsto x observado por decil
--      nas respostas reais da sombra (private.sombra_resultado).
--   3. private.chance_exibe_percentual(fonte): so mostra percentual se a
--      calibracao for conhecida e boa; senao a tela mostra so a faixa.
--   4. public.probabilidade_acerto_sala(sala, pergunta): o que o
--      professor ve. LE O SNAPSHOT (nunca recalcula depois que a
--      tentativa abriu). Dono da sala ou professor com quem ela foi
--      compartilhada (private.pode_ver_sala).
--   5. public.definir_fonte_chance(sala, fonte): so o dono; recusa 'v2'
--      enquanto a v2 nao for promovida.
--
-- O que NAO muda
--   * Aluno nao ve nada disso: as RPCs barram quem nao pode ver a sala.
--   * Nenhuma funcao devolve alternativas.correta.
--   * candidatos_ordem, prever_acerto e a ordem servida: intactos.
-- =====================================================================

alter table public.salas
  add column if not exists chance_acerto_fonte text not null default 'v1';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'salas_chance_acerto_fonte_check') then
    alter table public.salas add constraint salas_chance_acerto_fonte_check
      check (chance_acerto_fonte in ('v1', 'v2_experimental', 'v2'));
  end if;
end;
$$;

comment on column public.salas.chance_acerto_fonte is
  'ADR 0007. Fonte da chance de acerto exibida ao professor: v1 (padrao), v2_experimental (selo em validacao) ou v2 (so apos promocao).';


-- ---------------------------------------------------------------------
-- Calibracao da sombra (respostas reais)
-- ---------------------------------------------------------------------

create or replace function private.calibracao_sombra(p_fonte text)
returns table (decil int, n bigint, previsto numeric, observado numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with x as (
    select case when p_fonte = 'v1' then r.p_v1 else r.p_v2 end as p, r.acertou
      from private.sombra_resultado r
  ), d as (
    select ntile(10) over (order by x.p) as decil, x.p, x.acertou from x
  )
  select d.decil, count(*), round(avg(d.p), 4), round(avg(d.acertou), 4)
    from d
   group by d.decil
   order by d.decil
$$;

revoke all on function private.calibracao_sombra(text) from public, anon, authenticated;

-- Percentual so com calibracao conhecida: >= 500 respostas reais casadas
-- e, em todo decil com >= 30 respostas, |previsto - observado| <= 0,10.
-- Sem isso, a tela mostra so a faixa (baixa/media/alta). Limiares
-- provisorios: revisar com os numeros reais (ml/saida/calibracao.md).
create or replace function private.chance_exibe_percentual(p_fonte text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(c.n), 0) >= 500
     and coalesce(bool_and(abs(c.previsto - c.observado) <= 0.10) filter (where c.n >= 30), false)
    from private.calibracao_sombra(p_fonte) c
$$;

revoke all on function private.chance_exibe_percentual(text) from public, anon, authenticated;

create or replace function private.faixa_chance(p numeric)
returns text
language sql
immutable
set search_path = pg_temp
as $$
  select case when p is null then null
              when p < 0.4 then 'baixa'
              when p < 0.7 then 'media'
              else 'alta' end
$$;

revoke all on function private.faixa_chance(numeric) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- RPC do professor
-- ---------------------------------------------------------------------

-- Uma linha por (aluno, pergunta) da tentativa mais recente que tem
-- snapshot. resultado: 'pendente' | 'acertou' | 'errou' | 'pulou'
-- (tempo esgotado = errou). Ordem: pergunta, menor chance primeiro.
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
           s.jogador_id, s.tentativa, s.pergunta_id, s.p_stat, s.p_ml,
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
           case when v_fonte = 'v1' then snap.p_stat else snap.p_ml end as p,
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


create or replace function public.definir_fonte_chance(p_sala_id uuid, p_fonte text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not exists (
       select 1 from public.salas s where s.id = p_sala_id and s.host_id = auth.uid()
     ) then
    raise exception 'Essa sala nao e sua.' using errcode = '42501';
  end if;

  if p_fonte = 'v2' then
    raise exception 'A v2 ainda nao foi promovida (criterio da ADR 0005). Use v2_experimental.'
      using errcode = '22023';
  end if;

  if p_fonte not in ('v1', 'v2_experimental') then
    raise exception 'Fonte invalida: %', p_fonte using errcode = '22023';
  end if;

  update public.salas set chance_acerto_fonte = p_fonte where id = p_sala_id;
  return p_fonte;
end;
$$;

revoke all on function public.definir_fonte_chance(uuid, text) from public, anon;
grant execute on function public.definir_fonte_chance(uuid, text) to authenticated;
