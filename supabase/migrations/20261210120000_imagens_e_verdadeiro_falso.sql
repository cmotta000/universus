-- Imagens nas perguntas e nas alternativas + pergunta de Verdadeiro ou Falso.
--
-- As colunas perguntas.imagem_url e alternativas.imagem_url existem desde
-- 20260715222327, mas nenhuma funcao de gravacao as preenchia. A partir
-- daqui:
--
--   * cada item de p_perguntas (criar_quiz_completo e editar_quiz) aceita
--     "imagem_url" e "tipo" ('multipla' por padrao, ou 'vf');
--   * cada alternativa pode vir como texto (o formato de sempre, usado pela
--     IA e por clientes antigos) ou como {"texto": ..., "imagem_url": ...}.
--     Alternativa so com imagem e valida (texto fica '');
--   * a imagem so e aceita se for do bucket publico quiz-imagens, no
--     formato que a Edge Function enviar-imagem grava
--     (<usuario>/<uuid>.<ext>). Isso impede apontar o quiz para um
--     endereco externo qualquer (rastreio de quem abre a pergunta).
--
-- O upload nao passa por SQL: as migrations rodam como postgres, que nao e
-- dono de storage.objects. A function enviar-imagem confere o professor,
-- valida o arquivo pelos bytes e grava com a service key.
--
-- Verdadeiro ou Falso e uma multipla escolha de 2 alternativas: a
-- correcao, a pontuacao e o modelo de chance de acerto nao mudam. O tipo
-- so diz ao front como desenhar a pergunta.

alter table public.perguntas
  add column if not exists tipo text not null default 'multipla';

alter table public.perguntas drop constraint if exists perguntas_tipo_check;
alter table public.perguntas
  add constraint perguntas_tipo_check check (tipo in ('multipla', 'vf'));


-- 1. Validacao da URL da imagem

create or replace function private.validar_imagem_url(p_url text)
returns text
language plpgsql
immutable
set search_path = pg_catalog, pg_temp
as $$
declare
  v_url text := nullif(btrim(coalesce(p_url, '')), '');
begin
  if v_url is null then
    return null;
  end if;

  if length(v_url) > 500
     or v_url !~ '^https?://[A-Za-z0-9.:-]+/storage/v1/object/public/quiz-imagens/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|gif|webp)$' then
    raise exception 'Imagem invalida: envie a imagem pelo formulario do quiz.';
  end if;

  return v_url;
end;
$$;

-- Funcoes puras; criar_quiz_completo roda como quem chama.
revoke all on function private.validar_imagem_url(text) from public, anon;
grant execute on function private.validar_imagem_url(text) to authenticated;


-- 2. Alternativa: texto puro ou {texto, imagem_url}; e o tipo da pergunta

