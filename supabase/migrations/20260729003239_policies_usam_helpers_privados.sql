-- Recuperada de supabase_migrations.schema_migrations do projeto remoto,
-- que guarda o SQL de cada migration ja aplicada.

-- Recria as policies apontando para private.* e remove as funcoes de public.
drop policy "perguntas_select" on public.perguntas;
create policy "perguntas_select" on public.perguntas for select to authenticated
  using (professor_id = auth.uid() or private.pergunta_em_quiz(id));

drop policy "alternativas_insert" on public.alternativas;
create policy "alternativas_insert" on public.alternativas for insert to authenticated
  with check (private.is_pergunta_owner(pergunta_id));

drop policy "alternativas_update" on public.alternativas;
create policy "alternativas_update" on public.alternativas for update to authenticated
  using (private.is_pergunta_owner(pergunta_id)) with check (private.is_pergunta_owner(pergunta_id));

drop policy "alternativas_delete" on public.alternativas;
create policy "alternativas_delete" on public.alternativas for delete to authenticated
  using (private.is_pergunta_owner(pergunta_id));

drop policy "quiz_perguntas_insert" on public.quiz_perguntas;
create policy "quiz_perguntas_insert" on public.quiz_perguntas for insert to authenticated
  with check (private.is_quiz_owner(quiz_id));

drop policy "quiz_perguntas_update" on public.quiz_perguntas;
create policy "quiz_perguntas_update" on public.quiz_perguntas for update to authenticated
  using (private.is_quiz_owner(quiz_id)) with check (private.is_quiz_owner(quiz_id));

drop policy "quiz_perguntas_delete" on public.quiz_perguntas;
create policy "quiz_perguntas_delete" on public.quiz_perguntas for delete to authenticated
  using (private.is_quiz_owner(quiz_id));

drop policy "quiz_autorizacoes_select" on public.quiz_autorizacoes;
create policy "quiz_autorizacoes_select" on public.quiz_autorizacoes for select to authenticated
  using (aluno_id = auth.uid() or private.is_quiz_owner(quiz_id));

drop policy "quiz_autorizacoes_insert" on public.quiz_autorizacoes;
create policy "quiz_autorizacoes_insert" on public.quiz_autorizacoes for insert to authenticated
  with check (private.is_quiz_owner(quiz_id));

drop policy "quiz_autorizacoes_delete" on public.quiz_autorizacoes;
create policy "quiz_autorizacoes_delete" on public.quiz_autorizacoes for delete to authenticated
  using (private.is_quiz_owner(quiz_id));

drop policy "turmas_select" on public.turmas;
create policy "turmas_select" on public.turmas for select to authenticated
  using (professor_id = auth.uid() or private.pertence_turma(id));

drop policy "turma_alunos_select" on public.turma_alunos;
create policy "turma_alunos_select" on public.turma_alunos for select to authenticated
  using (aluno_id = auth.uid() or private.is_turma_owner(turma_id));

drop policy "turma_alunos_insert" on public.turma_alunos;
create policy "turma_alunos_insert" on public.turma_alunos for insert to authenticated
  with check (aluno_id = auth.uid() or private.is_turma_owner(turma_id));

drop policy "turma_alunos_delete" on public.turma_alunos;
create policy "turma_alunos_delete" on public.turma_alunos for delete to authenticated
  using (aluno_id = auth.uid() or private.is_turma_owner(turma_id));

drop policy "respostas_aluno_select" on public.respostas_aluno;
create policy "respostas_aluno_select" on public.respostas_aluno for select to authenticated
  using (private.attempt_visivel(attempt_id));

drop policy "respostas_aluno_insert" on public.respostas_aluno;
create policy "respostas_aluno_insert" on public.respostas_aluno for insert to authenticated
  with check (private.is_attempt_owner(attempt_id));

drop policy "respostas_aluno_update" on public.respostas_aluno;
create policy "respostas_aluno_update" on public.respostas_aluno for update to authenticated
  using (private.is_attempt_owner(attempt_id)) with check (private.is_attempt_owner(attempt_id));

drop policy "ajudas_utilizadas_select" on public.ajudas_utilizadas;
create policy "ajudas_utilizadas_select" on public.ajudas_utilizadas for select to authenticated
  using (private.attempt_visivel(attempt_id));

drop policy "ajudas_utilizadas_insert" on public.ajudas_utilizadas;
create policy "ajudas_utilizadas_insert" on public.ajudas_utilizadas for insert to authenticated
  with check (private.is_attempt_owner(attempt_id));

drop policy "competicao_turmas_insert" on public.competicao_turmas;
create policy "competicao_turmas_insert" on public.competicao_turmas for insert to authenticated
  with check (private.is_competicao_owner(competicao_id));

drop policy "competicao_turmas_delete" on public.competicao_turmas;
create policy "competicao_turmas_delete" on public.competicao_turmas for delete to authenticated
  using (private.is_competicao_owner(competicao_id));

drop policy "equipes_insert" on public.equipes;
create policy "equipes_insert" on public.equipes for insert to authenticated
  with check (private.is_competicao_owner(competicao_id));

drop policy "equipes_update" on public.equipes;
create policy "equipes_update" on public.equipes for update to authenticated
  using (private.is_competicao_owner(competicao_id)) with check (private.is_competicao_owner(competicao_id));

drop policy "equipes_delete" on public.equipes;
create policy "equipes_delete" on public.equipes for delete to authenticated
  using (private.is_competicao_owner(competicao_id));

drop policy "equipe_membros_insert" on public.equipe_membros;
create policy "equipe_membros_insert" on public.equipe_membros for insert to authenticated
  with check (aluno_id = auth.uid() or private.is_equipe_owner(equipe_id));

drop policy "equipe_membros_delete" on public.equipe_membros;
create policy "equipe_membros_delete" on public.equipe_membros for delete to authenticated
  using (aluno_id = auth.uid() or private.is_equipe_owner(equipe_id));

drop policy "competicao_participantes_insert" on public.competicao_participantes;
create policy "competicao_participantes_insert" on public.competicao_participantes for insert to authenticated
  with check (aluno_id = auth.uid() or private.is_competicao_owner(competicao_id));

drop policy "competicao_participantes_update" on public.competicao_participantes;
create policy "competicao_participantes_update" on public.competicao_participantes for update to authenticated
  using (private.is_competicao_owner(competicao_id)) with check (private.is_competicao_owner(competicao_id));

drop policy "competicao_participantes_delete" on public.competicao_participantes;
create policy "competicao_participantes_delete" on public.competicao_participantes for delete to authenticated
  using (aluno_id = auth.uid() or private.is_competicao_owner(competicao_id));

drop function if exists public.is_quiz_owner(uuid);
drop function if exists public.is_pergunta_owner(uuid);
drop function if exists public.is_turma_owner(uuid);
drop function if exists public.pertence_turma(uuid);
drop function if exists public.is_competicao_owner(uuid);
drop function if exists public.is_equipe_owner(uuid);
drop function if exists public.is_attempt_owner(uuid);
drop function if exists public.attempt_visivel(uuid);
drop function if exists public.pergunta_em_quiz(uuid);

-- novo_usuario e funcao de trigger: nao precisa estar exposta como RPC
revoke all on function public.novo_usuario() from public, anon, authenticated;
