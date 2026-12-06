-- =====================================================================
-- Teste da prévia da chance de acerto (20261206150000):
-- public.probabilidade_acerto_previa e private.candidatos_previa
--
-- Mesmo padrao de ml/tests/chance_acerto.sql (transacao + rollback).
-- Rodar: python docker/supabase/orquestrar.py testar  (checagem ml/previa)
-- =====================================================================

begin;

do $$
declare
  v_dono  uuid := gen_random_uuid();
  v_comp  uuid := gen_random_uuid();
  v_outro uuid := gen_random_uuid();
  v_a1    uuid := gen_random_uuid();   -- entrou, aluno novo
  v_a2    uuid := gen_random_uuid();   -- entrou, com historico no topico
  v_a3    uuid := gen_random_uuid();   -- so esta na turma: ainda nao entrou
  v_turma uuid; v_quiz uuid; v_sala uuid;
  v_p1 uuid; v_p2 uuid; v_p3 uuid;
  v_j1 uuid; v_j2 uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_dono,  'dono-pv-'  || v_dono  || '@teste.local', '{"nome":"Dono","tipo":"professor"}'),
    (v_comp,  'comp-pv-'  || v_comp  || '@teste.local', '{"nome":"Comp","tipo":"professor"}'),
    (v_outro, 'outro-pv-' || v_outro || '@teste.local', '{"nome":"Outro","tipo":"professor"}'),
    (v_a1,    'a1-pv-'    || v_a1    || '@teste.local', '{"nome":"Aluno 1","tipo":"aluno"}'),
    (v_a2,    'a2-pv-'    || v_a2    || '@teste.local', '{"nome":"Aluno 2","tipo":"aluno"}'),
    (v_a3,    'a3-pv-'    || v_a3    || '@teste.local', '{"nome":"Aluno 3","tipo":"aluno"}');

  insert into public.turmas (professor_id, nome, codigo)
  values (v_dono, 'Turma previa', upper(substr(md5(random()::text), 1, 8))) returning id into v_turma;
  insert into public.turma_alunos (turma_id, aluno_id) values (v_turma, v_a1), (v_turma, v_a2), (v_turma, v_a3);

  insert into public.quizzes (creator_id, title, category, difficulty)
  values (v_dono, 'Quiz previa', 'Teste', 'Medio') returning id into v_quiz;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_dono, 'P1', 'Facil', 'Topico PV') returning id into v_p1;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_dono, 'P2', 'Medio', 'Topico PV') returning id into v_p2;
  insert into public.perguntas (professor_id, enunciado, dificuldade, subcategoria)
  values (v_dono, 'P3', 'Dificil', 'Topico PV') returning id into v_p3;
  insert into public.quiz_perguntas (quiz_id, pergunta_id, ordem) values
    (v_quiz, v_p1, 0), (v_quiz, v_p2, 1), (v_quiz, v_p3, 2);
  insert into public.salas (quiz_id, host_id, codigo, turma_id, modo, ordem_adaptativa, total_perguntas, chance_acerto_fonte)
  values (v_quiz, v_dono, upper(substr(md5(random()::text), 1, 6)), v_turma, 'assincrono', false, 3, 'v1')
  returning id into v_sala;
  insert into public.sala_compartilhamentos (sala_id, professor_id, compartilhado_por)
  values (v_sala, v_comp, v_dono);

  update public.modelo_ordem set modo = 'desligado' where modo = 'sombra';
  insert into public.modelo_ordem (versao, modo, coeficientes)
  values ('teste-previa-' || gen_random_uuid(), 'sombra',
          '{"intercepto": 0.3, "w": {"facilidade_pergunta": 0.8, "habilidade_geral": 0.7, "desvio_topico": 0.3,
            "log_n_pergunta": -0.2, "log_n_topico": 0.05, "facilidade_rotulo": 0.1}}');

  -- Aluno 2 e Aluno 3 ja jogaram o topico antes (outro quiz); Aluno 1 e novo.
  insert into public.aluno_proficiencia (player_id, subcategoria, acertos, tentativas) values
    (v_a2, private.chave_topico('Topico PV'), 9, 10),
    (v_a3, private.chave_topico('Topico PV'), 1, 10);

  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_sala, v_a1, 'Aluno 1') returning id into v_j1;
  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_sala, v_a2, 'Aluno 2') returning id into v_j2;
  perform private.garantir_ordem_perguntas(v_j1, 1);
  perform private.garantir_ordem_perguntas(v_j2, 1);

  perform set_config('teste.sala',  v_sala::text,  true);
  perform set_config('teste.p1',    v_p1::text,    true);
  perform set_config('teste.j1',    v_j1::text,    true);
  perform set_config('teste.j2',    v_j2::text,    true);
  perform set_config('teste.dono',  v_dono::text,  true);
  perform set_config('teste.comp',  v_comp::text,  true);
  perform set_config('teste.outro', v_outro::text, true);
  perform set_config('teste.a1',    v_a1::text,    true);
  perform set_config('teste.a2',    v_a2::text,    true);
  perform set_config('teste.a3',    v_a3::text,    true);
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
  v_n    int;
  v_ok   boolean;
  v_quem text;
