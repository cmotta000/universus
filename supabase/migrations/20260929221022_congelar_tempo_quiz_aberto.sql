-- Congelar o Tempo (quiz aberto) - Universus
--
-- Ajuda de uso unico por partida: pausa o cronometro da pergunta atual
-- por 5 segundos. A funcao e o estado ja existiam no banco (aplicados
-- pelo SQL Editor); esta migration os registra no historico. Tudo aqui e
-- idempotente.

alter table public.sala_jogadores
  add column if not exists congelamento_usado       boolean not null default false,
  add column if not exists congelamento_iniciado_em timestamptz,
  add column if not exists congelamento_ate         timestamptz;

create or replace function public.congelar_tempo_aberta(p_sala_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'private'
as $function$DECLARE
  v_jog sala_jogadores%ROWTYPE;
  v_sala salas%ROWTYPE;
  v_q record;

  v_tempo numeric;
  v_decorrido numeric;

  -- Duração fixa da ajuda
  v_duracao_segundos constant integer := 5;
BEGIN

  -- =======================================================
  -- 1. VERIFICAÇÃO DE AUTENTICAÇÃO
  -- =======================================================

  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado';
  END IF;


  -- =======================================================
  -- 2. BUSCA A SALA
  -- =======================================================

  SELECT *
  INTO v_sala
  FROM public.salas
 WHERE id = p_sala_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sala não encontrada';
  END IF;


  -- =======================================================
  -- 3. GARANTE QUE É UM QUIZ ABERTO
  -- =======================================================

  IF v_sala.modo <> 'assincrono' THEN
  RAISE EXCEPTION 'Esta sala não é um quiz aberto';
END IF;


  -- =======================================================
  -- 4. BUSCA O JOGADOR
  -- =======================================================

  SELECT *
  INTO v_jog
  FROM public.sala_jogadores
 WHERE sala_id = p_sala_id
   AND player_id = auth.uid()
 FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Jogador não encontrado na sala';
  END IF;


  -- =======================================================
  -- 5. VERIFICA SE A PARTIDA JÁ FOI FINALIZADA
  -- =======================================================

  IF v_jog.finalizado_em IS NOT NULL THEN
    RAISE EXCEPTION 'A partida já foi finalizada';
  END IF;


  -- =======================================================
  -- 6. VERIFICA SE A AJUDA JÁ FOI UTILIZADA
  -- =======================================================

  IF v_jog.congelamento_usado THEN
    RAISE EXCEPTION 'Congelar o Tempo já foi utilizado nesta partida';
  END IF;


  -- =======================================================
  -- 7. VERIFICA SE EXISTE UMA PERGUNTA ATIVA
  -- =======================================================

  IF v_jog.pergunta_iniciada_em IS NULL THEN
    RAISE EXCEPTION 'Não existe uma pergunta ativa';
  END IF;


  -- =======================================================
  -- 8. BUSCA A PERGUNTA ATUAL
  -- =======================================================

  SELECT *
    INTO v_q
    FROM private.pergunta_do_indice(
      v_sala.quiz_id,
      v_jog.pergunta_index
    );

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pergunta atual não encontrada';
  END IF;


  -- =======================================================
  -- 9. DESCOBRE O TEMPO DA PERGUNTA
  -- =======================================================

  v_tempo := COALESCE(
    v_q.tempo_limite,
    v_sala.tempo_por_pergunta
  );


  -- =======================================================
  -- 10. VERIFICA QUANTO TEMPO JÁ PASSOU
  -- =======================================================

  v_decorrido := EXTRACT(
    EPOCH FROM (
      now() - v_jog.pergunta_iniciada_em
    )
  );


  -- Evita congelar uma pergunta que já expirou.
  IF v_decorrido > v_tempo + 1.5 THEN
    RAISE EXCEPTION 'O tempo da pergunta já expirou';
  END IF;


  -- =======================================================
  -- 11. REGISTRA O CONGELAMENTO
  -- =======================================================

  UPDATE public.sala_jogadores
   SET congelamento_usado = true,
       congelamento_iniciado_em = now(),
       congelamento_ate = now() + make_interval(
         secs => v_duracao_segundos
       )
 WHERE id = v_jog.id;


  -- =======================================================
  -- 12. RETORNO
  -- =======================================================

  RETURN jsonb_build_object(
    'ok', true,
    'duracao', v_duracao_segundos,
    'congelamento_iniciado_em', now(),
    'congelamento_ate',
      now() + make_interval(secs => v_duracao_segundos)
  );

END;$function$;

-- Mesmo padrao das outras RPCs: so usuario logado executa.
revoke all on function public.congelar_tempo_aberta(uuid) from public, anon;
grant execute on function public.congelar_tempo_aberta(uuid) to authenticated;

notify pgrst, 'reload schema';
