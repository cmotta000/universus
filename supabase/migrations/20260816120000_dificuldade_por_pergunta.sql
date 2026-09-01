-- =====================================================================
-- Dificuldade por pergunta - Universus
--
-- perguntas.dificuldade ja existia (NOT NULL, CHECK Facil/Medio/
-- Dificil), mas criar_quiz_completo carimbava nela a dificuldade DO
-- QUIZ, igual para todas. Na pratica a coluna existia sem nunca variar:
-- um quiz "Medio" tinha pergunta trivial e pergunta que ninguem acerta,
-- e as duas ficavam "Medio".
--
-- Aqui a pergunta passa a poder trazer a propria dificuldade, no mesmo
-- desenho que a subcategoria ja usa: em branco, herda a do quiz.
--
-- E entra a outra metade do problema: o rotulo e um palpite - do
-- professor ou da IA que leu o PDF. Quem sabe de verdade e a turma.
-- dificuldade_observada_professor calcula o indice de dificuldade (p)
-- da teoria classica dos testes - a proporcao de acerto de cada
-- pergunta - a partir de sala_respostas, que ja e gravada desde a
-- migration de partida ao vivo e ate agora nunca foi lida para isso.
-- =====================================================================


-- ---------------------------------------------------------------------
-- Helper: "Fácil", "facil", " FACIL " -> "Facil"
--
-- A regra vivia inline dentro de criar_quiz_completo. Agora ela e
-- chamada duas vezes por quiz (uma para o quiz, uma por pergunta), e
-- duplicar o translate seria pedir para as duas divergirem. Fica em
-- private porque nao e API: nenhuma tela chama isso.
--
-- Devolve null para qualquer coisa que nao seja um dos tres niveis -
-- e assim que quem chama distingue "nao informou" de "informou errado".
-- ---------------------------------------------------------------------

