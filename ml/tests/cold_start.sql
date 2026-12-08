-- =====================================================================
-- Teste do cold start da ordem adaptativa (ADR 005, ML-FASE-FINAL 0.3/0.4)
--
-- Monta uma turma, um quiz e alunos de teste DENTRO de uma transacao,
-- confere as contas e desfaz tudo no fim (rollback): nao deixa dado
-- nenhum e roda igual num banco vazio (CI) ou com dados (local).
--
-- Rodar (PowerShell, stack do compose no ar):
--   python docker/supabase/orquestrar.py testar
-- ou so este arquivo:
--   Get-Content ml/tests/cold_start.sql | docker exec -i universus-supabase-db-1 psql -U postgres -v ON_ERROR_STOP=1 -q
--
-- Falha = um `raise exception` com o motivo; o psql sai com codigo != 0.
-- =====================================================================

begin;

do $$
declare
  v_prof uuid := gen_random_uuid();
  v_n1   uuid := gen_random_uuid();   -- aluno novo, turma sem respostas
  v_n2   uuid := gen_random_uuid();   -- aluno novo, turma com respostas
  v_vet  uuid := gen_random_uuid();   -- veterano: responde e tem historico
  v_n3   uuid := gen_random_uuid();   -- aluno novo, sala sem turma
  v_turma uuid;
  v_quiz  uuid;
  v_facil uuid; v_medio uuid; v_dificil uuid;
  v_s1 uuid; v_s2 uuid; v_s3 uuid;
  v_j1 uuid; v_j2 uuid; v_jv uuid; v_jv1 uuid; v_j3 uuid; v_j3b uuid;
  v_eps  numeric := 1e-9;
  v_k_aluno numeric := private.ordem_k('k_aluno');
  v_peso    numeric := private.ordem_k('peso_topico');
  r record;
  v_n int;
  v_esperado numeric;
