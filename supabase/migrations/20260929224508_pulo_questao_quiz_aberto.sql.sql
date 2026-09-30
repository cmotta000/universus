-- =====================================================================
-- Pulo de questão - Quiz aberto / assíncrono
--
-- Regras:
--   * Cada jogador tem 1 pulo por sala/participação.
--   * O pulo é persistido no banco.
--   * O pulo concede a pontuação máxima que a questão poderia dar
--     naquele momento, considerando o combo atual.
--   * O pulo avança a pergunta normalmente.
--   * O pulo não aumenta os acertos.
--   * O pulo zera o streak, assim como uma resposta incorreta.
--   * Duas chamadas simultâneas não conseguem creditar dois pulos,
--     pois sala_jogadores é bloqueada com FOR UPDATE.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Controle de uso do pulo
-- ---------------------------------------------------------------------

alter table public.sala_jogadores
  add column if not exists pulo_usado boolean not null default false;


-- ---------------------------------------------------------------------
-- 2. Identificar respostas que foram puladas
--
-- Isso evita que um pulo apareça indistinguível de uma resposta errada
-- nos relatórios.
-- ---------------------------------------------------------------------

alter table public.sala_respostas
  add column if not exists pulou boolean not null default false;


-- ---------------------------------------------------------------------
-- 3. pergunta_aberta
--
-- A função já existente continua com o mesmo comportamento, mas passa
-- a devolver jogador.pulo_usado para o frontend saber se o botão de
-- pular ainda pode ser exibido.
-- ---------------------------------------------------------------------

