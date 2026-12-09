-- =====================================================================
-- Apelido do aluno no quiz
--
-- Na apresentacao em auditorio a tela do professor vai para o telao, com
-- a chance de acerto e o resultado de cada aluno. Para o aluno nao ver o
-- proprio desempenho exposto pelo nome, ele escolhe um apelido antes de
-- comecar cada quiz, e o relatorio da sala mostra o apelido.
--
--   * sala_jogadores.apelido: null = ainda nao escolheu (linhas antigas
--     e quem acabou de entrar). Unico por sala, sem diferenciar
--     maiusculas, para o professor nao ver dois "Fenix";
--   * definir_apelido(sala, apelido): o aluno grava o proprio;
--   * entrar_sala devolve 'apelido' e 'apelido_sugerido' (o ultimo usado);
--   * detalhe_sala_professor, probabilidade_acerto_sala e
--     probabilidade_acerto_previa devolvem o apelido ao lado do nome
--     real. A tela do professor abre mostrando o apelido (seguro para o
--     telao) e tem "Mostrar nomes" para ele saber quem e quem: o
--     professor nunca perde a rastreabilidade.
--
-- Corpos copiados das versoes vigentes:
--   entrar_sala                 20261004120000
--   detalhe_sala_professor      20261115222721
--   probabilidade_acerto_sala   20261207120000
--   probabilidade_acerto_previa 20261211140000
-- =====================================================================

alter table public.sala_jogadores
  add column if not exists apelido text
  constraint sala_jogadores_apelido_tamanho
    check (apelido is null or char_length(apelido) between 2 and 20);

create unique index if not exists sala_jogadores_apelido_unico
  on public.sala_jogadores (sala_id, lower(apelido))
  where apelido is not null;


-- ---------------------------------------------------------------------
-- 1. O aluno grava o proprio apelido na sala
-- ---------------------------------------------------------------------

