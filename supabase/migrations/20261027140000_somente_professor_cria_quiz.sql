-- Issue #49: o menu ja esconde "Criar Quiz" do aluno. A policy de
-- escrita so olhava creator_id = auth.uid(), entao um aluno logado
-- ainda gravava quiz, pergunta e alternativa pela API.
--
-- Esta migration trava a escrita pedagogica em profiles.role =
-- 'professor'. A leitura nao muda: o aluno continua vendo o quiz
-- publicado e jogando pelo fluxo de sempre.
--
-- private.eh_professor() ja existia, mas o EXECUTE tinha sido
-- revogado de authenticated. Policy e RPC rodam como o usuario
-- (criar_quiz_completo e security invoker), entao sem o grant a
-- checagem morre com "permission denied for function" e o professor
-- tambem deixa de salvar. O schema private nao entra na API.

revoke all on function private.eh_professor() from public, anon;
grant execute on function private.eh_professor() to authenticated;


-- ---------------------------------------------------------------------
-- Quizzes, perguntas e o que so o dono professor escreve.
-- ---------------------------------------------------------------------

drop policy if exists "Professores podem criar quizzes" on public.quizzes;
create policy "Professores podem criar quizzes"
  on public.quizzes for insert to authenticated
  with check (auth.uid() = creator_id and private.eh_professor());

drop policy if exists "Professores podem atualizar proprios quizzes" on public.quizzes;
create policy "Professores podem atualizar proprios quizzes"
  on public.quizzes for update to authenticated
  using (auth.uid() = creator_id and private.eh_professor())
  with check (auth.uid() = creator_id and private.eh_professor());

drop policy if exists "Professores podem deletar proprios quizzes" on public.quizzes;
create policy "Professores podem deletar proprios quizzes"
  on public.quizzes for delete to authenticated
  using (auth.uid() = creator_id and private.eh_professor());

drop policy if exists "perguntas_insert" on public.perguntas;
create policy "perguntas_insert" on public.perguntas
  for insert to authenticated
  with check (professor_id = auth.uid() and private.eh_professor());

drop policy if exists "perguntas_update" on public.perguntas;
create policy "perguntas_update" on public.perguntas
  for update to authenticated
  using (professor_id = auth.uid() and private.eh_professor())
  with check (professor_id = auth.uid() and private.eh_professor());

drop policy if exists "perguntas_delete" on public.perguntas;
create policy "perguntas_delete" on public.perguntas
  for delete to authenticated
  using (professor_id = auth.uid() and private.eh_professor());

drop policy if exists "alternativas_insert" on public.alternativas;
create policy "alternativas_insert" on public.alternativas
  for insert to authenticated
  with check (private.is_pergunta_owner(pergunta_id) and private.eh_professor());

drop policy if exists "alternativas_update" on public.alternativas;
create policy "alternativas_update" on public.alternativas
  for update to authenticated
  using (private.is_pergunta_owner(pergunta_id) and private.eh_professor())
  with check (private.is_pergunta_owner(pergunta_id) and private.eh_professor());

drop policy if exists "alternativas_delete" on public.alternativas;
create policy "alternativas_delete" on public.alternativas
  for delete to authenticated
  using (private.is_pergunta_owner(pergunta_id) and private.eh_professor());

drop policy if exists "quiz_perguntas_insert" on public.quiz_perguntas;
create policy "quiz_perguntas_insert" on public.quiz_perguntas
  for insert to authenticated
  with check (private.is_quiz_owner(quiz_id) and private.eh_professor());

drop policy if exists "quiz_perguntas_update" on public.quiz_perguntas;
create policy "quiz_perguntas_update" on public.quiz_perguntas
  for update to authenticated
  using (private.is_quiz_owner(quiz_id) and private.eh_professor())
  with check (private.is_quiz_owner(quiz_id) and private.eh_professor());

drop policy if exists "quiz_perguntas_delete" on public.quiz_perguntas;
create policy "quiz_perguntas_delete" on public.quiz_perguntas
  for delete to authenticated
  using (private.is_quiz_owner(quiz_id) and private.eh_professor());

drop policy if exists "quiz_autorizacoes_insert" on public.quiz_autorizacoes;
create policy "quiz_autorizacoes_insert" on public.quiz_autorizacoes
  for insert to authenticated
  with check (private.is_quiz_owner(quiz_id) and private.eh_professor());

drop policy if exists "quiz_autorizacoes_delete" on public.quiz_autorizacoes;
create policy "quiz_autorizacoes_delete" on public.quiz_autorizacoes
  for delete to authenticated
  using (private.is_quiz_owner(quiz_id) and private.eh_professor());


-- ---------------------------------------------------------------------
-- Mesma regra dentro da RPC, para o aluno receber um erro claro em vez
-- de "row-level security policy". O corpo e o de
-- 20260816152852, com a guarda de papel logo apos o login.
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

  if not private.eh_professor() then
    raise exception 'Apenas professores podem criar quizzes.';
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

  v_dif := private.normalizar_dificuldade(coalesce(p_dificuldade, 'facil'));

  if v_dif is null or v_dif not in ('Facil', 'Medio', 'Dificil') then
    raise exception 'Dificuldade invalida: %', p_dificuldade;
  end if;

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

    v_sub_item := coalesce(nullif(btrim(coalesce(v_item->>'subcategoria', '')), ''), v_sub);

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


create or replace function public.excluir_quiz(p_quiz uuid)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_perguntas uuid[];
begin
  if not private.eh_professor() then
    raise exception 'Apenas professores podem excluir quizzes.';
  end if;

  if not exists (select 1 from quizzes q where q.id = p_quiz and q.creator_id = auth.uid()) then
    raise exception 'Quiz nao encontrado ou voce nao e o dono dele.';
  end if;

  select array_agg(qp.pergunta_id) into v_perguntas
  from quiz_perguntas qp
  where qp.quiz_id = p_quiz;

  delete from quizzes where id = p_quiz;

  if v_perguntas is not null then
    delete from perguntas p
    where p.id = any(v_perguntas)
      and p.professor_id = auth.uid()
      and not exists (select 1 from quiz_perguntas qp where qp.pergunta_id = p.id);
  end if;
end;
$$;

revoke all on function public.excluir_quiz(uuid) from public, anon;
grant execute on function public.excluir_quiz(uuid) to authenticated;
