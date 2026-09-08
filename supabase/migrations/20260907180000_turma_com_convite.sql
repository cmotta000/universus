-- =====================================================================
-- Turma vira o lugar em que o ALUNO entra - Universus
--
-- Ate aqui a turma so existia para o professor: ela agrupava salas e
-- recortava relatorios, mas o aluno nunca ouvia falar dela. Do lado de
-- ca ele continuava digitando um codigo de sala por vez, sem nenhuma
-- nocao de "a turma tem varios quizzes".
--
-- Agora a turma tem convite e membros - e public.turma_alunos, que
-- estava no schema desde o inicio sem nenhum uso, passa a ser a lista de
-- quem entrou.
--
-- REGRA DE ACESSO (decisao de produto): o codigo da SALA continua sendo
-- um atalho que funciona sempre, para qualquer sala, sem virar membro de
-- nada. A turma organiza a NAVEGACAO, nao tranca a porta.
--
-- O que "privada" muda e a VITRINE, nao o acesso: os quizzes de uma
-- turma privada nao aparecem na lista publica para quem nao e membro.
-- Anunciar para todo mundo o quiz de uma turma privada esvaziaria a
-- palavra "privada", mesmo sem bloquear ninguem que tenha o codigo.
--
-- Codigo de turma tem 8 caracteres; o de sala tem 6. Isso e proposital:
-- os dois vivem em tabelas diferentes e poderiam colidir, e uma tela que
-- aceite os dois num campo so precisa saber, sem ambiguidade, qual deles
-- o aluno digitou.
-- =====================================================================


-- ---------------------------------------------------------------------
-- Colunas novas em turmas
-- ---------------------------------------------------------------------

alter table public.turmas add column if not exists codigo       text;
alter table public.turmas add column if not exists visibilidade text not null default 'privada';
alter table public.turmas add column if not exists descricao    text;

alter table public.turmas drop constraint if exists turmas_visibilidade_check;
alter table public.turmas add constraint turmas_visibilidade_check
  check (visibilidade in ('privada', 'publica'));


-- ---------------------------------------------------------------------
-- private.gerar_codigo_turma: 8 caracteres, mesmo alfabeto sem
-- ambiguidade visual dos codigos de sala (sem O/0 e I/1, que o aluno
-- erraria ao copiar do quadro).
--
-- Volatile por causa do random(); a unicidade e conferida aqui, e o
-- indice unico logo abaixo e a rede de seguranca contra duas sessoes
-- gerando o mesmo codigo no mesmo instante.
-- ---------------------------------------------------------------------

create or replace function private.gerar_codigo_turma()
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_codigo     text;
  v_tentativas int := 0;
begin
  loop
    v_tentativas := v_tentativas + 1;

    select string_agg(
             substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
                    floor(random() * 32 + 1)::int, 1), '')
      into v_codigo
      from generate_series(1, 8);

    exit when not exists (select 1 from public.turmas where codigo = v_codigo);

    if v_tentativas > 50 then
      raise exception 'Nao foi possivel gerar um codigo de convite. Tente de novo.';
    end if;
  end loop;

  return v_codigo;
end;
$$;

revoke all on function private.gerar_codigo_turma() from public, anon, authenticated;


-- As turmas criadas antes dos convites existirem nasceram sem codigo.
-- Sem este preenchimento elas ficariam para sempre sem como convidar
-- ninguem, e o "not null" logo abaixo nem passaria.
do $$
declare
  v_turma record;
begin
  for v_turma in select id from public.turmas where codigo is null loop
    update public.turmas
       set codigo = private.gerar_codigo_turma()
     where id = v_turma.id;
  end loop;
end $$;

alter table public.turmas alter column codigo set not null;

create unique index if not exists turmas_codigo_idx on public.turmas (codigo);

-- A vitrine varre por visibilidade; sem indice seria seq scan em turmas
-- a cada carga da tela do aluno.
create index if not exists turmas_publicas_idx on public.turmas (visibilidade);

-- "Quais turmas eu sou membro" e a consulta mais repetida do lado do
-- aluno - ela entra em toda listagem de quiz aberto.
create index if not exists turma_alunos_aluno_idx on public.turma_alunos (aluno_id);


-- ---------------------------------------------------------------------
-- private.turma_visivel: a turma aparece nas listagens para quem chama?
--
-- Publica aparece para todos. Privada so para quem entrou e para o dono.
-- E so sobre LISTAR: entrar por codigo de sala nao passa por aqui.
-- ---------------------------------------------------------------------

