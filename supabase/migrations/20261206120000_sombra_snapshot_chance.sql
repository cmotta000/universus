-- =====================================================================
-- ADR 0007 - Chance de acerto, camada A (REGISTRO)
--
-- sala_ordem_sombra ja e o snapshot que a feature precisa: uma linha por
-- (jogador, tentativa, pergunta), para TODAS as perguntas do conjunto,
-- gravada quando o aluno abre a 1a pergunta da tentativa e nunca depois
-- da primeira resposta (private.registrar_sombra). p_stat e a v1, p_ml e
-- a v2. Esta migration so ACRESCENTA o contexto do snapshot:
--
--   n_hist       respostas validas do aluno ate o inicio da tentativa
--                (soma de aluno_proficiencia.tentativas)
--   cold_start   n_hist = 0: o aluno partiu da media da turma
--   media_turma  private.media_turma(sala) no mesmo instante
--
-- E cria private.sombra_resultado: snapshot x resposta real (pulo fora,
-- tempo esgotado = erro, igual ao treino), base do relatorio da sombra
-- e da comparacao previsto x real.
--
-- O que NAO muda
--   * Colunas novas sao anulaveis: linhas antigas ficam com NULL.
--   * private.candidatos_ordem e private.prever_acerto: mesma assinatura
--     e mesma conta. registrar_sombra continua lendo as features de la.
--   * Sem modelo em modo 'sombra' nada e registrado (como antes).
--   * A tabela continua fechada: RLS sem policy + revoke. Nem aluno nem
--     professor leem direto; o professor so ve via RPC (20261206130000).
-- =====================================================================

alter table public.sala_ordem_sombra
  add column if not exists n_hist      int check (n_hist >= 0),
  add column if not exists cold_start  boolean,
  add column if not exists media_turma numeric(6,5) check (media_turma between 0 and 1);

comment on column public.sala_ordem_sombra.n_hist is
  'ADR 0007. Respostas validas do aluno (aluno_proficiencia) no inicio da tentativa.';
comment on column public.sala_ordem_sombra.cold_start is
  'ADR 0007. true = aluno sem historico no inicio da tentativa (partiu da media da turma).';
comment on column public.sala_ordem_sombra.media_turma is
  'ADR 0007. private.media_turma(sala) no inicio da tentativa.';


-- Igual a 20261028120000, com o contexto do snapshot. Nunca levanta erro.
create or replace function private.registrar_sombra(p_jogador_id uuid, p_tentativa int)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_modelo public.modelo_ordem;
  v_n_hist int;
  v_media  numeric;
begin
  select * into v_modelo from public.modelo_ordem where modo = 'sombra';

  if v_modelo.id is null then
    return;
  end if;

  if exists (
       select 1 from public.sala_ordem_sombra
        where jogador_id = p_jogador_id and tentativa = p_tentativa
     ) then
    return;
  end if;

  if private.contar_respostas(p_jogador_id, p_tentativa) > 0 then
    return;
  end if;

  select coalesce(sum(ap.tentativas), 0)::int, private.media_turma(sj.sala_id)
    into v_n_hist, v_media
    from public.sala_jogadores sj
    left join public.aluno_proficiencia ap on ap.player_id = sj.player_id
   where sj.id = p_jogador_id
   group by sj.sala_id;

  insert into public.sala_ordem_sombra (
    jogador_id, tentativa, pergunta_id, modelo_id,
    posicao_ml, posicao_stat, p_ml, p_stat,
    n_hist, cold_start, media_turma
  )
  select p_jogador_id, p_tentativa, x.pergunta_id, v_modelo.id,
         (row_number() over (order by x.p_ml desc, x.pergunta_id) - 1)::int,
         (row_number() over (order by x.d_efetiva, x.pergunta_id) - 1)::int,
         round(x.p_ml, 5),
         round(1 - x.d_efetiva, 5),
         v_n_hist,
         v_n_hist = 0,
         round(v_media, 5)
    from (
      select c.pergunta_id, c.d_efetiva,
             private.prever_acerto(
               v_modelo.coeficientes, c.d_pergunta, c.dificuldade, c.obs_n,
               c.geral, c.taxa_topico, c.tent_topico
             ) as p_ml
        from private.candidatos_ordem(p_jogador_id) c
    ) x
  on conflict do nothing;
exception when others then
  raise warning 'ADR 005 sombra: modelo % falhou: %', v_modelo.versao, sqlerrm;
end;
$$;

revoke all on function private.registrar_sombra(uuid, int) from public, anon, authenticated;


-- Snapshot x resposta real. So respostas validas: pulo nao e acerto nem
-- erro; tempo esgotado ja chega como correta = false. respondida_em vem
-- junto para provar que o snapshot e anterior (criado_em <= respondida_em).
create or replace view private.sombra_resultado as
  with r as (
    select sala_id, jogador_id, tentativa, pergunta_id, correta, respondida_em
      from public.sala_respostas where not pulou
    union all
    select sala_id, jogador_id, tentativa, pergunta_id, correta, respondida_em
      from public.sala_respostas_tentativas where not pulou
  )
  select r.sala_id, s.jogador_id, s.tentativa, s.pergunta_id, s.modelo_id,
         s.p_stat as p_v1,
         s.p_ml   as p_v2,
         s.n_hist, s.cold_start, s.media_turma,
         s.criado_em as previsto_em,
         r.respondida_em,
         case when r.correta then 1 else 0 end as acertou
    from public.sala_ordem_sombra s
    join r on r.jogador_id = s.jogador_id
          and r.tentativa = s.tentativa
          and r.pergunta_id = s.pergunta_id;

comment on view private.sombra_resultado is
  'ADR 0007. Previsao registrada (v1 e v2) x resultado real, so respostas validas. Uso interno (relatorios).';

revoke all on private.sombra_resultado from public, anon, authenticated;
