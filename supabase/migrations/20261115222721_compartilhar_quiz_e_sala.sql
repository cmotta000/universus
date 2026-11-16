-- ADR 0006 / issue #51: compartilhamento de quiz e de sala entre professores.
--
-- Quiz (permissao 'usar'): o dono passa o quiz para outro professor pelo
-- e-mail. O colega ve o quiz completo (com gabarito), abre salas com ele
-- nas proprias turmas e pode "Duplicar para mim" para ter uma copia
-- independente e editavel. Ele nao altera nem exclui o original.
--
-- Sala (somente leitura): o professor que abriu a sala da acesso ao
-- placar, as tentativas e ao pergunta a pergunta para outro professor
-- (co-docente, coordenacao). Configurar, mudar prazo e encerrar continua
-- sendo so de quem abriu.
--
-- Nenhuma tabela ganha policy de escrita: tudo passa pelas RPCs abaixo,
-- security definer, com as mesmas regras de negocio. Aluno nunca entra
-- nas tabelas de compartilhamento (as RPCs exigem perfil de professor),
-- entao a policy nova de alternativas nao expoe `correta` a aluno.


-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------

create table if not exists public.quiz_compartilhamentos (
  quiz_id           uuid        not null references public.quizzes(id)  on delete cascade,
  professor_id      uuid        not null references public.profiles(id) on delete cascade,
  -- So 'usar' por enquanto. Edicao conjunta ficou de fora (ADR 0006):
  -- quem quer mudar o quiz duplica.
  permissao         text        not null default 'usar' check (permissao in ('usar')),
  compartilhado_por uuid        not null references public.profiles(id) on delete cascade,
  created_at        timestamptz not null default now(),
  primary key (quiz_id, professor_id)
);

create index if not exists quiz_compartilhamentos_professor_idx
  on public.quiz_compartilhamentos (professor_id);

create table if not exists public.sala_compartilhamentos (
  sala_id           uuid        not null references public.salas(id)    on delete cascade,
  professor_id      uuid        not null references public.profiles(id) on delete cascade,
  compartilhado_por uuid        not null references public.profiles(id) on delete cascade,
  created_at        timestamptz not null default now(),
  primary key (sala_id, professor_id)
);

create index if not exists sala_compartilhamentos_professor_idx
  on public.sala_compartilhamentos (professor_id);

alter table public.quiz_compartilhamentos enable row level security;
alter table public.sala_compartilhamentos enable row level security;

-- Leitura: o destinatario e o dono. Escrita: so pelas RPCs.
drop policy if exists quiz_compartilhamentos_select on public.quiz_compartilhamentos;
create policy quiz_compartilhamentos_select on public.quiz_compartilhamentos
  for select to authenticated
  using (professor_id = auth.uid() or private.is_quiz_owner(quiz_id));

drop policy if exists sala_compartilhamentos_select on public.sala_compartilhamentos;
create policy sala_compartilhamentos_select on public.sala_compartilhamentos
  for select to authenticated
  using (
    professor_id = auth.uid()
    or exists (select 1 from public.salas s where s.id = sala_id and s.host_id = auth.uid())
  );

revoke all on public.quiz_compartilhamentos from anon;
revoke all on public.sala_compartilhamentos from anon;
revoke insert, update, delete on public.quiz_compartilhamentos from authenticated;
revoke insert, update, delete on public.sala_compartilhamentos from authenticated;
grant select on public.quiz_compartilhamentos to authenticated;
grant select on public.sala_compartilhamentos to authenticated;


-- ---------------------------------------------------------------------
-- Helpers (schema private, fora da API)
-- ---------------------------------------------------------------------

create or replace function private.quiz_compartilhado_comigo(p_quiz uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.quiz_compartilhamentos c
     where c.quiz_id = p_quiz and c.professor_id = auth.uid()
  );
$$;