create or replace function public.definir_apelido(p_sala_id uuid, p_apelido text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_apelido text := regexp_replace(btrim(coalesce(p_apelido, '')), '\s+', ' ', 'g');
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado.';
  end if;

  if char_length(v_apelido) < 2 or char_length(v_apelido) > 20 then
    raise exception 'O apelido precisa ter de 2 a 20 caracteres.';
  end if;

  if v_apelido !~ '^[[:alnum:] _.-]+$' then
    raise exception 'Use so letras, numeros, espaco, ponto, hifen ou sublinhado no apelido.';
  end if;

  begin
    update public.sala_jogadores
       set apelido = v_apelido
     where sala_id = p_sala_id and player_id = auth.uid();
  exception when unique_violation then
    raise exception 'Alguem nesse quiz ja usa esse apelido. Escolha outro.';
  end;

  if not found then
    raise exception 'Entre no quiz antes de escolher o apelido.';
  end if;

  return v_apelido;
end;
$$;

revoke all on function public.definir_apelido(uuid, text) from public, anon;
grant execute on function public.definir_apelido(uuid, text) to authenticated;


-- ---------------------------------------------------------------------
-- 2. entrar_sala devolve o apelido
-- ---------------------------------------------------------------------

create or replace function public.entrar_sala(p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_sala    public.salas;
  v_jogador public.sala_jogadores;
  v_nome    text;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para entrar em um quiz.';
  end if;

  select * into v_sala
    from public.salas
   where codigo = upper(trim(p_codigo));

  if v_sala.id is null then
    raise exception 'Quiz nao encontrado. Confira o codigo.';
  end if;

  if v_sala.estado = 'encerrada'
     or (v_sala.fecha_em is not null and v_sala.fecha_em <= now()) then
    raise exception 'Esse quiz ja foi encerrado.';
  end if;

  if v_sala.abre_em is not null and now() < v_sala.abre_em then
    raise exception 'Esse quiz ainda nao abriu. Ele abre em %.',
      to_char((v_sala.abre_em at time zone 'America/Sao_Paulo'), 'DD/MM/YYYY HH24:MI');
  end if;

  if private.eh_professor() and v_sala.host_id <> auth.uid() then
    raise exception 'Professores so podem jogar os quizzes que eles mesmos publicaram.';
  end if;

  select * into v_jogador
    from public.sala_jogadores
   where sala_id = v_sala.id and player_id = auth.uid();

  if v_jogador.id is null then
    select name into v_nome from public.profiles where id = auth.uid();

    insert into public.sala_jogadores (sala_id, player_id, nome)
    values (v_sala.id, auth.uid(), coalesce(nullif(trim(v_nome), ''), 'Explorador'))
    returning * into v_jogador;
  end if;

  return jsonb_build_object(
    'sala_id',    v_sala.id,
    'jogador_id', v_jogador.id,
    'codigo',     v_sala.codigo,
    'modo',       'assincrono',
    'estado',     v_sala.estado,
    'finalizado', v_jogador.finalizado_em is not null,
    -- Apelido nesta sala (null = a tela ainda precisa pedir) e o ultimo
    -- que o aluno usou, para vir sugerido no campo.
    'apelido',         v_jogador.apelido,
    'apelido_sugerido', (select sj.apelido from public.sala_jogadores sj
                          where sj.player_id = auth.uid() and sj.apelido is not null
                          order by sj.entrou_em desc limit 1)
  );
end;
$fn$;


-- ---------------------------------------------------------------------
-- 3. Relatorio da sala: apelido ao lado do nome real
--    (as duas de chance mudam o retorno: drop + create)
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.detalhe_sala_professor(p_sala_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_sala record;
  v_jogadores jsonb;
  v_perguntas jsonb;
begin
  select s.id, s.host_id, s.codigo, s.estado, s.created_at, s.total_perguntas, s.quiz_id,
         q.title, q.category, q.subcategoria, q.difficulty
    into v_sala
    from public.salas s
    join public.quizzes q on q.id = s.quiz_id
   where s.id = p_sala_id
     and private.pode_ver_sala(s.id);

  if not found then
    raise exception 'Essa sala nao e sua.';
  end if;

  select coalesce(jsonb_agg(
           jsonb_build_object(
             'posicao', o.pos,
             'player_id', o.pid,
             'nome', o.nome,
             'apelido', o.apelido,
             'pontos', o.pts,
             'acertos', o.ok,
             'respondidas', o.qtd,
             'aproveitamento', case when o.qtd > 0 then round(o.ok * 100.0 / o.qtd)::int else 0 end,
             'melhor_streak', o.streak
           ) order by o.pos
         ), '[]'::jsonb)
    into v_jogadores
    from (
      select
        b.pid, b.nome, b.apelido, b.pts, b.ok, b.qtd, b.streak,
        row_number() over (order by b.pts desc, b.ok desc, b.entrou asc)::int as pos
      from (
        select
          sj.player_id as pid,
          coalesce(p.name, sj.nome) as nome,
          sj.apelido as apelido,
          sj.pontos as pts,
          sj.acertos as ok,
          sj.melhor_streak as streak,
          sj.entrou_em as entrou,
          (select count(*)::int from public.sala_respostas sr where sr.jogador_id = sj.id) as qtd
        from public.sala_jogadores sj
        left join public.profiles p on p.id = sj.player_id
        where sj.sala_id = p_sala_id
      ) b
    ) o;

  with itens as (
    select qp.ordem as idx, pg.id as pergunta, pg.enunciado as enunciado,
           coalesce(nullif(btrim(pg.categoria), ''), nullif(btrim(q.category), '')) as cat,
           coalesce(nullif(btrim(pg.subcategoria), ''), nullif(btrim(q.subcategoria), '')) as sub
    from public.quiz_perguntas qp
    join public.perguntas pg on pg.id = qp.pergunta_id
    join public.quizzes q    on q.id = qp.quiz_id
    where qp.quiz_id = v_sala.quiz_id
  ),
  stats as (
    select sr.pergunta_id as pergunta,
           count(*)::int as qtd,
           count(*) filter (where sr.correta)::int as ok,
           coalesce(round(avg(sr.tempo_ms))::int, 0) as tempo
    from public.sala_respostas sr
    where sr.sala_id = p_sala_id
    group by sr.pergunta_id
  ),
  marcacoes as (
    select sr.pergunta_id as pergunta, sr.alternativa_id as alternativa, count(*)::int as qtd
    from public.sala_respostas sr
    where sr.sala_id = p_sala_id and sr.alternativa_id is not null
    group by sr.pergunta_id, sr.alternativa_id
  )
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'index', i.idx,
             'pergunta_id', i.pergunta,
             'enunciado', i.enunciado,
             'categoria', i.cat,
             'subcategoria', i.sub,
             'respondidas', coalesce(st.qtd, 0),
             'acertos', coalesce(st.ok, 0),
             'aproveitamento', case when coalesce(st.qtd, 0) > 0
                                    then round(st.ok * 100.0 / st.qtd)::int else 0 end,
             'tempo_medio_ms', coalesce(st.tempo, 0),
             'alternativas', (
               select coalesce(jsonb_agg(
                        jsonb_build_object(
                          'id', a.id,
                          'texto', a.texto,
                          'correta', a.correta,
                          'ordem', a.ordem,
                          'marcacoes', coalesce(mk.qtd, 0),
                          'percentual', case when coalesce(st.qtd, 0) > 0
                                             then round(coalesce(mk.qtd, 0) * 100.0 / st.qtd)::int else 0 end
                        ) order by a.ordem
                      ), '[]'::jsonb)
               from public.alternativas a
               left join marcacoes mk on mk.pergunta = a.pergunta_id and mk.alternativa = a.id
               where a.pergunta_id = i.pergunta
             )
           ) order by i.idx
         ), '[]'::jsonb)
    into v_perguntas
    from itens i
    left join stats st on st.pergunta = i.pergunta;

  return jsonb_build_object(
    'sala', jsonb_build_object(
      'id', v_sala.id,
      'eh_dono', v_sala.host_id = auth.uid(),
      'codigo', v_sala.codigo,
      'estado', v_sala.estado,
      'criada_em', v_sala.created_at,
      'total_perguntas', v_sala.total_perguntas,
      'quiz_titulo', v_sala.title,
      'categoria', v_sala.category,
      'subcategoria', nullif(btrim(coalesce(v_sala.subcategoria, '')), ''),
      'dificuldade', v_sala.difficulty
    ),
    'jogadores', coalesce(v_jogadores, '[]'::jsonb),
    'perguntas', coalesce(v_perguntas, '[]'::jsonb)
  );
