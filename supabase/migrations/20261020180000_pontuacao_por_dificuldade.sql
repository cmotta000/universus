-- =====================================================================
-- Pontuacao por dificuldade - Universus
--
-- Regra nova: a velocidade nao vale mais ponto (fim do bonus de tempo
-- estilo Kahoot) e o combo de acertos seguidos deixa de multiplicar.
-- O acerto vale so pela dificuldade da pergunta:
--
--   Facil = 100   Medio = 200   Dificil = 300
--
-- O pulo continua dando a pontuacao cheia da pergunta pulada (o valor
-- da dificuldade). O streak segue sendo contado (melhor_streak aparece
-- nos resultados), so nao entra mais na conta.
--
-- O tempo continua existindo como limite: resposta depois do prazo
-- (+1,5s de tolerancia) segue contando como erro.
--
-- Retorno de responder_aberta / pular_questao_aberta: saem bonus_tempo e
-- multiplicador, entra dificuldade.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Quanto vale um acerto em cada dificuldade.
-- ---------------------------------------------------------------------

create or replace function private.pontos_da_dificuldade(p_dificuldade text)
returns int
language sql
immutable
set search_path = pg_temp
as $$
  select case private.normalizar_dificuldade(p_dificuldade)
           when 'Dificil' then 300
           when 'Medio'   then 200
           else 100
         end
$$;

revoke all on function private.pontos_da_dificuldade(text) from public, anon, authenticated;



-- ---------------------------------------------------------------------
-- 2. responder_aberta: pontos so pela dificuldade.
-- ---------------------------------------------------------------------

