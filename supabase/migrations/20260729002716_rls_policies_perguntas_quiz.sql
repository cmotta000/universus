-- Recuperada de supabase_migrations.schema_migrations do projeto remoto,
-- que guarda o SQL de cada migration ja aplicada.

-- PERGUNTAS: o professor gerencia as proprias; qualquer autenticado le as que estao em algum quiz.
create policy "perguntas_select" on public.perguntas for select to authenticated
  using (professor_id = auth.uid() or public.pergunta_em_quiz(id));

create policy "perguntas_insert" on public.perguntas for insert to authenticated
  with check (professor_id = auth.uid());

create policy "perguntas_update" on public.perguntas for update to authenticated
  using (professor_id = auth.uid()) with check (professor_id = auth.uid());

create policy "perguntas_delete" on public.perguntas for delete to authenticated
  using (professor_id = auth.uid());

-- ALTERNATIVAS: seguem a visibilidade da pergunta.
create policy "alternativas_select" on public.alternativas for select to authenticated
  using (exists (select 1 from public.perguntas p where p.id = pergunta_id));

create policy "alternativas_insert" on public.alternativas for insert to authenticated
  with check (public.is_pergunta_owner(pergunta_id));

create policy "alternativas_update" on public.alternativas for update to authenticated
  using (public.is_pergunta_owner(pergunta_id)) with check (public.is_pergunta_owner(pergunta_id));

create policy "alternativas_delete" on public.alternativas for delete to authenticated
  using (public.is_pergunta_owner(pergunta_id));

-- QUIZ_PERGUNTAS: leitura livre (quizzes ja sao publicos); escrita so do dono do quiz.
create policy "quiz_perguntas_select" on public.quiz_perguntas for select to authenticated
  using (true);

create policy "quiz_perguntas_insert" on public.quiz_perguntas for insert to authenticated
  with check (public.is_quiz_owner(quiz_id));

create policy "quiz_perguntas_update" on public.quiz_perguntas for update to authenticated
  using (public.is_quiz_owner(quiz_id)) with check (public.is_quiz_owner(quiz_id));

create policy "quiz_perguntas_delete" on public.quiz_perguntas for delete to authenticated
  using (public.is_quiz_owner(quiz_id));

-- QUIZ_AUTORIZACOES: dono do quiz libera; aluno enxerga a propria autorizacao.
create policy "quiz_autorizacoes_select" on public.quiz_autorizacoes for select to authenticated
  using (aluno_id = auth.uid() or public.is_quiz_owner(quiz_id));

create policy "quiz_autorizacoes_insert" on public.quiz_autorizacoes for insert to authenticated
  with check (public.is_quiz_owner(quiz_id));

create policy "quiz_autorizacoes_delete" on public.quiz_autorizacoes for delete to authenticated
  using (public.is_quiz_owner(quiz_id));

-- TABELAS_PREMIACAO: do professor; visiveis quando ligadas a um quiz.
create policy "tabelas_premiacao_select" on public.tabelas_premiacao for select to authenticated
  using (professor_id = auth.uid() or exists (select 1 from public.quizzes q where q.tabela_premiacao_id = id));

create policy "tabelas_premiacao_insert" on public.tabelas_premiacao for insert to authenticated
  with check (professor_id = auth.uid());

create policy "tabelas_premiacao_update" on public.tabelas_premiacao for update to authenticated
  using (professor_id = auth.uid()) with check (professor_id = auth.uid());

create policy "tabelas_premiacao_delete" on public.tabelas_premiacao for delete to authenticated
  using (professor_id = auth.uid());