create or replace function private.pode_usar_quiz(p_quiz uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select private.is_quiz_owner(p_quiz) or private.quiz_compartilhado_comigo(p_quiz);
$$;

-- A pergunta esta em algum quiz compartilhado com quem pergunta. So
-- professor chega aqui com `true`: compartilhar exige perfil professor.
create or replace function private.pergunta_compartilhada_comigo(p_pergunta uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.quiz_perguntas qp
      join public.quiz_compartilhamentos c on c.quiz_id = qp.quiz_id
     where qp.pergunta_id = p_pergunta and c.professor_id = auth.uid()
  );
$$;

-- Quem pode ver os resultados da sala: quem abriu ou quem recebeu.
create or replace function private.pode_ver_sala(p_sala uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.salas s where s.id = p_sala and s.host_id = auth.uid())
      or exists (
           select 1 from public.sala_compartilhamentos c
            where c.sala_id = p_sala and c.professor_id = auth.uid()
         );
$$;

-- Acha o professor pelo e-mail. Erros com texto pronto para a tela.
create or replace function private.professor_por_email(p_email text)
returns public.profiles
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_email  text := lower(btrim(coalesce(p_email, '')));
  v_perfil public.profiles;
begin
  if v_email = '' then
    raise exception 'Informe o e-mail do professor.';
  end if;

  select p.* into v_perfil
    from auth.users u
    join public.profiles p on p.id = u.id
   where lower(u.email) = v_email
   limit 1;

  if v_perfil.id is null then
    raise exception 'Nenhum usuario com o e-mail %. Confira se o professor ja tem conta no Universus.', v_email;
  end if;

  if v_perfil.role is distinct from 'professor' then
    raise exception 'O e-mail % e de um aluno. So da para compartilhar com professores.', v_email;
  end if;

  if v_perfil.id = auth.uid() then
    raise exception 'Esse e-mail e o seu.';
  end if;

  return v_perfil;
end;
$$;

revoke all on function private.quiz_compartilhado_comigo(uuid)     from public, anon;
revoke all on function private.pode_usar_quiz(uuid)                from public, anon;
revoke all on function private.pergunta_compartilhada_comigo(uuid) from public, anon;
revoke all on function private.pode_ver_sala(uuid)                 from public, anon;
revoke all on function private.professor_por_email(text)           from public, anon, authenticated;
-- As policies rodam como o usuario logado e chamam estes helpers.
grant execute on function private.quiz_compartilhado_comigo(uuid)     to authenticated;
grant execute on function private.pode_usar_quiz(uuid)                to authenticated;
grant execute on function private.pergunta_compartilhada_comigo(uuid) to authenticated;
grant execute on function private.pode_ver_sala(uuid)                 to authenticated;


-- ---------------------------------------------------------------------
-- Policy: o professor que recebeu o quiz ve o gabarito
-- ---------------------------------------------------------------------

drop policy if exists alternativas_select on public.alternativas;
create policy alternativas_select on public.alternativas
  for select to authenticated
  using (
    private.is_pergunta_owner(pergunta_id)
    or private.pergunta_compartilhada_comigo(pergunta_id)
    or private.alternativa_revelada(id)
  );


-- ---------------------------------------------------------------------
-- RPCs: quiz
-- ---------------------------------------------------------------------

-- Compartilha o quiz com o professor dono do e-mail. Repetir nao duplica.
-- Devolve { professor_id, nome, email, ja_tinha }.
create or replace function public.compartilhar_quiz(p_quiz_id uuid, p_email text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_destino public.profiles;
  v_linhas  int;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado.';
  end if;

  if not private.is_quiz_owner(p_quiz_id) then
    raise exception 'So o dono do quiz pode compartilhar.';
  end if;

  v_destino := private.professor_por_email(p_email);

  insert into public.quiz_compartilhamentos (quiz_id, professor_id, compartilhado_por)
  values (p_quiz_id, v_destino.id, auth.uid())
  on conflict (quiz_id, professor_id) do nothing;

  get diagnostics v_linhas = row_count;

  return jsonb_build_object(
    'professor_id', v_destino.id,
    'nome',         v_destino.name,
    'email',        lower(btrim(p_email)),
    'ja_tinha',     v_linhas = 0
  );
end;
$$;

-- O dono tira o acesso de alguem, ou o proprio destinatario sai.
-- Salas ja abertas pelo destinatario continuam (historico e ranking).
create or replace function public.revogar_compartilhamento_quiz(p_quiz_id uuid, p_professor_id uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado.';
  end if;

  if not private.is_quiz_owner(p_quiz_id) and p_professor_id <> auth.uid() then
    raise exception 'So o dono do quiz pode tirar o acesso de outro professor.';
  end if;

  delete from public.quiz_compartilhamentos
   where quiz_id = p_quiz_id and professor_id = p_professor_id;
end;
$$;

-- Quem tem acesso ao quiz (so o dono consulta).
create or replace function public.compartilhamentos_do_quiz(p_quiz_id uuid)
returns table (professor_id uuid, nome text, email text, permissao text, compartilhado_em timestamptz)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not private.is_quiz_owner(p_quiz_id) then
    raise exception 'So o dono do quiz ve com quem ele foi compartilhado.';
  end if;

  return query
    select c.professor_id, p.name::text, u.email::text, c.permissao, c.created_at
      from public.quiz_compartilhamentos c
      join public.profiles p on p.id = c.professor_id
      join auth.users u      on u.id = c.professor_id
     where c.quiz_id = p_quiz_id
     order by c.created_at;
end;
$$;

-- "Compartilhados comigo": os quizzes que outros professores me passaram.
create or replace function public.quizzes_compartilhados_comigo()
returns table (
  id uuid, title text, description text, category text, subcategoria text,
  difficulty text, qtd_perguntas int, time_per_question int,
  permissao text, dono_id uuid, dono_nome text, compartilhado_em timestamptz
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select q.id, q.title, q.description, q.category, q.subcategoria,
         q.difficulty, q.qtd_perguntas, q.time_per_question,
         c.permissao, q.creator_id, p.name::text, c.created_at
    from public.quiz_compartilhamentos c
    join public.quizzes q  on q.id = c.quiz_id
    join public.profiles p on p.id = q.creator_id
   where c.professor_id = auth.uid()
   order by c.created_at desc;
$$;

-- Copia independente do quiz para quem chama: quiz, perguntas,
-- alternativas e ordem. A copia nasce privada, com codigo novo e com a
-- dificuldade observada zerada (obs_n/obs_acertos), porque as respostas
-- dos alunos do original continuam sendo do original.
create or replace function public.duplicar_quiz(p_quiz_id uuid)
returns table (id uuid, access_code text)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid      uuid := auth.uid();
  v_quiz     public.quizzes;
  v_novo     uuid;
  v_codigo   text;
  v_item     record;
  v_pergunta uuid;
begin
  if v_uid is null then
    raise exception 'Voce precisa estar logado.';
  end if;

  if not private.eh_professor() then
    raise exception 'So professor pode duplicar quiz.';
  end if;

  select * into v_quiz from public.quizzes q where q.id = p_quiz_id;

  if v_quiz.id is null then
    raise exception 'Quiz nao encontrado.';
  end if;

  if not private.pode_usar_quiz(p_quiz_id) and v_quiz.visibilidade <> 'publico' then
    raise exception 'Esse quiz nao foi compartilhado com voce.';
  end if;

  loop
    v_codigo := upper(substr(md5(random()::text), 1, 6));
    exit when not exists (select 1 from public.quizzes q where q.access_code = v_codigo);
  end loop;

  insert into public.quizzes (
    creator_id, title, description, category, subcategoria, difficulty,
    time_per_question, access_code, visibilidade, qtd_perguntas,
    game_mode, config_ajudas
  )
  values (
    v_uid, v_quiz.title || ' (cópia)', v_quiz.description, v_quiz.category,
    v_quiz.subcategoria, v_quiz.difficulty, v_quiz.time_per_question, v_codigo,
    'privado', v_quiz.qtd_perguntas, v_quiz.game_mode, v_quiz.config_ajudas
  )
  returning quizzes.id into v_novo;

  for v_item in
    select qp.pergunta_id, qp.ordem, qp.tempo_limite
      from public.quiz_perguntas qp
     where qp.quiz_id = p_quiz_id
     order by qp.ordem, qp.id
  loop
    insert into public.perguntas (
      professor_id, enunciado, imagem_url, explicacao, categoria,
      dificuldade, nivel, subcategoria
    )
    select v_uid, p.enunciado, p.imagem_url, p.explicacao, p.categoria,
           p.dificuldade, p.nivel, p.subcategoria
      from public.perguntas p
     where p.id = v_item.pergunta_id
    returning perguntas.id into v_pergunta;

    insert into public.alternativas (pergunta_id, texto, imagem_url, correta, ordem)
    select v_pergunta, a.texto, a.imagem_url, a.correta, a.ordem
      from public.alternativas a
     where a.pergunta_id = v_item.pergunta_id;

    insert into public.quiz_perguntas (quiz_id, pergunta_id, ordem, tempo_limite)
    values (v_novo, v_pergunta, v_item.ordem, v_item.tempo_limite);
  end loop;

  return query select v_novo, v_codigo;
end;
$$;


-- ---------------------------------------------------------------------
-- RPCs: sala (somente leitura para quem recebe)
-- ---------------------------------------------------------------------

create or replace function public.compartilhar_sala(p_sala_id uuid, p_email text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_destino public.profiles;
  v_linhas  int;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado.';
  end if;

  if not exists (select 1 from public.salas s where s.id = p_sala_id and s.host_id = auth.uid()) then
    raise exception 'So quem abriu a sala pode compartilhar.';
  end if;

  v_destino := private.professor_por_email(p_email);

  insert into public.sala_compartilhamentos (sala_id, professor_id, compartilhado_por)
  values (p_sala_id, v_destino.id, auth.uid())
  on conflict (sala_id, professor_id) do nothing;

  get diagnostics v_linhas = row_count;

  return jsonb_build_object(
    'professor_id', v_destino.id,
    'nome',         v_destino.name,
    'email',        lower(btrim(p_email)),
    'ja_tinha',     v_linhas = 0
  );
end;
$$;

create or replace function public.revogar_compartilhamento_sala(p_sala_id uuid, p_professor_id uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado.';
  end if;

  if not exists (select 1 from public.salas s where s.id = p_sala_id and s.host_id = auth.uid())
     and p_professor_id <> auth.uid() then
    raise exception 'So quem abriu a sala pode tirar o acesso de outro professor.';
  end if;

  delete from public.sala_compartilhamentos
   where sala_id = p_sala_id and professor_id = p_professor_id;
end;
$$;

create or replace function public.compartilhamentos_da_sala(p_sala_id uuid)
returns table (professor_id uuid, nome text, email text, compartilhado_em timestamptz)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.salas s where s.id = p_sala_id and s.host_id = auth.uid()) then
    raise exception 'So quem abriu a sala ve com quem ela foi compartilhada.';
  end if;

  return query
    select c.professor_id, p.name::text, u.email::text, c.created_at
      from public.sala_compartilhamentos c
      join public.profiles p on p.id = c.professor_id
      join auth.users u      on u.id = c.professor_id
     where c.sala_id = p_sala_id
     order by c.created_at;
end;
$$;

create or replace function public.salas_compartilhadas_comigo()
returns table (
  sala_id uuid, codigo text, estado text, quiz_titulo text, categoria text,
  turma_nome text, dono_nome text, abre_em timestamptz, fecha_em timestamptz,
  criada_em timestamptz, compartilhado_em timestamptz
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select s.id, s.codigo, s.estado, q.title, q.category,
         t.nome::text, p.name::text, s.abre_em, s.fecha_em,
         s.created_at, c.created_at
    from public.sala_compartilhamentos c
    join public.salas s     on s.id = c.sala_id
    join public.quizzes q   on q.id = s.quiz_id
    join public.profiles p  on p.id = s.host_id
    left join public.turmas t on t.id = s.turma_id
   where c.professor_id = auth.uid()
   order by c.created_at desc;
$$;


-- ---------------------------------------------------------------------
-- Funcoes existentes que mudam
-- ---------------------------------------------------------------------

-- criar_sala_aberta: aceita quiz compartilhado. O resto e igual a
-- 20260906120000_quiz_aberto_assincrono (a sala continua na turma de
-- quem abre, ADR 0003).
create or replace function public.criar_sala_aberta(p_quiz_id uuid, p_abre_em timestamp with time zone DEFAULT NULL::timestamp with time zone, p_fecha_em timestamp with time zone DEFAULT NULL::timestamp with time zone, p_turma_id uuid DEFAULT NULL::uuid)
 RETURNS salas
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

  if p_turma_id is null then
    raise exception 'Escolha uma turma para publicar o quiz. Todo quiz aberto fica dentro de uma turma.';
  end if;

  if not exists (
    select 1 from public.turmas t
     where t.id = p_turma_id and t.professor_id = auth.uid()
  ) then
    raise exception 'Essa turma nao e sua.';
  end if;

  select * into v_quiz from public.quizzes where id = p_quiz_id;

  if v_quiz.id is null then
    raise exception 'Quiz nao encontrado.';
  end if;

  if v_quiz.creator_id <> auth.uid()
     and v_quiz.visibilidade <> 'publico'
     and not private.quiz_compartilhado_comigo(p_quiz_id) then
    raise exception 'Esse quiz e privado. Peca ao criador para publicar ou compartilhar com voce.';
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
$function$;

-- excluir_quiz: salas.quiz_id e on delete cascade. Sem esta trava, o dono
-- apagaria as salas (e as respostas dos alunos) que colegas abriram com o
-- quiz compartilhado. Os compartilhamentos em si caem junto (cascade).
create or replace function public.excluir_quiz(p_quiz uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_perguntas uuid[];
begin
  if not exists (select 1 from quizzes q where q.id = p_quiz and q.creator_id = auth.uid()) then
    raise exception 'Quiz nao encontrado ou voce nao e o dono dele.';
  end if;

  if exists (select 1 from salas s where s.quiz_id = p_quiz and s.host_id <> auth.uid()) then
    raise exception 'Outros professores ja abriram salas com esse quiz. Excluir apagaria os resultados das turmas deles; tire o compartilhamento para ninguem abrir salas novas.';
  end if;

  select array_agg(qp.pergunta_id) into v_perguntas
  from quiz_perguntas qp
  where qp.quiz_id = p_quiz;

  delete from quizzes where id = p_quiz;

  -- so remove as perguntas que nao ficaram vinculadas a nenhum outro quiz
  if v_perguntas is not null then
    delete from perguntas p
    where p.id = any(v_perguntas)
      and p.professor_id = auth.uid()
      and not exists (select 1 from quiz_perguntas qp where qp.pergunta_id = p.id);
  end if;
end;
$function$;

-- detalhe_sala_professor e tentativas_da_sala: quem recebeu a sala tambem
-- le. `sala.eh_dono` diz a tela se mostra os controles de configuracao.
-- (corpo gerado a partir da versao em 20260811145844 / 20261027190000)

CREATE OR REPLACE FUNCTION public.detalhe_sala_professor(p_sala_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_sala record;
  v_jogadores jsonb;
  v_perguntas jsonb;
begin
  select s.id, s.host_id, s.codigo, s.estado, s.created_at, s.total_perguntas, s.quiz_id,
         q.title, q.category, q.subcategoria, q.difficulty
    into v_sala
    from public.salas s
    join public.quizzes q on q.id = s.quiz_id
   where s.id = p_sala_id
     and private.pode_ver_sala(s.id);

  if not found then
    raise exception 'Essa sala nao e sua.';
  end if;

  select coalesce(jsonb_agg(
           jsonb_build_object(
             'posicao', o.pos,
             'player_id', o.pid,
             'nome', o.nome,
             'pontos', o.pts,
             'acertos', o.ok,
             'respondidas', o.qtd,
             'aproveitamento', case when o.qtd > 0 then round(o.ok * 100.0 / o.qtd)::int else 0 end,
             'melhor_streak', o.streak
           ) order by o.pos
         ), '[]'::jsonb)
    into v_jogadores
    from (
      select
        b.pid, b.nome, b.pts, b.ok, b.qtd, b.streak,
        row_number() over (order by b.pts desc, b.ok desc, b.entrou asc)::int as pos
      from (
        select
          sj.player_id as pid,
          coalesce(p.name, sj.nome) as nome,
          sj.pontos as pts,
          sj.acertos as ok,
          sj.melhor_streak as streak,
          sj.entrou_em as entrou,
          (select count(*)::int from public.sala_respostas sr where sr.jogador_id = sj.id) as qtd
        from public.sala_jogadores sj
        left join public.profiles p on p.id = sj.player_id
        where sj.sala_id = p_sala_id
      ) b
    ) o;

  with itens as (
    select qp.ordem as idx, pg.id as pergunta, pg.enunciado as enunciado,
           coalesce(nullif(btrim(pg.categoria), ''), nullif(btrim(q.category), '')) as cat,
           coalesce(nullif(btrim(pg.subcategoria), ''), nullif(btrim(q.subcategoria), '')) as sub
    from public.quiz_perguntas qp
    join public.perguntas pg on pg.id = qp.pergunta_id
    join public.quizzes q    on q.id = qp.quiz_id
    where qp.quiz_id = v_sala.quiz_id
  ),
  stats as (
    select sr.pergunta_id as pergunta,
           count(*)::int as qtd,
           count(*) filter (where sr.correta)::int as ok,
           coalesce(round(avg(sr.tempo_ms))::int, 0) as tempo
    from public.sala_respostas sr
    where sr.sala_id = p_sala_id
    group by sr.pergunta_id
  ),
  marcacoes as (
    select sr.pergunta_id as pergunta, sr.alternativa_id as alternativa, count(*)::int as qtd
    from public.sala_respostas sr
    where sr.sala_id = p_sala_id and sr.alternativa_id is not null
    group by sr.pergunta_id, sr.alternativa_id
  )
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'index', i.idx,
             'pergunta_id', i.pergunta,
             'enunciado', i.enunciado,
             'categoria', i.cat,
             'subcategoria', i.sub,
             'respondidas', coalesce(st.qtd, 0),
             'acertos', coalesce(st.ok, 0),
             'aproveitamento', case when coalesce(st.qtd, 0) > 0
                                    then round(st.ok * 100.0 / st.qtd)::int else 0 end,
             'tempo_medio_ms', coalesce(st.tempo, 0),
             'alternativas', (
               select coalesce(jsonb_agg(
                        jsonb_build_object(
                          'id', a.id,
                          'texto', a.texto,
                          'correta', a.correta,
                          'ordem', a.ordem,
                          'marcacoes', coalesce(mk.qtd, 0),
                          'percentual', case when coalesce(st.qtd, 0) > 0
                                             then round(coalesce(mk.qtd, 0) * 100.0 / st.qtd)::int else 0 end
                        ) order by a.ordem
                      ), '[]'::jsonb)
               from public.alternativas a
               left join marcacoes mk on mk.pergunta = a.pergunta_id and mk.alternativa = a.id
               where a.pergunta_id = i.pergunta
             )
           ) order by i.idx
         ), '[]'::jsonb)
    into v_perguntas
    from itens i
    left join stats st on st.pergunta = i.pergunta;

  return jsonb_build_object(
    'sala', jsonb_build_object(
      'id', v_sala.id,
      'eh_dono', v_sala.host_id = auth.uid(),
      'codigo', v_sala.codigo,
      'estado', v_sala.estado,
      'criada_em', v_sala.created_at,
      'total_perguntas', v_sala.total_perguntas,
      'quiz_titulo', v_sala.title,
      'categoria', v_sala.category,
      'subcategoria', nullif(btrim(coalesce(v_sala.subcategoria, '')), ''),
      'dificuldade', v_sala.difficulty
    ),
    'jogadores', coalesce(v_jogadores, '[]'::jsonb),
    'perguntas', coalesce(v_perguntas, '[]'::jsonb)
  );
end;
$function$

;

CREATE OR REPLACE FUNCTION public.tentativas_da_sala(p_sala_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_sala public.salas;
begin
  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  if auth.uid() is null or not private.pode_ver_sala(v_sala.id) then
    raise exception 'So quem publicou o quiz (ou recebeu a sala) ve as tentativas.';
  end if;

  return jsonb_build_object(
    'criterio_nota',  v_sala.criterio_nota,
    'max_tentativas', v_sala.max_tentativas,
    'ordem_adaptativa', v_sala.ordem_adaptativa,
    'alunos', coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'player_id',       sj.player_id,
                 'tentativa_atual', sj.tentativa,
                 'em_andamento',    sj.finalizado_em is null,
                 'tentativas', coalesce((
                   select jsonb_agg(
                            jsonb_build_object(
                              'numero',        t.numero,
                              'pontos',        t.pontos,
                              'acertos',       t.acertos,
                              'respondidas',   t.respondidas,
                              'finalizada_em', t.finalizada_em
                            )
                            order by t.numero
                          )
                     from public.sala_tentativas t
                    where t.jogador_id = sj.id
                 ), '[]'::jsonb)
               )
             )
        from public.sala_jogadores sj
       where sj.sala_id = p_sala_id
    ), '[]'::jsonb)
  );
end;
$function$

;


-- ---------------------------------------------------------------------
-- Permissoes das RPCs novas
-- ---------------------------------------------------------------------

revoke all on function public.compartilhar_quiz(uuid, text)                   from public, anon;
revoke all on function public.revogar_compartilhamento_quiz(uuid, uuid)       from public, anon;
revoke all on function public.compartilhamentos_do_quiz(uuid)                 from public, anon;
revoke all on function public.quizzes_compartilhados_comigo()                 from public, anon;
revoke all on function public.duplicar_quiz(uuid)                             from public, anon;
revoke all on function public.compartilhar_sala(uuid, text)                   from public, anon;
revoke all on function public.revogar_compartilhamento_sala(uuid, uuid)       from public, anon;
revoke all on function public.compartilhamentos_da_sala(uuid)                 from public, anon;
revoke all on function public.salas_compartilhadas_comigo()                   from public, anon;

grant execute on function public.compartilhar_quiz(uuid, text)                to authenticated;
grant execute on function public.revogar_compartilhamento_quiz(uuid, uuid)    to authenticated;
grant execute on function public.compartilhamentos_do_quiz(uuid)              to authenticated;
grant execute on function public.quizzes_compartilhados_comigo()              to authenticated;
grant execute on function public.duplicar_quiz(uuid)                          to authenticated;
grant execute on function public.compartilhar_sala(uuid, text)                to authenticated;
grant execute on function public.revogar_compartilhamento_sala(uuid, uuid)    to authenticated;
grant execute on function public.compartilhamentos_da_sala(uuid)              to authenticated;
grant execute on function public.salas_compartilhadas_comigo()                to authenticated;
