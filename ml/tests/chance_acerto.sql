-- =====================================================================
-- Teste da RPC do professor: probabilidade_acerto_sala e
-- definir_fonte_chance (ADR 0007, camada B)
--
-- Mesmo padrao de ml/tests/cold_start.sql (transacao + rollback).
-- Rodar: python docker/supabase/orquestrar.py testar  (checagem ml/chance)
-- =====================================================================

begin;

do $$
declare
  v_dono  uuid := gen_random_uuid();
  v_comp  uuid := gen_random_uuid();   -- recebeu a sala compartilhada
  v_outro uuid := gen_random_uuid();   -- professor sem relacao com a sala
  v_a1    uuid := gen_random_uuid();
  v_a2    uuid := gen_random_uuid();
  v_turma uuid; v_quiz uuid; v_sala uuid;
  v_p1 uuid; v_p2 uuid; v_p3 uuid;
  v_j1 uuid; v_j2 uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_dono,  'dono-ca-'  || v_dono  || '@teste.local', '{"nome":"Dono","tipo":"professor"}'),
    (v_comp,  'comp-ca-'  || v_comp  || '@teste.local', '{"nome":"Comp","tipo":"professor"}'),
    (v_outro, 'outro-ca-' || v_outro || '@teste.local', '{"nome":"Outro","tipo":"professor"}'),
    (v_a1,    'a1-ca-'    || v_a1    || '@teste.local', '{"nome":"Aluno 1","tipo":"aluno"}'),
    (v_a2,    'a2-ca-'    || v_a2    || '@teste.local', '{"nome":"Aluno 2","tipo":"aluno"}');

  insert into public.turmas (professor_id, nome, codigo)
  values (v_dono, 'Turma chance', upper(substr(md5(random()::text), 1, 8))) returning id into v_turma;
  insert into public.quizzes (creator_id, title, category, difficulty)
  values (v_dono, 'Quiz chance', 'Teste', 'Medio') returning id into v_quiz;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_dono, 'C1', 'Facil', 'Topico CA') returning id into v_p1;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_dono, 'C2', 'Medio', 'Topico CA') returning id into v_p2;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_dono, 'C3', 'Dificil', 'Topico CA') returning id into v_p3;
  insert into public.quiz_perguntas (quiz_id, pergunta_id, ordem) values
    (v_quiz, v_p1, 0), (v_quiz, v_p2, 1), (v_quiz, v_p3, 2);
  insert into public.salas (quiz_id, host_id, codigo, turma_id, modo, ordem_adaptativa, total_perguntas, chance_acerto_fonte)
  values (v_quiz, v_dono, upper(substr(md5(random()::text), 1, 6)), v_turma, 'assincrono', false, 3, 'v1')
  returning id into v_sala;
  insert into public.sala_compartilhamentos (sala_id, professor_id, compartilhado_por)
  values (v_sala, v_comp, v_dono);

  update public.modelo_ordem set modo = 'desligado' where modo in ('sombra', 'ativo');
  insert into public.modelo_ordem (versao, modo, coeficientes)
  values ('teste-chance-' || gen_random_uuid(), 'sombra',
          '{"intercepto": 0.3, "w": {"facilidade_pergunta": 0.8, "habilidade_geral": 0.7, "desvio_topico": 0.3,
            "log_n_pergunta": -0.2, "log_n_topico": 0.05, "facilidade_rotulo": 0.1}}');

  insert into public.aluno_proficiencia (player_id, subcategoria, acertos, tentativas)
  values (v_a2, private.chave_topico('Topico CA'), 9, 10);

  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_sala, v_a1, 'Aluno 1') returning id into v_j1;
  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_sala, v_a2, 'Aluno 2') returning id into v_j2;
  perform private.garantir_ordem_perguntas(v_j1, 1);
  perform private.garantir_ordem_perguntas(v_j2, 1);

  -- Aluno 1 acerta C1 e estoura o tempo em C2; Aluno 2 pula C1.
  insert into public.sala_respostas (sala_id, jogador_id, pergunta_id, pergunta_index, correta, pulou, tentativa) values
    (v_sala, v_j1, v_p1, 0, true,  false, 1),
    (v_sala, v_j1, v_p2, 1, false, false, 1),
    (v_sala, v_j2, v_p1, 0, false, true,  1);

  perform set_config('teste.sala',  v_sala::text,  true);
  perform set_config('teste.p1',    v_p1::text,    true);
  perform set_config('teste.p2',    v_p2::text,    true);
  perform set_config('teste.dono',  v_dono::text,  true);
  perform set_config('teste.comp',  v_comp::text,  true);
  perform set_config('teste.outro', v_outro::text, true);
  perform set_config('teste.a1',    v_a1::text,    true);
  perform set_config('teste.a2',    v_a2::text,    true);
