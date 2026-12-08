-- =====================================================================
-- Teste: modelo ATIVO (migration 20261211140000)
--
--   caso 1: modelo ativo ordena mesmo com ordena = false, e grava a foto
--   caso 2: so um modelo vigente (ativo ou sombra) por vez
--   caso 3: sala nova nasce com a chance do professor pelo modelo (v2)
--   caso 4: 'v2' aceita com modelo ativo; recusada sem modelo ativo
--
-- Tudo numa transacao, desfeito no fim (rollback).
-- Rodar: python docker/supabase/orquestrar.py testar   (checagem ml/ativo)
-- =====================================================================

begin;

do $$
declare
  v_prof  uuid := gen_random_uuid();
  v_aluno uuid := gen_random_uuid();
  v_turma uuid;
  v_quiz  uuid;
  v_p1 uuid; v_p2 uuid; v_p3 uuid;
  v_sala  uuid;
  v_jog   uuid;
  v_prim  uuid;
  v_ok    boolean;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_prof,  'prof-at-'  || v_prof  || '@teste.local', '{"nome":"Prof At","tipo":"professor"}'),
    (v_aluno, 'al-at-'    || v_aluno || '@teste.local', '{"nome":"Aluno At","tipo":"aluno"}');

  insert into public.turmas (professor_id, nome, codigo)
  values (v_prof, 'Turma ativo', upper(substr(md5(random()::text), 1, 8)))
  returning id into v_turma;
  insert into public.quizzes (creator_id, title, category, difficulty)
  values (v_prof, 'Quiz ativo', 'Teste', 'Medio') returning id into v_quiz;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_prof, 'AT P1 facil', 'Facil', 'Topico At') returning id into v_p1;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_prof, 'AT P2 medio', 'Medio', 'Topico At') returning id into v_p2;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_prof, 'AT P3 dificil', 'Dificil', 'Topico At') returning id into v_p3;
  insert into public.quiz_perguntas (quiz_id, pergunta_id, ordem) values
    (v_quiz, v_p1, 0), (v_quiz, v_p2, 1), (v_quiz, v_p3, 2);
  insert into public.salas (quiz_id, host_id, codigo, turma_id, modo, total_perguntas)
  values (v_quiz, v_prof, upper(substr(md5(random()::text), 1, 6)), v_turma, 'assincrono', 3)
  returning id into v_sala;

  -- caso 1: ativo ordena (ordena = false de proposito) e grava a foto.
  -- O modelo poe a Dificil primeiro, o contrario da v1.
  update public.modelo_ordem set modo = 'desligado' where modo in ('sombra', 'ativo');
  insert into public.modelo_ordem (versao, modo, ordena, coeficientes)
  values ('teste-ativo-' || gen_random_uuid(), 'ativo', false,
          '{"intercepto": 0, "w": {"facilidade_pergunta": 0, "habilidade_geral": 0, "desvio_topico": 0,
            "log_n_pergunta": 0, "log_n_topico": 0, "elo": 0, "recencia": 0, "facilidade_topico": 0,
            "facilidade_rotulo": -6}}');

  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_sala, v_aluno, 'Aluno At')
  returning id into v_jog;
  perform private.garantir_ordem_perguntas(v_jog, 1);

  if (select count(*) from public.sala_ordem_sombra where jogador_id = v_jog and tentativa = 1) <> 3 then
    raise exception 'caso 1: o modelo ativo devia gravar a foto das 3 perguntas';
  end if;
  select pergunta_id into v_prim from public.sala_ordem_perguntas
   where jogador_id = v_jog and tentativa = 1 and posicao = 0;
  if v_prim is distinct from v_p3 then
    raise exception 'caso 1: o modelo ativo devia decidir a ordem (Dificil primeiro), veio %', v_prim;
  end if;
  raise notice 'ok caso 1: modelo ativo ordena e grava a foto';

  -- caso 2: nao cabe um modelo em sombra ao lado do ativo
  v_ok := false;
  begin
    insert into public.modelo_ordem (versao, modo, coeficientes)
    values ('teste-ativo-dup-' || gen_random_uuid(), 'sombra',
            '{"intercepto": 0, "w": {"facilidade_pergunta": 0, "habilidade_geral": 0, "desvio_topico": 0,
              "log_n_pergunta": 0, "log_n_topico": 0, "facilidade_rotulo": 0}}');
  exception when unique_violation then v_ok := true;
  end;
  if not v_ok then raise exception 'caso 2: aceitou dois modelos vigentes'; end if;
  raise notice 'ok caso 2: um modelo vigente por vez';

  -- caso 3: a sala nasce com a chance pelo modelo
  if (select chance_acerto_fonte from public.salas where id = v_sala) <> 'v2' then
    raise exception 'caso 3: sala nova devia nascer com chance_acerto_fonte = v2';
  end if;
  raise notice 'ok caso 3: sala nova mostra a chance do modelo';

  -- caso 4: dono troca para v1 e volta para v2 com modelo ativo
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_prof, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_prof::text, true);
  if public.definir_fonte_chance(v_sala, 'v1') <> 'v1'
     or public.definir_fonte_chance(v_sala, 'v2') <> 'v2' then
    raise exception 'caso 4: com modelo ativo, o dono devia poder escolher v1 e v2';
  end if;
  -- sem modelo ativo, v2 e recusada
  update public.modelo_ordem set modo = 'desligado' where modo = 'ativo';
  v_ok := false;
  begin
    perform public.definir_fonte_chance(v_sala, 'v2');
  exception when invalid_parameter_value then v_ok := true;
  end;
  if not v_ok then raise exception 'caso 4: sem modelo ativo, v2 devia ser recusada'; end if;
  raise notice 'ok caso 4: v2 so com modelo ativo';

  raise notice 'modelo_ativo: OK';
end $$;

rollback;
