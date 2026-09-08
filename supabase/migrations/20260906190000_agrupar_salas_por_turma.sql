-- =====================================================================
-- Pastas do professor: agrupar salas por turma - Universus
--
-- O painel de resultados era uma tela achatada: os KPIs somavam TODAS as
-- salas do professor, a tabela listava todas as partidas e a lista de
-- alunos misturava quem nunca esteve na mesma sala. Com duas turmas o
-- numero do topo deixa de significar qualquer coisa.
--
-- A "pasta" reaproveita public.turmas, que ja existia desde o schema
-- base (professor_id + nome livre) e nunca foi usada pelo front. O nome
-- e livre de proposito: serve para "3o ano B", mas tambem para
-- "Reforco" ou "Simulado ENEM" - a pasta agrupa SALAS, nao pessoas.
-- public.turma_alunos continua sem uso; matricula de aluno e outro
-- assunto.
--
-- O vinculo e escolhido na criacao da sala e so ali (decisao de
-- produto). As salas que ja existem ficam com turma_id nulo e aparecem
-- no filtro como "Sem pasta".
-- =====================================================================


-- ---------------------------------------------------------------------
-- Coluna nova
--
-- "on delete set null" e nao cascade: apagar a pasta e um ato de
-- organizacao, nao pode levar junto o historico das partidas que
-- estavam dentro dela. A sala volta para "Sem pasta".
-- ---------------------------------------------------------------------

alter table public.salas
  add column if not exists turma_id uuid references public.turmas(id) on delete set null;

-- Todo filtro do painel entra por host_id e refina por turma_id.
create index if not exists salas_turma_idx on public.salas (host_id, turma_id);


-- ---------------------------------------------------------------------
-- private.sala_na_pasta: a regra do filtro, escrita uma vez so.
--
-- Sao cinco RPCs de relatorio com o mesmo predicado. Repetir a condicao
-- em cinco lugares e como as duas ficarem discordando depois de um
-- ajuste - o KPI do topo contando uma coisa e a tabela logo abaixo
-- outra.
--
-- Tres casos:
--   p_sem_turma = true  -> so as salas soltas ("Sem pasta")
--   p_turma_id  = null  -> todas as salas do professor
--   p_turma_id  = X     -> so as salas da pasta X
-- ---------------------------------------------------------------------

create or replace function private.sala_na_pasta(
  p_sala_turma uuid,
  p_turma_id   uuid,
  p_sem_turma  boolean
)
returns boolean
language sql
immutable
as $$
  select case
           when coalesce(p_sem_turma, false) then p_sala_turma is null
           when p_turma_id is null           then true
           else p_sala_turma = p_turma_id
         end;
$$;

-- So e chamada de dentro de funcoes security definer, que rodam com os
-- privilegios do dono - ninguem precisa de EXECUTE aqui.
revoke all on function private.sala_na_pasta(uuid, uuid, boolean) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- minhas_turmas: as pastas do professor, com quantas salas cada uma tem.
--
-- Sem raise quando nao ha sessao: "professor_id = auth.uid()" com uid
-- nulo ja devolve zero linhas, e uma listagem vazia e a resposta certa
-- para quem nao esta logado.
-- ---------------------------------------------------------------------

