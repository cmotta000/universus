-- criar_quiz_completo NAO e security definer: ela roda como o proprio
-- professor, para as policies de RLS valerem nos inserts. Entao quem
-- precisa executar o helper e o role `authenticated`, nao o dono da
-- funcao - mesmo caso de private.is_quiz_owner e private.pertence_turma.
--
-- Continua fora do alcance da API: o schema `private` nao esta entre os
-- expostos pelo PostgREST, entao ninguem chama isto por HTTP.
grant execute on function private.normalizar_dificuldade(text) to authenticated;
