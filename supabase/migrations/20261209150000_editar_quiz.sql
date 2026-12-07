-- Edicao de quiz depois de criado (Meus Jogos -> Editar).
--
-- Regra de negocio: o que pode mudar depende de alguem ja ter jogado.
--
--   LIVRE   - nenhum aluno entrou em sala deste quiz (de nenhum professor)
--             e nao ha tentativa antiga. Tudo pode mudar: dados do quiz,
--             perguntas, alternativas, gabarito, adicionar e remover.
--
--   TRAVADO - ja existe jogador. Respostas gravadas apontam para a pergunta
--             e para a alternativa escolhida; trocar gabarito, dificuldade
--             ou a lista de perguntas reescreveria a nota, o ranking e os
--             dados do modelo de chance de acerto de quem ja jogou. So
--             mudam: titulo, descricao, visibilidade e o TEXTO do
--             enunciado e das alternativas (corrigir erro de digitacao).
--
-- As duas funcoes sao SECURITY DEFINER porque a trava olha sala_jogadores
-- de salas de outros professores (quiz compartilhado), que a RLS esconde do
-- dono. Por isso as guardas de papel e de dono sao explicitas.

create or replace function private.quiz_travado_para_edicao(p_quiz uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
           select 1
             from public.sala_jogadores j
             join public.salas s on s.id = j.sala_id
            where s.quiz_id = p_quiz
         )
      or exists (select 1 from public.quiz_attempts a where a.quiz_id = p_quiz);
$$;

