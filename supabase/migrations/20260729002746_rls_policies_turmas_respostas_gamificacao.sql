-- Recuperada de supabase_migrations.schema_migrations do projeto remoto,
-- que guarda o SQL de cada migration ja aplicada.

-- TURMAS
create policy "turmas_select" on public.turmas for select to authenticated
  using (professor_id = auth.uid() or public.pertence_turma(id));

create policy "turmas_insert" on public.turmas for insert to authenticated
  with check (professor_id = auth.uid());

create policy "turmas_update" on public.turmas for update to authenticated
  using (professor_id = auth.uid()) with check (professor_id = auth.uid());

create policy "turmas_delete" on public.turmas for delete to authenticated
  using (professor_id = auth.uid());

-- TURMA_ALUNOS: professor gerencia; aluno pode entrar/sair e ver o proprio vinculo.
create policy "turma_alunos_select" on public.turma_alunos for select to authenticated
  using (aluno_id = auth.uid() or public.is_turma_owner(turma_id));

create policy "turma_alunos_insert" on public.turma_alunos for insert to authenticated
  with check (aluno_id = auth.uid() or public.is_turma_owner(turma_id));

create policy "turma_alunos_delete" on public.turma_alunos for delete to authenticated
  using (aluno_id = auth.uid() or public.is_turma_owner(turma_id));

-- RESPOSTAS_ALUNO: gravadas pelo dono da tentativa; lidas por ele e pelo dono do quiz.
create policy "respostas_aluno_select" on public.respostas_aluno for select to authenticated
  using (public.attempt_visivel(attempt_id));

create policy "respostas_aluno_insert" on public.respostas_aluno for insert to authenticated
  with check (public.is_attempt_owner(attempt_id));

create policy "respostas_aluno_update" on public.respostas_aluno for update to authenticated
  using (public.is_attempt_owner(attempt_id)) with check (public.is_attempt_owner(attempt_id));

-- AJUDAS_UTILIZADAS
create policy "ajudas_utilizadas_select" on public.ajudas_utilizadas for select to authenticated
  using (public.attempt_visivel(attempt_id));

create policy "ajudas_utilizadas_insert" on public.ajudas_utilizadas for insert to authenticated
  with check (public.is_attempt_owner(attempt_id));

-- CATALOGOS: leitura para todos os autenticados; escrita apenas via painel/service_role.
create policy "itens_cosmeticos_select" on public.itens_cosmeticos for select to authenticated
  using (true);

create policy "conquistas_select" on public.conquistas for select to authenticated
  using (true);

-- INVENTARIO / CONQUISTAS DO USUARIO
create policy "inventario_usuario_select" on public.inventario_usuario for select to authenticated
  using (profile_id = auth.uid());

create policy "inventario_usuario_insert" on public.inventario_usuario for insert to authenticated
  with check (profile_id = auth.uid());

create policy "inventario_usuario_delete" on public.inventario_usuario for delete to authenticated
  using (profile_id = auth.uid());

create policy "usuario_conquistas_select" on public.usuario_conquistas for select to authenticated
  using (profile_id = auth.uid());

create policy "usuario_conquistas_insert" on public.usuario_conquistas for insert to authenticated
  with check (profile_id = auth.uid());