create or replace function private.turma_visivel(p_turma uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.turmas t
     where t.id = p_turma
       and (
         t.visibilidade = 'publica'
         or t.professor_id = auth.uid()
         or exists (
           select 1 from public.turma_alunos ta
            where ta.turma_id = t.id and ta.aluno_id = auth.uid()
         )
       )
  );
$$;

revoke all on function private.turma_visivel(uuid) from public, anon, authenticated;


-- =====================================================================
-- Lado do professor
-- =====================================================================

-- criar_turma ganha visibilidade e descricao, e ja nasce com convite.
drop function if exists public.criar_turma(text);

create or replace function public.criar_turma(
  p_nome         text,
  p_visibilidade text default 'privada',
  p_descricao    text default null
)
returns public.turmas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_nome  text;
  v_vis   text;
  v_turma public.turmas;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para criar uma turma.';
  end if;

  v_nome := nullif(btrim(coalesce(p_nome, '')), '');

  if v_nome is null then
    raise exception 'De um nome para a turma.';
  end if;

  if length(v_nome) > 60 then
    raise exception 'O nome da turma e muito longo (maximo 60 caracteres).';
  end if;

  v_vis := lower(btrim(coalesce(p_visibilidade, 'privada')));

  if v_vis not in ('privada', 'publica') then
    raise exception 'Visibilidade invalida: %.', p_visibilidade;
  end if;

  if exists (
    select 1 from public.turmas t
     where t.professor_id = auth.uid()
       and lower(t.nome) = lower(v_nome)
  ) then
    raise exception 'Voce ja tem uma turma com esse nome.';
  end if;

  insert into public.turmas (professor_id, nome, visibilidade, descricao, codigo)
  values (
    auth.uid(), v_nome, v_vis,
    nullif(btrim(coalesce(p_descricao, '')), ''),
    private.gerar_codigo_turma()
  )
  returning * into v_turma;

  return v_turma;
end;
$$;

revoke all on function public.criar_turma(text, text, text) from public, anon;
grant execute on function public.criar_turma(text, text, text) to authenticated;


-- atualizar_turma substitui renomear_turma: agora ha tres campos
-- editaveis e nao faz sentido uma RPC por campo.
drop function if exists public.renomear_turma(uuid, text);

create or replace function public.atualizar_turma(
  p_turma_id     uuid,
  p_nome         text,
  p_visibilidade text,
  p_descricao    text default null
)
returns public.turmas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_nome  text;
  v_vis   text;
  v_turma public.turmas;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para editar uma turma.';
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

  v_vis := lower(btrim(coalesce(p_visibilidade, v_turma.visibilidade)));

  if v_vis not in ('privada', 'publica') then
    raise exception 'Visibilidade invalida: %.', p_visibilidade;
  end if;

  -- O "id <> p_turma_id" deixa a turma manter o proprio nome: sem ele,
  -- salvar sem mudar o nome acusaria repeticao contra ela mesma.
  if exists (
    select 1 from public.turmas t
     where t.professor_id = auth.uid()
       and t.id <> p_turma_id
       and lower(t.nome) = lower(v_nome)
  ) then
    raise exception 'Voce ja tem uma turma com esse nome.';
  end if;

  update public.turmas
     set nome         = v_nome,
         visibilidade = v_vis,
         descricao    = nullif(btrim(coalesce(p_descricao, '')), '')
   where id = p_turma_id
  returning * into v_turma;

  return v_turma;
end;
$$;

revoke all on function public.atualizar_turma(uuid, text, text, text) from public, anon;
grant execute on function public.atualizar_turma(uuid, text, text, text) to authenticated;


-- Convite vazou, ex-aluno continua entrando, turma virou outra: trocar o
-- codigo invalida o antigo sem mexer em quem ja e membro.
create or replace function public.regerar_codigo_turma(p_turma_id uuid)
returns public.turmas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_turma public.turmas;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para trocar o convite.';
  end if;

  select * into v_turma from public.turmas where id = p_turma_id;

  if v_turma.id is null then
    raise exception 'Turma nao encontrada.';
  end if;

  if v_turma.professor_id <> auth.uid() then
    raise exception 'Essa turma nao e sua.';
  end if;

  update public.turmas
     set codigo = private.gerar_codigo_turma()
   where id = p_turma_id
  returning * into v_turma;

  return v_turma;