revoke all on function private.quiz_travado_para_edicao(uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- Leitura: o quiz inteiro no formato do formulario de criacao.
-- ---------------------------------------------------------------------

create or replace function public.quiz_para_edicao(p_quiz uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_quiz      public.quizzes;
  v_jogadores integer;
  v_perguntas jsonb;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado.';
  end if;

  if not private.eh_professor() then
    raise exception 'Apenas professores podem editar quizzes.';
  end if;

  select * into v_quiz from quizzes q where q.id = p_quiz and q.creator_id = auth.uid();

  if v_quiz.id is null then
    raise exception 'Quiz nao encontrado ou voce nao e o dono dele.';
  end if;

  select count(*)::int into v_jogadores
    from sala_jogadores j
    join salas s on s.id = j.sala_id
   where s.quiz_id = p_quiz;

  select coalesce(jsonb_agg(
           jsonb_build_object(
             'id',           p.id,
             'pergunta',     p.enunciado,
             'subcategoria', p.subcategoria,
             'dificuldade',  p.dificuldade,
             'alternativas', (
               select coalesce(jsonb_agg(a.texto order by a.ordem, a.id), '[]'::jsonb)
                 from alternativas a
                where a.pergunta_id = p.id
             ),
             'correta', (
               select x.pos
                 from (
                   select a.correta,
                          (row_number() over (order by a.ordem, a.id) - 1)::int as pos
                     from alternativas a
                    where a.pergunta_id = p.id
                 ) x
                where x.correta
                limit 1
             )
           )
           order by qp.ordem, qp.id
         ), '[]'::jsonb)
    into v_perguntas
    from quiz_perguntas qp
    join perguntas p on p.id = qp.pergunta_id
   where qp.quiz_id = p_quiz;

  return jsonb_build_object(
    'id',           v_quiz.id,
    'titulo',       v_quiz.title,
    'descricao',    coalesce(v_quiz.description, ''),
    'categoria',    v_quiz.category,
    'subcategoria', coalesce(v_quiz.subcategoria, ''),
    'dificuldade',  v_quiz.difficulty,
    'tempo',        coalesce(v_quiz.time_per_question, 30),
    'visibilidade', coalesce(v_quiz.visibilidade, 'privado'),
    'access_code',  v_quiz.access_code,
    'jogadores',    v_jogadores,
    'travado',      private.quiz_travado_para_edicao(p_quiz),
    'perguntas',    v_perguntas
  );
end;
$$;

revoke all on function public.quiz_para_edicao(uuid) from public, anon;
grant execute on function public.quiz_para_edicao(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- Gravacao. Mesmos parametros de criar_quiz_completo + p_quiz; cada item
-- de p_perguntas pode trazer "id" (pergunta que ja existe no quiz).
-- Tudo numa transacao: se uma pergunta falhar, nada muda.
-- ---------------------------------------------------------------------

create or replace function public.editar_quiz(
  p_quiz         uuid,
  p_titulo       text,
  p_categoria    text,
  p_dificuldade  text,
  p_tempo        integer,
  p_perguntas    jsonb,
  p_descricao    text default ''::text,
  p_visibilidade text default 'privado'::text,
  p_subcategoria text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid       uuid := auth.uid();
  v_quiz      public.quizzes;
  v_travado   boolean;
  v_total     integer;
  v_dif       text;
  v_dif_item  text;
  v_sub       text;
  v_sub_item  text;
  v_tempo     integer := coalesce(p_tempo, 30);
  v_antigas   uuid[];
  v_mantidas  uuid[];
  v_item      jsonb;
  v_id        uuid;
  v_enunciado text;
  v_alt       jsonb;
  v_ordem     integer := 0;
  v_ordem_alt integer;
  v_correta   integer;
  v_qtd_alt   integer;
  v_correta_atual integer;
begin
  if v_uid is null then
    raise exception 'Voce precisa estar logado para salvar o quiz.';
  end if;

  if not private.eh_professor() then
    raise exception 'Apenas professores podem editar quizzes.';
  end if;

  select * into v_quiz from quizzes q where q.id = p_quiz and q.creator_id = v_uid
  for update;

  if v_quiz.id is null then
    raise exception 'Quiz nao encontrado ou voce nao e o dono dele.';
  end if;

  if coalesce(trim(p_titulo), '') = '' then
    raise exception 'Informe o titulo do quiz.';
  end if;

  v_total := jsonb_array_length(coalesce(p_perguntas, '[]'::jsonb));

  if v_total = 0 then
    raise exception 'Adicione pelo menos uma pergunta.';
  end if;

  if coalesce(p_visibilidade, 'privado') not in ('privado', 'publico') then
    raise exception 'Visibilidade invalida.';
  end if;

  select coalesce(array_agg(qp.pergunta_id), '{}') into v_antigas
    from quiz_perguntas qp
   where qp.quiz_id = p_quiz;

  v_travado := private.quiz_travado_para_edicao(p_quiz);

  -- ===================================================================
  -- TRAVADO: so textos e dados que nao mexem em nota.
  -- ===================================================================
  if v_travado then
    update quizzes
       set title        = trim(p_titulo),
           description  = coalesce(p_descricao, ''),
           visibilidade = coalesce(p_visibilidade, 'privado')
     where id = p_quiz;

    if v_total <> coalesce(array_length(v_antigas, 1), 0) then
      raise exception 'Alunos ja jogaram este quiz: nao da para adicionar nem remover perguntas. Para isso, crie um quiz novo.';
    end if;

    for v_item in select * from jsonb_array_elements(p_perguntas)
    loop
      v_ordem := v_ordem + 1;
      v_id := nullif(v_item->>'id', '')::uuid;

      if v_id is null or not (v_id = any(v_antigas)) then
        raise exception 'Alunos ja jogaram este quiz: nao da para adicionar nem trocar perguntas (pergunta %).', v_ordem;
      end if;

      v_enunciado := trim(coalesce(v_item->>'pergunta', ''));

      if v_enunciado = '' then
        raise exception 'A pergunta % esta sem enunciado.', v_ordem;
      end if;

      select count(*)::int into v_qtd_alt from alternativas a where a.pergunta_id = v_id;

      if jsonb_array_length(coalesce(v_item->'alternativas', '[]'::jsonb)) <> v_qtd_alt then
        raise exception 'Pergunta %: alunos ja jogaram, entao o numero de alternativas nao pode mudar.', v_ordem;
      end if;

      select x.pos into v_correta_atual
        from (
          select a.correta, (row_number() over (order by a.ordem, a.id) - 1)::int as pos
            from alternativas a where a.pergunta_id = v_id
        ) x
       where x.correta
       limit 1;

      if coalesce((v_item->>'correta')::integer, -1) <> coalesce(v_correta_atual, -1) then
        raise exception 'Pergunta %: alunos ja jogaram, entao o gabarito nao pode mudar.', v_ordem;
      end if;

      if exists (
        select 1 from perguntas p
         where p.professor_id = v_uid and p.enunciado = v_enunciado and p.id <> v_id
      ) then
        raise exception 'A pergunta % tem o mesmo enunciado de outra pergunta sua. Mude o texto.', v_ordem;
      end if;

      update perguntas set enunciado = v_enunciado where id = v_id;

      v_ordem_alt := 0;
      for v_alt in select * from jsonb_array_elements(v_item->'alternativas')
      loop
        if coalesce(trim(v_alt #>> '{}'), '') = '' then
          raise exception 'A pergunta % tem alternativa em branco.', v_ordem;
        end if;

        update alternativas a
           set texto = trim(v_alt #>> '{}')
          from (
            select a2.id, (row_number() over (order by a2.ordem, a2.id) - 1)::int as pos
              from alternativas a2 where a2.pergunta_id = v_id
          ) x
         where a.id = x.id and x.pos = v_ordem_alt;

        v_ordem_alt := v_ordem_alt + 1;
      end loop;
    end loop;

    return;
  end if;

  -- ===================================================================
  -- LIVRE: ninguem jogou ainda. Mesmas validacoes de criar_quiz_completo.
  -- ===================================================================
  if coalesce(trim(p_categoria), '') = '' then
    raise exception 'Selecione a categoria do quiz.';
  end if;

  v_dif := private.normalizar_dificuldade(coalesce(p_dificuldade, 'facil'));

  if v_dif is null or v_dif not in ('Facil', 'Medio', 'Dificil') then
    raise exception 'Dificuldade invalida: %', p_dificuldade;
  end if;

  v_sub := nullif(btrim(coalesce(p_subcategoria, '')), '');

  -- Ids que continuam no quiz. Um id que nao era deste quiz e recusado:
  -- nao da para "puxar" pergunta de outro quiz por aqui.
  select coalesce(array_agg((e->>'id')::uuid), '{}') into v_mantidas
    from jsonb_array_elements(p_perguntas) e
   where nullif(e->>'id', '') is not null;

  if exists (select 1 from unnest(v_mantidas) m(id) where not (m.id = any(v_antigas))) then
    raise exception 'Uma das perguntas enviadas nao pertence a este quiz.';
  end if;

  update quizzes
     set title             = trim(p_titulo),
         description       = coalesce(p_descricao, ''),
         category          = trim(p_categoria),
         subcategoria      = v_sub,
         difficulty        = v_dif,
         time_per_question = v_tempo,
         visibilidade      = coalesce(p_visibilidade, 'privado'),
         qtd_perguntas     = v_total
   where id = p_quiz;

  -- Desfaz os vinculos e apaga, antes de inserir, as perguntas removidas:
  -- assim uma pergunta nova pode reaproveitar o texto de uma que saiu sem
  -- bater no UNIQUE (professor_id, enunciado).
  delete from quiz_perguntas where quiz_id = p_quiz;

  delete from perguntas p
   where p.id = any(v_antigas)
     and not (p.id = any(v_mantidas))
     and p.professor_id = v_uid
     and not exists (select 1 from quiz_perguntas qp where qp.pergunta_id = p.id);

  for v_item in select * from jsonb_array_elements(p_perguntas)
  loop
    v_ordem := v_ordem + 1;
    v_id := nullif(v_item->>'id', '')::uuid;
    v_enunciado := trim(coalesce(v_item->>'pergunta', ''));

    if v_enunciado = '' then
      raise exception 'A pergunta % esta sem enunciado.', v_ordem;
    end if;

    if exists (
      select 1 from perguntas p
       where p.professor_id = v_uid
         and p.enunciado = v_enunciado
         and p.id is distinct from v_id
    ) then
      raise exception 'A pergunta % tem o mesmo enunciado de outra pergunta sua (deste ou de outro quiz). Mude o texto.', v_ordem;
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

    if v_id is not null then
      update perguntas
         set enunciado    = v_enunciado,
             categoria    = trim(p_categoria),
             subcategoria = v_sub_item,
             dificuldade  = v_dif_item
       where id = v_id;

      delete from alternativas where pergunta_id = v_id;
    else
      insert into perguntas (professor_id, enunciado, categoria, subcategoria, dificuldade)
      values (v_uid, v_enunciado, trim(p_categoria), v_sub_item, v_dif_item)
      returning perguntas.id into v_id;
    end if;

    v_correta := coalesce((v_item->>'correta')::integer, 0);
    v_ordem_alt := 0;

    for v_alt in select * from jsonb_array_elements(coalesce(v_item->'alternativas', '[]'::jsonb))
    loop
      if coalesce(trim(v_alt #>> '{}'), '') = '' then
        raise exception 'A pergunta % tem alternativa em branco.', v_ordem;
      end if;

      insert into alternativas (pergunta_id, texto, correta, ordem)
      values (v_id, trim(v_alt #>> '{}'), v_ordem_alt = v_correta, v_ordem_alt);

      v_ordem_alt := v_ordem_alt + 1;
    end loop;

    if v_ordem_alt < 2 then
      raise exception 'A pergunta % precisa de pelo menos 2 alternativas.', v_ordem;
    end if;

    if v_correta < 0 or v_correta >= v_ordem_alt then
      raise exception 'Marque a alternativa correta da pergunta %.', v_ordem;
    end if;

    insert into quiz_perguntas (quiz_id, pergunta_id, ordem, tempo_limite)
    values (p_quiz, v_id, v_ordem - 1, v_tempo);
  end loop;

  -- Salas ja abertas (ainda sem jogador) guardam uma copia do total e do
  -- tempo; sem isto a sala mostraria "10 perguntas" num quiz que agora tem 12.
  update salas
     set total_perguntas    = v_total,
         tempo_por_pergunta = v_tempo
   where quiz_id = p_quiz;
end;
$$;

revoke all on function public.editar_quiz(uuid, text, text, text, integer, jsonb, text, text, text) from public, anon;
grant execute on function public.editar_quiz(uuid, text, text, text, integer, jsonb, text, text, text) to authenticated;
