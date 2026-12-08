-- =====================================================================
-- Teste do relatorio de promocao (AUC, Brier, log loss, criterios)
-- Transacao + rollback, como ml/tests/cold_start.sql.
-- Rodar: python docker/supabase/orquestrar.py testar  (checagem ml/relatorio)
-- =====================================================================

begin;

do $$
declare
  v_prof uuid := gen_random_uuid();
  v_al   uuid := gen_random_uuid();
  v_quiz uuid; v_sala uuid; v_jog uuid; v_mod uuid;
  v_p    uuid[] := array[]::uuid[];
  v_id   uuid;
  r      record;
  i      int;
  -- p_v1, p_v2, acertou
  v_dados numeric[][] := array[[0.6, 0.9, 1], [0.6, 0.8, 1], [0.5, 0.2, 0], [0.4, 0.1, 0]];
  v_eps numeric := 1e-4;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_prof, 'prof-rp-' || v_prof || '@teste.local', '{"nome":"Prof RP","tipo":"professor"}'),
    (v_al,   'al-rp-'   || v_al   || '@teste.local', '{"nome":"Aluno RP","tipo":"aluno"}');
  insert into public.quizzes (creator_id, title, category, difficulty)
  values (v_prof, 'Quiz RP', 'Teste', 'Medio') returning id into v_quiz;
  insert into public.salas (quiz_id, host_id, codigo, modo, total_perguntas)
  values (v_quiz, v_prof, upper(substr(md5(random()::text), 1, 6)), 'assincrono', 4) returning id into v_sala;
  insert into public.sala_jogadores (sala_id, player_id, nome) values (v_sala, v_al, 'Aluno RP') returning id into v_jog;

  update public.modelo_ordem set modo = 'desligado' where modo in ('sombra', 'ativo');
  insert into public.modelo_ordem (versao, modo, coeficientes, metricas)
  values ('teste-rp-' || gen_random_uuid(), 'sombra',
          '{"intercepto": 0, "w": {"facilidade_pergunta": 1, "habilidade_geral": 1, "desvio_topico": 0,
            "log_n_pergunta": 0, "log_n_topico": 0, "facilidade_rotulo": 0}}',
          '{"conta_features": "20261121150000"}')
  returning id into v_mod;

  -- Snapshots com p conhecidos (direto na tabela) e as respostas.
  for i in 1..4 loop
    insert into public.perguntas (professor_id, enunciado, dificuldade)
    values (v_prof, 'RP' || i, 'Medio') returning id into v_id;
    v_p := v_p || v_id;
    insert into public.sala_ordem_sombra (jogador_id, tentativa, pergunta_id, modelo_id,
                                          posicao_ml, posicao_stat, p_ml, p_stat, criado_em)
    values (v_jog, 1, v_id, v_mod, i - 1, i - 1, v_dados[i][2], v_dados[i][1], now() - interval '1 hour');
    insert into public.sala_respostas (sala_id, jogador_id, pergunta_id, pergunta_index, correta, pulou, tentativa, respondida_em)
    values (v_sala, v_jog, v_id, i - 1, v_dados[i][3] = 1, false, 1, now() - interval '1 minute');
  end loop;

  select * into r from private.metricas_sombra(now() + interval '1 second') m where m.modelo_id = v_mod;
  if r.respostas <> 4 then raise exception 'caso 1: esperava 4 respostas, vieram %', r.respostas; end if;
  -- v2 separa perfeitamente; v1 tem empate (0,6 x 0,6 acertos; 0,5 e 0,4 erros) -> 1
  if abs(r.auc_v2 - 1) > v_eps or abs(r.auc_v1 - 1) > v_eps then
    raise exception 'caso 1: AUC errada (v1 %, v2 %)', r.auc_v1, r.auc_v2;
  end if;
  -- Brier v2 = (0,01 + 0,04 + 0,04 + 0,01)/4 = 0,025; v1 = (0,16+0,16+0,25+0,16)/4 = 0,1825
  if abs(r.brier_v2 - 0.025) > v_eps or abs(r.brier_v1 - 0.1825) > v_eps then
    raise exception 'caso 1: Brier errado (v1 %, v2 %)', r.brier_v1, r.brier_v2;
  end if;
  raise notice 'ok caso 1: AUC e Brier conferem com a conta manual';

  -- AUC com empate entre classes: v1 de um acerto igual a um erro (0,5)
  update public.sala_ordem_sombra set p_stat = 0.5 where jogador_id = v_jog and pergunta_id = v_p[1];
  select * into r from private.metricas_sombra(now() + interval '1 second') m where m.modelo_id = v_mod;
  -- pares (acerto, erro): (0,5;0,5)=0,5 (0,5;0,4)=1 (0,6;0,5)=1 (0,6;0,4)=1 -> 3,5/4
  if abs(r.auc_v1 - 0.875) > v_eps then
    raise exception 'caso 2: AUC com empate deveria ser 0,875, veio %', r.auc_v1;
  end if;
  raise notice 'ok caso 2: AUC com empate (posto medio)';

  -- Corte: resposta depois do corte nao entra
  select count(*) into i from private.metricas_sombra(now() - interval '1 hour') m where m.modelo_id = v_mod;
  if i <> 0 then raise exception 'caso 3: corte temporal ignorado'; end if;
  raise notice 'ok caso 3: corte temporal respeitado';

  -- Criterios: 4 respostas -> volume nao; paridade ok; veredito nao promover
  select * into r from private.relatorio_promocao() x where x.versao like 'teste-rp-%';
  if r.crit_volume or not r.crit_paridade or r.veredito <> 'ainda nao promover' or r.linha_md is null then
    raise exception 'caso 4: criterios errados (volume %, paridade %, veredito %)', r.crit_volume, r.crit_paridade, r.veredito;
  end if;
  if not r.crit_ganho_agora or r.dif_brier >= 0 then
    raise exception 'caso 4: v2 com Brier menor deveria marcar ganho agora';
  end if;
  raise notice 'ok caso 4: criterios e veredito (ainda nao promover com 4 respostas)';

  -- Modelo sem conta_features -> paridade nao
  update public.modelo_ordem set metricas = '{}' where id = v_mod;
  if (select crit_paridade from private.relatorio_promocao() x where x.versao like 'teste-rp-%') then
    raise exception 'caso 5: modelo sem conta_features nao pode ter paridade';
  end if;
  raise notice 'ok caso 5: paridade exige conta_features';
end;
$$;

rollback;
