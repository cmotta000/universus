-- =====================================================================
-- Teste do snapshot da chance de acerto (ADR 0007, camada A)
--
-- Mesmo padrao de ml/tests/cold_start.sql: monta tudo numa transacao,
-- confere e desfaz (rollback). Roda igual num banco vazio (CI) ou com
-- dados (local).
--
-- Rodar (stack do compose no ar):
--   python docker/supabase/orquestrar.py testar      (checagem ml/snapshot)
-- ou so este arquivo:
--   Get-Content ml/tests/snapshot_chance.sql | docker exec -i universus-supabase-db-1 psql -U postgres -v ON_ERROR_STOP=1 -q
--
-- Falha = `raise exception` com o motivo; o psql sai com codigo != 0.
-- =====================================================================

begin;

do $$
declare
  v_prof  uuid := gen_random_uuid();
  v_outro uuid := gen_random_uuid();   -- professor que nao e dono
  v_novo  uuid := gen_random_uuid();   -- aluno sem historico
  v_vet   uuid := gen_random_uuid();   -- aluno com historico
  v_turma uuid;
  v_quiz  uuid;
  v_p1 uuid; v_p2 uuid; v_p3 uuid;
  v_s1 uuid; v_s2 uuid;
  v_j1 uuid; v_jv uuid; v_j2 uuid;
  v_n int;
  v_antes text;
  v_eps numeric := 1e-5;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_prof,  'prof-sn-'  || v_prof  || '@teste.local', '{"nome":"Prof SN","tipo":"professor"}'),
    (v_outro, 'outro-sn-' || v_outro || '@teste.local', '{"nome":"Outro SN","tipo":"professor"}'),
    (v_novo,  'novo-sn-'  || v_novo  || '@teste.local', '{"nome":"Novo SN","tipo":"aluno"}'),
    (v_vet,   'vet-sn-'   || v_vet   || '@teste.local', '{"nome":"Vet SN","tipo":"aluno"}');

  insert into public.turmas (professor_id, nome, codigo)
  values (v_prof, 'Turma snapshot', upper(substr(md5(random()::text), 1, 8)))
  returning id into v_turma;

  insert into public.quizzes (creator_id, title, category, difficulty)
  values (v_prof, 'Quiz snapshot', 'Teste', 'Medio') returning id into v_quiz;

  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_prof, 'P1', 'Facil', 'Topico SN') returning id into v_p1;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_prof, 'P2', 'Medio', 'Topico SN') returning id into v_p2;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_prof, 'P3', 'Dificil', 'Topico SN') returning id into v_p3;
  insert into public.quiz_perguntas (quiz_id, pergunta_id, ordem) values
    (v_quiz, v_p1, 0), (v_quiz, v_p2, 1), (v_quiz, v_p3, 2);

  insert into public.salas (quiz_id, host_id, codigo, turma_id, modo, ordem_adaptativa, total_perguntas)
  values (v_quiz, v_prof, upper(substr(md5(random()::text), 1, 6)), v_turma, 'assincrono', false, 3)
  returning id into v_s1;
  insert into public.salas (quiz_id, host_id, codigo, turma_id, modo, ordem_adaptativa, total_perguntas)
  values (v_quiz, v_prof, upper(substr(md5(random()::text), 1, 6)), null, 'assincrono', false, 3)
  returning id into v_s2;

  update public.modelo_ordem set modo = 'desligado' where modo in ('sombra', 'ativo');
  insert into public.modelo_ordem (versao, modo, coeficientes)
  values ('teste-snapshot-' || gen_random_uuid(), 'sombra',
          '{"intercepto": 0.1, "w": {"facilidade_pergunta": 0.8, "habilidade_geral": 0.7, "desvio_topico": 0.3,
            "log_n_pergunta": -0.2, "log_n_topico": 0.05, "facilidade_rotulo": 0.1}}');

  -- Caso 1: turma vazia, aluno novo -> media 0,5, cold start, n_hist 0
  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_s1, v_novo, 'Novo SN')
  returning id into v_j1;
  perform private.garantir_ordem_perguntas(v_j1, 1);

  select count(*) into v_n from public.sala_ordem_sombra
   where jogador_id = v_j1 and tentativa = 1
     and n_hist = 0 and cold_start and abs(media_turma - 0.5) < v_eps
     and p_ml > 0 and p_ml < 1 and p_stat > 0 and p_stat < 1;
  if v_n <> 3 then
    raise exception 'caso 1: esperava 3 snapshots cold start com media 0,5 e p em (0,1), vieram %', v_n;
  end if;
  raise notice 'ok caso 1: turma vazia -> 3 snapshots, cold start, media 0,5, p em (0,1)';

  -- Caso 2: idempotencia -> chamar de novo nao duplica nem altera
  select string_agg(pergunta_id || ':' || p_ml || ':' || p_stat, ',' order by pergunta_id) into v_antes
    from public.sala_ordem_sombra where jogador_id = v_j1 and tentativa = 1;
  perform private.registrar_sombra(v_j1, 1);
  perform private.garantir_ordem_perguntas(v_j1, 1);
  if (select string_agg(pergunta_id || ':' || p_ml || ':' || p_stat, ',' order by pergunta_id)
        from public.sala_ordem_sombra where jogador_id = v_j1 and tentativa = 1) is distinct from v_antes then
    raise exception 'caso 2: segunda chamada alterou o snapshot';
  end if;
  raise notice 'ok caso 2: idempotente';

  -- Caso 3: snapshot e anterior a resposta; tentativa ja respondida nao
  -- ganha snapshot depois
  insert into public.sala_respostas (sala_id, jogador_id, pergunta_id, pergunta_index, correta, pulou, tentativa, respondida_em)
  values (v_s1, v_j1, v_p1, 0, true, false, 1, clock_timestamp() + interval '1 second');
  if exists (select 1 from private.sombra_resultado
              where jogador_id = v_j1 and previsto_em > respondida_em) then
    raise exception 'caso 3: snapshot posterior a resposta';
  end if;
  -- tentativa 2 com resposta antes do snapshot: nao registra
  insert into public.sala_respostas_tentativas (id, sala_id, jogador_id, pergunta_id, pergunta_index, correta, pulou, tentativa)
  values (gen_random_uuid(), v_s1, v_j1, v_p1, 0, false, false, 2);
  perform private.registrar_sombra(v_j1, 2);
  if exists (select 1 from public.sala_ordem_sombra where jogador_id = v_j1 and tentativa = 2) then
    raise exception 'caso 3: registrou snapshot depois da primeira resposta';
  end if;
  raise notice 'ok caso 3: snapshot so antes da 1a resposta';

  -- Caso 4: snapshot x resultado; pulo fora, tempo esgotado = erro
  insert into public.sala_respostas (sala_id, jogador_id, pergunta_id, pergunta_index, correta, pulou, tentativa, alternativa_id)
  values (v_s1, v_j1, v_p2, 1, false, false, 1, null),   -- tempo esgotado
         (v_s1, v_j1, v_p3, 2, false, true,  1, null);   -- pulo
  select count(*) into v_n from private.sombra_resultado where jogador_id = v_j1 and tentativa = 1;
  if v_n <> 2 then
    raise exception 'caso 4: esperava 2 respostas validas casadas (pulo fora), vieram %', v_n;
  end if;
  if (select acertou from private.sombra_resultado where jogador_id = v_j1 and pergunta_id = v_p2) <> 0 then
    raise exception 'caso 4: tempo esgotado deveria contar como erro';
  end if;
  raise notice 'ok caso 4: snapshot x resultado, pulo fora, tempo esgotado = erro';

  -- Caso 5: aluno com historico -> n_hist > 0, cold_start false, media da
  -- turma agora reflete a resposta valida da sala 1
  insert into public.aluno_proficiencia (player_id, subcategoria, acertos, tentativas)
  values (v_vet, private.chave_topico('Topico SN'), 3, 4);
  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_s1, v_vet, 'Vet SN')
  returning id into v_jv;
  perform private.garantir_ordem_perguntas(v_jv, 1);
  select count(*) into v_n from public.sala_ordem_sombra
   where jogador_id = v_jv and n_hist = 4 and not cold_start
     and abs(media_turma - round(private.media_turma(v_s1), 5)) < v_eps;
  if v_n <> 3 then
    raise exception 'caso 5: aluno com historico deveria ter n_hist 4 e cold_start false (% linhas)', v_n;
  end if;
  raise notice 'ok caso 5: aluno com historico';

  -- Caso 6: sala sem turma -> so as proprias respostas (media 0,5)
  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_s2, v_novo, 'Novo SN')
  returning id into v_j2;
  perform private.garantir_ordem_perguntas(v_j2, 1);
  select count(*) into v_n from public.sala_ordem_sombra
   where jogador_id = v_j2 and abs(media_turma - 0.5) < v_eps and p_ml is not null and p_stat is not null;
  if v_n <> 3 then
    raise exception 'caso 6: sala sem turma deveria ter media 0,5 sem NULL (% linhas)', v_n;
  end if;
  raise notice 'ok caso 6: sala sem turma';

  -- Caso 7: nenhuma coluna de gabarito no snapshot nem na visao
  if exists (select 1 from information_schema.columns
              where (table_schema, table_name) in (('public', 'sala_ordem_sombra'), ('private', 'sombra_resultado'))
                and column_name in ('correta', 'alternativa_id', 'correta_id')) then
    raise exception 'caso 7: coluna de resposta correta exposta no snapshot';
  end if;
  raise notice 'ok caso 7: sem coluna de gabarito';

  perform set_config('teste.prof', v_prof::text, true);
  perform set_config('teste.outro', v_outro::text, true);
  perform set_config('teste.aluno', v_novo::text, true);