create or replace function public.minhas_turmas()
returns table (
  turma_id  uuid,
  nome      text,
  salas     int,
  criada_em timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    t.id,
    t.nome,
    (select count(*)::int
       from public.salas s
      where s.turma_id = t.id and s.host_id = auth.uid()),
    t.created_at
  from public.turmas t
  where t.professor_id = auth.uid()
  order by t.nome
$$;

revoke all on function public.minhas_turmas() from public, anon;
grant execute on function public.minhas_turmas() to authenticated;


-- ---------------------------------------------------------------------
-- criar_turma: a pasta nasce aqui.
--
-- O nome unico por professor evita a bagunca de duas pastas "3o ano B"
-- no mesmo seletor, mas e por professor: dois professores podem ter uma
-- pasta com o mesmo nome sem se atrapalharem.
-- ---------------------------------------------------------------------

create or replace function public.criar_turma(p_nome text)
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
    raise exception 'Voce precisa estar logado para criar uma pasta.';
  end if;

  v_nome := nullif(btrim(coalesce(p_nome, '')), '');

  if v_nome is null then
    raise exception 'De um nome para a pasta.';
  end if;

  if length(v_nome) > 60 then
    raise exception 'O nome da pasta e muito longo (maximo 60 caracteres).';
  end if;

  if exists (
    select 1 from public.turmas t
     where t.professor_id = auth.uid()
       and lower(t.nome) = lower(v_nome)
  ) then
    raise exception 'Voce ja tem uma pasta com esse nome.';
  end if;

  insert into public.turmas (professor_id, nome)
  values (auth.uid(), v_nome)
  returning * into v_turma;

  return v_turma;
end;
$$;

revoke all on function public.criar_turma(text) from public, anon;
grant execute on function public.criar_turma(text) to authenticated;


-- ---------------------------------------------------------------------
-- criar_sala / criar_sala_aberta ganham a pasta.
--
-- "create or replace" com uma lista de argumentos diferente cria uma
-- SOBRECARGA, e a chamada antiga ficaria ambigua para o PostgREST. Por
-- isso o drop antes.
--
-- A checagem de dono da pasta e obrigatoria: sem ela um professor
-- poderia pendurar a propria sala na pasta de outro so mandando o uuid,
-- e a sala apareceria no painel de quem nao a abriu.
-- ---------------------------------------------------------------------

drop function if exists public.criar_sala(uuid);

create or replace function public.criar_sala(
  p_quiz_id  uuid,
  p_turma_id uuid default null
)
returns public.salas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_quiz       public.quizzes;
  v_sala       public.salas;
  v_codigo     text;
  v_total      int;
  v_tentativas int := 0;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para abrir uma sala.';
  end if;

  select * into v_quiz from public.quizzes where id = p_quiz_id;

  if v_quiz.id is null then
    raise exception 'Quiz nao encontrado.';
  end if;

  if v_quiz.creator_id <> auth.uid() and v_quiz.visibilidade <> 'publico' then
    raise exception 'Esse quiz e privado. Peca ao criador para abrir a sala.';
  end if;

  if p_turma_id is not null and not exists (
    select 1 from public.turmas t
     where t.id = p_turma_id and t.professor_id = auth.uid()
  ) then
    raise exception 'Essa pasta nao e sua.';
  end if;

  select count(*) into v_total
    from public.quiz_perguntas
   where quiz_id = p_quiz_id;

  if v_total = 0 then
    raise exception 'Esse quiz ainda nao tem perguntas.';
  end if;

  -- Codigo de 6 caracteres sem letras/numeros ambiguos (0/O, 1/I).
  loop
    v_tentativas := v_tentativas + 1;

    select string_agg(
             substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
                    floor(random() * 32 + 1)::int, 1), '')
      into v_codigo
      from generate_series(1, 6);

    exit when not exists (select 1 from public.salas where codigo = v_codigo);

    if v_tentativas > 50 then
      raise exception 'Nao foi possivel gerar um codigo de sala. Tente de novo.';
    end if;
  end loop;

  insert into public.salas (
    quiz_id, host_id, codigo, total_perguntas, tempo_por_pergunta, turma_id
  )
  values (
    p_quiz_id, auth.uid(), v_codigo, v_total,
    coalesce(v_quiz.time_per_question, 30), p_turma_id
  )
  returning * into v_sala;

  return v_sala;
end;
$$;

revoke all on function public.criar_sala(uuid, uuid) from public, anon;
grant execute on function public.criar_sala(uuid, uuid) to authenticated;


drop function if exists public.criar_sala_aberta(uuid, timestamptz, timestamptz);

