create or replace function public.dificuldade_observada_professor(
  p_minimo int default 10,
  p_limite int default 100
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
  order by (f.observada is not null and f.observada is distinct from f.rotulada) desc,
           f.qtd desc,
           f.p asc
  limit greatest(1, least(coalesce(p_limite, 100), 500))
$$;

revoke all on function public.dificuldade_observada_professor(int, int) from public, anon;
grant execute on function public.dificuldade_observada_professor(int, int) to authenticated;
