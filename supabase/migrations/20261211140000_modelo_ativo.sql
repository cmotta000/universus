-- =====================================================================
-- ADR 005 / ADR 0007: o modelo de ML sai da sombra e fica ATIVO.
--
-- Ate aqui o modelo ja ordenava (20261211130000), mas continuava com o
-- rotulo 'sombra', e a chance de acerto que o professor ve vinha da v1
-- estatistica em 29 das 30 salas ('v2' era recusada ate a promocao).
--
--   1. modelo_ordem.modo aceita 'ativo'. Ha no maximo um modelo vigente
--      (ativo ou sombra). O modelo vigente (v3-db) passa a 'ativo'.
--   2. Modelo ativo sempre ordena; em sombra, so com ordena = true.
--   3. As funcoes que liam o modelo em sombra (foto da tentativa, previa
--      da chance) leem o modelo vigente, ativo ou sombra. A foto continua
--      em sala_ordem_sombra (o nome da tabela fica; e o registro de cada
--      tentativa, usado pelo relatorio e pelo treino).
--   4. Chance de acerto do professor: 'v2' (modelo de ML, sem selo de
--      validacao) e aceita quando ha modelo ativo, vira o padrao das salas
--      novas e e aplicada a todas as salas. O dono ainda pode voltar para
--      a v1.
--   5. A v1 estatistica fica so como reserva: se o modelo falhar, a ordem
--      cai nela e o jogo continua.
-- =====================================================================

-- 1. Modo ativo e um modelo vigente por vez
alter table public.modelo_ordem drop constraint if exists modelo_ordem_modo_check;
alter table public.modelo_ordem
  add constraint modelo_ordem_modo_check check (modo in ('desligado', 'sombra', 'ativo'));

drop index if exists public.modelo_ordem_um_em_sombra;
create unique index if not exists modelo_ordem_um_vigente
  on public.modelo_ordem ((true)) where modo in ('sombra', 'ativo');

update public.modelo_ordem set modo = 'ativo', ordena = true where modo = 'sombra';

comment on column public.modelo_ordem.modo is
  'ativo: ordena as perguntas e e a chance de acerto do professor (v2). sombra: so observa (ordena se ordena = true). desligado: historico.';


-- 2. Chance do professor pelo modelo em todas as salas
alter table public.salas alter column chance_acerto_fonte set default 'v2';
update public.salas set chance_acerto_fonte = 'v2' where chance_acerto_fonte <> 'v2';


-- 3. registrar_sombra: igual a 20261208120000, lendo o modelo vigente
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
  select * into v_modelo from public.modelo_ordem where modo in ('ativo', 'sombra');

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


-- 4. garantir_ordem_perguntas: igual a 20261211130000; modelo ativo sempre ordena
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

  -- O modelo observa todas as tentativas, com a chave ligada ou nao. A
  -- foto que ele grava aqui (sala_ordem_sombra) e o que ordena abaixo.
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

  -- Modelo ativo (ou em sombra marcado para ordenar), com a foto desta tentativa cobrindo todas as
  -- perguntas: ordem pela chance prevista (mais facil primeiro).
  if exists (
       select 1
         from public.modelo_ordem m
         join public.sala_ordem_sombra s
           on s.modelo_id = m.id and s.jogador_id = p_jogador_id and s.tentativa = p_tentativa
        where m.modo = 'ativo' or (m.modo = 'sombra' and m.ordena)
     )
     and (select count(*) from public.sala_ordem_sombra s
           where s.jogador_id = p_jogador_id and s.tentativa = p_tentativa)
       = (select count(*) from private.candidatos_ordem(p_jogador_id))
  then
    insert into public.sala_ordem_perguntas (jogador_id, tentativa, posicao, pergunta_id)
    select p_jogador_id,
           p_tentativa,
           (row_number() over (order by x.dificuldade_ml + x.sorteio, x.pergunta_id) - 1)::int,
           x.pergunta_id
      from (
        select s.pergunta_id, 1 - s.p_ml as dificuldade_ml, random() * v_ruido as sorteio
          from public.sala_ordem_sombra s
         where s.jogador_id = p_jogador_id and s.tentativa = p_tentativa
      ) x
    on conflict do nothing;
    return;
  end if;

  -- v1 estatistica (sem modelo que ordena, ou o modelo falhou).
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


-- 5. probabilidade_acerto_previa: igual a 20261208130000, lendo o modelo vigente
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
    select * into v_modelo from public.modelo_ordem where modo in ('ativo', 'sombra');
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


-- 6. definir_fonte_chance: igual a 20261206130000, aceitando 'v2' com modelo ativo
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

  -- 'v2' (modelo de ML) exige um modelo ativo; sem ele, so a v1 ou o
  -- modelo em sombra com selo de validacao.
  if p_fonte = 'v2' and not exists (select 1 from public.modelo_ordem where modo = 'ativo') then
    raise exception 'Nao ha modelo de ML ativo. Use v1 ou v2_experimental.'
      using errcode = '22023';
  end if;

  if p_fonte not in ('v1', 'v2_experimental', 'v2') then
    raise exception 'Fonte invalida: %', p_fonte using errcode = '22023';
  end if;

  update public.salas set chance_acerto_fonte = p_fonte where id = p_sala_id;
  return p_fonte;
end;
$$;

