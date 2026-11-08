-- =====================================================================
-- ADR 005 v1.1 - Reforco do topico dentro do quiz e sugestao de estudo
--
-- O que esta migration faz
--   1. REFORCO NA TENTATIVA. Com a ordem adaptativa ligada, quando o aluno
--      ERRA (ou estoura o tempo) uma pergunta do subtopico T, a proxima
--      pergunta ainda nao respondida de T sobe para a posicao seguinte.
--      Como as restantes ja estao do mais facil ao mais dificil, sobe a
--      mais facil de T que sobrou: a dificuldade continua sendo construida
--      degrau a degrau, e quem erra recebe mais T em seguida.
--      * O conjunto de perguntas NAO muda (todos respondem as mesmas; a
--        nota continua comparavel). Muda so a ordem do que falta.
--      * Pulo nao e erro: nao dispara reforco.
--      * So mexe em posicoes ainda nao respondidas (> indice atual) e
--        reaproveita os MESMOS numeros de posicao: um buraco de pergunta
--        apagada continua onde estava (ADR 005, caso E3).
--      * sala_ordem_perguntas.posicao_inicial guarda a posicao planejada
--        pela v1 antes do primeiro reforco (metricas e auditoria);
--        .reforco marca a pergunta que foi puxada por um erro.
--   2. pergunta_aberta devolve tambem o topico da pergunta e se ela veio
--      de reforco (nada sobre a alternativa correta).
--   3. meus_temas_estudo(): acerto do proprio aluno por TEMA (categoria) e
--      SUBTEMA (subcategoria), suavizado, com a marca `recomendado` para o
--      perfil sugerir o que estudar.
--
-- Funcoes recriadas (CREATE OR REPLACE, mesma assinatura): pergunta_aberta
-- e private.gravar_resposta, a partir da definicao vigente
-- (20261027190000).
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Colunas
-- ---------------------------------------------------------------------

alter table public.sala_ordem_perguntas
  add column if not exists posicao_inicial int check (posicao_inicial >= 0),
  add column if not exists reforco boolean not null default false;

comment on column public.sala_ordem_perguntas.posicao_inicial is
  'ADR 005 v1.1. Posicao planejada pela v1 antes do primeiro reforco da tentativa. Null = a ordem nunca foi mexida (posicao e a planejada).';
comment on column public.sala_ordem_perguntas.reforco is
  'ADR 005 v1.1. A pergunta foi puxada para frente porque o aluno errou outra do mesmo topico.';


-- ---------------------------------------------------------------------
-- 2. Reforco do topico
-- ---------------------------------------------------------------------