end;
$function$;

drop function if exists public.probabilidade_acerto_sala(uuid, uuid);

create or replace function public.probabilidade_acerto_sala(
  p_sala_id     uuid,
  p_pergunta_id uuid default null
)
returns table (
  aluno_id          uuid,
  nome              text,
  apelido           text,
  pergunta_id       uuid,
  tentativa         int,
  p_acerto          numeric,
  faixa             text,
  origem            text,
  exibir_percentual boolean,
  n_hist            int,
  cold_start        boolean,
  media_esperada    numeric,
  resultado         text,
  previsto_em       timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_fonte text;
  v_pct   boolean;
begin
  if auth.uid() is null or not private.pode_ver_sala(p_sala_id) then
    raise exception 'Essa sala nao e sua.' using errcode = '42501';
  end if;

  select s.chance_acerto_fonte into v_fonte from public.salas s where s.id = p_sala_id;
  v_pct := private.chance_exibe_percentual(v_fonte);

  return query
  with snap as (
    select distinct on (s.jogador_id, s.pergunta_id)
           s.jogador_id, s.tentativa, s.pergunta_id, s.p_stat, s.p_ml, s.p_nivel,
           s.n_hist, s.cold_start, s.criado_em, sj.player_id, sj.nome, sj.apelido
      from public.sala_ordem_sombra s
      join public.sala_jogadores sj on sj.id = s.jogador_id
     where sj.sala_id = p_sala_id
       and (p_pergunta_id is null or s.pergunta_id = p_pergunta_id)
     order by s.jogador_id, s.pergunta_id, s.tentativa desc
  ), r as (
    select jogador_id, tentativa, pergunta_id, correta, pulou from public.sala_respostas
     where sala_id = p_sala_id
    union all
    select jogador_id, tentativa, pergunta_id, correta, pulou from public.sala_respostas_tentativas
     where sala_id = p_sala_id
  ), x as (
    select snap.*,
           case when v_fonte = 'v1' then coalesce(snap.p_nivel, snap.p_stat) else snap.p_ml end as p,
           case when r.jogador_id is null then 'pendente'
                when r.pulou then 'pulou'
                when r.correta then 'acertou'
                else 'errou' end as res
      from snap
      left join r on r.jogador_id = snap.jogador_id
                 and r.tentativa = snap.tentativa
                 and r.pergunta_id = snap.pergunta_id
  )
  select x.player_id, x.nome, x.apelido, x.pergunta_id, x.tentativa,
         round(x.p, 4),
         private.faixa_chance(x.p),
         case v_fonte when 'v1' then 'v1' when 'v2' then 'v2' else 'v2-experimental' end,
         v_pct,
         x.n_hist, x.cold_start,
         round(avg(x.p) over (partition by x.pergunta_id), 4),
         x.res,
         x.criado_em
    from x
   order by x.pergunta_id, x.p, x.nome;
end;
$$;

revoke all on function public.probabilidade_acerto_sala(uuid, uuid) from public, anon;
grant execute on function public.probabilidade_acerto_sala(uuid, uuid) to authenticated;

drop function if exists public.probabilidade_acerto_previa(uuid, uuid);

create or replace function public.probabilidade_acerto_previa(
  p_sala_id     uuid,
  p_pergunta_id uuid default null
)
returns table (
  aluno_id          uuid,
  nome              text,
  apelido           text,
  pergunta_id       uuid,
  ordem             int,
  enunciado         text,
  p_acerto          numeric,
  faixa             text,
  origem            text,
  exibir_percentual boolean,
  n_hist            int,
  cold_start        boolean,
  media_esperada    numeric,
  ja_iniciou        boolean,
  calculado_em      timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_fonte  text;
  v_pct    boolean;
  v_modelo public.modelo_ordem;
begin
  if auth.uid() is null or not private.pode_ver_sala(p_sala_id) then
    raise exception 'Essa sala nao e sua.' using errcode = '42501';
  end if;

  select s.chance_acerto_fonte into v_fonte from public.salas s where s.id = p_sala_id;
  v_pct := private.chance_exibe_percentual(v_fonte);

  if v_fonte <> 'v1' then
    select * into v_modelo from public.modelo_ordem where modo in ('ativo', 'sombra');
  end if;

  return query
  with alunos as (
    select distinct on (a.player_id) a.player_id, a.nome, a.apelido
      from (
        select sj.player_id, sj.nome, sj.apelido, 0 as prioridade
          from public.sala_jogadores sj
         where sj.sala_id = p_sala_id
        union all
        select ta.aluno_id, pr.name, null::text, 1
          from public.salas s
          join public.turma_alunos ta on ta.turma_id = s.turma_id
          join public.profiles pr     on pr.id = ta.aluno_id
         where s.id = p_sala_id
      ) a
     order by a.player_id, a.prioridade
  ), hist as (
    select a.player_id, coalesce(sum(ap.tentativas), 0)::int as n
      from alunos a
      left join public.aluno_proficiencia ap on ap.player_id = a.player_id
     group by a.player_id
  ), iniciou as (
    select distinct sj.player_id
      from public.sala_jogadores sj
      join public.sala_ordem_sombra so on so.jogador_id = sj.id
     where sj.sala_id = p_sala_id
  ), x as (
    select a.player_id, a.nome, a.apelido, k.pergunta_id,
           case when v_modelo.id is null then private.chance_exibida(k.d_pergunta, k.dificuldade, k.obs_n, k.taxa_topico)
                else private.prever_ml(
                       v_modelo.coeficientes, a.player_id, p_sala_id, k.pergunta_id,
                       k.d_pergunta, k.dificuldade, k.obs_n, k.geral, k.taxa_topico, k.tent_topico)
           end as p
      from alunos a
     cross join lateral private.candidatos_previa(p_sala_id, a.player_id) k
     where p_pergunta_id is null or k.pergunta_id = p_pergunta_id
  )
  select x.player_id, x.nome, x.apelido, x.pergunta_id,
         qp.ordem, pg.enunciado,
         round(x.p, 4),
         private.faixa_chance(x.p),
         case when v_modelo.id is null then 'v1'
              when v_fonte = 'v2' then 'v2'
              else 'v2-experimental' end,
         v_pct,
         h.n, h.n = 0,
         round(avg(x.p) over (partition by x.pergunta_id), 4),
         i.player_id is not null,
         now()
    from x
    join hist h on h.player_id = x.player_id
    join public.perguntas pg on pg.id = x.pergunta_id
    join public.salas s on s.id = p_sala_id
    join public.quiz_perguntas qp on qp.quiz_id = s.quiz_id and qp.pergunta_id = x.pergunta_id
    left join iniciou i on i.player_id = x.player_id
   order by qp.ordem, x.p, x.nome;
end;
$$;

revoke all on function public.probabilidade_acerto_previa(uuid, uuid) from public, anon;
grant execute on function public.probabilidade_acerto_previa(uuid, uuid) to authenticated;


-- ---------------------------------------------------------------------
-- 4. Chance de acerto: so o modelo de ML
--    A tela do professor nao oferece mais a v1 ("pelo nivel do aluno");
--    salas que tinham voltado para ela passam ao modelo ativo.
-- ---------------------------------------------------------------------

update public.salas set chance_acerto_fonte = 'v2'
 where chance_acerto_fonte <> 'v2'
   and exists (select 1 from public.modelo_ordem where modo = 'ativo');
