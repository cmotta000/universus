-- criar_quiz_completo: enunciado repetido vira mensagem clara.
--
-- O banco de questoes tem UNIQUE (professor_id, enunciado). Importar o mesmo
-- PDF duas vezes e salvar estourava com o erro cru do Postgres
-- ("duplicate key value violates unique constraint
-- perguntas_professor_id_enunciado_key"). Agora a funcao confere antes e
-- diz qual pergunta repete o texto, como o editar_quiz ja fazia.
--
-- Corpo igual a 20261210120000 + a conferencia antes do insert.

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
  v_tipo text;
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

    v_tipo := private.tipo_pergunta(v_item, v_ordem);

    -- Mesmo texto de outra pergunta do professor (deste envio ou de outro
    -- quiz): avisa qual e o que fazer, em vez do erro cru do UNIQUE
    -- (professor_id, enunciado). Mesma regra do editar_quiz.
    if exists (
      select 1 from perguntas p
       where p.professor_id = v_uid
         and p.enunciado = trim(v_item->>'pergunta')
    ) then
      raise exception 'A pergunta % ("%") ja existe em outro quiz seu. Mude o texto, ou exclua/edite o quiz antigo.',
        v_ordem, left(trim(v_item->>'pergunta'), 60);
    end if;

    insert into perguntas (professor_id, enunciado, categoria, subcategoria, dificuldade, imagem_url, tipo)
    values (v_uid, trim(v_item->>'pergunta'), trim(p_categoria), v_sub_item, v_dif_item,
            private.validar_imagem_url(v_item->>'imagem_url'), v_tipo)
    returning perguntas.id into v_pergunta;

    v_correta := coalesce((v_item->>'correta')::integer, 0);
    v_ordem_alt := 0;

    for v_alt in select * from jsonb_array_elements(coalesce(v_item->'alternativas', '[]'::jsonb))
    loop
      if private.alt_texto(v_alt) = '' and private.alt_imagem(v_alt) is null then
        raise exception 'A pergunta % tem alternativa em branco.', v_ordem;
      end if;

      insert into alternativas (pergunta_id, texto, imagem_url, correta, ordem)
      values (v_pergunta, private.alt_texto(v_alt), private.alt_imagem(v_alt), v_ordem_alt = v_correta, v_ordem_alt);

      v_ordem_alt := v_ordem_alt + 1;
    end loop;

    if v_ordem_alt < 2 then
      raise exception 'A pergunta % precisa de pelo menos 2 alternativas.', v_ordem;
    end if;

    if v_correta < 0 or v_correta >= v_ordem_alt then
      raise exception 'Marque a alternativa correta da pergunta %.', v_ordem;
    end if;

    if v_tipo = 'vf' and v_ordem_alt <> 2 then
      raise exception 'A pergunta % e de Verdadeiro ou Falso e precisa de exatamente 2 alternativas.', v_ordem;
    end if;

    insert into quiz_perguntas (quiz_id, pergunta_id, ordem, tempo_limite)
    values (v_quiz, v_pergunta, v_ordem - 1, coalesce(p_tempo, 30));
  end loop;

  return query select v_quiz, v_codigo;
end;
$$;