create or replace function private.alt_texto(p_alt jsonb)
returns text
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select case jsonb_typeof(p_alt)
           when 'object' then btrim(coalesce(p_alt->>'texto', ''))
           when 'string' then btrim(p_alt #>> '{}')
           else ''
         end;
$$;

create or replace function private.alt_imagem(p_alt jsonb)
returns text
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select case jsonb_typeof(p_alt)
           when 'object' then private.validar_imagem_url(p_alt->>'imagem_url')
           else null
         end;
$$;

create or replace function private.tipo_pergunta(p_item jsonb, p_ordem integer)
returns text
language plpgsql
immutable
set search_path = pg_catalog, pg_temp
as $$
declare
  v_tipo text := coalesce(nullif(btrim(coalesce(p_item->>'tipo', '')), ''), 'multipla');
begin
  if v_tipo not in ('multipla', 'vf') then
    raise exception 'Tipo invalido na pergunta %: %', p_ordem, v_tipo;
  end if;

  return v_tipo;
end;
$$;

-- Funcoes puras; criar_quiz_completo roda como quem chama.
revoke all on function private.alt_texto(jsonb) from public, anon;
grant execute on function private.alt_texto(jsonb) to authenticated;
-- Funcoes puras; criar_quiz_completo roda como quem chama.
revoke all on function private.alt_imagem(jsonb) from public, anon;
grant execute on function private.alt_imagem(jsonb) to authenticated;
-- Funcoes puras; criar_quiz_completo roda como quem chama.
revoke all on function private.tipo_pergunta(jsonb, integer) from public, anon;
grant execute on function private.tipo_pergunta(jsonb, integer) to authenticated;


-- 3. criar_quiz_completo (igual a 20261027140000 + imagem e tipo)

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


-- 4. quiz_para_edicao (igual a 20261209150000 + imagem e tipo)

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
             'tipo',         p.tipo,
             'imagem_url',   p.imagem_url,
             'alternativas', (
               select coalesce(jsonb_agg(a.texto order by a.ordem, a.id), '[]'::jsonb)
                 from alternativas a
                where a.pergunta_id = p.id
             ),
             'imagens_alternativas', (
               select coalesce(jsonb_agg(a.imagem_url order by a.ordem, a.id), '[]'::jsonb)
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


-- 5. editar_quiz (igual a 20261209150000 + imagem e tipo; travado aceita
--    trocar imagens, como aceita corrigir texto, mas nao o tipo)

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
  v_tipo      text;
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

      if private.tipo_pergunta(v_item, v_ordem) <> (select p.tipo from perguntas p where p.id = v_id) then
        raise exception 'Pergunta %: alunos ja jogaram, entao o tipo da pergunta nao pode mudar.', v_ordem;
      end if;

      update perguntas
         set enunciado  = v_enunciado,
             imagem_url = private.validar_imagem_url(v_item->>'imagem_url')
       where id = v_id;

      v_ordem_alt := 0;
      for v_alt in select * from jsonb_array_elements(v_item->'alternativas')
      loop
        if private.alt_texto(v_alt) = '' and private.alt_imagem(v_alt) is null then
          raise exception 'A pergunta % tem alternativa em branco.', v_ordem;
        end if;

        update alternativas a
           set texto      = private.alt_texto(v_alt),
               imagem_url = private.alt_imagem(v_alt)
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

    v_tipo := private.tipo_pergunta(v_item, v_ordem);

    if v_id is not null then
      update perguntas
         set enunciado    = v_enunciado,
             categoria    = trim(p_categoria),
             subcategoria = v_sub_item,
             dificuldade  = v_dif_item,
             imagem_url   = private.validar_imagem_url(v_item->>'imagem_url'),
             tipo         = v_tipo
       where id = v_id;

      delete from alternativas where pergunta_id = v_id;
    else
      insert into perguntas (professor_id, enunciado, categoria, subcategoria, dificuldade, imagem_url, tipo)
      values (v_uid, v_enunciado, trim(p_categoria), v_sub_item, v_dif_item,
              private.validar_imagem_url(v_item->>'imagem_url'), v_tipo)
      returning perguntas.id into v_id;
    end if;

    v_correta := coalesce((v_item->>'correta')::integer, 0);
    v_ordem_alt := 0;

    for v_alt in select * from jsonb_array_elements(coalesce(v_item->'alternativas', '[]'::jsonb))
    loop
      if private.alt_texto(v_alt) = '' and private.alt_imagem(v_alt) is null then
        raise exception 'A pergunta % tem alternativa em branco.', v_ordem;
      end if;

      insert into alternativas (pergunta_id, texto, imagem_url, correta, ordem)
      values (v_id, private.alt_texto(v_alt), private.alt_imagem(v_alt), v_ordem_alt = v_correta, v_ordem_alt);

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


-- 6. pergunta_aberta (igual a 20261108120000 + tipo e imagem das alternativas)

create or replace function public.pergunta_aberta(p_sala_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala     public.salas;
  v_jog      public.sala_jogadores;
  v_quiz     record;
  v_qp       record;
  v_status   text;
  v_iniciada timestamptz;
  v_tempo    int;
  v_pergunta jsonb := null;
  v_pode     boolean;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para jogar.';
  end if;

  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  if v_sala.modo <> 'assincrono' then
    raise exception 'Essa sala nao e um quiz aberto.';
  end if;

  select * into v_jog
    from public.sala_jogadores
   where sala_id = p_sala_id and player_id = auth.uid();

  if v_jog.id is null then
    raise exception 'Voce nao esta neste quiz.';
  end if;

  -- Fechamento preguicoso so depois dos raises (contrato 6.1).
  if v_sala.fecha_em is not null and v_sala.fecha_em <= now() then
    perform private.fechar_sala_vencida(p_sala_id);

    select * into v_sala from public.salas where id = p_sala_id;
    select * into v_jog  from public.sala_jogadores where id = v_jog.id;
  end if;

  -- Rede de seguranca: ponteiro passou do fim sem ninguem finalizar.
  if v_jog.finalizado_em is null
     and v_jog.pergunta_index >= v_sala.total_perguntas then
    perform private.finalizar_jogador(v_jog.id);

    select * into v_jog from public.sala_jogadores where id = v_jog.id;
  end if;

  if v_jog.finalizado_em is not null then
    v_status := 'finalizado';
  elsif v_sala.estado <> 'aberta' then
    v_status := 'fechada';
  elsif v_sala.abre_em is not null and now() < v_sala.abre_em then
    v_status := 'agendada';
  else
    v_status := 'em_andamento';
  end if;

  select q.title, q.category, q.subcategoria, q.difficulty
    into v_quiz
    from public.quizzes q
   where q.id = v_sala.quiz_id;

  if v_status = 'em_andamento' then
    -- ADR 005: gera a ordem do aluno no inicio da tentativa (no-op se desligado).
    perform private.garantir_ordem_perguntas(v_jog.id, v_jog.tentativa);

    select * into v_qp
      from private.pergunta_do_indice(
        v_sala.quiz_id, v_jog.pergunta_index, v_jog.id, v_jog.tentativa
      );

    if v_qp.pergunta_id is null then
      -- Acabaram as perguntas (o professor apagou perguntas com a sala
      -- aberta): acabou a tentativa.
      perform private.finalizar_jogador(v_jog.id);

      select * into v_jog from public.sala_jogadores where id = v_jog.id;

      v_status := 'finalizado';
    else
      v_tempo := coalesce(v_qp.tempo_limite, v_sala.tempo_por_pergunta);

      if v_jog.pergunta_iniciada_em is null then
        update public.sala_jogadores
           set pergunta_iniciada_em = now()
         where id = v_jog.id
        returning pergunta_iniciada_em into v_iniciada;
      else
        v_iniciada := v_jog.pergunta_iniciada_em;
      end if;

      v_pergunta := jsonb_build_object(
        'pergunta_id',  v_qp.pergunta_id,
        'index',        v_jog.pergunta_index,
        'total',        v_sala.total_perguntas,
        'enunciado',    v_qp.enunciado,
        'imagem_url',   v_qp.imagem_url,
        'tipo',         (select pg.tipo from public.perguntas pg where pg.id = v_qp.pergunta_id),
        'tempo',        v_tempo,
        'iniciada_em',  v_iniciada,
        -- ADR 005 v1.1: topico da pergunta e se ela veio de reforco.
        'topico', (
          select nullif(btrim(coalesce(nullif(btrim(pg.subcategoria), ''), v_quiz.subcategoria, '')), '')
            from public.perguntas pg
           where pg.id = v_qp.pergunta_id
        ),
        'reforco', coalesce((
          select o.reforco
            from public.sala_ordem_perguntas o
           where o.jogador_id  = v_jog.id
             and o.tentativa   = v_jog.tentativa
             and o.pergunta_id = v_qp.pergunta_id
        ), false),
        'alternativas', coalesce((
          select jsonb_agg(
                   jsonb_build_object(
                     'id',         a.id,
                     'texto',      a.texto,
                     'imagem_url', a.imagem_url,
                     'ordem',      a.ordem
                   )
                   order by a.ordem
                 )
            from public.alternativas a
           where a.pergunta_id = v_qp.pergunta_id
        ), '[]'::jsonb)
      );
    end if;
  end if;

  v_pode := v_status = 'finalizado'
            and v_sala.estado = 'aberta'
            and (v_sala.fecha_em is null or v_sala.fecha_em > now())
            and (v_sala.abre_em is null or v_sala.abre_em <= now())
            and v_jog.tentativa < v_sala.max_tentativas;

  return jsonb_build_object(
    'status', v_status,
    'sala', jsonb_build_object(
      'id',                 v_sala.id,
      'codigo',             v_sala.codigo,
      'estado',             v_sala.estado,
      'modo',               v_sala.modo,
      'abre_em',            v_sala.abre_em,
      'fecha_em',           v_sala.fecha_em,
      'total_perguntas',    v_sala.total_perguntas,
      'tempo_por_pergunta', v_sala.tempo_por_pergunta,
      'quiz_titulo',        v_quiz.title,
      'categoria',          v_quiz.category,
      'subcategoria',       nullif(btrim(coalesce(v_quiz.subcategoria, '')), ''),
      'dificuldade',        v_quiz.difficulty,
      'max_tentativas',     v_sala.max_tentativas,
      'criterio_nota',      v_sala.criterio_nota
    ),
    'jogador', jsonb_build_object(
      'id',                 v_jog.id,
      'pontos',             v_jog.tentativa_pontos,
      'acertos',            v_jog.tentativa_acertos,
      'streak',             v_jog.streak,
      'melhor_streak',      v_jog.tentativa_melhor_streak,
      'pergunta_index',     v_jog.pergunta_index,
      'pulo_usado',         v_jog.pulo_usado,
      'congelamento_usado', v_jog.congelamento_usado,
      'finalizado_em',      v_jog.finalizado_em,
      'tentativa',          v_jog.tentativa
    ),
    'tentativas', jsonb_build_object(
      'atual',                v_jog.tentativa,
      'maximo',               v_sala.max_tentativas,
      'restantes',            greatest(0, v_sala.max_tentativas - v_jog.tentativa),
      'criterio_nota',        v_sala.criterio_nota,
      'nota_pontos',          v_jog.pontos,
      'nota_acertos',         v_jog.acertos,
      'pode_jogar_novamente', v_pode,
      'historico', coalesce((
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
         where t.jogador_id = v_jog.id
      ), '[]'::jsonb)
    ),
    'pergunta', v_pergunta
  );
end;
$$;

revoke all on function public.pergunta_aberta(uuid) from public, anon;
grant execute on function public.pergunta_aberta(uuid) to authenticated;


-- 7. usar_cartas (igual a 20261027190000; a carta deixa pelo menos 2
--    alternativas, senao entregaria o gabarito do V/F)

create or replace function public.usar_cartas(
  p_pergunta_index integer,
  p_quantidade integer,
  p_sala_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala public.salas;
  v_jogador public.sala_jogadores;
  v_pergunta_id uuid;
  v_quantidade integer;
  v_ids jsonb;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para usar as cartas.';
  end if;

  select * into v_jogador
    from public.sala_jogadores
   where sala_id = p_sala_id
     and player_id = auth.uid()
   for update;

  if v_jogador.id is null then
    raise exception 'Voce nao esta nesta sala.';
  end if;

  select * into v_sala
    from public.salas
   where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  if v_sala.modo is distinct from 'assincrono'
     or v_sala.estado is distinct from 'aberta'
     or (v_sala.fecha_em is not null and v_sala.fecha_em <= now())
     or v_jogador.finalizado_em is not null then
    raise exception 'O quiz nao esta aberto para ajudas.';
  end if;

  if v_jogador.cartas_usadas then
    raise exception 'A ajuda das cartas ja foi utilizada.';
  end if;

  if p_pergunta_index is distinct from v_jogador.pergunta_index then
    raise exception 'A pergunta mudou. Tente novamente.';
  end if;

  v_quantidade := greatest(0, least(coalesce(p_quantidade, 0), 3));

  -- ADR 005: a pergunta da vez DESTE aluno (antes lia a ordem manual direto,
  -- o que sortearia alternativas de outra pergunta com a ordem adaptativa).
  select pd.pergunta_id into v_pergunta_id
    from private.pergunta_do_indice(
           v_sala.quiz_id, v_jogador.pergunta_index, v_jogador.id, v_jogador.tentativa
         ) pd;

  if v_pergunta_id is null then
    raise exception 'Pergunta nao encontrada.';
  end if;

  -- Sempre sobram 2 alternativas na tela: numa pergunta de Verdadeiro ou
  -- Falso (ou de 2 alternativas), eliminar uma entregaria o gabarito.
  v_quantidade := least(
    v_quantidade,
    greatest(0, (select count(*)::int from public.alternativas a where a.pergunta_id = v_pergunta_id) - 2)
  );

  select coalesce(jsonb_agg(sorteada.id::text), '[]'::jsonb)
    into v_ids
    from (
      select a.id
        from public.alternativas a
       where a.pergunta_id = v_pergunta_id
         and a.correta is false
       order by random()
       limit v_quantidade
    ) sorteada;

  update public.sala_jogadores
     set cartas_usadas = true,
         cartas_pergunta_index = v_jogador.pergunta_index,
         cartas_eliminadas = v_ids
   where id = v_jogador.id
     and cartas_usadas is false;

  if not found then
    raise exception 'A ajuda das cartas ja foi utilizada.';
  end if;

  return jsonb_build_object(
    'quantidade', jsonb_array_length(v_ids),
    'eliminadas', v_ids
  );
end;
$$;