end;
$$;

revoke all on function public.regerar_codigo_turma(uuid) from public, anon;
grant execute on function public.regerar_codigo_turma(uuid) to authenticated;


-- minhas_turmas passa a devolver o convite, a visibilidade e quantos
-- membros a turma tem. Drop antes: sao parametros OUT, "create or
-- replace" nao muda a lista de colunas de um RETURNS TABLE.
drop function if exists public.minhas_turmas();

create or replace function public.minhas_turmas()
returns table (
  turma_id       uuid,
  nome           text,
  codigo         text,
  visibilidade   text,
  descricao      text,
  membros        int,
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
    t.codigo,
    t.visibilidade,
    t.descricao,
    coalesce(m.qtd, 0),
    coalesce(s.qtd, 0),
    coalesce(j.qtd, 0),
    coalesce(r.qtd, 0),
    coalesce(r.ok, 0),
    case when coalesce(r.qtd, 0) > 0
         then round(r.ok * 100.0 / r.qtd)::int
         else 0 end,
    greatest(r.ultima, s.ultima),
    t.created_at
  from public.turmas t
  left join lateral (
    select count(*)::int as qtd
      from public.turma_alunos ta
     where ta.turma_id = t.id
  ) m on true
  left join lateral (
    select count(*)::int as qtd, max(s.created_at) as ultima
      from public.salas s
     where s.turma_id = t.id and s.host_id = auth.uid()
  ) s on true
  -- "alunos" e quem de fato JOGOU, e nao se confunde com "membros":
  -- entrar na turma e jogar um quiz dela sao coisas diferentes, e a
  -- diferenca entre os dois numeros e justamente o que o professor quer
  -- ver (30 entraram, 12 jogaram).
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


-- Quem entrou na turma, com o que cada um produziu nas salas DELA.
create or replace function public.membros_da_turma(p_turma_id uuid)
returns table (
  aluno_id       uuid,
  nome           text,
  entrou_em      timestamptz,
  partidas       int,
  pontos         int,
  respondidas    int,
  acertos        int,
  aproveitamento int
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not private.is_turma_owner(p_turma_id) then
    raise exception 'Essa turma nao e sua.';
  end if;

  return query
    select
      ta.aluno_id,
      coalesce(nullif(btrim(p.name), ''), 'Explorador')::text,
      ta.created_at,
      coalesce(x.salas, 0),
      coalesce(x.pontos, 0),
      coalesce(y.qtd, 0),
      coalesce(y.ok, 0),
      case when coalesce(y.qtd, 0) > 0
           then round(y.ok * 100.0 / y.qtd)::int
           else 0 end
    from public.turma_alunos ta
    left join public.profiles p on p.id = ta.aluno_id
    -- Dois laterais, nao um. Juntar sala_jogadores com sala_respostas no
    -- mesmo agregado multiplicaria sum(pontos) pelo numero de respostas
    -- do aluno: 8 respostas numa sala de 200 pontos virariam 1600.
    left join lateral (
      select count(*)::int as salas,
             coalesce(sum(sj.pontos), 0)::int as pontos
        from public.sala_jogadores sj
        join public.salas s on s.id = sj.sala_id
       where s.turma_id = p_turma_id
         and sj.player_id = ta.aluno_id
    ) x on true
    left join lateral (
      select count(*)::int as qtd,
             (count(*) filter (where sr.correta))::int as ok
        from public.sala_respostas sr
        join public.sala_jogadores sj on sj.id = sr.jogador_id
        join public.salas s on s.id = sj.sala_id
       where s.turma_id = p_turma_id
         and sj.player_id = ta.aluno_id
    ) y on true
    where ta.turma_id = p_turma_id
    order by coalesce(x.pontos, 0) desc, 2 asc;
end;
$$;

revoke all on function public.membros_da_turma(uuid) from public, anon;
grant execute on function public.membros_da_turma(uuid) to authenticated;


-- Tirar alguem da turma NAO apaga o que ele jogou: as partidas dele
-- continuam nos relatorios da turma, porque aconteceram. Sair da lista e
-- perder o acesso dali para a frente, nao reescrever o passado.
create or replace function public.remover_membro(
  p_turma_id uuid,
  p_aluno_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_removidos int;
begin
  if not private.is_turma_owner(p_turma_id) then
    raise exception 'Essa turma nao e sua.';
  end if;

  delete from public.turma_alunos
   where turma_id = p_turma_id and aluno_id = p_aluno_id;

  get diagnostics v_removidos = row_count;

  return jsonb_build_object('ok', true, 'removido', v_removidos > 0);
end;
$$;

revoke all on function public.remover_membro(uuid, uuid) from public, anon;
grant execute on function public.remover_membro(uuid, uuid) to authenticated;


-- =====================================================================
-- Lado do aluno
-- =====================================================================

-- entrar_turma: o convite. Aceita turma privada e publica - o codigo e a
-- prova de que alguem te chamou.
--
-- Reentrar e idempotente: quem ja e membro recebe `ja_era_membro` em vez
-- de um erro, porque clicar duas vezes no link do convite e o caso
-- comum, nao um problema.
create or replace function public.entrar_turma(p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_turma public.turmas;
  v_ja    boolean;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para entrar em uma turma.';
  end if;

  select * into v_turma
    from public.turmas
   where codigo = upper(btrim(coalesce(p_codigo, '')));

  if v_turma.id is null then
    raise exception 'Convite nao encontrado. Confira o codigo.';
  end if;

  if v_turma.professor_id = auth.uid() then
    raise exception 'Essa turma e sua. Voce ja a administra.';
  end if;

  select exists (
    select 1 from public.turma_alunos
     where turma_id = v_turma.id and aluno_id = auth.uid()
  ) into v_ja;

  if not v_ja then
    -- "on conflict do nothing" e a rede contra duas abas enviando o
    -- convite ao mesmo tempo: o unique (turma_id, aluno_id) rejeitaria a
    -- segunda com erro de constraint, em ingles, na cara do aluno.
    insert into public.turma_alunos (turma_id, aluno_id)
    values (v_turma.id, auth.uid())
    on conflict (turma_id, aluno_id) do nothing;
  end if;

  return jsonb_build_object(
    'turma_id',      v_turma.id,
    'nome',          v_turma.nome,
    'visibilidade',  v_turma.visibilidade,
    'ja_era_membro', v_ja
  );
end;
$$;

revoke all on function public.entrar_turma(text) from public, anon;
grant execute on function public.entrar_turma(text) to authenticated;


-- Entrar pela vitrine, sem codigo. So vale para turma publica: e essa a
-- diferenca entre publica e privada.
create or replace function public.entrar_turma_publica(p_turma_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_turma public.turmas;
  v_ja    boolean;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para entrar em uma turma.';
  end if;

  select * into v_turma from public.turmas where id = p_turma_id;

  if v_turma.id is null then
    raise exception 'Turma nao encontrada.';
  end if;

  if v_turma.visibilidade <> 'publica' then
    raise exception 'Essa turma e privada. Peca o convite ao professor.';
  end if;

  if v_turma.professor_id = auth.uid() then
    raise exception 'Essa turma e sua. Voce ja a administra.';
  end if;

  select exists (
    select 1 from public.turma_alunos
     where turma_id = v_turma.id and aluno_id = auth.uid()
  ) into v_ja;

  if not v_ja then
    insert into public.turma_alunos (turma_id, aluno_id)
    values (v_turma.id, auth.uid())
    on conflict (turma_id, aluno_id) do nothing;
  end if;

  return jsonb_build_object(
    'turma_id',      v_turma.id,
    'nome',          v_turma.nome,
    'ja_era_membro', v_ja
  );
end;
$$;

revoke all on function public.entrar_turma_publica(uuid) from public, anon;
grant execute on function public.entrar_turma_publica(uuid) to authenticated;


create or replace function public.sair_turma(p_turma_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_removidos int;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado.';
  end if;

  delete from public.turma_alunos
   where turma_id = p_turma_id and aluno_id = auth.uid();

  get diagnostics v_removidos = row_count;

  return jsonb_build_object('ok', true, 'saiu', v_removidos > 0);
end;
$$;

revoke all on function public.sair_turma(uuid) from public, anon;
grant execute on function public.sair_turma(uuid) to authenticated;


-- As turmas em que o aluno entrou, com quantos quizzes cada uma tem
-- disponiveis agora e quantos ele ja terminou. E a tela inicial dele.
create or replace function public.minhas_turmas_aluno()
returns table (
  turma_id      uuid,
  nome          text,
  descricao     text,
  visibilidade  text,
  professor     text,
  quizzes       int,
  finalizados   int,
  entrou_em     timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    t.id,
    t.nome,
    t.descricao,
    t.visibilidade,
    coalesce(nullif(btrim(p.name), ''), 'Professor')::text,
    coalesce(q.qtd, 0),
    coalesce(q.meus, 0),
    ta.created_at
  from public.turma_alunos ta
  join public.turmas t   on t.id = ta.turma_id
  left join public.profiles p on p.id = t.professor_id
  left join lateral (
    select
      count(*)::int as qtd,
      (count(*) filter (
         where exists (
           select 1 from public.sala_jogadores sj
            where sj.sala_id = s.id
              and sj.player_id = auth.uid()
              and sj.finalizado_em is not null
         )
       ))::int as meus
      from public.salas s
     where s.turma_id = t.id
       and s.modo = 'assincrono'
       and s.estado = 'aberta'
  ) q on true
  where ta.aluno_id = auth.uid()
  order by t.nome
$$;

revoke all on function public.minhas_turmas_aluno() from public, anon;
grant execute on function public.minhas_turmas_aluno() to authenticated;


-- A vitrine das turmas publicas, de todos os professores.
--
-- `sou_membro` evita o card oferecer "Entrar" para quem ja entrou - e o
-- mesmo motivo de salas_abertas devolver `sou_anfitriao`.
create or replace function public.turmas_publicas(p_limite int default 60)
returns table (
  turma_id     uuid,
  nome         text,
  descricao    text,
  professor    text,
  membros      int,
  quizzes      int,
  sou_membro   boolean,
  criada_em    timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    t.id,
    t.nome,
    t.descricao,
    coalesce(nullif(btrim(p.name), ''), 'Professor')::text,
    coalesce(m.qtd, 0),
    coalesce(q.qtd, 0),
    exists (
      select 1 from public.turma_alunos ta
       where ta.turma_id = t.id and ta.aluno_id = auth.uid()
    ),
    t.created_at
  from public.turmas t
  left join public.profiles p on p.id = t.professor_id
  left join lateral (
    select count(*)::int as qtd
      from public.turma_alunos ta
     where ta.turma_id = t.id
  ) m on true
  left join lateral (
    select count(*)::int as qtd
      from public.salas s
     where s.turma_id = t.id
       and s.modo = 'assincrono'
       and s.estado = 'aberta'
  ) q on true
  where t.visibilidade = 'publica'
    -- A propria turma do professor nao entra na vitrine dele: ele a
    -- administra pela tela de Turmas, e um botao "Entrar" que sempre
    -- falha seria so ruido.
    and t.professor_id is distinct from auth.uid()
  order by coalesce(q.qtd, 0) desc, t.nome
  limit greatest(1, least(coalesce(p_limite, 60), 200))
$$;

revoke all on function public.turmas_publicas(int) from public, anon;
grant execute on function public.turmas_publicas(int) to authenticated;


-- Os quizzes de UMA turma, do ponto de vista do aluno. Mesmo formato de
-- salas_abertas, para a tela poder reaproveitar o card.
--
-- O fechamento preguicoso roda antes do select, como nas outras
-- listagens: senao um quiz cujo prazo venceu ontem apareceria aberto.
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
  sou_anfitriao        boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para ver os quizzes da turma.';
  end if;

  -- Listar o conteudo de uma turma privada exige ser membro (ou dono).
  -- Nao e sobre jogar - quem tiver o codigo da sala continua entrando -
  -- e sobre nao publicar o conteudo dela para quem nao foi convidado.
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
      (s.host_id = auth.uid())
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
    order by s.fecha_em asc nulls last, s.created_at desc;
end;
$$;

revoke all on function public.quizzes_da_turma(uuid) from public, anon;
grant execute on function public.quizzes_da_turma(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- salas_abertas: a vitrine geral para de anunciar turma privada.
--
-- O acesso nao muda - com o codigo da sala o aluno entra igual. O que
-- muda e a LISTAGEM: um quiz de turma privada nao aparece para quem nao
-- foi convidado, senao "privada" nao quer dizer nada.
--
-- Drop antes: o retorno ganhou turma_id/turma_nome, e RETURNS TABLE nao
-- muda de colunas com "create or replace".
-- ---------------------------------------------------------------------

drop function if exists public.salas_abertas(int);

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
  turma_nome           text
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
      tu.nome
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
