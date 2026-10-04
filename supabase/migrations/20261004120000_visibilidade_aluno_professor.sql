-- =====================================================================
-- Visibilidade aluno x professor - Universus
--
-- Regra de negocio:
--
--   * aluno joga qualquer quiz aberto que consiga ver (como antes);
--   * professor NAO joga quiz de outro professor. Ele so joga o que ele
--     mesmo publicou, para testar o quiz antes/durante a janela;
--   * as vitrines (salas_abertas e quizzes_da_turma) seguem a mesma
--     regra: o professor so recebe as proprias salas, o aluno recebe
--     tudo o que ja recebia;
--   * jogar o proprio quiz e teste: professor nao entra no ranking e
--     nao ganha XP.
--
-- Antes desta migration era o contrario: o anfitriao era barrado em
-- entrar_sala e qualquer outro professor jogava como aluno.
--
-- Quem e professor e profiles.role, a mesma coluna que o front usa
-- para montar o menu. O front so esconde; quem barra e o banco.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Helper: o usuario logado e professor?
-- ---------------------------------------------------------------------

create or replace function private.eh_professor()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = auth.uid() and p.role = 'professor'
  );
$$;

revoke all on function private.eh_professor() from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 2. entrar_sala: professor so entra na propria sala; o anfitriao deixa
--    de ser barrado.
--
--    A checagem fica em entrar_sala porque todas as RPCs de jogo
--    (pergunta_aberta, responder_aberta, ...) exigem a linha de
--    sala_jogadores que so ela cria.
-- ---------------------------------------------------------------------