begin
  -- ---------------------------------------------------------------
  -- Dados de teste
  -- ---------------------------------------------------------------
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_prof, 'prof-cs-'  || v_prof || '@teste.local', '{"nome":"Prof CS","tipo":"professor"}'),
    (v_n1,   'n1-cs-'    || v_n1   || '@teste.local', '{"nome":"Novo 1","tipo":"aluno"}'),
    (v_n2,   'n2-cs-'    || v_n2   || '@teste.local', '{"nome":"Novo 2","tipo":"aluno"}'),
    (v_vet,  'vet-cs-'   || v_vet  || '@teste.local', '{"nome":"Veterano","tipo":"aluno"}'),
    (v_n3,   'n3-cs-'    || v_n3   || '@teste.local', '{"nome":"Novo 3","tipo":"aluno"}');

  insert into public.turmas (professor_id, nome, codigo)
  values (v_prof, 'Turma cold start', upper(substr(md5(random()::text), 1, 8)))
  returning id into v_turma;

  insert into public.quizzes (creator_id, title, category, difficulty)
  values (v_prof, 'Quiz cold start', 'Teste', 'Medio')
  returning id into v_quiz;

  -- Tres perguntas sem historico (obs_n = 0), uma de cada rotulo.
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_prof, 'Pergunta facil', 'Facil', 'Topico CS') returning id into v_facil;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_prof, 'Pergunta media', 'Medio', 'Topico CS') returning id into v_medio;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_prof, 'Pergunta dificil', 'Dificil', 'Topico CS') returning id into v_dificil;

  -- Ordem MANUAL ao contrario (dificil primeiro): a ordem adaptativa
  -- tem que inverter.
  insert into public.quiz_perguntas (quiz_id, pergunta_id, ordem) values
    (v_quiz, v_dificil, 0), (v_quiz, v_medio, 1), (v_quiz, v_facil, 2);

  -- total_perguntas: o padrao da coluna e 0 (criar_sala_aberta preenche
  -- nas salas reais); sem ele o jogo cortaria o quiz em 1 pergunta.
  insert into public.salas (quiz_id, host_id, codigo, turma_id, modo, ordem_adaptativa, total_perguntas)
  values (v_quiz, v_prof, upper(substr(md5(random()::text), 1, 6)), v_turma, 'assincrono', true, 3)
  returning id into v_s1;
  insert into public.salas (quiz_id, host_id, codigo, turma_id, modo, ordem_adaptativa, total_perguntas)
  values (v_quiz, v_prof, upper(substr(md5(random()::text), 1, 6)), v_turma, 'assincrono', true, 3)
  returning id into v_s2;
  insert into public.salas (quiz_id, host_id, codigo, turma_id, modo, ordem_adaptativa, total_perguntas)
  values (v_quiz, v_prof, upper(substr(md5(random()::text), 1, 6)), null, 'assincrono', true, 3)
  returning id into v_s3;

  -- Um modelo em sombra so para este teste (o que houver sai do caminho;
  -- o rollback devolve tudo como estava).
  update public.modelo_ordem set modo = 'desligado' where modo in ('sombra', 'ativo');
  insert into public.modelo_ordem (versao, modo, coeficientes)
  values ('teste-cold-start-' || gen_random_uuid(), 'sombra',
          '{"intercepto": 0, "w": {"facilidade_pergunta": 1, "habilidade_geral": 1, "desvio_topico": 1,
            "log_n_pergunta": 0, "log_n_topico": 0, "facilidade_rotulo": 0}}');

  -- ---------------------------------------------------------------
  -- Caso 1: aluno novo numa turma sem nenhuma resposta
  -- ---------------------------------------------------------------
  if abs(private.media_turma(v_s1) - 0.5) > v_eps then
    raise exception 'caso 1: turma sem respostas deveria ter media 0,5, veio %', private.media_turma(v_s1);
  end if;

  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_s1, v_n1, 'Novo 1')
  returning id into v_j1;

  select count(*) into v_n from private.candidatos_ordem(v_j1);
  if v_n <> 3 then
    raise exception 'caso 1: esperava 3 candidatos, vieram %', v_n;
  end if;

  for r in select * from private.candidatos_ordem(v_j1) loop
    if r.d_pergunta is null or r.geral is null or r.taxa_topico is null or r.d_efetiva is null then
      raise exception 'caso 1: NULL nos candidatos da pergunta %', r.pergunta_id;
    end if;
    if abs(r.geral - 0.5) > v_eps then
      raise exception 'caso 1: geral do aluno novo deveria ser a media da turma (0,5), veio %', r.geral;
    end if;
    if abs(r.d_efetiva - r.d_pergunta) > v_eps then
      raise exception 'caso 1: aluno novo nao pode ter ajuste pessoal (d_efetiva % <> d_pergunta %)',
        r.d_efetiva, r.d_pergunta;
    end if;
    -- Pergunta sem historico parte do rotulo.
    if abs(r.d_pergunta - private.prior_erro(r.dificuldade)) > v_eps then
      raise exception 'caso 1: pergunta nova (%) deveria partir do rotulo %, veio %',
        r.dificuldade, private.prior_erro(r.dificuldade), r.d_pergunta;
    end if;
  end loop;

  -- A ordem gravada: facil, media, dificil (o sorteio e < 0,08 e os
  -- rotulos distam 0,3).
  perform private.garantir_ordem_perguntas(v_j1, 1);

  if (select array_agg(pergunta_id order by posicao) from public.sala_ordem_perguntas
       where jogador_id = v_j1 and tentativa = 1) is distinct from array[v_facil, v_medio, v_dificil] then
    raise exception 'caso 1: a ordem do aluno novo deveria ser facil, media, dificil';
  end if;

  -- A sombra registra o aluno novo, sem NULL.
  select count(*) into v_n from public.sala_ordem_sombra
   where jogador_id = v_j1 and tentativa = 1 and p_ml between 0 and 1 and p_stat between 0 and 1;
  if v_n <> 3 then
    raise exception 'caso 1: a sombra deveria registrar 3 previsoes do aluno novo, registrou %', v_n;
  end if;

  raise notice 'ok caso 1: aluno novo, turma vazia -> media 0,5, sem NULL, ordem por rotulo, sombra registrada';

  -- ---------------------------------------------------------------
  -- Caso 2: aluno novo numa turma que ja tem respostas
  -- veterano responde em OUTRA sala da mesma turma: 8 acertos em 10
  -- validas + 2 pulos (pulo nao conta).
  -- media = (8 + 5 * 0,5) / (10 + 5) = 0,7
  -- ---------------------------------------------------------------
  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_s2, v_vet, 'Veterano')
  returning id into v_jv;

  insert into public.sala_respostas (sala_id, jogador_id, pergunta_id, pergunta_index, correta, pulou, tentativa)
  select v_s2, v_jv, v_medio, i, i < 8, false, 1 from generate_series(0, 9) i
  union all
  select v_s2, v_jv, v_medio, i, false, true, 1 from generate_series(10, 11) i;

  v_esperado := (8 + 5 * 0.5) / (10 + 5.0);
  if abs(private.media_turma(v_s1) - v_esperado) > v_eps then
    raise exception 'caso 2: media da turma deveria ser % (pulo fora), veio %', v_esperado, private.media_turma(v_s1);
  end if;

  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_s1, v_n2, 'Novo 2')
  returning id into v_j2;

  for r in select * from private.candidatos_ordem(v_j2) loop
    if abs(r.geral - v_esperado) > v_eps or abs(r.d_efetiva - r.d_pergunta) > v_eps then
      raise exception 'caso 2: aluno novo deveria ter geral = % e ajuste 0; veio geral % e d_efetiva % (d_pergunta %)',
        v_esperado, r.geral, r.d_efetiva, r.d_pergunta;
    end if;
  end loop;

  raise notice 'ok caso 2: aluno novo, turma com respostas -> geral = media da turma (%), ajuste 0', round(v_esperado, 4);

  -- ---------------------------------------------------------------
  -- Caso 3: aluno com pouco historico puxa para a media da turma
  -- veterano: 1 acerto em 2 no topico.
  -- geral = (1 + k_aluno * 0,7) / (2 + k_aluno)
  -- ---------------------------------------------------------------
  insert into public.aluno_proficiencia (player_id, subcategoria, acertos, tentativas)
  values (v_vet, private.chave_topico('Topico CS'), 1, 2);

  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_s1, v_vet, 'Veterano')
  returning id into v_jv1;

  v_esperado := (1 + v_k_aluno * private.media_turma(v_s1)) / (2 + v_k_aluno);

  for r in select * from private.candidatos_ordem(v_jv1) loop
    if abs(r.geral - v_esperado) > v_eps then
      raise exception 'caso 3: geral deveria ser %, veio %', v_esperado, r.geral;
    end if;
    if abs(r.taxa_topico - (1 + v_k_aluno * r.geral) / (2 + v_k_aluno)) > v_eps then
      raise exception 'caso 3: taxa do topico fora da suavizacao: %', r.taxa_topico;
    end if;
    if abs(r.d_efetiva - least(1, greatest(0, r.d_pergunta + v_peso * (r.geral - r.taxa_topico)))) > v_eps then
      raise exception 'caso 3: d_efetiva fora da formula: %', r.d_efetiva;
    end if;
  end loop;

  raise notice 'ok caso 3: pouco historico -> geral suavizado para a media da turma (%)', round(v_esperado, 4);

  -- ---------------------------------------------------------------
  -- Caso 4: sala sem turma conta so as proprias respostas
  -- ---------------------------------------------------------------
  if abs(private.media_turma(v_s3) - 0.5) > v_eps then
    raise exception 'caso 4: sala sem turma nao pode ver respostas de outras salas; media veio %', private.media_turma(v_s3);
  end if;

  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_s3, v_vet, 'Veterano')
  returning id into v_j3b;
  insert into public.sala_respostas (sala_id, jogador_id, pergunta_id, pergunta_index, correta, pulou, tentativa)
  values (v_s3, v_j3b, v_facil, 0, true, false, 1);

  v_esperado := (1 + 5 * 0.5) / (1 + 5.0);
  if abs(private.media_turma(v_s3) - v_esperado) > v_eps then
    raise exception 'caso 4: media da sala sem turma deveria ser %, veio %', v_esperado, private.media_turma(v_s3);
  end if;

  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_s3, v_n3, 'Novo 3')
  returning id into v_j3;
  select count(*) into v_n from private.candidatos_ordem(v_j3)
   where geral is null or d_efetiva is null or abs(d_efetiva - d_pergunta) > v_eps;
  if v_n <> 0 then
    raise exception 'caso 4: aluno novo em sala sem turma com NULL ou ajuste: % perguntas', v_n;
  end if;

  raise notice 'ok caso 4: sala sem turma -> so as proprias respostas (%)', round(v_esperado, 4);
end;
$$;

rollback;