create or replace function public.criar_sala_aberta(
  p_quiz_id  uuid,
  p_abre_em  timestamptz default null,
  p_fecha_em timestamptz default null,
  p_turma_id uuid default null
)
returns public.salas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_quiz       public.quizzes;
  v_sala       public.salas;
  v_codigo     text;
  v_total      int;
  v_tentativas int := 0;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para publicar um quiz.';
  end if;

  select * into v_quiz from public.quizzes where id = p_quiz_id;

  if v_quiz.id is null then
    raise exception 'Quiz nao encontrado.';
  end if;

  if v_quiz.creator_id <> auth.uid() and v_quiz.visibilidade <> 'publico' then
    raise exception 'Esse quiz e privado. Peca ao criador para publicar.';
  end if;

  if p_turma_id is not null and not exists (
    select 1 from public.turmas t
     where t.id = p_turma_id and t.professor_id = auth.uid()
  ) then
    raise exception 'Essa pasta nao e sua.';
  end if;

  select count(*) into v_total
    from public.quiz_perguntas
   where quiz_id = p_quiz_id;

  if v_total = 0 then
    raise exception 'Esse quiz ainda nao tem perguntas.';
  end if;

  if p_fecha_em is not null and p_fecha_em <= now() then
    raise exception 'A data de fechamento precisa ser no futuro.';
  end if;

  if p_fecha_em is not null and p_abre_em is not null and p_fecha_em <= p_abre_em then
    raise exception 'A data de fechamento precisa ser depois da abertura.';
  end if;

  loop
    v_tentativas := v_tentativas + 1;

    select string_agg(
             substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
                    floor(random() * 32 + 1)::int, 1), '')
      into v_codigo
      from generate_series(1, 6);

    exit when not exists (select 1 from public.salas where codigo = v_codigo);

    if v_tentativas > 50 then
      raise exception 'Nao foi possivel gerar um codigo de sala. Tente de novo.';
    end if;
  end loop;

  insert into public.salas (
    quiz_id, host_id, codigo, estado, modo,
    total_perguntas, tempo_por_pergunta, abre_em, fecha_em, turma_id
  )
  values (
    p_quiz_id, auth.uid(), v_codigo, 'aberta', 'assincrono',
    v_total, coalesce(v_quiz.time_per_question, 30), p_abre_em, p_fecha_em, p_turma_id
  )
  returning * into v_sala;

  return v_sala;
end;
$$;

revoke all on function public.criar_sala_aberta(uuid, timestamptz, timestamptz, uuid) from public, anon;
grant execute on function public.criar_sala_aberta(uuid, timestamptz, timestamptz, uuid) to authenticated;


-- =====================================================================
-- As cinco RPCs do painel ganham o filtro.
--
-- Todas ja nasciam presas em salas.host_id = auth.uid(); o par
-- (p_turma_id, p_sem_turma) apenas refina POR CIMA disso. Nenhuma
-- delas passou a aceitar "de quem sao os dados" - continua nao
-- existindo parametro que um aluno possa forjar para ver a turma dos
-- outros.
--
-- Todas precisam de drop antes: acrescentar parametro a uma funcao
-- existente cria sobrecarga, e a chamada sem argumentos ficaria
-- ambigua entre as duas versoes.
-- =====================================================================

drop function if exists public.resumo_professor();

