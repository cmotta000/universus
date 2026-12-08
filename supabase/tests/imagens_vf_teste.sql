-- Teste de imagens nas perguntas e de Verdadeiro ou Falso
-- (migration 20261210120000_imagens_e_verdadeiro_falso).
--
-- Mesmo padrao de compartilhamento_teste.sql: transacao + rollback, cada
-- acao "como usuario" com o papel authenticated e o JWT simulado.
--
--   docker exec -i <container-db> psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/imagens_vf_teste.sql
--
-- Sucesso = termina com "imagens_vf: OK" e ROLLBACK.

begin;

create function pg_temp.como(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function pg_temp.usuario(p_email text, p_role text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          p_email, json_build_object('name', split_part(p_email, '@', 1), 'role', p_role), now(), now());
  return v;
end $$;

do $$
declare
  v_prof  uuid := pg_temp.usuario('prof-img-' || gen_random_uuid() || '@teste.local', 'professor');
  v_aluno uuid := pg_temp.usuario('aluno-img-' || gen_random_uuid() || '@teste.local', 'aluno');
  v_img   text;
  v_img2  text;
  v_quiz  uuid;
  v_turma uuid;
  v_sala  public.salas;
  v_turma_codigo text;
  v_edicao jsonb;
  v_jogo  jsonb;
  v_falhou boolean;
begin
  update public.profiles set role = 'professor' where id = v_prof;
  update public.profiles set role = 'aluno' where id = v_aluno;

  v_img  := 'https://universus.test/storage/v1/object/public/quiz-imagens/' || v_prof || '/' || gen_random_uuid() || '.png';
  v_img2 := 'https://universus.test/storage/v1/object/public/quiz-imagens/' || v_prof || '/' || gen_random_uuid() || '.webp';

  -- 1. Cria: pergunta com imagem, alternativa so com imagem, e uma V/F.
  perform pg_temp.como(v_prof);
  select id into v_quiz from public.criar_quiz_completo(
    'Quiz imagens', 'Teste', 'Facil', 30,
    jsonb_build_array(
      jsonb_build_object(
        'pergunta', 'Qual figura e um triangulo?', 'imagem_url', v_img,
        'alternativas', jsonb_build_array(
          jsonb_build_object('texto', '', 'imagem_url', v_img2),
          'Quadrado',
          jsonb_build_object('texto', 'Circulo')),
        'correta', 0),
      jsonb_build_object(
        'pergunta', 'O Sol e uma estrela.', 'tipo', 'vf',
        'alternativas', jsonb_build_array('Verdadeiro', 'Falso'), 'correta', 0)
    ));
  reset role;

  if (select count(*) from public.perguntas where professor_id = v_prof and tipo = 'vf') <> 1 then
    raise exception 'esperava 1 pergunta vf';
  end if;
  if (select imagem_url from public.perguntas where professor_id = v_prof and tipo = 'multipla') <> v_img then
    raise exception 'imagem do enunciado nao gravada';
  end if;
  if not exists (select 1 from public.alternativas a join public.perguntas p on p.id = a.pergunta_id
                  where p.professor_id = v_prof and a.texto = '' and a.imagem_url = v_img2 and a.correta) then
    raise exception 'alternativa so com imagem nao gravada';
  end if;
  raise notice 'ok caso 1: cria com imagem e vf';

  -- 2. Recusas: URL de fora do bucket, V/F com 3 alternativas, tipo invalido, alternativa vazia.
  perform pg_temp.como(v_prof);
  begin
    perform public.criar_quiz_completo('X', 'Teste', 'Facil', 30, jsonb_build_array(jsonb_build_object(
      'pergunta', 'externa', 'imagem_url', 'https://rastreio.example/pixel.png',
      'alternativas', jsonb_build_array('a', 'b'), 'correta', 0)));
    v_falhou := false;
  exception when others then v_falhou := sqlerrm like 'Imagem invalida%';
  end;
  if not v_falhou then raise exception 'aceitou imagem externa'; end if;

  begin
    perform public.criar_quiz_completo('X', 'Teste', 'Facil', 30, jsonb_build_array(jsonb_build_object(
      'pergunta', 'vf de 3', 'tipo', 'vf',
      'alternativas', jsonb_build_array('V', 'F', 'Talvez'), 'correta', 0)));
    v_falhou := false;
  exception when others then v_falhou := sqlerrm like '%exatamente 2 alternativas%';
  end;
  if not v_falhou then raise exception 'aceitou vf com 3 alternativas'; end if;

  begin
    perform public.criar_quiz_completo('X', 'Teste', 'Facil', 30, jsonb_build_array(jsonb_build_object(
      'pergunta', 'tipo ruim', 'tipo', 'ordenar',
      'alternativas', jsonb_build_array('a', 'b'), 'correta', 0)));
    v_falhou := false;
  exception when others then v_falhou := sqlerrm like 'Tipo invalido%';
  end;
  if not v_falhou then raise exception 'aceitou tipo invalido'; end if;

  begin
    perform public.criar_quiz_completo('X', 'Teste', 'Facil', 30, jsonb_build_array(jsonb_build_object(
      'pergunta', 'alt vazia',
      'alternativas', jsonb_build_array('a', jsonb_build_object('texto', ' ')), 'correta', 0)));
    v_falhou := false;
  exception when others then v_falhou := sqlerrm like '%alternativa em branco%';
  end;
  if not v_falhou then raise exception 'aceitou alternativa sem texto e sem imagem'; end if;
  reset role;
  raise notice 'ok caso 2: recusas';

  -- 3. Leitura para edicao devolve tipo e imagens.
  perform pg_temp.como(v_prof);
  v_edicao := public.quiz_para_edicao(v_quiz);
  reset role;
  if v_edicao->'perguntas'->0->>'imagem_url' <> v_img
     or v_edicao->'perguntas'->0->'imagens_alternativas'->>0 <> v_img2
     or v_edicao->'perguntas'->1->>'tipo' <> 'vf' then
    raise exception 'quiz_para_edicao sem imagem/tipo: %', v_edicao->'perguntas';
  end if;
  raise notice 'ok caso 3: edicao le imagem e tipo';

  -- 4. Edicao livre: troca a imagem e remove a da alternativa (vira texto).
  perform pg_temp.como(v_prof);
  perform public.editar_quiz(v_quiz, 'Quiz imagens', 'Teste', 'Facil', 30,
    jsonb_build_array(
      jsonb_build_object('id', v_edicao->'perguntas'->0->>'id',
        'pergunta', 'Qual figura e um triangulo?', 'imagem_url', v_img2,
        'alternativas', jsonb_build_array('Triangulo', 'Quadrado', 'Circulo'), 'correta', 0),
      jsonb_build_object('id', v_edicao->'perguntas'->1->>'id',
        'pergunta', 'O Sol e uma estrela.', 'tipo', 'vf',
        'alternativas', jsonb_build_array('Verdadeiro', 'Falso'), 'correta', 0)));
  reset role;
  if (select imagem_url from public.perguntas where id = (v_edicao->'perguntas'->0->>'id')::uuid) <> v_img2
     or exists (select 1 from public.alternativas
                 where pergunta_id = (v_edicao->'perguntas'->0->>'id')::uuid and imagem_url is not null) then
    raise exception 'editar_quiz nao trocou as imagens';
  end if;
  raise notice 'ok caso 4: edicao troca imagens';

  -- 5. Aluno joga: pergunta_aberta entrega tipo e imagem das alternativas.
  perform pg_temp.como(v_prof);
  select id, codigo into v_turma, v_turma_codigo from public.criar_turma('Turma imagens');
  select * into v_sala from public.criar_sala_aberta(v_quiz, null, now() + interval '1 day', v_turma);
  reset role;

  perform pg_temp.como(v_aluno);
  perform public.entrar_turma(v_turma_codigo);
  perform public.entrar_sala(v_sala.codigo);
  v_jogo := public.pergunta_aberta(v_sala.id);
  reset role;

  if v_jogo->'pergunta'->>'tipo' is null
     or not (v_jogo->'pergunta'->'alternativas'->0 ? 'imagem_url') then
    raise exception 'pergunta_aberta sem tipo/imagem: %', v_jogo->'pergunta';
  end if;
  raise notice 'ok caso 5: jogo recebe tipo e imagens';

  -- 5b. A carta pede 3, mas sempre sobram 2 alternativas na tela.
  perform pg_temp.como(v_aluno);
  v_edicao := v_edicao || jsonb_build_object('cartas',
    public.usar_cartas((v_jogo->'pergunta'->>'index')::int, 3, v_sala.id));
  reset role;
  if (v_edicao->'cartas'->>'quantidade')::int
       > jsonb_array_length(v_jogo->'pergunta'->'alternativas') - 2 then
    raise exception 'carta deixou menos de 2 alternativas: % de %',
      v_edicao->'cartas', jsonb_array_length(v_jogo->'pergunta'->'alternativas');
  end if;
  raise notice 'ok caso 5b: carta deixa 2 alternativas';

  -- 6. Travado (aluno ja entrou): imagem pode mudar, tipo nao.
  perform pg_temp.como(v_prof);
  begin
    perform public.editar_quiz(v_quiz, 'Quiz imagens', 'Teste', 'Facil', 30,
      jsonb_build_array(
        jsonb_build_object('id', v_edicao->'perguntas'->0->>'id',
          'pergunta', 'Qual figura e um triangulo?', 'imagem_url', v_img,
          'alternativas', jsonb_build_array('Triangulo', 'Quadrado', 'Circulo'), 'correta', 0),
        jsonb_build_object('id', v_edicao->'perguntas'->1->>'id',
          'pergunta', 'O Sol e uma estrela.', 'tipo', 'multipla',
          'alternativas', jsonb_build_array('Verdadeiro', 'Falso'), 'correta', 0)));
    v_falhou := false;
  exception when others then v_falhou := sqlerrm like '%tipo da pergunta nao pode mudar%';
  end;
  if not v_falhou then raise exception 'travado aceitou trocar o tipo'; end if;

  perform public.editar_quiz(v_quiz, 'Quiz imagens', 'Teste', 'Facil', 30,
    jsonb_build_array(
      jsonb_build_object('id', v_edicao->'perguntas'->0->>'id',
        'pergunta', 'Qual figura e um triangulo?', 'imagem_url', v_img,
        'alternativas', jsonb_build_array('Triangulo', 'Quadrado', 'Circulo'), 'correta', 0),
      jsonb_build_object('id', v_edicao->'perguntas'->1->>'id',
        'pergunta', 'O Sol e uma estrela.', 'tipo', 'vf',
        'alternativas', jsonb_build_array('Verdadeiro', 'Falso'), 'correta', 0)));
  reset role;
  if (select imagem_url from public.perguntas where id = (v_edicao->'perguntas'->0->>'id')::uuid) <> v_img then
    raise exception 'travado nao trocou a imagem';
  end if;
  raise notice 'ok caso 6: travado troca imagem, nao tipo';

  -- caso 7: enunciado repetido (mesmo PDF importado duas vezes) da
  -- mensagem clara, e nao o erro cru do UNIQUE.
  perform pg_temp.como(v_prof);
  begin
    perform public.criar_quiz_completo('Repetido', 'Teste', 'Facil', 30, jsonb_build_array(jsonb_build_object(
      'pergunta', 'O Sol e uma estrela.', 'tipo', 'vf',
      'alternativas', jsonb_build_array('Verdadeiro', 'Falso'), 'correta', 0)));
    v_falhou := false;
  exception when others then
    v_falhou := sqlerrm like 'A pergunta 1 ("O Sol e uma estrela.") ja existe em outro quiz seu%';
    if not v_falhou then raise exception 'mensagem inesperada: %', sqlerrm; end if;
  end;
  if not v_falhou then raise exception 'aceitou enunciado repetido'; end if;
  begin
    perform public.criar_quiz_completo('Repetido', 'Teste', 'Facil', 30, jsonb_build_array(
      jsonb_build_object('pergunta', 'Pergunta nova igual', 'alternativas', jsonb_build_array('A', 'B'), 'correta', 0),
      jsonb_build_object('pergunta', 'Pergunta nova igual', 'alternativas', jsonb_build_array('A', 'B'), 'correta', 0)));
    v_falhou := false;
  exception when others then v_falhou := sqlerrm like 'A pergunta 2 (%ja existe%';
  end;
  if not v_falhou then raise exception 'aceitou enunciado repetido no mesmo envio'; end if;
  reset role;
  raise notice 'ok caso 7: enunciado repetido com mensagem clara';

  raise notice 'imagens_vf: OK';
end $$;

rollback;
