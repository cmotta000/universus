-- =====================================================================
-- Conteudo da pergunta no modelo de ordem (v4) + ordem mais fiel
--
-- Problema (quiz REDES, 2026-12-09): a ordem nao saiu do facil para o
-- dificil. O modelo ativo (v3) dava chances quase iguais as 10 perguntas
-- (0,649 a 0,727) e o sorteio de desempate (0,08) era maior que isso; os
-- pesos do rotulo e da facilidade da pergunta tinham saido NEGATIVOS
-- (com ~500 respostas as features se confundem e o sinal inverte).
--
--   1. perguntas.conceito (o assunto exato, mais fino que a subcategoria:
--      "mascara de sub-rede") e perguntas.dificuldade_ia (0 a 100), os
--      dois marcados pela IA ao gerar/importar (ou depois, pelas
--      pendentes). criar_quiz_completo grava os dois.
--   2. Estado do conceito: conceito_estatistica (todos) e aluno_conceito
--      (por aluno), mantidos em atualizar_estado_v3 e refeitos do historico
--      quando a IA marca o conceito de perguntas ja respondidas.
--   3. prever_acerto_v3 soma 3 features quando o modelo tem as chaves (v4):
--        facilidade_ia        logit(1 - dificuldade_ia/100); sem marca, a
--                             do rotulo
--        facilidade_conceito  acerto de todos no conceito, suavizado (k=5)
--        desvio_conceito      acerto do aluno no conceito (suavizado para
--                             a media geral dele, k_aluno) menos a geral
--      Modelo sem as chaves (v3 ativo) da o mesmo numero de antes.
--   4. Ordem pelo modelo: sorteio de desempate 4x menor (0,02).
--   5. Pendentes: perguntas sem conceito saem por perguntas_sem_conteudo e
--      voltam por gravar_conteudo_perguntas (so service_role: e a funcao
--      classificar-pendentes, chamada pelo retreino semanal).
--
-- Espelho de ml/treinar_modelo_ordem.py (FEATURES_V4). Corpos copiados de:
--   v3_k, atualizar_estado_v3, prever_acerto_v3   20261208120000
--   criar_quiz_completo                           20261211120000
--   garantir_ordem_perguntas                      20261211140000
-- =====================================================================

-- 1. Colunas --------------------------------------------------------------

alter table public.perguntas
  add column if not exists conceito text
    constraint perguntas_conceito_tamanho check (conceito is null or char_length(conceito) between 2 and 60),
  add column if not exists dificuldade_ia smallint
    constraint perguntas_dificuldade_ia_faixa check (dificuldade_ia is null or dificuldade_ia between 0 and 100);