end;
$$;

-- Como um usuario logado (auth.uid() le request.jwt.claims).
create function pg_temp.como(p_quem text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', current_setting('teste.' || p_quem), 'role', 'authenticated')::text, true);
  -- auth.uid() antigo (imagem do Postgres antes do GoTrue) le esta:
  perform set_config('request.jwt.claim.sub', current_setting('teste.' || p_quem), true);
  execute 'set local role authenticated';
end;
$$;

do $$
declare
  v_sala uuid := current_setting('teste.sala')::uuid;
  v_p1   uuid := current_setting('teste.p1')::uuid;
  v_n    int;
  v_ok   boolean;
  v_quem text;
  r      record;
  v_prev numeric;
begin
  -- Caso 1: dono ve todos os alunos x perguntas, fonte padrao v1
  perform pg_temp.como('dono');
  select count(*) into v_n from public.probabilidade_acerto_sala(v_sala);
  if v_n <> 6 then raise exception 'caso 1: dono deveria ver 6 linhas (2 alunos x 3 perguntas), viu %', v_n; end if;
  if exists (select 1 from public.probabilidade_acerto_sala(v_sala)
              where origem <> 'v1' or p_acerto is null or p_acerto <= 0 or p_acerto >= 1 or faixa is null) then
    raise exception 'caso 1: padrao deveria ser v1 com p em (0,1) e faixa';
  end if;
  -- p exibido = p_stat do snapshot (nao recalcula)
  reset role;
  if exists (
    select 1 from public.probabilidade_acerto_sala(v_sala) x  -- como postgres: auth.uid() ainda e o dono
      join public.sala_jogadores sj on sj.player_id = x.aluno_id and sj.sala_id = v_sala
      join public.sala_ordem_sombra s on s.jogador_id = sj.id and s.tentativa = x.tentativa and s.pergunta_id = x.pergunta_id
     where abs(x.p_acerto - coalesce(s.p_nivel, s.p_stat)) > 1e-4) then
    raise exception 'caso 1: p exibido difere da foto (p_nivel) do snapshot';
  end if;
  raise notice 'ok caso 1: dono ve 6 linhas, origem v1, p = snapshot';

  -- Caso 2: filtro por pergunta, ordem crescente, media e resultado
  perform pg_temp.como('dono');
  select count(*) into v_n from public.probabilidade_acerto_sala(v_sala, v_p1);
  if v_n <> 2 then raise exception 'caso 2: filtro por pergunta deveria dar 2 linhas, deu %', v_n; end if;
  v_prev := -1;
  for r in select * from public.probabilidade_acerto_sala(v_sala, v_p1) loop
    if r.p_acerto < v_prev then raise exception 'caso 2: nao esta em ordem crescente de chance'; end if;
    v_prev := r.p_acerto;
  end loop;
  if (select string_agg(resultado, ',' order by nome) from public.probabilidade_acerto_sala(v_sala, v_p1))
       <> 'acertou,pulou' then
    raise exception 'caso 2: resultados da C1 deveriam ser acertou,pulou';
  end if;
  if (select resultado from public.probabilidade_acerto_sala(v_sala, current_setting('teste.p2')::uuid)
       where nome = 'Aluno 1') <> 'errou' then
    raise exception 'caso 2: tempo esgotado deveria aparecer como errou';
  end if;
  if exists (select 1 from public.probabilidade_acerto_sala(v_sala, v_p1)
              where abs(media_esperada - (select avg(p_acerto) from public.probabilidade_acerto_sala(v_sala, v_p1))) > 1e-3) then
    raise exception 'caso 2: media esperada da turma errada';
  end if;
  if (select bool_or(cold_start) from public.probabilidade_acerto_sala(v_sala) where nome = 'Aluno 1') is not true
     or (select bool_or(cold_start) from public.probabilidade_acerto_sala(v_sala) where nome = 'Aluno 2') then
    raise exception 'caso 2: cold_start deveria marcar so o Aluno 1';
  end if;
  if (select bool_or(exibir_percentual) from public.probabilidade_acerto_sala(v_sala)) then
    raise exception 'caso 2: sem 500 respostas reais nao pode exibir percentual';
  end if;
  raise notice 'ok caso 2: filtro, ordem crescente, resultado, media, cold start, so faixa sem calibracao';

  -- Caso 3: flag por sala: v2_experimental troca a fonte; v2 recusada
  perform public.definir_fonte_chance(v_sala, 'v2_experimental');
  if exists (select 1 from public.probabilidade_acerto_sala(v_sala) where origem <> 'v2-experimental') then
    raise exception 'caso 3: flag v2_experimental nao respeitado';
  end if;
  v_ok := false;
  begin
    perform public.definir_fonte_chance(v_sala, 'v2');
  exception when invalid_parameter_value then v_ok := true;
  end;
  if not v_ok then raise exception 'caso 3: v2 nao promovida deveria ser recusada'; end if;
  perform public.definir_fonte_chance(v_sala, 'v1');
  raise notice 'ok caso 3: flag por sala respeitado; v2 recusada antes da promocao';

  -- Caso 4: compartilhado ve, mas nao troca a fonte
  reset role;
  perform pg_temp.como('comp');
  select count(*) into v_n from public.probabilidade_acerto_sala(v_sala);
  if v_n <> 6 then raise exception 'caso 4: professor compartilhado deveria ver 6 linhas, viu %', v_n; end if;
  v_ok := false;
  begin
    perform public.definir_fonte_chance(v_sala, 'v2_experimental');
  exception when insufficient_privilege then v_ok := true;
  end;
  if not v_ok then raise exception 'caso 4: compartilhado nao pode trocar a fonte'; end if;
  reset role;
  raise notice 'ok caso 4: compartilhado ve e nao troca a fonte';

  -- Caso 5: outro professor e alunos recebem erro
  foreach v_quem in array array['outro', 'a1', 'a2'] loop
    perform pg_temp.como(v_quem);
    v_ok := false;
    begin
      perform 1 from public.probabilidade_acerto_sala(v_sala);
    exception when insufficient_privilege then v_ok := true;
    end;
    reset role;
    if not v_ok then raise exception 'caso 5: % conseguiu ler a chance de acerto', v_quem; end if;
  end loop;
  raise notice 'ok caso 5: outro professor e alunos recebem erro';

  -- Caso 6: anon nao executa
  v_ok := false;
  begin
    execute 'set local role anon';
    perform 1 from public.probabilidade_acerto_sala(v_sala);
  exception when insufficient_privilege then v_ok := true;
  end;
  reset role;
  if not v_ok then raise exception 'caso 6: anon conseguiu executar'; end if;
  raise notice 'ok caso 6: anon sem execute';

  -- Caso 7: nenhuma coluna de gabarito; definer e search_path fixo
  if pg_get_function_result('public.probabilidade_acerto_sala(uuid, uuid)'::regprocedure) ~* 'correta|alternativa' then
    raise exception 'caso 7: a RPC expoe coluna de gabarito';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname in ('probabilidade_acerto_sala', 'definir_fonte_chance')
                and (not p.prosecdef or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'))) then
    raise exception 'caso 7: RPC sem security definer ou sem search_path fixo';
  end if;
  raise notice 'ok caso 7: sem gabarito, security definer e search_path fixo';
end;
$$;

rollback;
