-- =====================================================================
-- Toda sala nova nasce dentro de uma turma - Universus
--
-- Ate aqui a turma era opcional: dava para abrir sala sem escolher
-- nenhuma, e a sala caia em "Sem turma". Na pratica isso produzia
-- bagunca mais rapido do que a organizacao acontecia - principalmente
-- pela tela de Pesquisa, que abria sala sem nem perguntar.
--
-- Agora o banco recusa. E decisao de produto, e o lugar certo de
-- garantir isso e aqui: se a regra morasse so na tela, qualquer outra
-- porta (uma tela nova, um script, o proprio PostgREST) voltaria a criar
-- sala solta.
--
-- O QUE NAO MUDA, de proposito:
--
--   salas.turma_id continua NULLABLE. As salas que ja existem nasceram
--   antes desta regra e ficam onde estao, em "Sem turma", com o
--   historico intacto. Empurra-las para dentro de alguma turma seria
--   inventar um dado que ninguem informou - e o professor ainda pode
--   arquiva-las uma a uma pelo painel de resultados.
--
--   O codigo da sala continua sendo atalho para o aluno. Isto aqui e
--   sobre onde a sala NASCE, nao sobre quem pode entrar nela.
-- =====================================================================


-- ---------------------------------------------------------------------
-- criar_sala / criar_sala_aberta: turma obrigatoria.
--
-- O parametro continua com "default null" em vez de virar obrigatorio na
-- assinatura. Se ele perdesse o default, uma chamada antiga (sem o
-- campo) morreria com "function not found" - um 404 do PostgREST, em
-- ingles, sem dizer o que faltou. Com o default mais o raise, quem
-- chamar errado recebe a frase que a tela pode mostrar ao professor.
-- ---------------------------------------------------------------------

create or replace function public.criar_sala(
  p_quiz_id  uuid,
  p_turma_id uuid default null
)
returns public.salas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_quiz       public.quizzes;
  v_sala       public.salas;
  v_codigo     text;
  v_total      int;
  v_tentativas int := 0;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para abrir uma sala.';
  end if;

  -- Antes de qualquer outra checagem: e o erro mais provavel agora, e
  -- adianta nada validar o quiz para depois recusar por causa da turma.
  if p_turma_id is null then
    raise exception 'Escolha uma turma para abrir a sala. Toda sala fica dentro de uma turma.';
  end if;

  if not exists (
    select 1 from public.turmas t
     where t.id = p_turma_id and t.professor_id = auth.uid()
  ) then
    raise exception 'Essa turma nao e sua.';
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

  -- Codigo de 6 caracteres sem letras/numeros ambiguos (0/O, 1/I).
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
    quiz_id, host_id, codigo, total_perguntas, tempo_por_pergunta, turma_id
  )
  values (
    p_quiz_id, auth.uid(), v_codigo, v_total,
    coalesce(v_quiz.time_per_question, 30), p_turma_id
  )
  returning * into v_sala;

  return v_sala;
end;
$$;

revoke all on function public.criar_sala(uuid, uuid) from public, anon;
grant execute on function public.criar_sala(uuid, uuid) to authenticated;


create or replace function public.criar_sala_aberta(
  p_quiz_id  uuid,
  p_abre_em  timestamptz default null,
  p_fecha_em timestamptz default null,
  p_turma_id uuid default null
)
returns public.salas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_quiz       public.quizzes;
  v_sala       public.salas;
  v_codigo     text;
  v_total      int;
  v_tentativas int := 0;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para publicar um quiz.';
  end if;

  if p_turma_id is null then
    raise exception 'Escolha uma turma para publicar o quiz. Todo quiz aberto fica dentro de uma turma.';
  end if;

  if not exists (
    select 1 from public.turmas t
     where t.id = p_turma_id and t.professor_id = auth.uid()
  ) then
    raise exception 'Essa turma nao e sua.';
  end if;

  select * into v_quiz from public.quizzes where id = p_quiz_id;

  if v_quiz.id is null then
    raise exception 'Quiz nao encontrado.';
  end if;

  if v_quiz.creator_id <> auth.uid() and v_quiz.visibilidade <> 'publico' then
    raise exception 'Esse quiz e privado. Peca ao criador para publicar.';
  end if;

  select count(*) into v_total
    from public.quiz_perguntas
   where quiz_id = p_quiz_id;

  if v_total = 0 then
    raise exception 'Esse quiz ainda nao tem perguntas.';
  end if;

  if p_fecha_em is not null and p_fecha_em <= now() then
    raise exception 'A data de fechamento precisa ser no futuro.';
  end if;

  if p_fecha_em is not null and p_abre_em is not null and p_fecha_em <= p_abre_em then
    raise exception 'A data de fechamento precisa ser depois da abertura.';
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
    quiz_id, host_id, codigo, estado, modo,
    total_perguntas, tempo_por_pergunta, abre_em, fecha_em, turma_id
  )
  values (
    p_quiz_id, auth.uid(), v_codigo, 'aberta', 'assincrono',
    v_total, coalesce(v_quiz.time_per_question, 30), p_abre_em, p_fecha_em, p_turma_id
  )
  returning * into v_sala;

  return v_sala;
end;
$$;

revoke all on function public.criar_sala_aberta(uuid, timestamptz, timestamptz, uuid) from public, anon;
grant execute on function public.criar_sala_aberta(uuid, timestamptz, timestamptz, uuid) to authenticated;


-- ---------------------------------------------------------------------
-- mover_sala_para_turma: continua movendo entre turmas, mas nao devolve
-- mais para "Sem turma".
--
-- Recusar sala nova sem turma e continuar permitindo desarquivar seria
-- fechar a porta e deixar a janela aberta: bastaria criar e mover para
-- null. O caminho passa a ser so de mao unica - as salas antigas entram
-- numa turma, e nenhuma sai.
-- ---------------------------------------------------------------------

create or replace function public.mover_sala_para_turma(
  p_sala_id  uuid,
  p_turma_id uuid
)
returns public.salas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala public.salas;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para organizar suas salas.';
  end if;

  if p_turma_id is null then
    raise exception 'Escolha a turma de destino. Uma sala nao volta para "Sem turma".';
  end if;

  select * into v_sala from public.salas where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  if v_sala.host_id <> auth.uid() then
    raise exception 'Essa sala nao e sua.';
  end if;

  -- Duas checagens de dono, nao uma: sem a segunda, um professor
  -- penduraria a propria sala na turma de outro so mandando o uuid.
  if not exists (
    select 1 from public.turmas t
     where t.id = p_turma_id and t.professor_id = auth.uid()
  ) then
    raise exception 'Essa turma nao e sua.';
  end if;

  update public.salas
     set turma_id = p_turma_id
   where id = p_sala_id
  returning * into v_sala;

  return v_sala;
end;
$$;

revoke all on function public.mover_sala_para_turma(uuid, uuid) from public, anon;
grant execute on function public.mover_sala_para_turma(uuid, uuid) to authenticated;
