-- Assistente do professor (edge function assistente-professor).
--
-- O assistente responde perguntas sobre a turma ("quem esta indo pior?",
-- "qual assunto a turma mais erra?") chamando estas funcoes como
-- ferramentas. Elas rodam com o JWT do professor que perguntou: cada uma
-- so enxerga as salas que ELE abriu ou que outro professor compartilhou com
-- ele. Nada aqui grava; tudo e leitura agregada.
--
-- Respostas consideradas: as da tentativa vigente (public.sala_respostas),
-- sem contar pergunta pulada como errada.

-- Salas que o professor logado pode consultar, com filtros opcionais.
create or replace function private.assistente_salas(p_turma_id uuid, p_sala_id uuid)
returns table (id uuid, quiz_id uuid, turma_id uuid, created_at timestamptz, codigo text, estado text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.id, s.quiz_id, s.turma_id, s.created_at, s.codigo, s.estado
    from public.salas s
   where (s.host_id = auth.uid()
          or exists (select 1 from public.sala_compartilhamentos c
                      where c.sala_id = s.id and c.professor_id = auth.uid()))
     and (p_turma_id is null or s.turma_id = p_turma_id)
     and (p_sala_id is null or s.id = p_sala_id);
$$;

revoke all on function private.assistente_salas(uuid, uuid) from public, anon;
grant execute on function private.assistente_salas(uuid, uuid) to authenticated;

create or replace function private.assistente_exigir_professor()
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not private.eh_professor() then
    raise exception 'So professores usam o assistente.' using errcode = '42501';
  end if;
end;
$$;

revoke all on function private.assistente_exigir_professor() from public, anon;
grant execute on function private.assistente_exigir_professor() to authenticated;


-- 1. Visao geral: turmas e salas (quizzes aplicados) do professor.
create or replace function public.assistente_visao_geral()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_turmas jsonb;
  v_salas  jsonb;
begin
  perform private.assistente_exigir_professor();

  select coalesce(jsonb_agg(t order by t.nome), '[]'::jsonb) into v_turmas
    from (
      select tu.id as turma_id, tu.nome,
             (select count(*) from public.turma_alunos ta where ta.turma_id = tu.id)::int as alunos_matriculados,
             (select count(*) from private.assistente_salas(tu.id, null))::int as quizzes_aplicados
        from public.turmas tu
       where tu.professor_id = auth.uid()
    ) t;

  select coalesce(jsonb_agg(x order by x.criada_em desc), '[]'::jsonb) into v_salas
    from (
      select s.id as sala_id, q.title as quiz, q.category as categoria, q.subcategoria,
             s.codigo, s.estado, s.created_at::date as criada_em, tu.nome as turma,
             (select count(*) from public.sala_jogadores sj where sj.sala_id = s.id)::int as alunos,
             (select count(*) from public.sala_respostas r where r.sala_id = s.id and not r.pulou)::int as respostas,
             (select round(100.0 * count(*) filter (where r.correta) / nullif(count(*), 0))
                from public.sala_respostas r where r.sala_id = s.id and not r.pulou)::int as aproveitamento
        from private.assistente_salas(null, null) s
        join public.quizzes q on q.id = s.quiz_id
        left join public.turmas tu on tu.id = s.turma_id
       order by s.created_at desc
       limit 40
    ) x;

  return jsonb_build_object('turmas', v_turmas, 'quizzes_aplicados', v_salas);
end;
$$;


-- 2. Alunos: desempenho de cada um (turma e/ou sala opcionais).
create or replace function public.assistente_alunos(
  p_turma_id uuid default null,
  p_sala_id  uuid default null,
  p_limite   int  default 60
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  perform private.assistente_exigir_professor();

  with r as (
    select sj.player_id, sj.sala_id, x.correta, x.pulou, x.tempo_ms, x.respondida_em,
           row_number() over (partition by sj.player_id order by x.respondida_em desc) as recente
      from private.assistente_salas(p_turma_id, p_sala_id) s
      join public.sala_jogadores sj on sj.sala_id = s.id
      join public.sala_respostas x on x.jogador_id = sj.id
  ),
  a as (
    select r.player_id,
           count(distinct r.sala_id)::int as quizzes,
           count(*) filter (where not r.pulou)::int as respondidas,
           count(*) filter (where r.correta)::int as acertos,
           count(*) filter (where r.pulou)::int as puladas,
           round(avg(r.tempo_ms) filter (where not r.pulou) / 1000.0, 1) as tempo_medio_s,
           max(r.respondida_em)::date as ultima_atividade,
           round(100.0 * count(*) filter (where r.correta and r.recente <= 10)
                 / nullif(count(*) filter (where not r.pulou and r.recente <= 10), 0)) as aproveitamento_ultimas_10,
           round(100.0 * count(*) filter (where r.correta and r.recente > 10)
                 / nullif(count(*) filter (where not r.pulou and r.recente > 10), 0)) as aproveitamento_antes
      from r
     group by r.player_id
  )
  select coalesce(jsonb_agg(y order by y.aproveitamento nulls last, y.nome), '[]'::jsonb) into v
    from (
      select a.player_id as aluno_id, p.name as nome, a.quizzes, a.respondidas, a.acertos, a.puladas,
             round(100.0 * a.acertos / nullif(a.respondidas, 0))::int as aproveitamento,
             a.tempo_medio_s, a.ultima_atividade,
             a.aproveitamento_ultimas_10::int, a.aproveitamento_antes::int
        from a
        join public.profiles p on p.id = a.player_id
       order by round(100.0 * a.acertos / nullif(a.respondidas, 0)) nulls last
       limit greatest(1, least(coalesce(p_limite, 60), 200))
    ) y;

  return v;
end;
$$;


-- 3. Topicos: aproveitamento por categoria, subcategoria ou conceito.
create or replace function public.assistente_topicos(
  p_turma_id uuid default null,
  p_sala_id  uuid default null,
  p_aluno_id uuid default null,
  p_nivel    text default 'subcategoria'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  perform private.assistente_exigir_professor();

  if coalesce(p_nivel, '') not in ('categoria', 'subcategoria', 'conceito') then
    raise exception 'p_nivel deve ser categoria, subcategoria ou conceito.' using errcode = '22023';
  end if;

  with r as (
    select case p_nivel
             when 'categoria' then coalesce(nullif(btrim(pg.categoria), ''), q.category)
             when 'conceito'  then coalesce(pg.conceito, '(sem conceito marcado)')
             else coalesce(nullif(btrim(pg.subcategoria), ''), nullif(btrim(q.subcategoria), ''), '(sem subcategoria)')
           end as topico,
           sj.player_id, x.pergunta_id, x.correta
      from private.assistente_salas(p_turma_id, p_sala_id) s
      join public.quizzes q on q.id = s.quiz_id
      join public.sala_jogadores sj on sj.sala_id = s.id
      join public.sala_respostas x on x.jogador_id = sj.id and not x.pulou
      join public.perguntas pg on pg.id = x.pergunta_id
     where p_aluno_id is null or sj.player_id = p_aluno_id
  )
  select coalesce(jsonb_agg(t order by t.aproveitamento, t.respondidas desc), '[]'::jsonb) into v
    from (
      select topico, count(*)::int as respondidas, count(*) filter (where correta)::int as acertos,
             round(100.0 * count(*) filter (where correta) / count(*))::int as aproveitamento,
             count(distinct player_id)::int as alunos, count(distinct pergunta_id)::int as perguntas
        from r
       group by topico
       limit 60
    ) t;

  return v;
end;
$$;


-- 4. Historico de um aluno: aceita o id ou parte do nome. Com mais de um
--    aluno batendo no nome, devolve so os candidatos para o assistente
--    perguntar qual e.
create or replace function public.assistente_aluno(p_aluno text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids   uuid[];
  v_id    uuid;
  v_quizzes jsonb;
  v_topicos jsonb;
begin
  perform private.assistente_exigir_professor();

  select array_agg(distinct sj.player_id) into v_ids
    from private.assistente_salas(null, null) s
    join public.sala_jogadores sj on sj.sala_id = s.id
    join public.profiles p on p.id = sj.player_id
   where sj.player_id::text = btrim(coalesce(p_aluno, ''))
      or private.unaccent_lower(p.name) like '%' || private.unaccent_lower(btrim(coalesce(p_aluno, ''))) || '%'
      or private.unaccent_lower(coalesce(sj.apelido, '')) = private.unaccent_lower(btrim(coalesce(p_aluno, '')));

  if v_ids is null then
    return jsonb_build_object('encontrado', false,
      'mensagem', 'Nenhum aluno com esse nome jogou quizzes deste professor.');
  end if;

  if array_length(v_ids, 1) > 1 then
    return jsonb_build_object('encontrado', false, 'mensagem', 'Mais de um aluno com esse nome.',
      'candidatos', (select jsonb_agg(jsonb_build_object('aluno_id', p.id, 'nome', p.name) order by p.name)
                       from public.profiles p where p.id = any (v_ids)));
  end if;

  v_id := v_ids[1];

  select coalesce(jsonb_agg(x order by x.data), '[]'::jsonb) into v_quizzes
    from (
      select q.title as quiz, s.created_at::date as data, tu.nome as turma, sj.tentativa as tentativas,
             count(x.*) filter (where not x.pulou)::int as respondidas,
             count(x.*) filter (where x.correta)::int as acertos,
             count(x.*) filter (where x.pulou)::int as puladas,
             round(100.0 * count(x.*) filter (where x.correta)
                   / nullif(count(x.*) filter (where not x.pulou), 0))::int as aproveitamento,
             sj.finalizado_em is not null as terminou
        from private.assistente_salas(null, null) s
        join public.quizzes q on q.id = s.quiz_id
        left join public.turmas tu on tu.id = s.turma_id
        join public.sala_jogadores sj on sj.sala_id = s.id and sj.player_id = v_id
        left join public.sala_respostas x on x.jogador_id = sj.id
       group by q.title, s.created_at, tu.nome, sj.tentativa, sj.finalizado_em
    ) x;

  v_topicos := public.assistente_topicos(null, null, v_id, 'subcategoria');

  return jsonb_build_object(
    'encontrado', true,
    'aluno_id', v_id,
    'nome', (select name from public.profiles where id = v_id),
    'quizzes', v_quizzes,
    'topicos', v_topicos
  );
end;
$$;


-- 5. Perguntas que a turma mais erra, com a alternativa errada mais marcada.
create or replace function public.assistente_perguntas_dificeis(
  p_turma_id uuid default null,
  p_sala_id  uuid default null,
  p_limite   int  default 10
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  perform private.assistente_exigir_professor();

  with r as (
    select x.pergunta_id, x.alternativa_id, x.correta, q.title as quiz
      from private.assistente_salas(p_turma_id, p_sala_id) s
      join public.quizzes q on q.id = s.quiz_id
      join public.sala_respostas x on x.sala_id = s.id and not x.pulou
  ),
  p as (
    select r.pergunta_id, min(r.quiz) as quiz, count(*)::int as respondidas,
           count(*) filter (where r.correta)::int as acertos
      from r group by r.pergunta_id
     having count(*) >= 3
  ),
  errada as (
    select distinct on (r.pergunta_id) r.pergunta_id, a.texto, count(*)::int as vezes
      from r join public.alternativas a on a.id = r.alternativa_id
     where not r.correta
     group by r.pergunta_id, a.texto
     order by r.pergunta_id, count(*) desc
  )
  select coalesce(jsonb_agg(t order by t.aproveitamento, t.respondidas desc), '[]'::jsonb) into v
    from (
      select left(pg.enunciado, 300) as enunciado, p.quiz,
             coalesce(nullif(btrim(pg.subcategoria), ''), '-') as subcategoria, pg.conceito,
             p.respondidas, p.acertos,
             round(100.0 * p.acertos / p.respondidas)::int as aproveitamento,
             (select left(a.texto, 200) from public.alternativas a
               where a.pergunta_id = p.pergunta_id and a.correta limit 1) as resposta_certa,
             left(e.texto, 200) as errada_mais_marcada, e.vezes as vezes_errada_mais_marcada
        from p
        join public.perguntas pg on pg.id = p.pergunta_id
        left join errada e on e.pergunta_id = p.pergunta_id
       order by round(100.0 * p.acertos / p.respondidas), p.respondidas desc
       limit greatest(1, least(coalesce(p_limite, 10), 30))
    ) t;

  return v;
end;
$$;


-- Comparacao de nome sem acento e sem caixa (unaccent pode nao estar
-- instalada; translate cobre o portugues).
create or replace function private.unaccent_lower(p text)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog
as $$
  select translate(lower(coalesce(p, '')),
                   'áàâãäéèêëíìîïóòôõöúùûüç',
                   'aaaaaeeeeiiiiooooouuuuc');
$$;

revoke all on function public.assistente_visao_geral() from public, anon;
revoke all on function public.assistente_alunos(uuid, uuid, int) from public, anon;
revoke all on function public.assistente_topicos(uuid, uuid, uuid, text) from public, anon;
revoke all on function public.assistente_aluno(text) from public, anon;
revoke all on function public.assistente_perguntas_dificeis(uuid, uuid, int) from public, anon;

grant execute on function public.assistente_visao_geral() to authenticated;
grant execute on function public.assistente_alunos(uuid, uuid, int) to authenticated;
grant execute on function public.assistente_topicos(uuid, uuid, uuid, text) to authenticated;
grant execute on function public.assistente_aluno(text) to authenticated;
grant execute on function public.assistente_perguntas_dificeis(uuid, uuid, int) to authenticated;