create or replace function public.pergunta_aberta(p_sala_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala     public.salas;
  v_jog      public.sala_jogadores;
  v_quiz     record;
  v_qp       record;
  v_status   text;
  v_iniciada timestamptz;
  v_tempo    int;
  v_pergunta jsonb := null;
begin

  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para jogar.';
  end if;


  select *
    into v_sala
    from public.salas
   where id = p_sala_id;


  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;


  if v_sala.modo <> 'assincrono' then
    raise exception 'Essa sala nao e um quiz aberto.';
  end if;


  select *
    into v_jog
    from public.sala_jogadores
   where sala_id = p_sala_id
     and player_id = auth.uid();


  if v_jog.id is null then
    raise exception 'Voce nao esta neste quiz.';
  end if;


  -- Fechamento preguicoso da sala vencida.
  if v_sala.fecha_em is not null
     and v_sala.fecha_em <= now() then

    perform private.fechar_sala_vencida(p_sala_id);

    select *
      into v_sala
      from public.salas
     where id = p_sala_id;

    select *
      into v_jog
      from public.sala_jogadores
     where id = v_jog.id;
  end if;


  -- Rede de segurança para quando o índice já passou do fim.
  if v_jog.finalizado_em is null
     and v_jog.pergunta_index >= v_sala.total_perguntas then

    perform private.finalizar_jogador(v_jog.id);

    select *
      into v_jog
      from public.sala_jogadores
     where id = v_jog.id;
  end if;


  if v_jog.finalizado_em is not null then
    v_status := 'finalizado';

  elsif v_sala.estado <> 'aberta' then
    v_status := 'fechada';

  elsif v_sala.abre_em is not null
        and now() < v_sala.abre_em then
    v_status := 'agendada';

  else
    v_status := 'em_andamento';
  end if;


  select
    q.title,
    q.category,
    q.subcategoria,
    q.difficulty
    into v_quiz
    from public.quizzes q
   where q.id = v_sala.quiz_id;


  if v_status = 'em_andamento' then

    select *
      into v_qp
      from private.pergunta_do_indice(
        v_sala.quiz_id,
        v_jog.pergunta_index
      );


    if v_qp.pergunta_id is null then

      perform private.finalizar_jogador(v_jog.id);

      select *
        into v_jog
        from public.sala_jogadores
       where id = v_jog.id;

      v_status := 'finalizado';

    else

      v_tempo := coalesce(
        v_qp.tempo_limite,
        v_sala.tempo_por_pergunta
      );


      if v_jog.pergunta_iniciada_em is null then

        update public.sala_jogadores
           set pergunta_iniciada_em = now()
         where id = v_jog.id
        returning pergunta_iniciada_em
             into v_iniciada;

      else

        v_iniciada := v_jog.pergunta_iniciada_em;

      end if;


      v_pergunta := jsonb_build_object(
        'pergunta_id',  v_qp.pergunta_id,
        'index',        v_jog.pergunta_index,
        'total',        v_sala.total_perguntas,
        'enunciado',    v_qp.enunciado,
        'imagem_url',   v_qp.imagem_url,
        'tempo',        v_tempo,
        'iniciada_em',  v_iniciada,
        'alternativas', coalesce(
          (
            select jsonb_agg(
              jsonb_build_object(
                'id',    a.id,
                'texto', a.texto,
                'ordem', a.ordem
              )
              order by a.ordem
            )
            from public.alternativas a
            where a.pergunta_id = v_qp.pergunta_id
          ),
          '[]'::jsonb
        )
      );

    end if;

  end if;


  return jsonb_build_object(
    'status', v_status,

    'sala', jsonb_build_object(
      'id',                 v_sala.id,
      'codigo',             v_sala.codigo,
      'estado',             v_sala.estado,
      'modo',               v_sala.modo,
      'abre_em',            v_sala.abre_em,
      'fecha_em',           v_sala.fecha_em,
      'total_perguntas',    v_sala.total_perguntas,
      'tempo_por_pergunta', v_sala.tempo_por_pergunta,
      'quiz_titulo',        v_quiz.title,
      'categoria',          v_quiz.category,
      'subcategoria',       nullif(
                              btrim(coalesce(v_quiz.subcategoria, '')),
                              ''
                            ),
      'dificuldade',        v_quiz.difficulty
    ),

    'jogador', jsonb_build_object(
      'id',             v_jog.id,
      'pontos',         v_jog.pontos,
      'acertos',        v_jog.acertos,
      'streak',         v_jog.streak,
      'melhor_streak',  v_jog.melhor_streak,
      'pergunta_index', v_jog.pergunta_index,
      'pulo_usado',     v_jog.pulo_usado,
      'finalizado_em',  v_jog.finalizado_em
    ),

    'pergunta', v_pergunta
  );

end;
$$;


revoke all
  on function public.pergunta_aberta(uuid)
  from public, anon;

grant execute
  on function public.pergunta_aberta(uuid)
  to authenticated;



-- ---------------------------------------------------------------------
-- 4. pular_questao_aberta
--
-- Uma única chamada atômica para realizar o pulo.
-- ---------------------------------------------------------------------

create or replace function public.pular_questao_aberta(
  p_sala_id       uuid,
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

  v_pontos     int := 0;
  v_mult       numeric := 1;
  v_proximo    int;

  v_finalizado boolean := false;
  v_fim        jsonb := null;
begin

  -- ---------------------------------------------------------------
  -- Autenticação
  -- ---------------------------------------------------------------

  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para jogar.';
  end if;


  -- ---------------------------------------------------------------
  -- Sala
  -- ---------------------------------------------------------------

  select *
    into v_sala
    from public.salas
   where id = p_sala_id;


  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;


  if v_sala.modo <> 'assincrono' then
    raise exception 'Essa sala nao e um quiz aberto.';
  end if;


  -- Assim como responder_aberta, nao deixa usar a função depois que
  -- a sala acabou.
  if v_sala.estado <> 'aberta'
     or (
       v_sala.fecha_em is not null
       and v_sala.fecha_em <= now()
     ) then

    raise exception 'Esse quiz ja foi encerrado.';
  end if;


  -- O professor pode ter adiado a abertura.
  if v_sala.abre_em is not null
     and now() < v_sala.abre_em then

    raise exception 'Esse quiz ainda nao abriu.';
  end if;


  -- ---------------------------------------------------------------
  -- Jogador
  --
  -- FOR UPDATE é importante:
  --
  -- Se o aluno clicar duas vezes rapidamente, a segunda chamada
  -- espera a primeira terminar e depois enxerga pulo_usado = true.
  -- Assim o segundo clique não concede pontos novamente.
  -- ---------------------------------------------------------------

  select *
    into v_jog
    from public.sala_jogadores
   where sala_id = p_sala_id
     and player_id = auth.uid()
     for update;


  if v_jog.id is null then
    raise exception 'Voce nao esta neste quiz.';
  end if;


  if v_jog.finalizado_em is not null then
    raise exception 'Voce ja terminou esse quiz.';
  end if;


  -- ---------------------------------------------------------------
  -- Um único pulo
  -- ---------------------------------------------------------------

  if v_jog.pulo_usado then
    raise exception 'Voce ja usou o pulo neste quiz.';
  end if;


  -- ---------------------------------------------------------------
  -- Proteção contra tela desatualizada / duas abas
  -- ---------------------------------------------------------------

  v_index := v_jog.pergunta_index;


  if p_pergunta_index is not null
     and p_pergunta_index <> v_index then

    raise exception
      'Essa nao e a sua pergunta atual. Recarregue a tela.';
  end if;


  -- ---------------------------------------------------------------
  -- A pergunta precisa ter sido aberta.
  --
  -- Isso impede chamadas diretas à RPC sem passar por
  -- pergunta_aberta().
  -- ---------------------------------------------------------------

  if v_jog.pergunta_iniciada_em is null then
    raise exception 'Abra a pergunta antes de pular.';
  end if;


  -- ---------------------------------------------------------------
  -- Pergunta atual
  -- ---------------------------------------------------------------

  select *
    into v_qp
    from private.pergunta_do_indice(
      v_sala.quiz_id,
      v_index
    );


  if v_qp.pergunta_id is null then

    v_fim := private.finalizar_jogador(v_jog.id);

    return jsonb_build_object(
      'status',          'finalizado',
      'pulou',           true,
      'pontos',          0,
      'bonus_tempo',     0,
      'multiplicador',   1,
      'streak',          v_jog.streak,
      'total_pontos',    v_jog.pontos,
      'acertos',         v_jog.acertos,
      'proximo_index',   v_index,
      'total_perguntas', v_sala.total_perguntas,
      'finalizado',      true,
      'pulo_usado',      true,
      'xp_ganho',        v_fim -> 'xp_ganho',
      'xp_total',        v_fim -> 'xp_total',
      'nivel',           v_fim -> 'nivel'
    );

  end if;


  -- ---------------------------------------------------------------
  -- Pontuação do pulo
  --
  -- responder_aberta:
  --
  --   base       = 100
  --   bônus      = até +100
  --   multiplicador = 1.0x até 2.0x
  --
  -- Como o requisito do pulo é dar a pontuação cheia, usamos o
  -- bônus máximo (+100), sem depender de quanto tempo o aluno levou.
  --
  -- O multiplicador usa o streak ANTES do pulo.
  -- ---------------------------------------------------------------

  v_mult := least(
    2.0,
    1.0 + 0.2 * v_jog.streak
  );


  v_pontos := round(
    (100 + 100) * v_mult
  )::int;


  -- ---------------------------------------------------------------
  -- Registrar o pulo
  --
  -- alternativa_id fica NULL porque não houve alternativa escolhida.
  -- correta fica false porque pular não conta como acerto.
  -- ---------------------------------------------------------------

  insert into public.sala_respostas (
    sala_id,
    jogador_id,
    pergunta_id,
    pergunta_index,
    alternativa_id,
    correta,
    tempo_ms,
    pontos,
    pulou
  )
  values (
    p_sala_id,
    v_jog.id,
    v_qp.pergunta_id,
    v_index,
    null,
    false,
    0,
    v_pontos,
    true
  );


  -- ---------------------------------------------------------------
  -- Avançar para a próxima pergunta
  --
  -- O streak é zerado, como numa resposta incorreta.
  -- Acertos NÃO aumentam.
  -- ---------------------------------------------------------------

  v_proximo := v_index + 1;


  update public.sala_jogadores
     set pontos               = pontos + v_pontos,
         streak               = 0,
         melhor_streak        = melhor_streak,
         pergunta_index       = v_proximo,
         pergunta_iniciada_em = null,
         pulo_usado            = true
   where id = v_jog.id;


  -- ---------------------------------------------------------------
  -- Última pergunta?
  -- ---------------------------------------------------------------

  if v_proximo >= v_sala.total_perguntas then

    v_fim := private.finalizar_jogador(v_jog.id);

    v_finalizado := true;

  end if;


  -- ---------------------------------------------------------------
  -- Retorno para o frontend
  -- ---------------------------------------------------------------

  return jsonb_build_object(
    'status',
      case
        when v_finalizado then 'finalizado'
        else 'pulada'
      end,

    'pulou',           true,
    'correta',         false,
    'pontos',           v_pontos,
    'bonus_tempo',      100,
    'multiplicador',    v_mult,
    'streak',           0,
    'correta_id',       null,
    'explicacao',       v_qp.explicacao,
    'tempo_ms',         0,

    'total_pontos',
      v_jog.pontos + v_pontos,

    'acertos',
      v_jog.acertos,

    'proximo_index',
      v_proximo,

    'total_perguntas',
      v_sala.total_perguntas,

    'finalizado',
      v_finalizado,

    'pulo_usado',
      true,

    'xp_ganho',
      v_fim -> 'xp_ganho',

    'xp_total',
      v_fim -> 'xp_total',

    'nivel',
      v_fim -> 'nivel'
  );

end;
$$;


-- ---------------------------------------------------------------------
-- 5. Permissões da RPC
-- ---------------------------------------------------------------------

revoke all
  on function public.pular_questao_aberta(uuid, int)
  from public, anon;

grant execute
  on function public.pular_questao_aberta(uuid, int)
  to authenticated;