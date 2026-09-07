-- =====================================================================
-- Turma deixa de ser um rotulo e vira um lugar - Universus
--
-- A migration anterior (20260906190000) pendurou salas.turma_id e deu ao
-- professor um seletor no topo do painel. Funcionava, mas a turma so
-- existia como valor de um <select>: nao tinha pagina, nao tinha
-- identidade e, principalmente, nao dava para POR nada dentro dela
-- depois - o vinculo era escolhido na criacao da sala e nunca mais.
--
-- Isso deixava um buraco concreto: a sala aberta pela tela de Pesquisa
-- nascia sem turma e ficava assim para sempre, sem recuperacao.
--
-- Aqui a turma ganha o que falta para ser um container de verdade:
--   - minhas_turmas devolve o resumo de cada turma, para a turma poder
--     se apresentar como um card com numeros proprios;
--   - mover_sala_para_turma arquiva uma sala depois de criada (e tira
--     de la, com p_turma_id nulo);
--   - renomear_turma e excluir_turma, porque criar sem poder corrigir
--     nem desfazer e uma armadilha.
--
-- public.turma_alunos continua sem uso: a turma agrupa SALAS. Matricula
-- de aluno e outro assunto, e o "quem participou" ja sai das salas.
-- =====================================================================


-- ---------------------------------------------------------------------
-- minhas_turmas: o indice de turmas, com numeros suficientes para o
-- professor escolher em qual entrar sem precisar abrir uma por uma.
--
-- Drop antes: acrescentar colunas a um RETURNS TABLE nao passa por
-- "create or replace" ("cannot change return type of existing
-- function"), sao parametros OUT.
--
-- Todo lateral repete "host_id = auth.uid()". E redundante com
-- professor_id no where de fora - mas so enquanto as duas colunas
-- concordarem. Se um dia uma sala for parar numa turma de outro
-- professor, o numero do card mostra o que aquele professor de fato
-- conduziu, nao o que esta pendurado na turma.
-- ---------------------------------------------------------------------

drop function if exists public.minhas_turmas();

create or replace function public.minhas_turmas()
returns table (
  turma_id       uuid,
  nome           text,
  salas          int,
  alunos         int,
  respondidas    int,
  acertos        int,
  aproveitamento int,
  ultima_em      timestamptz,
  criada_em      timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    t.id,
    t.nome,
    coalesce(s.qtd, 0),
    coalesce(j.qtd, 0),
    coalesce(r.qtd, 0),
    coalesce(r.ok, 0),
    case when coalesce(r.qtd, 0) > 0
         then round(r.ok * 100.0 / r.qtd)::int
         else 0 end,
    -- greatest ignora nulos no Postgres: turma sem resposta nenhuma
    -- ainda mostra a data da ultima sala aberta.
    greatest(r.ultima, s.ultima),
    t.created_at
  from public.turmas t
  left join lateral (
    select count(*)::int as qtd, max(s.created_at) as ultima
      from public.salas s
     where s.turma_id = t.id and s.host_id = auth.uid()
  ) s on true
  left join lateral (
    select count(distinct sj.player_id)::int as qtd
      from public.sala_jogadores sj
      join public.salas sa on sa.id = sj.sala_id
     where sa.turma_id = t.id and sa.host_id = auth.uid()
  ) j on true
  left join lateral (
    select count(*)::int as qtd,
           (count(*) filter (where sr.correta))::int as ok,
           max(sr.respondida_em) as ultima
      from public.sala_respostas sr
      join public.salas sb on sb.id = sr.sala_id
     where sb.turma_id = t.id and sb.host_id = auth.uid()
  ) r on true
  where t.professor_id = auth.uid()
  order by t.nome
$$;

revoke all on function public.minhas_turmas() from public, anon;
grant execute on function public.minhas_turmas() to authenticated;


-- ---------------------------------------------------------------------
-- mover_sala_para_turma: arquiva uma sala ja criada.
--
-- p_turma_id nulo tira a sala da turma (volta para "Sem turma"), entao
-- e a mesma porta para guardar e para desarquivar.
--
-- Duas checagens de dono, nao uma: quem move precisa ser o anfitriao da
-- SALA e o dono da TURMA. Faltando a segunda, um professor penduraria a
-- propria sala na turma de outro so mandando o uuid, e a sala apareceria
-- no painel de quem nunca a abriu.
-- ---------------------------------------------------------------------

create or replace function public.mover_sala_para_turma(
  p_sala_id  uuid,
  p_turma_id uuid
)
returns public.salas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala public.salas;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para organizar suas salas.';
  end if;

  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  -- auth.uid() ja foi testado acima, entao o "<>" nao corre o risco de
  -- valer NULL e deixar passar quem chamou sem token.
  if v_sala.host_id <> auth.uid() then
    raise exception 'Essa sala nao e sua.';
  end if;

  if p_turma_id is not null and not exists (
    select 1 from public.turmas t
     where t.id = p_turma_id and t.professor_id = auth.uid()
  ) then
    raise exception 'Essa turma nao e sua.';
  end if;

  update public.salas
     set turma_id = p_turma_id
   where id = p_sala_id
  returning * into v_sala;

  return v_sala;
end;
$$;

revoke all on function public.mover_sala_para_turma(uuid, uuid) from public, anon;
grant execute on function public.mover_sala_para_turma(uuid, uuid) to authenticated;


-- ---------------------------------------------------------------------
-- renomear_turma: mesma validacao de criar_turma, para o nome nao poder
-- entrar por uma porta o que a outra recusa.
-- ---------------------------------------------------------------------

create or replace function public.renomear_turma(
  p_turma_id uuid,
  p_nome     text
)
returns public.turmas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_nome  text;
  v_turma public.turmas;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para renomear uma turma.';
  end if;

  select * into v_turma from public.turmas where id = p_turma_id;

  if v_turma.id is null then
    raise exception 'Turma nao encontrada.';
  end if;

  if v_turma.professor_id <> auth.uid() then
    raise exception 'Essa turma nao e sua.';
  end if;

  v_nome := nullif(btrim(coalesce(p_nome, '')), '');

  if v_nome is null then
    raise exception 'De um nome para a turma.';
  end if;

  if length(v_nome) > 60 then
    raise exception 'O nome da turma e muito longo (maximo 60 caracteres).';
  end if;

  -- O "id <> p_turma_id" deixa a turma manter o proprio nome: sem ele,
  -- salvar sem mudar nada acusaria nome repetido contra ela mesma.
  if exists (
    select 1 from public.turmas t
     where t.professor_id = auth.uid()
       and t.id <> p_turma_id
       and lower(t.nome) = lower(v_nome)
  ) then
    raise exception 'Voce ja tem uma turma com esse nome.';
  end if;

  update public.turmas
     set nome = v_nome
   where id = p_turma_id
  returning * into v_turma;

  return v_turma;
end;
$$;

revoke all on function public.renomear_turma(uuid, text) from public, anon;
grant execute on function public.renomear_turma(uuid, text) to authenticated;


-- ---------------------------------------------------------------------
-- excluir_turma: some com a turma, NAO com o historico.
--
-- salas.turma_id e "on delete set null", entao as salas que estavam
-- dentro voltam para "Sem turma" com placar, respostas e XP intactos. O
-- retorno diz quantas foram, para a tela poder avisar antes/depois em
-- vez de a turma sumir e o professor descobrir sozinho para onde foram
-- as partidas.
-- ---------------------------------------------------------------------

create or replace function public.excluir_turma(p_turma_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_turma public.turmas;
  v_qtd   int;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para excluir uma turma.';
  end if;

  select * into v_turma from public.turmas where id = p_turma_id;

  if v_turma.id is null then
    raise exception 'Turma nao encontrada.';
  end if;

  if v_turma.professor_id <> auth.uid() then
    raise exception 'Essa turma nao e sua.';
  end if;

  select count(*)::int into v_qtd
    from public.salas s
   where s.turma_id = p_turma_id;

  delete from public.turmas where id = p_turma_id;

  return jsonb_build_object('ok', true, 'salas_soltas', v_qtd);
end;
$$;

revoke all on function public.excluir_turma(uuid) from public, anon;
grant execute on function public.excluir_turma(uuid) to authenticated;