create or replace function public.resumo_professor(
  p_turma_id  uuid default null,
  p_sem_turma boolean default false
)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with minhas as (
    select s.id as sala, s.estado as estado
    from public.salas s
    where s.host_id = auth.uid()
      and private.sala_na_pasta(s.turma_id, p_turma_id, p_sem_turma)
  ),
  jogadores as (
    select sj.id as jog, sj.player_id as pid
    from public.sala_jogadores sj
    join minhas m on m.sala = sj.sala_id
  ),
  respostas as (
    select sr.correta as ok
    from public.sala_respostas sr
    join minhas m on m.sala = sr.sala_id
  ),
  por_sala as (
    select m.sala, count(sj.id)::int as qtd
    from minhas m
    left join public.sala_jogadores sj on sj.sala_id = m.sala
    group by m.sala
  )
  select jsonb_build_object(
    -- "quizzes criados" e do professor, nao da pasta: um quiz pode ser
    -- usado em varias pastas e nao pertence a nenhuma. Com uma pasta
    -- selecionada o numero perde o sentido, entao a tela esconde este
    -- KPI - o banco continua devolvendo para nao quebrar quem le.
    'quizzes',             (select count(*)::int from public.quizzes q where q.creator_id = auth.uid()),
    'salas',               (select count(*)::int from minhas),
    'partidas_encerradas', (select count(*)::int from minhas m where m.estado = 'encerrada'),
    'alunos_unicos',       (select count(distinct j.pid)::int from jogadores j),
    'respondidas',         (select count(*)::int from respostas),
    'acertos',             (select count(*)::int from respostas r where r.ok),
    'aproveitamento',      (select case when count(*) > 0
                                        then round(count(*) filter (where r.ok) * 100.0 / count(*))::int
                                        else 0 end
                            from respostas r),
    'media_participantes', (select coalesce(round(avg(ps.qtd))::int, 0) from por_sala ps)
  )
$$;

revoke all on function public.resumo_professor(uuid, boolean) from public, anon;
grant execute on function public.resumo_professor(uuid, boolean) to authenticated;


drop function if exists public.partidas_do_professor(int);

