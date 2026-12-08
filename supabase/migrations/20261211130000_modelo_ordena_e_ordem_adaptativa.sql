-- =====================================================================
-- ADR 005: o modelo de ML passa a ORDENAR as perguntas, e a ordem
-- adaptativa passa a valer em todas as salas.
--
-- Ate aqui o modelo so observava (modo 'sombra') e a chave
-- salas.ordem_adaptativa nascia desligada: em producao, nenhuma das 30
-- salas a tinha ligada, e todo aluno via as perguntas na ordem fixa do
-- quiz.
--
--   1. salas.ordem_adaptativa: padrao true, e ligada nas salas que ja
--      existem. O professor continua podendo desligar por sala. Vale a
--      partir da proxima tentativa (quem esta no meio segue a ordem que
--      ja tinha).
--   2. modelo_ordem.ordena: com o modelo em sombra E ordena = true, a
--      ordem do aluno vem da chance prevista pelo modelo (p_ml, mais
--      facil primeiro para AQUELE aluno), com o mesmo sorteio da v1 entre
--      perguntas de chance parecida (private.ordem_k('ruido')) - e o
--      embaralhamento. O modelo continua em modo 'sombra': os insights
--      do professor (chance de acerto, previa, nivel) e o relatorio de
--      promocao continuam lendo o mesmo modelo, sem mudanca.
--   3. Se o modelo falhar (registrar_sombra engole o erro e nao grava a
--      foto), a ordem cai na v1 estatistica: o jogo nunca para por causa
--      do modelo.
--
-- O modelo que esta em sombra agora (v3-db, 501 respostas reais; cv
-- temporal AUC 0.637 x 0.589 da v1) passa a ordenar.
-- =====================================================================

-- 1. Ordem adaptativa em todas as salas
alter table public.salas alter column ordem_adaptativa set default true;
update public.salas set ordem_adaptativa = true where not ordem_adaptativa;

-- 2. Modelo que ordena
alter table public.modelo_ordem
  add column if not exists ordena boolean not null default false;

comment on column public.modelo_ordem.ordena is
  'ADR 005. Com modo = sombra e ordena = true, private.garantir_ordem_perguntas ordena o aluno pela chance prevista pelo modelo (p_ml). Falha do modelo cai na v1.';

update public.modelo_ordem set ordena = true where modo = 'sombra';


-- 3. garantir_ordem_perguntas: igual a 20261028120000 + ordem pelo modelo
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

  -- Modelo que ordena, com a foto desta tentativa cobrindo todas as
  -- perguntas: ordem pela chance prevista (mais facil primeiro).
  if exists (
       select 1
         from public.modelo_ordem m
         join public.sala_ordem_sombra s
           on s.modelo_id = m.id and s.jogador_id = p_jogador_id and s.tentativa = p_tentativa
        where m.modo = 'sombra' and m.ordena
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

revoke all on function private.garantir_ordem_perguntas(uuid, int) from public, anon, authenticated;
