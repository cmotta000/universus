create or replace function public.criar_sala(p_quiz_id uuid)
returns public.salas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_quiz   public.quizzes;
  v_sala   public.salas;
  v_codigo text;
  v_total  int;
  v_tentativas int := 0;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para abrir uma sala.';
  end if;

  select * into v_quiz from public.quizzes where id = p_quiz_id;

  if v_quiz.id is null then
    raise exception 'Quiz nao encontrado.';
  end if;

  if v_quiz.creator_id <> auth.uid() and v_quiz.visibilidade <> 'publico' then
    raise exception 'Esse quiz e privado. Peca ao criador para abrir a sala.';
  end if;

  select count(*) into v_total
    from public.quiz_perguntas
   where quiz_id = p_quiz_id;

  if v_total = 0 then
    raise exception 'Esse quiz ainda nao tem perguntas.';
  end if;

  loop
    v_tentativas := v_tentativas + 1;

    select string_agg(
             substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
                    floor(random() * 32 + 1)::int, 1), '')
      into v_codigo
      from generate_series(1, 6);

    exit when not exists (select 1 from public.salas where codigo = v_codigo);

    if v_tentativas > 50 then
      raise exception 'Nao foi possivel gerar um codigo de sala. Tente de novo.';
    end if;
  end loop;

  insert into public.salas (
    quiz_id, host_id, codigo, total_perguntas, tempo_por_pergunta
  )
  values (
    p_quiz_id, auth.uid(), v_codigo, v_total, coalesce(v_quiz.time_per_question, 30)
  )
  returning * into v_sala;

  return v_sala;
end;
$$;