create or replace function public.responder_aberta(
  p_sala_id        uuid,
  p_alternativa_id uuid,
  p_pergunta_index int default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala           public.salas;
  v_jog            public.sala_jogadores;
  v_qp             record;
  v_index          int;
  v_alternativa_id uuid := null;
  v_tempo          int;
  v_limite_ms      int;
  v_ms             int;
  v_correta        boolean := false;
  v_correta_id     uuid;
  v_dificuldade    text;
  v_pontos         int := 0;
  v_streak         int;
  v_proximo        int;
  v_acerto         int;
  v_finalizado     boolean := false;
  v_fim            jsonb := null;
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

  -- So DETECTA a janela vencida (contrato 6.1).
  if v_sala.estado <> 'aberta'
     or (v_sala.fecha_em is not null and v_sala.fecha_em <= now()) then
    raise exception 'Esse quiz ja foi encerrado.';
  end if;

  if v_sala.abre_em is not null and now() < v_sala.abre_em then
    raise exception 'Esse quiz ainda nao abriu.';
  end if;

  select * into v_jog
    from public.sala_jogadores
   where sala_id = p_sala_id and player_id = auth.uid()
     for update;

  if v_jog.id is null then
    raise exception 'Voce nao esta neste quiz.';
  end if;

  if v_jog.finalizado_em is not null then
    raise exception 'Voce ja terminou esse quiz.';
  end if;

  v_index := v_jog.pergunta_index;

  if p_pergunta_index is not null and p_pergunta_index <> v_index then
    raise exception
      'Essa nao e a sua pergunta atual. Recarregue a tela.';
  end if;

  if v_jog.pergunta_iniciada_em is null then
    raise exception 'Abra a pergunta antes de responder.';
  end if;

  if private.resposta_existe(v_jog.id, v_jog.tentativa, v_index) then
    raise exception 'Voce ja respondeu esta pergunta.';
  end if;

  select * into v_qp from private.pergunta_do_indice(v_sala.quiz_id, v_index);

  if v_qp.pergunta_id is null then
    v_fim := private.finalizar_jogador(v_jog.id);

    return jsonb_build_object(
      'status',          'finalizado',
      'correta',         false,
      'pontos',          0,
      'streak',          v_jog.streak,
      'correta_id',      null,
      'explicacao',      null,
      'tempo_ms',        0,
      'total_pontos',    v_jog.tentativa_pontos,
      'acertos',         v_jog.tentativa_acertos,
      'proximo_index',   v_index,
      'total_perguntas', v_sala.total_perguntas,
      'finalizado',      true,
      'tentativa',       v_jog.tentativa,
      'xp_ganho',        v_fim -> 'xp_ganho',
      'xp_total',        v_fim -> 'xp_total',
      'nivel',           v_fim -> 'nivel'
    );
  end if;

  select a.id into v_correta_id
    from public.alternativas a
   where a.pergunta_id = v_qp.pergunta_id and a.correta
   limit 1;

  select pg.dificuldade into v_dificuldade
    from public.perguntas pg
   where pg.id = v_qp.pergunta_id;

  v_tempo     := coalesce(v_qp.tempo_limite, v_sala.tempo_por_pergunta);
  v_limite_ms := greatest(1, v_tempo) * 1000;
  v_ms := greatest(
    0,
    (extract(epoch from (now() - v_jog.pergunta_iniciada_em)) * 1000)::int
  );

  if p_alternativa_id is not null then
    select a.id, a.correta
      into v_alternativa_id, v_correta
      from public.alternativas a
     where a.id = p_alternativa_id and a.pergunta_id = v_qp.pergunta_id;

    v_correta := coalesce(v_correta, false);
  end if;

  if v_ms > v_limite_ms + 1500 then
    v_correta := false;
  end if;

  -- Tempo so serve de limite; o acerto vale pela dificuldade e mais nada.
  if v_correta then
    v_pontos := private.pontos_da_dificuldade(v_dificuldade);
    v_streak := v_jog.streak + 1;
  else
    v_streak := 0;
  end if;

  v_acerto := case when v_correta then 1 else 0 end;

  perform private.gravar_resposta(
    v_jog, v_qp.pergunta_id, v_index, v_alternativa_id,
    v_correta, v_ms, v_pontos, false
  );

  v_proximo := v_index + 1;

  -- Na 1a tentativa a nota oficial acompanha o placar ao vivo (como
  -- sempre foi). Da 2a em diante ela so muda quando a tentativa termina.
  update public.sala_jogadores
     set tentativa_pontos        = tentativa_pontos + v_pontos,
         tentativa_acertos       = tentativa_acertos + v_acerto,
         tentativa_melhor_streak = greatest(tentativa_melhor_streak, v_streak),
         pontos        = case when tentativa = 1 then pontos + v_pontos else pontos end,
         acertos       = case when tentativa = 1 then acertos + v_acerto else acertos end,
         melhor_streak = case when tentativa = 1 then greatest(melhor_streak, v_streak)
                              else melhor_streak end,
         streak               = v_streak,
         pergunta_index       = v_proximo,
         pergunta_iniciada_em = null
   where id = v_jog.id;

  if v_proximo >= v_sala.total_perguntas then
    v_fim := private.finalizar_jogador(v_jog.id);
    v_finalizado := true;
  end if;

  return jsonb_build_object(
    'status',          case when v_finalizado then 'finalizado' else 'respondida' end,
    'correta',         v_correta,
    'pontos',          v_pontos,
    'dificuldade',     private.normalizar_dificuldade(v_dificuldade),
    'streak',          v_streak,
    'correta_id',      v_correta_id,
    'explicacao',      v_qp.explicacao,
    'tempo_ms',        v_ms,
    'total_pontos',    v_jog.tentativa_pontos + v_pontos,
    'acertos',         v_jog.tentativa_acertos + v_acerto,
    'proximo_index',   v_proximo,
    'total_perguntas', v_sala.total_perguntas,
    'finalizado',      v_finalizado,
    'tentativa',       v_jog.tentativa,
    'xp_ganho',        v_fim -> 'xp_ganho',
    'xp_total',        v_fim -> 'xp_total',
    'nivel',           v_fim -> 'nivel'
  );
end;
$$;

revoke all on function public.responder_aberta(uuid, uuid, int) from public, anon;
grant execute on function public.responder_aberta(uuid, uuid, int) to authenticated;


-- ---------------------------------------------------------------------
-- 3. pular_questao_aberta: o pulo vale o valor cheio da dificuldade.
-- ---------------------------------------------------------------------

create or replace function public.pular_questao_aberta(
  p_sala_id        uuid,
  p_pergunta_index int default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala       public.salas;
  v_jog        public.sala_jogadores;
  v_qp         record;
  v_index      int;
  v_pontos      int := 0;
  v_dificuldade text;
  v_proximo     int;
  v_finalizado boolean := false;
  v_fim        jsonb := null;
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

  if v_sala.estado <> 'aberta'
     or (v_sala.fecha_em is not null and v_sala.fecha_em <= now()) then
    raise exception 'Esse quiz ja foi encerrado.';
  end if;

  if v_sala.abre_em is not null and now() < v_sala.abre_em then
    raise exception 'Esse quiz ainda nao abriu.';
  end if;

  -- FOR UPDATE: dois cliques seguidos serializam e o segundo enxerga
  -- pulo_usado = true.
  select * into v_jog
    from public.sala_jogadores
   where sala_id = p_sala_id and player_id = auth.uid()
     for update;

  if v_jog.id is null then
    raise exception 'Voce nao esta neste quiz.';
  end if;

  if v_jog.finalizado_em is not null then
    raise exception 'Voce ja terminou esse quiz.';
  end if;

  if v_jog.pulo_usado then
    raise exception 'Voce ja usou o pulo neste quiz.';
  end if;

  v_index := v_jog.pergunta_index;

  if p_pergunta_index is not null and p_pergunta_index <> v_index then
    raise exception
      'Essa nao e a sua pergunta atual. Recarregue a tela.';
  end if;

  if v_jog.pergunta_iniciada_em is null then
    raise exception 'Abra a pergunta antes de pular.';
  end if;

  if private.resposta_existe(v_jog.id, v_jog.tentativa, v_index) then
    raise exception 'Voce ja respondeu esta pergunta.';
  end if;

  select * into v_qp from private.pergunta_do_indice(v_sala.quiz_id, v_index);

  if v_qp.pergunta_id is null then
    v_fim := private.finalizar_jogador(v_jog.id);

    return jsonb_build_object(
      'status',          'finalizado',
      'pulou',           true,
      'pontos',          0,
      'streak',          v_jog.streak,
      'total_pontos',    v_jog.tentativa_pontos,
      'acertos',         v_jog.tentativa_acertos,
      'proximo_index',   v_index,
      'total_perguntas', v_sala.total_perguntas,
      'finalizado',      true,
      'pulo_usado',      true,
      'tentativa',       v_jog.tentativa,
      'xp_ganho',        v_fim -> 'xp_ganho',
      'xp_total',        v_fim -> 'xp_total',
      'nivel',           v_fim -> 'nivel'
    );
  end if;

  -- Pontuacao cheia: o valor da dificuldade da pergunta pulada.
  select pg.dificuldade into v_dificuldade
    from public.perguntas pg
   where pg.id = v_qp.pergunta_id;

  v_pontos := private.pontos_da_dificuldade(v_dificuldade);

  perform private.gravar_resposta(
    v_jog, v_qp.pergunta_id, v_index, null, false, 0, v_pontos, true
  );

  v_proximo := v_index + 1;

  update public.sala_jogadores
     set tentativa_pontos     = tentativa_pontos + v_pontos,
         pontos               = case when tentativa = 1 then pontos + v_pontos else pontos end,
         streak               = 0,
         pergunta_index       = v_proximo,
         pergunta_iniciada_em = null,
         pulo_usado           = true
   where id = v_jog.id;

  if v_proximo >= v_sala.total_perguntas then
    v_fim := private.finalizar_jogador(v_jog.id);
    v_finalizado := true;
  end if;

  return jsonb_build_object(
    'status',          case when v_finalizado then 'finalizado' else 'pulada' end,
    'pulou',           true,
    'correta',         false,
    'pontos',          v_pontos,
    'dificuldade',     private.normalizar_dificuldade(v_dificuldade),
    'streak',          0,
    'correta_id',      null,
    'explicacao',      v_qp.explicacao,
    'tempo_ms',        0,
    'total_pontos',    v_jog.tentativa_pontos + v_pontos,
    'acertos',         v_jog.tentativa_acertos,
    'proximo_index',   v_proximo,
    'total_perguntas', v_sala.total_perguntas,
    'finalizado',      v_finalizado,
    'pulo_usado',      true,
    'tentativa',       v_jog.tentativa,
    'xp_ganho',        v_fim -> 'xp_ganho',
    'xp_total',        v_fim -> 'xp_total',
    'nivel',           v_fim -> 'nivel'
  );
end;
$$;

revoke all on function public.pular_questao_aberta(uuid, int) from public, anon;
grant execute on function public.pular_questao_aberta(uuid, int) to authenticated;