-- Chamado por gravar_resposta depois de um erro na posicao p_index.
-- Sem ordem propria na tentativa (chave desligada), nao faz nada.
create or replace function private.reforcar_topico(
  p_jogador     public.sala_jogadores,
  p_pergunta_id uuid,
  p_index       int
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_topico text;
  v_alvo   int;
  v_alvo_q uuid;
  v_ids    uuid[];
  v_pos    int[];
begin
  -- A pergunta errada tem que ser a desta posicao na ordem do aluno.
  if not exists (
       select 1 from public.sala_ordem_perguntas o
        where o.jogador_id = p_jogador.id
          and o.tentativa  = p_jogador.tentativa
          and o.posicao    = p_index
          and o.pergunta_id = p_pergunta_id
     ) then
    return;
  end if;

  select private.chave_topico(coalesce(nullif(btrim(pg.subcategoria), ''), q.subcategoria))
    into v_topico
    from public.perguntas pg
    join public.salas s   on s.id = p_jogador.sala_id
    join public.quizzes q on q.id = s.quiz_id
   where pg.id = p_pergunta_id;

  if v_topico is null then
    return;
  end if;

  -- A proxima do mesmo topico ainda nao respondida (a de menor posicao =
  -- a mais facil das que sobraram).
  select o.posicao, o.pergunta_id
    into v_alvo, v_alvo_q
    from public.sala_ordem_perguntas o
    join public.perguntas pg on pg.id = o.pergunta_id
    join public.salas s      on s.id  = p_jogador.sala_id
    join public.quizzes q    on q.id  = s.quiz_id
   where o.jogador_id = p_jogador.id
     and o.tentativa  = p_jogador.tentativa
     and o.posicao    > p_index
     and private.chave_topico(coalesce(nullif(btrim(pg.subcategoria), ''), q.subcategoria)) = v_topico
   order by o.posicao
   limit 1;

  if v_alvo is null then
    return;
  end if;

  -- Guarda a ordem planejada antes de mexer (so na primeira vez).
  update public.sala_ordem_perguntas
     set posicao_inicial = posicao
   where jogador_id = p_jogador.id
     and tentativa  = p_jogador.tentativa
     and posicao_inicial is null;

  -- Reatribui as posicoes ocupadas no trecho (p_index, v_alvo]: o alvo
  -- fica com a primeira, as outras andam uma casa, na mesma ordem. Os
  -- numeros de posicao usados sao os mesmos, entao buracos ficam onde
  -- estao. Dois passos porque a PK (jogador, tentativa, posicao) nao e
  -- adiavel: primeiro tudo vai para uma faixa livre, depois volta.
  -- v_ids: as perguntas do trecho na ordem nova (alvo primeiro);
  -- v_pos: os numeros de posicao do trecho, em ordem. O k-esimo id fica
  -- com a k-esima posicao.
  select array_agg(o.pergunta_id order by case when o.pergunta_id = v_alvo_q then 0 else 1 end, o.posicao),
         array_agg(o.posicao order by o.posicao)
    into v_ids, v_pos
    from public.sala_ordem_perguntas o
   where o.jogador_id = p_jogador.id
     and o.tentativa  = p_jogador.tentativa
     and o.posicao    > p_index
     and o.posicao   <= v_alvo;

  update public.sala_ordem_perguntas o
     set posicao = o.posicao + 1000000
   where o.jogador_id = p_jogador.id
     and o.tentativa  = p_jogador.tentativa
     and o.pergunta_id = any (v_ids);

  update public.sala_ordem_perguntas o
     set posicao = m.nova,
         reforco = o.reforco or o.pergunta_id = v_alvo_q
    from unnest(v_ids, v_pos) as m(pergunta_id, nova)
   where o.jogador_id = p_jogador.id
     and o.tentativa  = p_jogador.tentativa
     and o.pergunta_id = m.pergunta_id;
end;
$$;

revoke all on function private.reforcar_topico(public.sala_jogadores, uuid, int)
  from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 3. gravar_resposta: igual a 20261027190000 + reforco depois de um erro
-- ---------------------------------------------------------------------

create or replace function private.gravar_resposta(
  p_jogador        public.sala_jogadores,
  p_pergunta_id    uuid,
  p_index          int,
  p_alternativa_id uuid,
  p_correta        boolean,
  p_tempo_ms       int,
  p_pontos         int,
  p_pulou          boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_topico text;
begin
  if p_jogador.tentativa = p_jogador.tentativa_oficial then
    insert into public.sala_respostas (
      sala_id, jogador_id, pergunta_id, pergunta_index,
      alternativa_id, correta, tempo_ms, pontos, pulou, tentativa
    )
    values (
      p_jogador.sala_id, p_jogador.id, p_pergunta_id, p_index,
      p_alternativa_id, p_correta, p_tempo_ms, p_pontos, p_pulou, p_jogador.tentativa
    );
  else
    insert into public.sala_respostas_tentativas (
      id, sala_id, jogador_id, pergunta_id, pergunta_index,
      alternativa_id, correta, tempo_ms, pontos, pulou, tentativa
    )
    values (
      gen_random_uuid(), p_jogador.sala_id, p_jogador.id, p_pergunta_id, p_index,
      p_alternativa_id, p_correta, p_tempo_ms, p_pontos, p_pulou, p_jogador.tentativa
    );
  end if;

  -- ADR 005: pulo nao e erro, nao entra na estatistica. Tempo esgotado
  -- (sem alternativa, sem pulo) entra como erro.
  if not coalesce(p_pulou, false) then
    update public.perguntas
       set obs_n       = obs_n * private.ordem_k('lambda') + 1,
           obs_acertos = obs_acertos * private.ordem_k('lambda')
                         + case when p_correta then 1 else 0 end
     where id = p_pergunta_id;

    select private.chave_topico(coalesce(nullif(btrim(pg.subcategoria), ''), q.subcategoria))
      into v_topico
      from public.perguntas pg
      join public.salas s   on s.id = p_jogador.sala_id
      join public.quizzes q on q.id = s.quiz_id
     where pg.id = p_pergunta_id;

    if v_topico is not null then
      insert into public.aluno_proficiencia as ap (player_id, subcategoria, acertos, tentativas)
      values (p_jogador.player_id, v_topico, case when p_correta then 1 else 0 end, 1)
      on conflict (player_id, subcategoria) do update
         set acertos       = ap.acertos + excluded.acertos,
             tentativas    = ap.tentativas + 1,
             atualizado_em = now();
    end if;

    -- ADR 005 v1.1: errou (ou estourou o tempo) -> a proxima do mesmo
    -- topico sobe para a posicao seguinte. Sem ordem propria, nao faz nada.
    if not coalesce(p_correta, false) and v_topico is not null then
      perform private.reforcar_topico(p_jogador, p_pergunta_id, p_index);
    end if;
  end if;
end;
$$;

revoke all on function private.gravar_resposta(
  public.sala_jogadores, uuid, int, uuid, boolean, int, int, boolean
) from public, anon, authenticated;



-- ---------------------------------------------------------------------
-- 4. pergunta_aberta: igual a 20261027190000 + topico e reforco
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
  v_pode     boolean;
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

  select * into v_jog
    from public.sala_jogadores
   where sala_id = p_sala_id and player_id = auth.uid();

  if v_jog.id is null then
    raise exception 'Voce nao esta neste quiz.';
  end if;

  -- Fechamento preguicoso so depois dos raises (contrato 6.1).
  if v_sala.fecha_em is not null and v_sala.fecha_em <= now() then
    perform private.fechar_sala_vencida(p_sala_id);

    select * into v_sala from public.salas where id = p_sala_id;
    select * into v_jog  from public.sala_jogadores where id = v_jog.id;
  end if;

  -- Rede de seguranca: ponteiro passou do fim sem ninguem finalizar.
  if v_jog.finalizado_em is null
     and v_jog.pergunta_index >= v_sala.total_perguntas then
    perform private.finalizar_jogador(v_jog.id);

    select * into v_jog from public.sala_jogadores where id = v_jog.id;
  end if;

  if v_jog.finalizado_em is not null then
    v_status := 'finalizado';
  elsif v_sala.estado <> 'aberta' then
    v_status := 'fechada';
  elsif v_sala.abre_em is not null and now() < v_sala.abre_em then
    v_status := 'agendada';
  else
    v_status := 'em_andamento';
  end if;

  select q.title, q.category, q.subcategoria, q.difficulty
    into v_quiz
    from public.quizzes q
   where q.id = v_sala.quiz_id;

  if v_status = 'em_andamento' then
    -- ADR 005: gera a ordem do aluno no inicio da tentativa (no-op se desligado).
    perform private.garantir_ordem_perguntas(v_jog.id, v_jog.tentativa);

    select * into v_qp
      from private.pergunta_do_indice(
        v_sala.quiz_id, v_jog.pergunta_index, v_jog.id, v_jog.tentativa
      );

    if v_qp.pergunta_id is null then
      -- Acabaram as perguntas (o professor apagou perguntas com a sala
      -- aberta): acabou a tentativa.
      perform private.finalizar_jogador(v_jog.id);

      select * into v_jog from public.sala_jogadores where id = v_jog.id;

      v_status := 'finalizado';
    else
      v_tempo := coalesce(v_qp.tempo_limite, v_sala.tempo_por_pergunta);

      if v_jog.pergunta_iniciada_em is null then
        update public.sala_jogadores
           set pergunta_iniciada_em = now()
         where id = v_jog.id
        returning pergunta_iniciada_em into v_iniciada;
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
        -- ADR 005 v1.1: topico da pergunta e se ela veio de reforco.
        'topico', (
          select nullif(btrim(coalesce(nullif(btrim(pg.subcategoria), ''), v_quiz.subcategoria, '')), '')
            from public.perguntas pg
           where pg.id = v_qp.pergunta_id
        ),
        'reforco', coalesce((
          select o.reforco
            from public.sala_ordem_perguntas o
           where o.jogador_id  = v_jog.id
             and o.tentativa   = v_jog.tentativa
             and o.pergunta_id = v_qp.pergunta_id
        ), false),
        'alternativas', coalesce((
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
        ), '[]'::jsonb)
      );
    end if;
  end if;

  v_pode := v_status = 'finalizado'
            and v_sala.estado = 'aberta'
            and (v_sala.fecha_em is null or v_sala.fecha_em > now())
            and (v_sala.abre_em is null or v_sala.abre_em <= now())
            and v_jog.tentativa < v_sala.max_tentativas;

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
      'subcategoria',       nullif(btrim(coalesce(v_quiz.subcategoria, '')), ''),
      'dificuldade',        v_quiz.difficulty,
      'max_tentativas',     v_sala.max_tentativas,
      'criterio_nota',      v_sala.criterio_nota
    ),
    'jogador', jsonb_build_object(
      'id',                 v_jog.id,
      'pontos',             v_jog.tentativa_pontos,
      'acertos',            v_jog.tentativa_acertos,
      'streak',             v_jog.streak,
      'melhor_streak',      v_jog.tentativa_melhor_streak,
      'pergunta_index',     v_jog.pergunta_index,
      'pulo_usado',         v_jog.pulo_usado,
      'congelamento_usado', v_jog.congelamento_usado,
      'finalizado_em',      v_jog.finalizado_em,
      'tentativa',          v_jog.tentativa
    ),
    'tentativas', jsonb_build_object(
      'atual',                v_jog.tentativa,
      'maximo',               v_sala.max_tentativas,
      'restantes',            greatest(0, v_sala.max_tentativas - v_jog.tentativa),
      'criterio_nota',        v_sala.criterio_nota,
      'nota_pontos',          v_jog.pontos,
      'nota_acertos',         v_jog.acertos,
      'pode_jogar_novamente', v_pode,
      'historico', coalesce((
        select jsonb_agg(
                 jsonb_build_object(
                   'numero',        t.numero,
                   'pontos',        t.pontos,
                   'acertos',       t.acertos,
                   'respondidas',   t.respondidas,
                   'finalizada_em', t.finalizada_em
                 )
                 order by t.numero
               )
          from public.sala_tentativas t
         where t.jogador_id = v_jog.id
      ), '[]'::jsonb)
    ),
    'pergunta', v_pergunta
  );
