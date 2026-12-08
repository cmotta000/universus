-- =====================================================================
-- Teste da chance pelo nivel do aluno (20261207120000):
-- private.chance_nivel, p_nivel na foto e as RPCs de exibicao.
-- Mesmo padrao de ml/tests/chance_previa.sql (transacao + rollback).
-- =====================================================================

begin;

do $$
declare
  v_dono  uuid := gen_random_uuid();
  v_forte uuid := gen_random_uuid();   -- 9/10 no topico
  v_fraco uuid := gen_random_uuid();   -- 1/10 no topico
  v_novo  uuid := gen_random_uuid();   -- sem historico
  v_turma uuid; v_quiz uuid; v_sala uuid;
  v_p1 uuid; v_p2 uuid; v_p3 uuid;
  v_jf uuid; v_jr uuid; v_jn uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_dono,  'dono-nv-'  || v_dono  || '@teste.local', '{"nome":"Dono","tipo":"professor"}'),
    (v_forte, 'forte-nv-' || v_forte || '@teste.local', '{"nome":"Forte","tipo":"aluno"}'),
    (v_fraco, 'fraco-nv-' || v_fraco || '@teste.local', '{"nome":"Fraco","tipo":"aluno"}'),
    (v_novo,  'novo-nv-'  || v_novo  || '@teste.local', '{"nome":"Novo","tipo":"aluno"}');

  insert into public.turmas (professor_id, nome, codigo)
  values (v_dono, 'Turma nivel', upper(substr(md5(random()::text), 1, 8))) returning id into v_turma;
  insert into public.turma_alunos (turma_id, aluno_id) values (v_turma, v_forte), (v_turma, v_fraco), (v_turma, v_novo);

  insert into public.quizzes (creator_id, title, category, difficulty)
  values (v_dono, 'Quiz nivel', 'Teste', 'Medio') returning id into v_quiz;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_dono, 'N1', 'Facil', 'Topico NV') returning id into v_p1;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_dono, 'N2', 'Medio', 'Topico NV') returning id into v_p2;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_dono, 'N3', 'Dificil', 'Topico NV') returning id into v_p3;
  insert into public.quiz_perguntas (quiz_id, pergunta_id, ordem) values
    (v_quiz, v_p1, 0), (v_quiz, v_p2, 1), (v_quiz, v_p3, 2);
  -- sem chance_acerto_fonte: testa o padrao
  insert into public.salas (quiz_id, host_id, codigo, turma_id, modo, ordem_adaptativa, total_perguntas)
  values (v_quiz, v_dono, upper(substr(md5(random()::text), 1, 6)), v_turma, 'assincrono', false, 3)
  returning id into v_sala;

  update public.modelo_ordem set modo = 'desligado' where modo in ('sombra', 'ativo');
  insert into public.modelo_ordem (versao, modo, coeficientes)
  values ('teste-nivel-' || gen_random_uuid(), 'sombra',
          '{"intercepto": 0.3, "w": {"facilidade_pergunta": 0.8, "habilidade_geral": 0.7, "desvio_topico": 0.3,
            "log_n_pergunta": -0.2, "log_n_topico": 0.05, "facilidade_rotulo": 0.1}}');

  insert into public.aluno_proficiencia (player_id, subcategoria, acertos, tentativas) values
    (v_forte, private.chave_topico('Topico NV'), 9, 10),
    (v_fraco, private.chave_topico('Topico NV'), 1, 10);

  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_sala, v_forte, 'Forte') returning id into v_jf;
  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_sala, v_fraco, 'Fraco') returning id into v_jr;
  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_sala, v_novo,  'Novo')  returning id into v_jn;
  perform private.garantir_ordem_perguntas(v_jf, 1);
  perform private.garantir_ordem_perguntas(v_jr, 1);
  perform private.garantir_ordem_perguntas(v_jn, 1);

  perform set_config('teste.sala', v_sala::text, true);
  perform set_config('teste.p1',   v_p1::text,   true);
  perform set_config('teste.jf',   v_jf::text,   true);
  perform set_config('teste.jr',   v_jr::text,   true);
  perform set_config('teste.jn',   v_jn::text,   true);
  perform set_config('teste.dono', v_dono::text, true);