create or replace function public.entrar_sala(p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_sala    public.salas;
  v_jogador public.sala_jogadores;
  v_nome    text;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para entrar em um quiz.';
  end if;

  select * into v_sala
    from public.salas
   where codigo = upper(trim(p_codigo));

  if v_sala.id is null then
    raise exception 'Quiz nao encontrado. Confira o codigo.';
  end if;

  if v_sala.estado = 'encerrada'
     or (v_sala.fecha_em is not null and v_sala.fecha_em <= now()) then
    raise exception 'Esse quiz ja foi encerrado.';
  end if;

  if v_sala.abre_em is not null and now() < v_sala.abre_em then
    raise exception 'Esse quiz ainda nao abriu. Ele abre em %.',
      to_char((v_sala.abre_em at time zone 'America/Sao_Paulo'), 'DD/MM/YYYY HH24:MI');
  end if;

  if private.eh_professor() and v_sala.host_id <> auth.uid() then
    raise exception 'Professores so podem jogar os quizzes que eles mesmos publicaram.';
  end if;

  select * into v_jogador
    from public.sala_jogadores
   where sala_id = v_sala.id and player_id = auth.uid();

  if v_jogador.id is null then
    select name into v_nome from public.profiles where id = auth.uid();

    insert into public.sala_jogadores (sala_id, player_id, nome)
    values (v_sala.id, auth.uid(), coalesce(nullif(trim(v_nome), ''), 'Explorador'))
    returning * into v_jogador;
  end if;

  return jsonb_build_object(
    'sala_id',    v_sala.id,
    'jogador_id', v_jogador.id,
    'codigo',     v_sala.codigo,
    'modo',       'assincrono',
    'estado',     v_sala.estado,
    'finalizado', v_jogador.finalizado_em is not null
  );
end;
$fn$;

revoke all on function public.entrar_sala(text) from public, anon;
grant execute on function public.entrar_sala(text) to authenticated;


-- ---------------------------------------------------------------------
-- 3. Vitrines: o professor so recebe as proprias salas.
--
--    Mesmo formato de linha de 20261004011107 (nada muda para o aluno);
--    so ganha o filtro "nao e professor OU e o anfitriao".
-- ---------------------------------------------------------------------

create or replace function public.quizzes_da_turma(p_turma_id uuid)
returns table (
  sala_id              uuid,
  codigo               text,
  quiz_id              uuid,
  quiz_titulo          text,
  categoria            text,
  subcategoria         text,
  dificuldade          text,
  total_perguntas      int,
  tempo_por_pergunta   int,
  abre_em              timestamptz,
  fecha_em             timestamptz,
  professor            text,
  participantes        int,
  meu_status           text,
  meus_pontos          int,
  minha_pergunta_index int,
  sou_anfitriao        boolean,
  minha_tentativa      int,
  max_tentativas       int
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para ver os quizzes da turma.';
  end if;

  if not private.turma_visivel(p_turma_id) then
    raise exception 'Essa turma e privada. Peca o convite ao professor.';
  end if;

  perform private.fechar_salas_vencidas('todas');

  return query
    select
      s.id,
      s.codigo,
      s.quiz_id,
      q.title,
      q.category,
      nullif(btrim(coalesce(q.subcategoria, '')), ''),
      q.difficulty,
      s.total_perguntas,
      s.tempo_por_pergunta,
      s.abre_em,
      s.fecha_em,
      coalesce(nullif(btrim(pr.name), ''), 'Professor')::text,
      coalesce(pt.qtd, 0),
      (case
         when eu.id is null                 then 'nao_comecou'
         when eu.finalizado_em is not null  then 'finalizado'
         else 'em_andamento'
       end)::text,
      coalesce(eu.pontos, 0),
      coalesce(eu.pergunta_index, 0),
      (s.host_id = auth.uid()),
      coalesce(eu.tentativa, 0),
      s.max_tentativas
    from public.salas s
    join public.quizzes q on q.id = s.quiz_id
    left join public.profiles pr on pr.id = s.host_id
    left join lateral (
      select count(*)::int as qtd
        from public.sala_jogadores sj
       where sj.sala_id = s.id
    ) pt on true
    left join public.sala_jogadores eu
      on eu.sala_id = s.id and eu.player_id = auth.uid()
    where s.turma_id = p_turma_id
      and s.modo = 'assincrono'
      and s.estado = 'aberta'
      and (not private.eh_professor() or s.host_id = auth.uid())
    order by s.fecha_em asc nulls last, s.created_at desc;
end;
$$;

revoke all on function public.quizzes_da_turma(uuid) from public, anon;
grant execute on function public.quizzes_da_turma(uuid) to authenticated;


create or replace function public.salas_abertas(p_limite int default 60)
returns table (
  sala_id              uuid,
  codigo               text,
  quiz_id              uuid,
  quiz_titulo          text,
  categoria            text,
  subcategoria         text,
  dificuldade          text,
  total_perguntas      int,
  tempo_por_pergunta   int,
  abre_em              timestamptz,
  fecha_em             timestamptz,
  professor            text,
  participantes        int,
  meu_status           text,
  meus_pontos          int,
  minha_pergunta_index int,
  sou_anfitriao        boolean,
  turma_id             uuid,
  turma_nome           text,
  minha_tentativa      int,
  max_tentativas       int
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para ver os quizzes abertos.';
  end if;

  perform private.fechar_salas_vencidas('todas');

  return query
    select
      s.id,
      s.codigo,
      s.quiz_id,
      q.title,
      q.category,
      nullif(btrim(coalesce(q.subcategoria, '')), ''),
      q.difficulty,
      s.total_perguntas,
      s.tempo_por_pergunta,
      s.abre_em,
      s.fecha_em,
      coalesce(nullif(btrim(pr.name), ''), 'Professor')::text,
      coalesce(pt.qtd, 0),
      (case
         when eu.id is null                 then 'nao_comecou'
         when eu.finalizado_em is not null  then 'finalizado'
         else 'em_andamento'
       end)::text,
      coalesce(eu.pontos, 0),
      coalesce(eu.pergunta_index, 0),
      (s.host_id = auth.uid()),
      s.turma_id,
      tu.nome,
      coalesce(eu.tentativa, 0),
      s.max_tentativas
    from public.salas s
    join public.quizzes q on q.id = s.quiz_id
    left join public.profiles pr on pr.id = s.host_id
    left join public.turmas tu on tu.id = s.turma_id
    left join lateral (
      select count(*)::int as qtd
        from public.sala_jogadores sj
       where sj.sala_id = s.id
    ) pt on true
    left join public.sala_jogadores eu
      on eu.sala_id = s.id and eu.player_id = auth.uid()
    where s.modo = 'assincrono'
      and s.estado = 'aberta'
      and (not private.eh_professor() or s.host_id = auth.uid())
      and (
        s.turma_id is null
        or tu.visibilidade = 'publica'
        or s.host_id = auth.uid()
        or exists (
          select 1 from public.turma_alunos ta
           where ta.turma_id = s.turma_id and ta.aluno_id = auth.uid()
        )
      )
    order by s.fecha_em asc nulls last, s.created_at desc
    limit greatest(1, least(coalesce(p_limite, 60), 200));
end;
$$;

revoke all on function public.salas_abertas(int) from public, anon;
grant execute on function public.salas_abertas(int) to authenticated;


-- ---------------------------------------------------------------------
-- 4. Ranking: so aluno compete. O professor que testa o proprio quiz
--    ganha linha em sala_jogadores, mas nao aparece no ranking.
--    Mesma funcao de 20260811145844, com o filtro de papel em "linhas".
-- ---------------------------------------------------------------------

create or replace function private.ranking_linhas(
  p_categoria    text,
  p_subcategoria text,
  p_periodo      text
)
returns table (
  posicao        int,
  player_id      uuid,
  nome           text,
  avatar_config  jsonb,
  nivel          int,
  xp             int,
  pontos         int,
  partidas       int,
  respondidas    int,
  acertos        int,
  aproveitamento int,
  melhor_streak  int,
  eh_voce        boolean
)
language sql
stable
set search_path = public, pg_temp
as $$
  with modo as (
    select
      private.chave_tema(p_categoria)    as cat,
      private.chave_tema(p_subcategoria) as sub,
      case private.chave_tema(coalesce(p_periodo, 'sempre'))
        when 'semana' then now() - interval '7 days'
        when 'mes'    then now() - interval '30 days'
        else null
      end as desde
  ),
  recorte as (
    select m.cat, m.sub, m.desde,
           (m.cat is null and m.sub is null and m.desde is null) as sem_filtro
    from modo m
  ),
  respostas as (
    select sr.jogador_id as jog, sr.sala_id as sala, sr.correta as ok, sr.pontos as pts
    from public.sala_respostas sr
    join public.salas s      on s.id = sr.sala_id
    join public.quizzes qz   on qz.id = s.quiz_id
    join public.perguntas pg on pg.id = sr.pergunta_id
    cross join recorte r
    where (r.desde is null or sr.respondida_em >= r.desde)
      -- pergunta antiga pode estar sem categoria: cai para a do quiz
      and (r.cat is null or coalesce(private.chave_tema(pg.categoria), private.chave_tema(qz.category)) = r.cat)
      and (r.sub is null or coalesce(private.chave_tema(pg.subcategoria), private.chave_tema(qz.subcategoria)) = r.sub)
  ),
  por_jogador as (
    select x.jog,
           count(*)::int                     as qtd,
           count(*) filter (where x.ok)::int as ok,
           coalesce(sum(x.pts), 0)::int      as pts
    from respostas x
    group by x.jog
  ),
  totais as (
    select
      sj.player_id as pid,
      sum(case when r.sem_filtro then sj.pontos  else coalesce(pj.pts, 0) end)::int as pts,
      sum(case when r.sem_filtro then sj.acertos else coalesce(pj.ok, 0)  end)::int as ok,
      sum(coalesce(pj.qtd, 0))::int as qtd,
      count(distinct case when r.sem_filtro or coalesce(pj.qtd, 0) > 0 then sj.sala_id end)::int as salas,
      coalesce(max(case when r.sem_filtro or coalesce(pj.qtd, 0) > 0 then sj.melhor_streak end), 0)::int as streak
    from public.sala_jogadores sj
    cross join recorte r
    left join por_jogador pj on pj.jog = sj.id
    group by sj.player_id
    -- com filtro, quem nao respondeu nada no recorte fica fora
    having bool_or(r.sem_filtro) or sum(coalesce(pj.qtd, 0)) > 0
  ),
  linhas as (
    select
      t.pid,
      p.name as nome_jogador,
      coalesce(p.avatar_config, '{}'::jsonb) as avatar,
      coalesce(p.nivel, 1)::int as lvl,
      coalesce(p.xp, 0)::int    as exp,
      t.pts, t.salas, t.qtd, t.ok, t.streak,
      -- sem resposta nenhuma o aproveitamento e 0, nunca null nem divisao por zero
      case when t.qtd > 0 then round(t.ok * 100.0 / t.qtd)::int else 0 end as aprov
    from totais t
    join public.profiles p on p.id = t.pid
    where p.role is distinct from 'professor'
  )
  select
    -- empate: aproveitamento, depois nome, depois id (posicao estavel)
    row_number() over (
      order by l.pts desc, l.aprov desc, l.nome_jogador asc, l.pid asc
    )::int,
    l.pid, l.nome_jogador, l.avatar, l.lvl, l.exp, l.pts, l.salas,
    l.qtd, l.ok, l.aprov, l.streak,
    coalesce(l.pid = auth.uid(), false)
  from linhas l
$$;

revoke all on function private.ranking_linhas(text, text, text) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 5. XP: professor nao ganha XP jogando o proprio quiz.
--
--    private.finalizar_jogador credita XP direto em profiles. Em vez de
--    reescrever a funcao inteira, um trigger segura xp/nivel do
--    professor quando a mudanca vem de uma sessao de usuario (auth.uid()
--    preenchido). Ajustes feitos pelo SQL editor/service role passam.
-- ---------------------------------------------------------------------

create or replace function private.professor_nao_ganha_xp()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and old.role = 'professor' then
    new.xp    := old.xp;
    new.nivel := old.nivel;
  end if;

  return new;
end;
$$;

drop trigger if exists professor_nao_ganha_xp on public.profiles;

create trigger professor_nao_ganha_xp
  before update of xp, nivel on public.profiles
  for each row
  execute function private.professor_nao_ganha_xp();
