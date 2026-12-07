-- Exclusao da propria conta (tela Configuracoes -> Zona de perigo).
--
-- Apagar a linha em auth.users basta: profiles referencia auth.users com
-- ON DELETE CASCADE, e todas as tabelas que apontam para profiles (quizzes,
-- perguntas, turmas, salas, sala_jogadores, tentativas, conquistas,
-- user_settings, personagens_jogador, ...) tambem sao CASCADE.
--
-- O cliente nao pode apagar auth.users (so a service_role), por isso a
-- funcao e SECURITY DEFINER. Ela nao recebe parametro: so apaga quem
-- chamou (auth.uid()), entao nao ha como apontar para a conta de outro.
--
-- Guarda: a cascata dos quizzes do professor apagaria tambem as salas que
-- OUTROS professores abriram com eles (ADR 0006, quiz compartilhado) e,
-- junto, os resultados das turmas deles. E a mesma guarda de excluir_quiz,
-- aplicada a todos os quizzes da conta.

create or replace function public.excluir_minha_conta()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Voce precisa estar logado para excluir a conta.';
  end if;

  if exists (
    select 1
      from quizzes q
      join salas s on s.quiz_id = q.id
     where q.creator_id = v_uid
       and s.host_id <> v_uid
  ) then
    raise exception 'Outros professores abriram salas com quizzes seus. Excluir a conta apagaria os resultados das turmas deles. Fale com o administrador do Universus para transferir esses quizzes antes.';
  end if;

  delete from auth.users where id = v_uid;
end;
$$;

revoke all on function public.excluir_minha_conta() from public, anon;
grant execute on function public.excluir_minha_conta() to authenticated;
