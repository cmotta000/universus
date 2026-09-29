alter table public.sala_jogadores
  add column if not exists cartas_usadas boolean not null default false;

create or replace function public.usar_cartas(
  p_pergunta_index integer,
  p_quantidade integer,
  p_sala_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sala public.salas;
  v_jogador public.sala_jogadores;
  v_pergunta_id uuid;
  v_quantidade integer;
  v_ids jsonb;
begin
  if auth.uid() is null then
    raise exception 'Voce precisa estar logado para usar as cartas.';
  end if;

  select * into v_jogador
    from public.sala_jogadores
   where sala_id = p_sala_id
     and player_id = auth.uid()
   for update;

  if v_jogador.id is null then
    raise exception 'Voce nao esta nesta sala.';
  end if;

  select * into v_sala
    from public.salas
   where id = p_sala_id;

  if v_sala.id is null then
    raise exception 'Sala nao encontrada.';
  end if;

  if v_sala.modo is distinct from 'assincrono'
     or v_sala.estado is distinct from 'aberta'
     or (v_sala.fecha_em is not null and v_sala.fecha_em <= now())
     or v_jogador.finalizado_em is not null then
    raise exception 'O quiz nao esta aberto para ajudas.';
  end if;

  if v_jogador.cartas_usadas then
    raise exception 'A ajuda das cartas ja foi utilizada.';
  end if;

  if p_pergunta_index is distinct from v_jogador.pergunta_index then
    raise exception 'A pergunta mudou. Tente novamente.';
  end if;

  v_quantidade := greatest(0, least(coalesce(p_quantidade, 0), 3));

  select qp.pergunta_id into v_pergunta_id
    from public.quiz_perguntas qp
   where qp.quiz_id = v_sala.quiz_id
   order by qp.ordem
   offset v_jogador.pergunta_index
   limit 1;

  if v_pergunta_id is null then
    raise exception 'Pergunta nao encontrada.';
  end if;

  select coalesce(jsonb_agg(sorteada.id::text), '[]'::jsonb)
    into v_ids
    from (
      select a.id
        from public.alternativas a
       where a.pergunta_id = v_pergunta_id
         and a.correta is false
       order by random()
       limit v_quantidade
    ) sorteada;

  update public.sala_jogadores
     set cartas_usadas = true
   where id = v_jogador.id
     and cartas_usadas is false;

  if not found then
    raise exception 'A ajuda das cartas ja foi utilizada.';
  end if;

  return jsonb_build_object(
    'quantidade', jsonb_array_length(v_ids),
    'eliminadas', v_ids
  );
end;
$$;

create or replace function public.cartas_ja_usadas(p_sala_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (
      select sj.cartas_usadas
        from public.sala_jogadores sj
       where sj.sala_id = p_sala_id
         and sj.player_id = auth.uid()
    ),
    false
  );
$$;

revoke all on function public.usar_cartas(integer, integer, uuid)
  from public, anon;
grant execute on function public.usar_cartas(integer, integer, uuid)
  to authenticated;

revoke all on function public.cartas_ja_usadas(uuid)
  from public, anon;
grant execute on function public.cartas_ja_usadas(uuid)
  to authenticated;

notify pgrst, 'reload schema';