create or replace function public.entrar_sala(p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala    public.salas;
  v_jogador public.sala_jogadores;
  v_nome    text;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para entrar em uma sala.';
  end if;

  select * into v_sala
    from public.salas
   where codigo = upper(trim(p_codigo));

  if v_sala.id is null then
    raise exception 'Sala nao encontrada. Confira o codigo.';
  end if;

  if v_sala.estado = 'encerrada' then
    raise exception 'Essa partida ja foi encerrada.';
  end if;

  if v_sala.host_id = auth.uid() then
    raise exception 'Voce e o anfitriao dessa sala. Use a tela de controle.';
  end if;

  select * into v_jogador
    from public.sala_jogadores
   where sala_id = v_sala.id and player_id = auth.uid();

  if v_jogador.id is null then
    if v_sala.estado <> 'lobby' then
      raise exception 'A partida ja comecou. Peca uma nova sala ao professor.';
    end if;

    select name into v_nome from public.profiles where id = auth.uid();

    insert into public.sala_jogadores (sala_id, player_id, nome)
    values (v_sala.id, auth.uid(), coalesce(nullif(trim(v_nome), ''), 'Explorador'))
    returning * into v_jogador;
  end if;

  return jsonb_build_object(
    'sala_id',    v_sala.id,
    'jogador_id', v_jogador.id,
    'codigo',     v_sala.codigo
  );
end;
$$;

create or replace function public.pergunta_da_sala(p_sala_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala    public.salas;
  v_qp      record;
  v_revelar boolean;
begin
  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  select qp.pergunta_id,
         p.enunciado,
         p.explicacao,
         p.imagem_url,
         coalesce(qp.tempo_limite, v_sala.tempo_por_pergunta) as tempo
    into v_qp
    from public.quiz_perguntas qp
    join public.perguntas p on p.id = qp.pergunta_id
   where qp.quiz_id = v_sala.quiz_id
   order by qp.ordem, p.created_at
  offset v_sala.pergunta_index
   limit 1;

  if v_qp.pergunta_id is null then
    return null;
  end if;

  v_revelar := v_sala.estado = 'revelacao' or v_sala.host_id = auth.uid();

  return jsonb_build_object(
    'pergunta_id',  v_qp.pergunta_id,
    'index',        v_sala.pergunta_index,
    'total',        v_sala.total_perguntas,
    'enunciado',    v_qp.enunciado,
    'imagem_url',   v_qp.imagem_url,
    'explicacao',   case when v_sala.estado = 'revelacao' then v_qp.explicacao end,
    'tempo',        v_qp.tempo,
    'iniciada_em',  v_sala.pergunta_iniciada_em,
    'estado',       v_sala.estado,
    'alternativas', coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'id',      a.id,
                 'texto',   a.texto,
                 'ordem',   a.ordem,
                 'correta', case when v_revelar then a.correta end
               )
               order by a.ordem
             )
        from public.alternativas a
       where a.pergunta_id = v_qp.pergunta_id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.iniciar_partida(p_sala_id uuid)
returns public.salas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala public.salas;
begin
  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  if v_sala.host_id <> auth.uid() then
    raise exception 'So quem abriu a sala pode iniciar a partida.';
  end if;

  if not exists (select 1 from public.sala_jogadores where sala_id = p_sala_id) then
    raise exception 'Espere pelo menos um jogador entrar.';
  end if;

  update public.salas
     set estado               = 'pergunta',
         pergunta_index       = 0,
         pergunta_iniciada_em = now()
   where id = p_sala_id
  returning * into v_sala;

  return v_sala;
end;
$$;

create or replace function public.revelar_resposta(p_sala_id uuid)
returns public.salas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala public.salas;
begin
  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  if v_sala.host_id <> auth.uid() then
    raise exception 'So quem abriu a sala pode revelar a resposta.';
  end if;

  if v_sala.estado <> 'pergunta' then
    return v_sala;
  end if;

  update public.salas
     set estado = 'revelacao'
   where id = p_sala_id
  returning * into v_sala;

  return v_sala;
end;
$$;

create or replace function public.encerrar_partida(p_sala_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala public.salas;
  v_jog  record;
  v_xp   int;
begin
  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  if v_sala.host_id <> auth.uid() then
    raise exception 'So quem abriu a sala pode encerrar a partida.';
  end if;

  if v_sala.estado = 'encerrada' then
    return jsonb_build_object('ok', true, 'ja_encerrada', true);
  end if;

  for v_jog in
    select * from public.sala_jogadores where sala_id = p_sala_id
  loop
    v_xp := greatest(0, round(v_jog.pontos / 10.0)::int);

    insert into public.quiz_attempts (
      quiz_id, student_id, score, total_questions, correct_answers,
      status, pergunta_atual_index, completed_at
    )
    values (
      v_sala.quiz_id, v_jog.player_id, v_jog.pontos, v_sala.total_perguntas, v_jog.acertos,
      'concluido', v_sala.total_perguntas, now()
    );

    update public.profiles
       set xp    = xp + v_xp,
           nivel = greatest(1, floor((xp + v_xp) / 500.0)::int + 1)
     where id = v_jog.player_id;
  end loop;

  update public.salas
     set estado = 'encerrada'
   where id = p_sala_id;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.proxima_pergunta(p_sala_id uuid)
returns public.salas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala public.salas;
begin
  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  if v_sala.host_id <> auth.uid() then
    raise exception 'So quem abriu a sala pode avancar.';
  end if;

  if v_sala.pergunta_index + 1 >= v_sala.total_perguntas then
    perform public.encerrar_partida(p_sala_id);

    select * into v_sala from public.salas where id = p_sala_id;
    return v_sala;
  end if;

  update public.salas
     set estado               = 'pergunta',
         pergunta_index       = pergunta_index + 1,
         pergunta_iniciada_em = now()
   where id = p_sala_id
  returning * into v_sala;

  return v_sala;
end;
$$;

create or replace function public.responder_pergunta(
  p_sala_id        uuid,
  p_alternativa_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala        public.salas;
  v_jog         public.sala_jogadores;
  v_pergunta_id uuid;
  v_tempo       int;
  v_limite_ms   int;
  v_ms          int;
  v_correta     boolean := false;
  v_correta_id  uuid;
  v_bonus       int := 0;
  v_mult        numeric := 1;
  v_pontos      int := 0;
  v_streak      int;
begin
  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  if v_sala.estado <> 'pergunta' then
    raise exception 'A pergunta nao esta aberta para respostas.';
  end if;

  select * into v_jog
    from public.sala_jogadores
   where sala_id = p_sala_id and player_id = auth.uid();

  if v_jog.id is null then
    raise exception 'Voce nao esta nesta sala.';
  end if;

  if exists (
    select 1 from public.sala_respostas
     where jogador_id = v_jog.id and pergunta_index = v_sala.pergunta_index
  ) then
    raise exception 'Voce ja respondeu esta pergunta.';
  end if;

  select qp.pergunta_id, coalesce(qp.tempo_limite, v_sala.tempo_por_pergunta)
    into v_pergunta_id, v_tempo
    from public.quiz_perguntas qp
   where qp.quiz_id = v_sala.quiz_id
   order by qp.ordem
  offset v_sala.pergunta_index
   limit 1;

  if v_pergunta_id is null then
    raise exception 'Pergunta nao encontrada.';
  end if;

  select a.id into v_correta_id
    from public.alternativas a
   where a.pergunta_id = v_pergunta_id and a.correta
   limit 1;

  v_limite_ms := greatest(1, v_tempo) * 1000;
  v_ms := greatest(
    0,
    (extract(epoch from (now() - coalesce(v_sala.pergunta_iniciada_em, now()))) * 1000)::int
  );

  if p_alternativa_id is not null then
    select a.correta into v_correta
      from public.alternativas a
     where a.id = p_alternativa_id and a.pergunta_id = v_pergunta_id;

    v_correta := coalesce(v_correta, false);
  end if;

  if v_ms > v_limite_ms + 1500 then
    v_correta := false;
  end if;

  if v_correta then
    v_bonus  := round(100.0 * (v_limite_ms - least(v_ms, v_limite_ms)) / v_limite_ms)::int;
    v_mult   := least(2.0, 1.0 + 0.2 * v_jog.streak);
    v_pontos := round((100 + v_bonus) * v_mult)::int;
    v_streak := v_jog.streak + 1;
  else
    v_streak := 0;
  end if;

  insert into public.sala_respostas (
    sala_id, jogador_id, pergunta_id, pergunta_index,
    alternativa_id, correta, tempo_ms, pontos
  )
  values (
    p_sala_id, v_jog.id, v_pergunta_id, v_sala.pergunta_index,
    p_alternativa_id, v_correta, v_ms, v_pontos
  );

  update public.sala_jogadores
     set pontos        = pontos + v_pontos,
         acertos       = acertos + case when v_correta then 1 else 0 end,
         streak        = v_streak,
         melhor_streak = greatest(melhor_streak, v_streak)
   where id = v_jog.id;

  return jsonb_build_object(
    'correta',       v_correta,
    'pontos',        v_pontos,
    'bonus_tempo',   v_bonus,
    'multiplicador', v_mult,
    'streak',        v_streak,
    'correta_id',    v_correta_id,
    'tempo_ms',      v_ms,
    'total_pontos',  v_jog.pontos + v_pontos
  );
end;
$$;