create or replace function private.normalizar_dificuldade(p_texto text)
returns text
language sql
immutable
set search_path = pg_temp
as $$
  select nullif(
    initcap(
      btrim(
        -- as duas listas precisam ter o MESMO tamanho: translate apaga
        -- o caractere que sobra na origem, e um 'c' a menos aqui viraria
        -- "Fail" em vez de "Facil".
        translate(lower(coalesce(p_texto, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
      )
    ),
    ''
  )
$$;

revoke all on function private.normalizar_dificuldade(text) from public, anon;

-- Diferente de private.chave_tema, este helper PRECISA do grant para
-- `authenticated`: criar_quiz_completo nao e security definer - ela roda
-- como o proprio professor, para as policies de RLS valerem nos inserts -
-- entao quem chama o helper e o role do professor. Mesmo caso de
-- private.is_quiz_owner e private.pertence_turma, que ja vivem assim.
--
-- Nao vira superficie de API: o schema `private` nao esta entre os
-- expostos pelo PostgREST, entao nada disso e alcancavel por HTTP.
grant execute on function private.normalizar_dificuldade(text) to authenticated;


-- ---------------------------------------------------------------------
-- criar_quiz_completo: cada pergunta pode trazer 'dificuldade'
--
-- A assinatura NAO muda - o campo novo viaja dentro de p_perguntas,
-- que ja e jsonb. Por isso aqui e create or replace puro, sem o drop
-- que a migration da subcategoria precisou fazer: sem duas assinaturas
-- vivas, o PostgREST nao tem o que confundir.
-- ---------------------------------------------------------------------

create or replace function public.criar_quiz_completo(
  p_titulo       text,
  p_categoria    text,
  p_dificuldade  text,
  p_tempo        integer,
  p_perguntas    jsonb,
  p_descricao    text default ''::text,
  p_visibilidade text default 'privado'::text,
  p_subcategoria text default null
)
returns table (id uuid, access_code text)
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_dif text;
  v_dif_item text;
  v_sub text;
  v_sub_item text;
  v_quiz uuid;
  v_codigo text;
  v_pergunta uuid;
  v_item jsonb;
  v_alt jsonb;
  v_ordem integer := 0;
  v_ordem_alt integer;
  v_correta integer;
begin
  if v_uid is null then
    raise exception 'Voce precisa estar logado para salvar o quiz.';
  end if;

  if coalesce(trim(p_titulo), '') = '' then
    raise exception 'Informe o titulo do quiz.';
  end if;

  if coalesce(trim(p_categoria), '') = '' then
    raise exception 'Selecione a categoria do quiz.';
  end if;

  if jsonb_array_length(coalesce(p_perguntas, '[]'::jsonb)) = 0 then
    raise exception 'Adicione pelo menos uma pergunta.';
  end if;

  -- aceita "Facil" ou "Fácil": remove os acentos antes de bater com o CHECK do banco
  v_dif := private.normalizar_dificuldade(coalesce(p_dificuldade, 'facil'));

  if v_dif is null or v_dif not in ('Facil', 'Medio', 'Dificil') then
    raise exception 'Dificuldade invalida: %', p_dificuldade;
  end if;

  -- subcategoria em branco vira null: assim o filtro do ranking nao
  -- cria um grupo "" separado do grupo "sem subcategoria".
  v_sub := nullif(btrim(coalesce(p_subcategoria, '')), '');

  loop
    v_codigo := upper(substr(md5(random()::text), 1, 6));
    exit when not exists (select 1 from quizzes q where q.access_code = v_codigo);
  end loop;

  insert into quizzes (
    creator_id, title, description, category, subcategoria, difficulty,
    time_per_question, access_code, visibilidade, qtd_perguntas
  )
  values (
    v_uid, trim(p_titulo), coalesce(p_descricao, ''), trim(p_categoria), v_sub, v_dif,
    coalesce(p_tempo, 30), v_codigo, coalesce(p_visibilidade, 'privado'),
    jsonb_array_length(p_perguntas)
  )
  returning quizzes.id into v_quiz;

  for v_item in select * from jsonb_array_elements(p_perguntas)
  loop
    v_ordem := v_ordem + 1;

    if coalesce(trim(v_item->>'pergunta'), '') = '' then
      raise exception 'A pergunta % esta sem enunciado.', v_ordem;
    end if;

    -- sem subcategoria propria, a pergunta herda a do quiz
    v_sub_item := coalesce(nullif(btrim(coalesce(v_item->>'subcategoria', '')), ''), v_sub);

    -- idem para a dificuldade. O campo ausente ou vazio e o caso normal
    -- (o professor deixou "herda do quiz"); ja um valor que existe mas
    -- nao e nenhum dos tres niveis e erro de quem chamou, e recusar e
    -- melhor do que salvar "Facil" caladamente numa pergunta dificil.
    if coalesce(btrim(coalesce(v_item->>'dificuldade', '')), '') = '' then
      v_dif_item := v_dif;
    else
      v_dif_item := private.normalizar_dificuldade(v_item->>'dificuldade');

      if v_dif_item is null or v_dif_item not in ('Facil', 'Medio', 'Dificil') then
        raise exception 'Dificuldade invalida na pergunta %: %', v_ordem, v_item->>'dificuldade';
      end if;
    end if;

    insert into perguntas (professor_id, enunciado, categoria, subcategoria, dificuldade)
    values (v_uid, trim(v_item->>'pergunta'), trim(p_categoria), v_sub_item, v_dif_item)
    returning perguntas.id into v_pergunta;

    v_correta := coalesce((v_item->>'correta')::integer, 0);
    v_ordem_alt := 0;

    for v_alt in select * from jsonb_array_elements(coalesce(v_item->'alternativas', '[]'::jsonb))
    loop
      if coalesce(trim(v_alt #>> '{}'), '') = '' then
        raise exception 'A pergunta % tem alternativa em branco.', v_ordem;
      end if;

      insert into alternativas (pergunta_id, texto, correta, ordem)
      values (v_pergunta, trim(v_alt #>> '{}'), v_ordem_alt = v_correta, v_ordem_alt);

      v_ordem_alt := v_ordem_alt + 1;
    end loop;

    if v_ordem_alt < 2 then
      raise exception 'A pergunta % precisa de pelo menos 2 alternativas.', v_ordem;
    end if;

    if v_correta < 0 or v_correta >= v_ordem_alt then
      raise exception 'Marque a alternativa correta da pergunta %.', v_ordem;
    end if;

    insert into quiz_perguntas (quiz_id, pergunta_id, ordem, tempo_limite)
    values (v_quiz, v_pergunta, v_ordem - 1, coalesce(p_tempo, 30));
  end loop;

  return query select v_quiz, v_codigo;
end;
$$;

revoke all on function public.criar_quiz_completo(text, text, text, integer, jsonb, text, text, text) from public, anon;
grant execute on function public.criar_quiz_completo(text, text, text, integer, jsonb, text, text, text) to authenticated;


-- ---------------------------------------------------------------------
-- Dificuldade observada: o que a turma respondeu de fato
--
-- Indice de dificuldade (p) = acertos / respondidas. E o numero que a
-- psicometria classica usa desde os anos 1950 para medir item de prova,
-- e ele inverte a intuicao: p ALTO significa pergunta FACIL, porque
-- quase todo mundo acertou.
--
-- Faixas: p >= 70 Facil | 40 a 69 Medio | abaixo de 40 Dificil.
--
-- Abaixo de p_minimo respostas a funcao devolve dificuldade_observada
-- nula em vez de arriscar um rotulo. Tres alunos acertando nao fazem
-- uma pergunta ser facil, e um veredito errado aqui e pior do que
-- nenhum: o professor mudaria a prova por causa de ruido.
--
-- Mesmo molde das outras RPCs do painel: SECURITY DEFINER porque a
-- agregacao cruza sala_respostas.correta, que o aluno nao le, e presa
-- em salas.host_id = auth.uid() - nao existe parametro de "de quem sao
-- os dados" para alguem forjar.
-- ---------------------------------------------------------------------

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

revoke all on function public.dificuldade_observada_professor(int, int) from public, anon;
grant execute on function public.dificuldade_observada_professor(int, int) to authenticated;