create or replace function public.partidas_do_professor(
  p_limite    int default 50,
  p_turma_id  uuid default null,
  p_sem_turma boolean default false
)
returns table (
  sala_id         uuid,
  codigo          text,
  estado          text,
  criada_em       timestamptz,
  quiz_id         uuid,
  quiz_titulo     text,
  categoria       text,
  subcategoria    text,
  dificuldade     text,
  total_perguntas int,
  participantes   int,
  media_pontos    int,
  media_acertos   numeric,
  aproveitamento  int,
  melhor_nome     text,
  melhor_pontos   int,
  -- A tela mostra a pasta de cada linha quando o filtro esta em
  -- "Todas": sem isso o professor ve a lista inteira sem saber a que
  -- pasta cada partida pertence.
  turma_id        uuid,
  turma_nome      text,
  -- Distingue os dois modos na tabela: uma sala 'aberta' assincrona nao
  -- e "ao vivo" nem "encerrada".
  modo            text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with minhas as (
    select s.id as sala, s.codigo as codigo, s.estado as estado,
           s.created_at as criada, s.quiz_id as quiz, s.total_perguntas as total,
           s.turma_id as pasta, s.modo as modo
    from public.salas s
    where s.host_id = auth.uid()
      and private.sala_na_pasta(s.turma_id, p_turma_id, p_sem_turma)
  ),
  jogadores as (
    select sj.sala_id as sala,
           count(*)::int as qtd,
           avg(sj.pontos)  as media_pts,
           avg(sj.acertos) as media_ok
    from public.sala_jogadores sj
    where sj.sala_id in (select m.sala from minhas m)
    group by sj.sala_id
  ),
  respostas as (
    select sr.sala_id as sala,
           count(*)::int as qtd,
           count(*) filter (where sr.correta)::int as ok
    from public.sala_respostas sr
    where sr.sala_id in (select m.sala from minhas m)
    group by sr.sala_id
  ),
  melhor as (
    select distinct on (sj.sala_id)
           sj.sala_id as sala,
           coalesce(p.name, sj.nome) as nome_top,
           sj.pontos as pts_top
    from public.sala_jogadores sj
    left join public.profiles p on p.id = sj.player_id
    where sj.sala_id in (select m.sala from minhas m)
    order by sj.sala_id, sj.pontos desc, sj.entrou_em asc
  )
  select
    m.sala, m.codigo, m.estado, m.criada, m.quiz, q.title,
    q.category, nullif(btrim(q.subcategoria), ''), q.difficulty, m.total,
    coalesce(j.qtd, 0),
    coalesce(round(j.media_pts), 0)::int,
    coalesce(round(j.media_ok, 1), 0)::numeric,
    case when coalesce(r.qtd, 0) > 0
         then round(r.ok * 100.0 / r.qtd)::int
         else 0 end,
    t.nome_top,
    coalesce(t.pts_top, 0),
    m.pasta,
    tu.nome,
    m.modo
  from minhas m
  join public.quizzes q on q.id = m.quiz
  left join jogadores j     on j.sala = m.sala
  left join respostas r     on r.sala = m.sala
  left join melhor t        on t.sala = m.sala
  left join public.turmas tu on tu.id = m.pasta
  order by m.criada desc
  limit greatest(1, least(coalesce(p_limite, 50), 200))
$$;

revoke all on function public.partidas_do_professor(int, uuid, boolean) from public, anon;
grant execute on function public.partidas_do_professor(int, uuid, boolean) to authenticated;


drop function if exists public.desempenho_professor_por_tema();

create or replace function public.desempenho_professor_por_tema(
  p_turma_id  uuid default null,
  p_sem_turma boolean default false
)
returns table (
  categoria      text,
  subcategoria   text,
  respondidas    int,
  acertos        int,
  aproveitamento int,
  alunos         int,
  partidas       int
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with respostas as (
    select
      coalesce(nullif(btrim(pg.categoria), ''), nullif(btrim(q.category), ''), 'Sem tema') as cat,
      coalesce(nullif(btrim(pg.subcategoria), ''), nullif(btrim(q.subcategoria), '')) as sub,
      sr.correta as ok, sr.sala_id as sala, sj.player_id as pid
    from public.sala_respostas sr
    join public.salas s           on s.id = sr.sala_id
    join public.quizzes q         on q.id = s.quiz_id
    join public.perguntas pg      on pg.id = sr.pergunta_id
    join public.sala_jogadores sj on sj.id = sr.jogador_id
    where s.host_id = auth.uid()
      and private.sala_na_pasta(s.turma_id, p_turma_id, p_sem_turma)
  )
  select
    x.cat, x.sub,
    count(*)::int,
    count(*) filter (where x.ok)::int,
    case when count(*) > 0
         then round(count(*) filter (where x.ok) * 100.0 / count(*))::int
         else 0 end,
    count(distinct x.pid)::int,
    count(distinct x.sala)::int
  from respostas x
  group by x.cat, x.sub
  order by 5 asc, 3 desc
$$;

revoke all on function public.desempenho_professor_por_tema(uuid, boolean) from public, anon;
grant execute on function public.desempenho_professor_por_tema(uuid, boolean) to authenticated;


drop function if exists public.alunos_do_professor(int);

create or replace function public.alunos_do_professor(
  p_limite    int default 100,
  p_turma_id  uuid default null,
  p_sem_turma boolean default false
)
returns table (
  player_id      uuid,
  nome           text,
  partidas       int,
  pontos         int,
  respondidas    int,
  acertos        int,
  aproveitamento int,
  melhor_streak  int,
  ultima_em      timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with minhas as (
    select s.id as sala
    from public.salas s
    where s.host_id = auth.uid()
      and private.sala_na_pasta(s.turma_id, p_turma_id, p_sem_turma)
  ),
  jogadores as (
    select sj.id as jog, sj.sala_id as sala, sj.player_id as pid,
           sj.nome as nome_sala, sj.pontos as pts,
           sj.melhor_streak as streak, sj.entrou_em as entrou
    from public.sala_jogadores sj
    where sj.sala_id in (select m.sala from minhas m)
  ),
  respostas as (
    select sr.jogador_id as jog,
           count(*)::int as qtd,
           count(*) filter (where sr.correta)::int as ok,
           max(sr.respondida_em) as ultima
    from public.sala_respostas sr
    where sr.sala_id in (select m.sala from minhas m)
    group by sr.jogador_id
  ),
  totais as (
    select
      j.pid,
      min(coalesce(p.name, j.nome_sala)) as nome_aluno,
      count(distinct j.sala)::int as salas,
      coalesce(sum(j.pts), 0)::int as pts,
      coalesce(sum(r.qtd), 0)::int as qtd,
      coalesce(sum(r.ok), 0)::int as ok,
      coalesce(max(j.streak), 0)::int as streak,
      coalesce(max(r.ultima), max(j.entrou)) as ultima
    from jogadores j
    left join public.profiles p on p.id = j.pid
    left join respostas r       on r.jog = j.jog
    group by j.pid
  )
  select
    t.pid, t.nome_aluno, t.salas, t.pts, t.qtd, t.ok,
    case when t.qtd > 0 then round(t.ok * 100.0 / t.qtd)::int else 0 end,
    t.streak, t.ultima
  from totais t
  order by t.pts desc, t.nome_aluno asc
  limit greatest(1, least(coalesce(p_limite, 100), 500))
$$;

revoke all on function public.alunos_do_professor(int, uuid, boolean) from public, anon;
grant execute on function public.alunos_do_professor(int, uuid, boolean) to authenticated;


drop function if exists public.dificuldade_observada_professor(int, int);

create or replace function public.dificuldade_observada_professor(
  p_minimo    int default 10,
  p_limite    int default 100,
  p_turma_id  uuid default null,
  p_sem_turma boolean default false
)
returns table (
  pergunta_id           uuid,
  enunciado             text,
  categoria             text,
  subcategoria          text,
  dificuldade_rotulada  text,
  respondidas           int,
  acertos               int,
  indice_p              int,
  dificuldade_observada text,
  divergente            boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with respostas as (
    select
      sr.pergunta_id as pid,
      pg.enunciado   as texto,
      coalesce(nullif(btrim(pg.categoria), ''), nullif(btrim(q.category), ''), 'Sem tema') as cat,
      coalesce(nullif(btrim(pg.subcategoria), ''), nullif(btrim(q.subcategoria), '')) as sub,
      pg.dificuldade as rotulada,
      sr.correta     as ok
    from public.sala_respostas sr
    join public.salas s      on s.id = sr.sala_id
    join public.quizzes q    on q.id = s.quiz_id
    join public.perguntas pg on pg.id = sr.pergunta_id
    where s.host_id = auth.uid()
      and private.sala_na_pasta(s.turma_id, p_turma_id, p_sem_turma)
  ),
  somado as (
    select
      r.pid, r.texto, r.cat, r.sub, r.rotulada,
      count(*)::int as qtd,
      count(*) filter (where r.ok)::int as ok,
      round(count(*) filter (where r.ok) * 100.0 / count(*))::int as p
    from respostas r
    group by r.pid, r.texto, r.cat, r.sub, r.rotulada
  ),
  faixa as (
    select
      s.*,
      case
        -- o null precisa do cast: sem ele o CASE fica de tipo `unknown`
        -- e o `is distinct from` contra text mais abaixo nao resolve.
        when s.qtd < greatest(1, coalesce(p_minimo, 10)) then null::text
        when s.p >= 70 then 'Facil'
        when s.p >= 40 then 'Medio'
        else 'Dificil'
      end as observada
    from somado s
  )
  select
    f.pid, f.texto, f.cat, f.sub, f.rotulada,
    f.qtd, f.ok, f.p, f.observada,
    (f.observada is not null and f.observada is distinct from f.rotulada)
  from faixa f
  -- divergente primeiro: e a unica linha que pede acao do professor.
  -- Dentro de cada grupo, a mais respondida primeiro - mais respostas,
  -- mais confianca no numero.
  order by (f.observada is not null and f.observada is distinct from f.rotulada) desc,
           f.qtd desc,
           f.p asc
  limit greatest(1, least(coalesce(p_limite, 100), 500))
$$;

revoke all on function public.dificuldade_observada_professor(int, int, uuid, boolean) from public, anon;
grant execute on function public.dificuldade_observada_professor(int, int, uuid, boolean) to authenticated;