end;
$$;

create function pg_temp.como(p_quem text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', current_setting('teste.' || p_quem), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', current_setting('teste.' || p_quem), true);
  execute 'set local role authenticated';
end;
$$;

do $$
declare
  v_sala uuid := current_setting('teste.sala')::uuid;
  v_p1   uuid := current_setting('teste.p1')::uuid;
  v_jf   uuid := current_setting('teste.jf')::uuid;
  v_jr   uuid := current_setting('teste.jr')::uuid;
  v_jn   uuid := current_setting('teste.jn')::uuid;
  v_forte numeric; v_fraco numeric; v_novo numeric; v_medio numeric;
begin
  -- Caso 1: conta neutra: aluno de 50% fica com a chance da pergunta
  if abs(private.chance_nivel(0.2, 0.5) - 0.8) > 1e-9 or abs(private.chance_nivel(0.8, 0.5) - 0.2) > 1e-9 then
    raise exception 'caso 1: taxa 50%% deveria manter 1 - d_pergunta';
  end if;
  if private.chance_nivel(0.5, 0.9) <= 0.5 or private.chance_nivel(0.5, 0.1) >= 0.5
     or private.chance_nivel(0, 1) >= 1 or private.chance_nivel(1, 0) <= 0 then
    raise exception 'caso 1: nivel deveria subir/descer a chance, sempre dentro de (0,1)';
  end if;
  raise notice 'ok caso 1: chance_nivel neutra em 50%%, monotona e limitada';

  -- Caso 2: a foto ganha p_nivel em todas as perguntas
  if exists (select 1 from public.sala_ordem_sombra
              where jogador_id in (v_jf, v_jr, v_jn) and (p_nivel is null or p_nivel <= 0 or p_nivel >= 1))
     or (select count(*) from public.sala_ordem_sombra where jogador_id in (v_jf, v_jr, v_jn)) <> 9 then
    raise exception 'caso 2: p_nivel deveria estar preenchido nas 9 linhas da foto';
  end if;
  raise notice 'ok caso 2: p_nivel gravado na foto';

  -- Caso 3: mesma pergunta, nivel diferente => chance diferente
  select p_nivel into v_forte from public.sala_ordem_sombra where jogador_id = v_jf and pergunta_id = v_p1;
  select p_nivel into v_fraco from public.sala_ordem_sombra where jogador_id = v_jr and pergunta_id = v_p1;
  select p_nivel into v_novo  from public.sala_ordem_sombra where jogador_id = v_jn and pergunta_id = v_p1;
  if not (v_forte > v_novo and v_novo > v_fraco and v_forte - v_fraco > 0.15) then
    raise exception 'caso 3: esperado forte > novo > fraco com folga (%, %, %)', v_forte, v_novo, v_fraco;
  end if;
  raise notice 'ok caso 3: mesma pergunta: forte %, novo %, fraco %', v_forte, v_novo, v_fraco;

  -- Caso 4: a ordem nao mudou: p_stat continua 1 - d_efetiva de candidatos_ordem
  if exists (select 1 from public.sala_ordem_sombra s
               join private.candidatos_ordem(v_jf) k on k.pergunta_id = s.pergunta_id
              where s.jogador_id = v_jf and abs(s.p_stat - (1 - k.d_efetiva)) > 1e-4) then
    raise exception 'caso 4: p_stat (ordem/validacao) nao pode mudar';
  end if;
  raise notice 'ok caso 4: p_stat e a ordem intactos';

  -- Caso 5: padrao da sala = v2 (modelo ativo, 20261211140000); com a
  -- fonte em v1 (nivel do aluno) as RPCs mostram p_nivel; previa = foto
  if (select chance_acerto_fonte from public.salas where id = v_sala) <> 'v2' then
    raise exception 'caso 5: padrao da fonte deveria ser v2 (modelo ativo)';
  end if;
  update public.salas set chance_acerto_fonte = 'v1' where id = v_sala;
  perform pg_temp.como('dono');
  if exists (select 1 from public.probabilidade_acerto_sala(v_sala) where origem <> 'v1') then
    raise exception 'caso 5: origem deveria ser v1';
  end if;
  if exists (
    select 1 from public.probabilidade_acerto_previa(v_sala) pv
      join public.probabilidade_acerto_sala(v_sala) ft
        on ft.aluno_id = pv.aluno_id and ft.pergunta_id = pv.pergunta_id
     where abs(pv.p_acerto - ft.p_acerto) > 1e-4) then
    raise exception 'caso 5: previa e foto deveriam bater quando nada mudou';
  end if;
  reset role;
  if exists (
    select 1 from public.sala_ordem_sombra s
      join public.sala_jogadores sj on sj.id = s.jogador_id
     where sj.sala_id = v_sala and s.jogador_id = v_jf
       and abs(s.p_nivel - (select p_acerto from public.probabilidade_acerto_sala(v_sala) x
                             where x.pergunta_id = s.pergunta_id and x.nome = 'Forte')) > 1e-4) then
    raise exception 'caso 5: RPC deveria exibir p_nivel';
  end if;
  raise notice 'ok caso 5: padrao v1 pelo nivel; RPC exibe p_nivel; previa = foto';

  -- Caso 6: definer + search_path fixo e sem execute para os clientes
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private' and p.proname in ('chance_nivel', 'preencher_p_nivel', 'acerto_rotulo', 'chance_exibida')
       and (p.proconfig is null or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')
            or has_function_privilege('authenticated', p.oid, 'execute')
            or has_function_privilege('anon', p.oid, 'execute'))) then
    raise exception 'caso 6: funcoes privadas devem ter search_path fixo e nenhum execute para clientes';
  end if;
  raise notice 'ok caso 6: search_path fixo; sem execute para anon/authenticated';

  -- Caso 7 (20261208130000): rotulo calibrado pelos dados reais. Caso REDES:
  -- perguntas "Dificil" que a turma acerta muito. Antes, pergunta nova
  -- Dificil = 20% fixo; agora parte do acerto real do rotulo.
  declare
    v_antes numeric := private.chance_nivel(private.prior_erro('Dificil'), 0.5);
    v_cal   numeric;
  begin
    insert into public.perguntas (professor_id, enunciado, dificuldade, obs_n, obs_acertos)
    select (select professor_id from public.perguntas where id = v_p1), 'Calib ' || i, 'Dificil', 50, 40
      from generate_series(1, 4) i;   -- 200 respostas, 80% de acerto

    v_cal := private.chance_exibida(private.prior_erro('Dificil'), 'Dificil', 0, 0.5);
    if not (private.acerto_rotulo('Dificil') between 0.6 and 0.8) or v_cal < 0.5 or v_cal <= v_antes then
      raise exception 'caso 7: Dificil com 80%% de acerto real deveria subir (rotulo %, antes %, depois %)',
        private.acerto_rotulo('Dificil'), v_antes, v_cal;
    end if;
    -- pergunta com muitas respostas proprias quase nao muda
    if abs(private.chance_exibida(0.3, 'Dificil', 200, 0.5) - private.chance_nivel(0.3, 0.5)) > 0.02 then
      raise exception 'caso 7: pergunta com historico proprio nao deveria depender do rotulo';
    end if;
    -- a ordem continua com o prior fixo
    if private.prior_erro('Dificil') <> 0.8 then
      raise exception 'caso 7: prior_erro (ordem) nao pode mudar';
    end if;
    raise notice 'ok caso 7: Dificil calibrado % -> chance nova % (antes %); ordem intacta',
      round(private.acerto_rotulo('Dificil'), 3), round(v_cal, 3), round(v_antes, 3);
  end;
end;
$$;

rollback;