end;
$$;



-- ---------------------------------------------------------------------
-- 5. meus_temas_estudo: o que o aluno mais erra, por tema e subtema
-- ---------------------------------------------------------------------

-- Todas as respostas do PROPRIO aluno (oficiais e de outras tentativas;
-- pulo nao conta, tempo esgotado conta como erro), agrupadas por
-- tema (categoria da pergunta, ou do quiz) e subtema (subcategoria da
-- pergunta, ou do quiz). Mesma suavizacao da ordem adaptativa: com poucas
-- respostas, o acerto do subtema fica perto do acerto geral do aluno.
--
-- recomendado = errou pelo menos 2 vezes e vai pior ali do que na propria
-- media (desvio <= -0,05) ou acerta menos da metade. A lista vem do mais
-- urgente para o menos urgente.
create or replace function public.meus_temas_estudo()
returns table (
  tema        text,
  subtema     text,
  acertos     int,
  erros       int,
  respostas   int,
  taxa        numeric,
  desvio      numeric,
  recomendado boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with r as (
    select sr.pergunta_id, sr.correta, sj.sala_id
      from public.sala_respostas sr
      join public.sala_jogadores sj on sj.id = sr.jogador_id
     where sj.player_id = auth.uid() and not sr.pulou
    union all
    select sr.pergunta_id, sr.correta, sj.sala_id
      from public.sala_respostas_tentativas sr
      join public.sala_jogadores sj on sj.id = sr.jogador_id
     where sj.player_id = auth.uid() and not sr.pulou
  ), t as (
    select coalesce(nullif(btrim(pg.categoria), ''), nullif(btrim(q.category), ''), 'Geral') as tema_txt,
           coalesce(nullif(btrim(pg.subcategoria), ''), nullif(btrim(q.subcategoria), '')) as sub_txt,
           coalesce(r.correta, false) as correta
      from r
      join public.salas s     on s.id  = r.sala_id
      join public.quizzes q   on q.id  = s.quiz_id
      join public.perguntas pg on pg.id = r.pergunta_id
  ), g as (
    select (count(*) filter (where t.correta) + private.ordem_k('k_aluno') * private.ordem_k('prior_geral'))
           / (count(*) + private.ordem_k('k_aluno')) as geral
      from t
  ), a as (
    select mode() within group (order by t.tema_txt) as tema,
           mode() within group (order by t.sub_txt)  as subtema,
           (count(*) filter (where t.correta))::int  as acertos,
           count(*)::int                             as respostas
      from t
     group by private.chave_topico(t.tema_txt), private.chave_topico(t.sub_txt)
  ), s as (
    select a.*,
           (a.acertos + private.ordem_k('k_aluno') * g.geral)
             / (a.respostas + private.ordem_k('k_aluno')) as taxa_s,
           g.geral
      from a cross join g
  )
  select s.tema,
         s.subtema,
         s.acertos,
         s.respostas - s.acertos,
         s.respostas,
         round(s.taxa_s, 3),
         round(s.taxa_s - s.geral, 3),
         (s.respostas - s.acertos) >= 2
           and (s.taxa_s - s.geral <= -0.05 or s.taxa_s < 0.5)
    from s
   order by 8 desc, 6 asc, 4 desc, s.tema, s.subtema
$$;

revoke all on function public.meus_temas_estudo() from public, anon;
grant execute on function public.meus_temas_estudo() to authenticated;