begin
  -- Caso 1: a mesma conta de candidatos_ordem (nao pode divergir)
  if exists (
    (select * from private.candidatos_previa(v_sala, current_setting('teste.a1')::uuid)
     except
     select * from private.candidatos_ordem(current_setting('teste.j1')::uuid))
    union all
    (select * from private.candidatos_ordem(current_setting('teste.j2')::uuid)
     except
     select * from private.candidatos_previa(v_sala, current_setting('teste.a2')::uuid))
  ) then
    raise exception 'caso 1: candidatos_previa diverge de candidatos_ordem';
  end if;
  raise notice 'ok caso 1: candidatos_previa = candidatos_ordem';

  -- Caso 2: o dono ve toda a turma, inclusive quem nao entrou
  perform pg_temp.como('dono');
  select count(*) into v_n from public.probabilidade_acerto_previa(v_sala);
  if v_n <> 9 then raise exception 'caso 2: deveria ver 9 linhas (3 alunos x 3 perguntas), viu %', v_n; end if;
  if (select string_agg(distinct nome || '=' || ja_iniciou, ',' order by nome || '=' || ja_iniciou)
        from public.probabilidade_acerto_previa(v_sala))
       <> 'Aluno 1=true,Aluno 2=true,Aluno 3=false' then
    raise exception 'caso 2: ja_iniciou errado';
  end if;
  if exists (select 1 from public.probabilidade_acerto_previa(v_sala)
              where origem <> 'v1' or p_acerto <= 0 or p_acerto >= 1 or faixa is null or exibir_percentual) then
    raise exception 'caso 2: padrao deveria ser v1, p em (0,1), faixa e sem percentual';
  end if;
  raise notice 'ok caso 2: turma inteira, ja_iniciou certo, v1 so com faixa';

  -- Caso 3: historico pesa: Aluno 2 (9/10) > Aluno 3 (1/10); cold start so no Aluno 1
  if (select avg(p_acerto) from public.probabilidade_acerto_previa(v_sala) where nome = 'Aluno 2')
     <= (select avg(p_acerto) from public.probabilidade_acerto_previa(v_sala) where nome = 'Aluno 3') then
    raise exception 'caso 3: quem acerta mais no topico deveria ter chance maior';
  end if;
  if (select string_agg(distinct nome, ',') from public.probabilidade_acerto_previa(v_sala) where cold_start)
       <> 'Aluno 1' then
    raise exception 'caso 3: cold_start deveria marcar so o Aluno 1';
  end if;
  raise notice 'ok caso 3: historico do topico pesa; cold start so no aluno novo';

  -- Caso 4: antes = depois no mesmo instante (previa v1 = foto p_stat)
  reset role;
  perform pg_temp.como('dono');
  if exists (
    select 1
      from public.probabilidade_acerto_previa(v_sala) pv
      join public.probabilidade_acerto_sala(v_sala) ft
        on ft.aluno_id = pv.aluno_id and ft.pergunta_id = pv.pergunta_id
     where abs(pv.p_acerto - ft.p_acerto) > 1e-4) then
    raise exception 'caso 4: previa e foto deveriam bater quando nada mudou';
  end if;
  raise notice 'ok caso 4: previa = foto oficial quando nada mudou';

  -- Caso 5: filtro por pergunta e fonte v2_experimental
  select count(*) into v_n from public.probabilidade_acerto_previa(v_sala, v_p1);
  if v_n <> 3 then raise exception 'caso 5: filtro por pergunta deveria dar 3 linhas, deu %', v_n; end if;
  perform public.definir_fonte_chance(v_sala, 'v2_experimental');
  if exists (select 1 from public.probabilidade_acerto_previa(v_sala)
              where origem <> 'v2-experimental' or p_acerto <= 0 or p_acerto >= 1) then
    raise exception 'caso 5: v2_experimental deveria usar o modelo em sombra';
  end if;
  perform public.definir_fonte_chance(v_sala, 'v1');
  reset role;
  raise notice 'ok caso 5: filtro por pergunta; fonte da sala respeitada';

  -- Caso 6: compartilhado ve; outro professor, alunos e anon nao
  perform pg_temp.como('comp');
  select count(*) into v_n from public.probabilidade_acerto_previa(v_sala);
  reset role;
  if v_n <> 9 then raise exception 'caso 6: compartilhado deveria ver 9 linhas, viu %', v_n; end if;
  foreach v_quem in array array['outro', 'a1', 'a2', 'a3'] loop
    perform pg_temp.como(v_quem);
    v_ok := false;
    begin
      perform 1 from public.probabilidade_acerto_previa(v_sala);
    exception when insufficient_privilege then v_ok := true;
    end;
    reset role;
    if not v_ok then raise exception 'caso 6: % conseguiu ler a previa', v_quem; end if;
  end loop;
  v_ok := false;
  begin
    execute 'set local role anon';
    perform 1 from public.probabilidade_acerto_previa(v_sala);
  exception when insufficient_privilege then v_ok := true;
  end;
  reset role;
  if not v_ok then raise exception 'caso 6: anon conseguiu executar'; end if;
  raise notice 'ok caso 6: compartilhado ve; outro professor, alunos e anon recebem erro';

  -- Caso 7: nao grava nada; definer, search_path fixo, sem gabarito
  if (select count(*) from public.sala_ordem_sombra so
        join public.sala_jogadores sj on sj.id = so.jogador_id where sj.sala_id = v_sala) <> 6 then
    raise exception 'caso 7: a previa nao pode gravar na sombra';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname, p.proname) in (('public','probabilidade_acerto_previa'), ('private','candidatos_previa'))
       and (not p.prosecdef or p.proconfig is null
            or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'))) then
    raise exception 'caso 7: funcoes devem ser security definer com search_path fixo';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'probabilidade_acerto_previa'
       and pg_get_function_result(p.oid) ilike '%correta%') then
    raise exception 'caso 7: a previa nao pode devolver gabarito';
  end if;
  raise notice 'ok caso 7: nao grava, definer + search_path, sem gabarito';

  -- Caso 8: sala nova ja nasce com o modelo v2 (em validacao) como fonte
  if (select column_default from information_schema.columns
       where table_schema = 'public' and table_name = 'salas' and column_name = 'chance_acerto_fonte')
     not like '%v2_experimental%' then
    raise exception 'caso 8: padrao da fonte deveria ser v2_experimental';
  end if;
  raise notice 'ok caso 8: padrao da fonte = modelo v2 em validacao';
end;
$$;

rollback;
