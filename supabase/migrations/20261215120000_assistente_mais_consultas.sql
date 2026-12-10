-- Assistente do professor: mais consultas (graficos e planilhas).
--
-- Mesmo contrato de 20261214120000: so leitura, JWT do professor, so as
-- salas dele ou compartilhadas com ele (private.assistente_salas).

-- 6. Evolucao no tempo: por quiz aplicado (padrao) ou por semana.
create or replace function public.assistente_evolucao(
  p_turma_id uuid default null,
  p_aluno_id uuid default null,
  p_agrupar  text default 'quiz'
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
  if coalesce(p_agrupar, '') not in ('quiz', 'semana') then
    raise exception 'p_agrupar deve ser quiz ou semana.' using errcode = '22023';
  end if;

  with r as (
    select s.id as sala_id, s.created_at, q.title, x.correta, sj.player_id, x.respondida_em
      from private.assistente_salas(p_turma_id, null) s
      join public.quizzes q on q.id = s.quiz_id
      join public.sala_jogadores sj on sj.sala_id = s.id
      join public.sala_respostas x on x.jogador_id = sj.id and not x.pulou
     where p_aluno_id is null or sj.player_id = p_aluno_id
  ),
  g as (
    select case when p_agrupar = 'semana'
                then to_char(date_trunc('week', r.respondida_em), 'DD/MM/YYYY')
                else to_char(min(r.created_at) over (partition by r.sala_id), 'DD/MM') || ' ' || left(r.title, 30)
           end as periodo,
           case when p_agrupar = 'semana' then date_trunc('week', r.respondida_em)
                else min(r.created_at) over (partition by r.sala_id) end as ordem,
           r.correta, r.player_id
      from r
  )
  select coalesce(jsonb_agg(t order by t.data), '[]'::jsonb) into v
    from (
      select periodo, min(ordem)::date as data, count(*)::int as respondidas,
             count(*) filter (where correta)::int as acertos,
             round(100.0 * count(*) filter (where correta) / count(*))::int as aproveitamento,
             count(distinct player_id)::int as alunos
        from g group by periodo
       order by min(ordem)
       limit 60
    ) t;

  return v;
end;
$$;


-- 7. Engajamento por quiz aplicado: quem entrou, terminou, pulou; e, com
--    turma, os matriculados que ainda nao jogaram nenhum quiz dela.
create or replace function public.assistente_engajamento(
  p_turma_id uuid default null,
  p_sala_id  uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_salas jsonb;
  v_sem   jsonb := '[]'::jsonb;
begin
  perform private.assistente_exigir_professor();

  select coalesce(jsonb_agg(t order by t.criada_em desc), '[]'::jsonb) into v_salas
    from (
      select q.title as quiz, s.created_at::date as criada_em, s.estado, tu.nome as turma,
             (select count(*) from public.sala_jogadores sj where sj.sala_id = s.id)::int as entraram,
             (select count(*) from public.sala_jogadores sj where sj.sala_id = s.id and sj.finalizado_em is not null)::int as terminaram,
             (select count(*) from public.sala_jogadores sj where sj.sala_id = s.id and sj.tentativa > 1)::int as refizeram,
             (select count(*) from public.sala_respostas r where r.sala_id = s.id and r.pulou)::int as puladas,
             (select round(avg(r.tempo_ms) / 1000.0, 1) from public.sala_respostas r
               where r.sala_id = s.id and not r.pulou) as tempo_medio_s,
             case when s.turma_id is null then null
                  else (select count(*) from public.turma_alunos ta where ta.turma_id = s.turma_id)::int end as matriculados
        from private.assistente_salas(p_turma_id, p_sala_id) s
        join public.quizzes q on q.id = s.quiz_id
        left join public.turmas tu on tu.id = s.turma_id
       order by s.created_at desc
       limit 40
    ) t;

  if p_turma_id is not null and exists (select 1 from public.turmas where id = p_turma_id and professor_id = auth.uid()) then
    select coalesce(jsonb_agg(jsonb_build_object('aluno_id', p.id, 'nome', p.name) order by p.name), '[]'::jsonb)
      into v_sem
      from public.turma_alunos ta
      join public.profiles p on p.id = ta.aluno_id
     where ta.turma_id = p_turma_id
       and not exists (select 1 from private.assistente_salas(p_turma_id, null) s
                         join public.sala_jogadores sj on sj.sala_id = s.id
                        where sj.player_id = ta.aluno_id);
  end if;

  return jsonb_build_object('quizzes', v_salas, 'matriculados_sem_jogar', v_sem);
end;
$$;


-- 8. Comparacao entre turmas do professor.
create or replace function public.assistente_comparar_turmas()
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

  select coalesce(jsonb_agg(t order by t.turma), '[]'::jsonb) into v
    from (
      select coalesce(tu.nome, '(sem turma)') as turma,
             count(distinct s.id)::int as quizzes,
             count(distinct sj.player_id)::int as alunos,
             count(x.*) filter (where not x.pulou)::int as respondidas,
             round(100.0 * count(x.*) filter (where x.correta)
                   / nullif(count(x.*) filter (where not x.pulou), 0))::int as aproveitamento,
             round(avg(x.tempo_ms) filter (where not x.pulou) / 1000.0, 1) as tempo_medio_s
        from private.assistente_salas(null, null) s
        left join public.turmas tu on tu.id = s.turma_id
        left join public.sala_jogadores sj on sj.sala_id = s.id
        left join public.sala_respostas x on x.jogador_id = sj.id
       group by tu.nome
    ) t;

  return v;
end;
$$;


-- 9. Distribuicao do aproveitamento dos alunos em faixas de 20 pontos.
create or replace function public.assistente_distribuicao(
  p_turma_id uuid default null,
  p_sala_id  uuid default null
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

  with a as (
    select sj.player_id,
           100.0 * count(*) filter (where x.correta) / nullif(count(*) filter (where not x.pulou), 0) as ap
      from private.assistente_salas(p_turma_id, p_sala_id) s
      join public.sala_jogadores sj on sj.sala_id = s.id
      join public.sala_respostas x on x.jogador_id = sj.id
     group by sj.player_id
  ),
  faixas(ordem, faixa, de, ate) as (
    values (1, '0-19%', 0, 20), (2, '20-39%', 20, 40), (3, '40-59%', 40, 60),
           (4, '60-79%', 60, 80), (5, '80-100%', 80, 101)
  )
  select jsonb_agg(jsonb_build_object('faixa', f.faixa,
           'alunos', (select count(*) from a where a.ap >= f.de and a.ap < f.ate)::int) order by f.ordem)
    into v
    from faixas f;

  return v;
end;
$$;


-- 10. Respostas detalhadas (uma linha por aluno x pergunta) para planilha.
create or replace function public.assistente_respostas(
  p_sala_id  uuid,
  p_limite   int default 3000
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
  if p_sala_id is null then
    raise exception 'Informe a sala (p_sala_id).' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(t order by t.aluno, t.questao), '[]'::jsonb) into v
    from (
      select p.name as aluno, sj.apelido, x.pergunta_index + 1 as questao,
             left(pg.enunciado, 160) as pergunta,
             coalesce(nullif(btrim(pg.subcategoria), ''), '-') as subcategoria,
             pg.conceito,
             case when x.pulou then '(pulou)' else left(a.texto, 120) end as marcou,
             case when x.pulou then 'pulou' when x.correta then 'certo' else 'errado' end as resultado,
             round(x.tempo_ms / 1000.0, 1) as tempo_s,
             x.pontos
        from private.assistente_salas(null, p_sala_id) s
        join public.sala_jogadores sj on sj.sala_id = s.id
        join public.profiles p on p.id = sj.player_id
        join public.sala_respostas x on x.jogador_id = sj.id
        join public.perguntas pg on pg.id = x.pergunta_id
        left join public.alternativas a on a.id = x.alternativa_id
       order by p.name, x.pergunta_index
       limit greatest(1, least(coalesce(p_limite, 3000), 5000))
    ) t;

  return v;
end;
$$;

revoke all on function public.assistente_evolucao(uuid, uuid, text) from public, anon;
revoke all on function public.assistente_engajamento(uuid, uuid) from public, anon;
revoke all on function public.assistente_comparar_turmas() from public, anon;
revoke all on function public.assistente_distribuicao(uuid, uuid) from public, anon;
revoke all on function public.assistente_respostas(uuid, int) from public, anon;

grant execute on function public.assistente_evolucao(uuid, uuid, text) to authenticated;
grant execute on function public.assistente_engajamento(uuid, uuid) to authenticated;
grant execute on function public.assistente_comparar_turmas() to authenticated;
grant execute on function public.assistente_distribuicao(uuid, uuid) to authenticated;
grant execute on function public.assistente_respostas(uuid, int) to authenticated;