end;
$$;

-- Caso 8: aluno, dono e outro professor nao leem o snapshot direto
-- (tabela fechada; o professor so le via RPC).
do $$
declare
  v_quem text;
  v_ok boolean;
begin
  foreach v_quem in array array['teste.aluno', 'teste.prof', 'teste.outro'] loop
    perform set_config('request.jwt.claims',
      json_build_object('sub', current_setting(v_quem), 'role', 'authenticated')::text, true);
    v_ok := false;
    begin
      execute 'set local role authenticated';
      perform 1 from public.sala_ordem_sombra limit 1;
    exception when insufficient_privilege then
      v_ok := true;
    end;
    execute 'reset role';
    if not v_ok then
      raise exception 'caso 8: % conseguiu ler sala_ordem_sombra', v_quem;
    end if;
    v_ok := false;
    begin
      execute 'set local role authenticated';
      perform 1 from private.sombra_resultado limit 1;
    exception when insufficient_privilege then
      v_ok := true;
    end;
    execute 'reset role';
    if not v_ok then
      raise exception 'caso 8: % conseguiu ler private.sombra_resultado', v_quem;
    end if;
  end loop;
  raise notice 'ok caso 8: aluno, dono e outro professor sem acesso direto ao snapshot';
end;
$$;

rollback;