create or replace function private.normalizar_conceito(p text)
returns text
language sql
immutable
set search_path = pg_temp
as $$
  select case when char_length(c) between 2 and 60 then c end
    from (select regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g') as c) x
$$;

create or replace function private.normalizar_dificuldade_ia(p text)
returns smallint
language sql
immutable
set search_path = pg_temp
as $$
  select case when p ~ '^\s*\d{1,3}(\.\d+)?\s*$' and p::numeric between 0 and 100
              then round(p::numeric)::smallint end
$$;

revoke all on function private.normalizar_conceito(text) from public, anon;
revoke all on function private.normalizar_dificuldade_ia(text) from public, anon;
grant execute on function private.normalizar_conceito(text) to authenticated;
grant execute on function private.normalizar_dificuldade_ia(text) to authenticated;


-- 2. Estado do conceito ---------------------------------------------------

create table if not exists public.conceito_estatistica (
  conceito  text primary key,
  acertos   int not null default 0 check (acertos >= 0),
  respostas int not null default 0 check (respostas >= acertos)
);

create table if not exists public.aluno_conceito (
  player_id uuid not null references public.profiles(id) on delete cascade,
  conceito  text not null,
  acertos   int not null default 0 check (acertos >= 0),
  respostas int not null default 0 check (respostas >= acertos),
  primary key (player_id, conceito)
);

alter table public.conceito_estatistica enable row level security;
alter table public.aluno_conceito enable row level security;
revoke all on table public.conceito_estatistica, public.aluno_conceito from anon, authenticated;

-- Refaz os dois a partir do historico (respostas validas, pulo fora): e o
-- estado final do replay do treino com o conceito que a pergunta tem hoje.
create or replace function private.recalcular_conceitos()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.conceito_estatistica;
  delete from public.aluno_conceito;

  with r as (
    select sj.player_id, private.chave_topico(pg.conceito) as conceito, x.correta
      from (select jogador_id, pergunta_id, correta, pulou from public.sala_respostas
            union all
            select jogador_id, pergunta_id, correta, pulou from public.sala_respostas_tentativas) x
      join public.sala_jogadores sj on sj.id = x.jogador_id
      join public.perguntas pg      on pg.id = x.pergunta_id
     where not coalesce(x.pulou, false) and pg.conceito is not null
  ), por_aluno as (
    insert into public.aluno_conceito (player_id, conceito, acertos, respostas)
    select player_id, conceito, count(*) filter (where correta), count(*)
      from r group by player_id, conceito
    returning 1
  )
  insert into public.conceito_estatistica (conceito, acertos, respostas)
  select conceito, count(*) filter (where correta), count(*)
    from r group by conceito;
end;
$$;

revoke all on function private.recalcular_conceitos() from public, anon, authenticated;

create or replace function private.v3_k(p_nome text)
returns double precision
language sql
immutable
set search_path = pg_temp
as $$
  select case p_nome
    when 'elo_a'    then 0.4  -- passo do Elo para quem tem 0 respostas
    when 'elo_b'    then 0.2  -- quanto o passo encolhe a cada resposta
    when 'alfa'     then 0.3  -- peso da resposta mais nova na recencia
    when 'k_topico' then 5    -- "respostas virtuais" de 0,5 no topico
    when 'k_conceito' then 5  -- "respostas virtuais" de 0,5 no conceito (v4)
  end
$$;

create or replace function private.atualizar_estado_v3(
  p_player_id   uuid,
  p_pergunta_id uuid,
  p_topico      text,
  p_acertou     boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_y     double precision := case when p_acertou then 1 else 0 end;
  v_theta double precision;
  v_na    int;
  v_rec   double precision;
  v_beta  double precision;
  v_nq    int;
  v_erro  double precision;
  v_con   text;
begin
  select am.elo_theta, am.elo_n, am.recencia
    into v_theta, v_na, v_rec
    from public.aluno_modelo am
   where am.player_id = p_player_id
     for update;

  select coalesce(pg.elo_beta, private.beta_inicial(pg.dificuldade)), pg.elo_n,
         private.chave_topico(pg.conceito)
    into v_beta, v_nq, v_con
    from public.perguntas pg
   where pg.id = p_pergunta_id
     for update;

  if v_nq is null then
    return;
  end if;

  v_theta := coalesce(v_theta, 0);
  v_na    := coalesce(v_na, 0);
  v_erro  := v_y - private.sigmoide(v_theta - v_beta);

  insert into public.aluno_modelo as am (player_id, elo_theta, elo_n, recencia)
  values (
    p_player_id,
    v_theta + private.v3_k('elo_a') / (1 + private.v3_k('elo_b') * v_na) * v_erro,
    v_na + 1,
    case when v_rec is null then v_y
         else (1 - private.v3_k('alfa')) * v_rec + private.v3_k('alfa') * v_y end
  )
  on conflict (player_id) do update
     set elo_theta     = excluded.elo_theta,
         elo_n         = excluded.elo_n,
         recencia      = excluded.recencia,
         atualizado_em = now();

  update public.perguntas
     set elo_beta = v_beta - private.v3_k('elo_a') / (1 + private.v3_k('elo_b') * v_nq) * v_erro,
         elo_n    = v_nq + 1
   where id = p_pergunta_id;

  if p_topico is not null then
    insert into public.topico_estatistica as te (topico, acertos, respostas)
    values (p_topico, v_y::int, 1)
    on conflict (topico) do update
       set acertos   = te.acertos + excluded.acertos,
           respostas = te.respostas + 1;
  end if;

  -- v4: o conceito da pergunta (marcado pela IA), para todos e por aluno.
  if v_con is not null then
    insert into public.conceito_estatistica as ce (conceito, acertos, respostas)
    values (v_con, v_y::int, 1)
    on conflict (conceito) do update
       set acertos = ce.acertos + excluded.acertos, respostas = ce.respostas + 1;

    insert into public.aluno_conceito as ac (player_id, conceito, acertos, respostas)
    values (p_player_id, v_con, v_y::int, 1)
    on conflict (player_id, conceito) do update
       set acertos = ac.acertos + excluded.acertos, respostas = ac.respostas + 1;
  end if;
exception when others then
  raise warning 'modelo v3: estado nao atualizado (pergunta %): %', p_pergunta_id, sqlerrm;
end;
$$;

create or replace function private.prever_acerto_v3(
  p_coef        jsonb,
  p_player_id   uuid,
  p_sala_id     uuid,
  p_pergunta_id uuid,
  p_d_pergunta  numeric,
  p_dificuldade text,
  p_obs_n       numeric,
  p_geral       numeric,
  p_taxa_topico numeric,
  p_tent_topico int
)
returns numeric
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  w       jsonb := p_coef -> 'w';
  v_theta double precision;
  v_rec   double precision;
  v_beta  double precision;
  v_top   text;
  v_ft    double precision;
  v_z     double precision;
  v_dia   smallint;
  v_con   text;
  v_fc    double precision := 0.5;
  v_ca    int := 0;
  v_cn    int := 0;
begin
  select am.elo_theta, am.recencia into v_theta, v_rec
    from public.aluno_modelo am where am.player_id = p_player_id;

  v_theta := coalesce(v_theta, 0);
  v_rec   := coalesce(v_rec, private.media_turma(p_sala_id)::double precision);

  select coalesce(pg.elo_beta, private.beta_inicial(pg.dificuldade)),
         private.chave_topico(coalesce(nullif(btrim(pg.subcategoria), ''), q.subcategoria)),
         pg.dificuldade_ia, private.chave_topico(pg.conceito)
    into v_beta, v_top, v_dia, v_con
    from public.perguntas pg
    join public.salas s   on s.id = p_sala_id
    join public.quizzes q on q.id = s.quiz_id
   where pg.id = p_pergunta_id;

  v_ft := 0.5;
  if v_top is not null then
    select (te.acertos + private.v3_k('k_topico') * 0.5) / (te.respostas + private.v3_k('k_topico'))
      into v_ft
      from public.topico_estatistica te where te.topico = v_top;
    v_ft := coalesce(v_ft, 0.5);
  end if;

  -- v4 (so quando o modelo tem as chaves): conceito e dificuldade da IA.
  if (w ? 'facilidade_conceito' or w ? 'desvio_conceito') and v_con is not null then
    select (ce.acertos + private.v3_k('k_conceito') * 0.5) / (ce.respostas + private.v3_k('k_conceito'))
      into v_fc
      from public.conceito_estatistica ce where ce.conceito = v_con;
    v_fc := coalesce(v_fc, 0.5);
    select ac.acertos, ac.respostas into v_ca, v_cn
      from public.aluno_conceito ac where ac.player_id = p_player_id and ac.conceito = v_con;
    v_ca := coalesce(v_ca, 0);
    v_cn := coalesce(v_cn, 0);
  end if;

  v_z := (p_coef ->> 'intercepto')::double precision
       + (w ->> 'facilidade_pergunta')::double precision * private.logit(1 - p_d_pergunta)::double precision
       + (w ->> 'habilidade_geral')::double precision    * private.logit(p_geral)::double precision
       + (w ->> 'desvio_topico')::double precision       * (private.logit(p_taxa_topico) - private.logit(p_geral))::double precision
       + (w ->> 'log_n_pergunta')::double precision      * ln(1 + p_obs_n)::double precision
       + (w ->> 'log_n_topico')::double precision        * ln(1 + p_tent_topico)::double precision
       + (w ->> 'facilidade_rotulo')::double precision   * private.logit(1 - private.prior_erro(p_dificuldade))::double precision
       + (w ->> 'elo')::double precision                 * (v_theta - coalesce(v_beta, private.beta_inicial(p_dificuldade)))
       + (w ->> 'recencia')::double precision            * private.logit(v_rec::numeric)::double precision
       + (w ->> 'facilidade_topico')::double precision   * private.logit(v_ft::numeric)::double precision
       + coalesce((w ->> 'facilidade_ia')::double precision, 0)
           * private.logit(case when v_dia is null then 1 - private.prior_erro(p_dificuldade)
                                else 1 - v_dia / 100.0 end)::double precision
       + coalesce((w ->> 'facilidade_conceito')::double precision, 0) * private.logit(v_fc::numeric)::double precision
       + coalesce((w ->> 'desvio_conceito')::double precision, 0)
           * (private.logit((v_ca + private.ordem_k('k_aluno') * p_geral) / (v_cn + private.ordem_k('k_aluno')))
              - private.logit(p_geral))::double precision;

  return private.sigmoide(v_z)::numeric;
end;
$$;


-- 3. criar_quiz_completo grava conceito e dificuldade da IA ---------------

create or replace function public.criar_quiz_completo(
  p_titulo       text,
  p_categoria    text,
  p_dificuldade  text,
  p_tempo        integer,
  p_perguntas    jsonb,
  p_descricao    text default ''::text,
  p_visibilidade text default 'privado'::text,
  p_subcategoria text default null
)
returns table (id uuid, access_code text)
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_dif text;
  v_dif_item text;
  v_sub text;
  v_sub_item text;
  v_quiz uuid;
  v_codigo text;
  v_pergunta uuid;
  v_item jsonb;
  v_alt jsonb;
  v_ordem integer := 0;
  v_ordem_alt integer;
  v_correta integer;
  v_tipo text;
begin
  if v_uid is null then
    raise exception 'Voce precisa estar logado para salvar o quiz.';
  end if;

  if not private.eh_professor() then
    raise exception 'Apenas professores podem criar quizzes.';
  end if;

  if coalesce(trim(p_titulo), '') = '' then
    raise exception 'Informe o titulo do quiz.';
  end if;

  if coalesce(trim(p_categoria), '') = '' then
    raise exception 'Selecione a categoria do quiz.';
  end if;

  if jsonb_array_length(coalesce(p_perguntas, '[]'::jsonb)) = 0 then
    raise exception 'Adicione pelo menos uma pergunta.';
  end if;

  v_dif := private.normalizar_dificuldade(coalesce(p_dificuldade, 'facil'));

  if v_dif is null or v_dif not in ('Facil', 'Medio', 'Dificil') then
    raise exception 'Dificuldade invalida: %', p_dificuldade;
  end if;

  v_sub := nullif(btrim(coalesce(p_subcategoria, '')), '');

  loop
    v_codigo := upper(substr(md5(random()::text), 1, 6));
    exit when not exists (select 1 from quizzes q where q.access_code = v_codigo);
  end loop;

  insert into quizzes (
    creator_id, title, description, category, subcategoria, difficulty,
    time_per_question, access_code, visibilidade, qtd_perguntas
  )
  values (
    v_uid, trim(p_titulo), coalesce(p_descricao, ''), trim(p_categoria), v_sub, v_dif,
    coalesce(p_tempo, 30), v_codigo, coalesce(p_visibilidade, 'privado'),
    jsonb_array_length(p_perguntas)
  )
  returning quizzes.id into v_quiz;

  for v_item in select * from jsonb_array_elements(p_perguntas)
  loop
    v_ordem := v_ordem + 1;

    if coalesce(trim(v_item->>'pergunta'), '') = '' then
      raise exception 'A pergunta % esta sem enunciado.', v_ordem;
    end if;

    v_sub_item := coalesce(nullif(btrim(coalesce(v_item->>'subcategoria', '')), ''), v_sub);

    if coalesce(btrim(coalesce(v_item->>'dificuldade', '')), '') = '' then
      v_dif_item := v_dif;
    else
      v_dif_item := private.normalizar_dificuldade(v_item->>'dificuldade');

      if v_dif_item is null or v_dif_item not in ('Facil', 'Medio', 'Dificil') then
        raise exception 'Dificuldade invalida na pergunta %: %', v_ordem, v_item->>'dificuldade';
      end if;
    end if;

    v_tipo := private.tipo_pergunta(v_item, v_ordem);

    -- Mesmo texto de outra pergunta do professor (deste envio ou de outro
    -- quiz): avisa qual e o que fazer, em vez do erro cru do UNIQUE
    -- (professor_id, enunciado). Mesma regra do editar_quiz.
    if exists (
      select 1 from perguntas p
       where p.professor_id = v_uid
         and p.enunciado = trim(v_item->>'pergunta')
    ) then
      raise exception 'A pergunta % ("%") ja existe em outro quiz seu. Mude o texto, ou exclua/edite o quiz antigo.',
        v_ordem, left(trim(v_item->>'pergunta'), 60);
    end if;

    insert into perguntas (professor_id, enunciado, categoria, subcategoria, dificuldade, imagem_url, tipo,
                           conceito, dificuldade_ia)
    values (v_uid, trim(v_item->>'pergunta'), trim(p_categoria), v_sub_item, v_dif_item,
            private.validar_imagem_url(v_item->>'imagem_url'), v_tipo,
            private.normalizar_conceito(v_item->>'conceito'),
            private.normalizar_dificuldade_ia(v_item->>'dificuldade_ia'))
    returning perguntas.id into v_pergunta;

    v_correta := coalesce((v_item->>'correta')::integer, 0);
    v_ordem_alt := 0;

    for v_alt in select * from jsonb_array_elements(coalesce(v_item->'alternativas', '[]'::jsonb))
    loop
      if private.alt_texto(v_alt) = '' and private.alt_imagem(v_alt) is null then
        raise exception 'A pergunta % tem alternativa em branco.', v_ordem;
      end if;

      insert into alternativas (pergunta_id, texto, imagem_url, correta, ordem)
      values (v_pergunta, private.alt_texto(v_alt), private.alt_imagem(v_alt), v_ordem_alt = v_correta, v_ordem_alt);

      v_ordem_alt := v_ordem_alt + 1;
    end loop;

    if v_ordem_alt < 2 then
      raise exception 'A pergunta % precisa de pelo menos 2 alternativas.', v_ordem;
    end if;

    if v_correta < 0 or v_correta >= v_ordem_alt then
      raise exception 'Marque a alternativa correta da pergunta %.', v_ordem;
    end if;

    if v_tipo = 'vf' and v_ordem_alt <> 2 then
      raise exception 'A pergunta % e de Verdadeiro ou Falso e precisa de exatamente 2 alternativas.', v_ordem;
    end if;

    insert into quiz_perguntas (quiz_id, pergunta_id, ordem, tempo_limite)
    values (v_quiz, v_pergunta, v_ordem - 1, coalesce(p_tempo, 30));
  end loop;

  return query select v_quiz, v_codigo;
end;
$$;


-- 4. Ordem pelo modelo: desempate menor -----------------------------------

create or replace function private.garantir_ordem_perguntas(
  p_jogador_id uuid,
  p_tentativa  int
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_jog   public.sala_jogadores;
  v_sala  public.salas;
  v_ruido numeric := private.ordem_k('ruido');
begin
  -- FOR UPDATE: duas abas abrindo a pergunta ao mesmo tempo serializam
  -- aqui, e a segunda enxerga a ordem que a primeira gravou.
  select * into v_jog from public.sala_jogadores where id = p_jogador_id for update;

  if v_jog.id is null then
    return;
  end if;

  -- O modelo observa todas as tentativas, com a chave ligada ou nao. A
  -- foto que ele grava aqui (sala_ordem_sombra) e o que ordena abaixo.
  perform private.registrar_sombra(p_jogador_id, p_tentativa);

  select * into v_sala from public.salas where id = v_jog.sala_id;

  if v_sala.id is null or not coalesce(v_sala.ordem_adaptativa, false) then
    return;
  end if;

  if exists (
       select 1 from public.sala_ordem_perguntas
        where jogador_id = p_jogador_id and tentativa = p_tentativa
     ) then
    return;
  end if;

  if private.contar_respostas(p_jogador_id, p_tentativa) > 0 then
    return;
  end if;

  -- Modelo ativo (ou em sombra marcado para ordenar), com a foto desta tentativa cobrindo todas as
  -- perguntas: ordem pela chance prevista (mais facil primeiro).
  if exists (
       select 1
         from public.modelo_ordem m
         join public.sala_ordem_sombra s
           on s.modelo_id = m.id and s.jogador_id = p_jogador_id and s.tentativa = p_tentativa
        where m.modo = 'ativo' or (m.modo = 'sombra' and m.ordena)
     )
     and (select count(*) from public.sala_ordem_sombra s
           where s.jogador_id = p_jogador_id and s.tentativa = p_tentativa)
       = (select count(*) from private.candidatos_ordem(p_jogador_id))
  then
    insert into public.sala_ordem_perguntas (jogador_id, tentativa, posicao, pergunta_id)
    select p_jogador_id,
           p_tentativa,
           (row_number() over (order by x.dificuldade_ml + x.sorteio, x.pergunta_id) - 1)::int,
           x.pergunta_id
      from (
        select s.pergunta_id, 1 - s.p_ml as dificuldade_ml, random() * v_ruido * 0.25 as sorteio
          from public.sala_ordem_sombra s
         where s.jogador_id = p_jogador_id and s.tentativa = p_tentativa
      ) x
    on conflict do nothing;
    return;
  end if;

  -- v1 estatistica (sem modelo que ordena, ou o modelo falhou).
  insert into public.sala_ordem_perguntas (jogador_id, tentativa, posicao, pergunta_id)
  select p_jogador_id,
         p_tentativa,
         (row_number() over (order by x.d_efetiva + x.sorteio, x.pergunta_id) - 1)::int,
         x.pergunta_id
    from (
      select c.pergunta_id, c.d_efetiva, random() * v_ruido as sorteio
        from private.candidatos_ordem(p_jogador_id) c
    ) x
  on conflict do nothing;
end;
$$;


-- 5. Pendentes (so service_role) ------------------------------------------

create or replace function public.perguntas_sem_conteudo(p_limite int default 30)
returns table (pergunta_id uuid, enunciado text, alternativas text[], categoria text,
               subcategoria text, dificuldade text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select pg.id, pg.enunciado,
         array(select a.texto from public.alternativas a where a.pergunta_id = pg.id order by a.ordem),
         pg.categoria, pg.subcategoria, pg.dificuldade
    from public.perguntas pg
   where pg.conceito is null or pg.dificuldade_ia is null
   order by pg.created_at desc nulls last, pg.id
   limit greatest(1, least(coalesce(p_limite, 30), 100))
$$;

-- p_itens: [{"pergunta_id": "...", "conceito": "...", "dificuldade_ia": 0-100}]
create or replace function public.gravar_conteudo_perguntas(p_itens jsonb)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_n int;
begin
  update public.perguntas pg
     set conceito       = coalesce(private.normalizar_conceito(i->>'conceito'), pg.conceito),
         dificuldade_ia = coalesce(private.normalizar_dificuldade_ia(i->>'dificuldade_ia'), pg.dificuldade_ia)
    from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) i
   where pg.id = (i->>'pergunta_id')::uuid;
  get diagnostics v_n = row_count;

  if v_n > 0 then
    perform private.recalcular_conceitos();
  end if;
  return v_n;
end;
$$;

revoke all on function public.perguntas_sem_conteudo(int) from public, anon, authenticated;
revoke all on function public.gravar_conteudo_perguntas(jsonb) from public, anon, authenticated;
grant execute on function public.perguntas_sem_conteudo(int) to service_role;
grant execute on function public.gravar_conteudo_perguntas(jsonb) to service_role;


-- 6. Calibracao da IA pelos dados reais ------------------------------------
-- A classificacao da IA (dificuldade_ia) entra na previsao; para ela
-- aprender com o que aconteceu, as funcoes de IA mandam no pedido, por
-- conceito, a taxa REAL de erro dos alunos ao lado da media que a IA deu.
-- So agregados por conceito (8+ respostas validas): nenhum enunciado de
-- outro professor sai daqui.
create or replace function public.calibracao_conteudo(
  p_categoria text default null,
  p_limite    int  default 25
)
returns table (conceito text, subcategoria text, respostas int, taxa_erro numeric, dificuldade_ia_media numeric)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' and not private.eh_professor() then
    raise exception 'So professores.' using errcode = '42501';
  end if;

  return query
  with r as (
    select pg.conceito, pg.subcategoria, pg.dificuldade_ia, x.correta
      from (select pergunta_id, correta, pulou from public.sala_respostas
            union all
            select pergunta_id, correta, pulou from public.sala_respostas_tentativas) x
      join public.perguntas pg on pg.id = x.pergunta_id
     where not coalesce(x.pulou, false)
       and pg.conceito is not null
       and (p_categoria is null or private.chave_topico(pg.categoria) = private.chave_topico(p_categoria))
  )
  select min(r.conceito)::text,
         mode() within group (order by r.subcategoria)::text,
         count(*)::int,
         round(100.0 * count(*) filter (where not r.correta) / count(*), 0),
         round(avg(r.dificuldade_ia), 0)
    from r
   group by private.chave_topico(r.conceito)
  having count(*) >= 8
   order by count(*) desc
   limit greatest(1, least(coalesce(p_limite, 25), 60));
end;
$$;

revoke all on function public.calibracao_conteudo(text, int) from public, anon;
grant execute on function public.calibracao_conteudo(text, int) to authenticated, service_role;
