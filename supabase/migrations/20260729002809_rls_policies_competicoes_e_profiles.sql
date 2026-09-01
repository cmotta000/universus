-- Recuperada de supabase_migrations.schema_migrations do projeto remoto,
-- que guarda o SQL de cada migration ja aplicada.

-- COMPETICOES: leitura para autenticados; escrita do professor dono.
create policy "competicoes_select" on public.competicoes for select to authenticated
  using (true);

create policy "competicoes_insert" on public.competicoes for insert to authenticated
  with check (professor_id = auth.uid());

create policy "competicoes_update" on public.competicoes for update to authenticated
  using (professor_id = auth.uid()) with check (professor_id = auth.uid());

create policy "competicoes_delete" on public.competicoes for delete to authenticated
  using (professor_id = auth.uid());

-- COMPETICAO_TURMAS
create policy "competicao_turmas_select" on public.competicao_turmas for select to authenticated
  using (true);

create policy "competicao_turmas_insert" on public.competicao_turmas for insert to authenticated
  with check (public.is_competicao_owner(competicao_id));

create policy "competicao_turmas_delete" on public.competicao_turmas for delete to authenticated
  using (public.is_competicao_owner(competicao_id));

-- EQUIPES
create policy "equipes_select" on public.equipes for select to authenticated
  using (true);

create policy "equipes_insert" on public.equipes for insert to authenticated
  with check (public.is_competicao_owner(competicao_id));

create policy "equipes_update" on public.equipes for update to authenticated
  using (public.is_competicao_owner(competicao_id)) with check (public.is_competicao_owner(competicao_id));

create policy "equipes_delete" on public.equipes for delete to authenticated
  using (public.is_competicao_owner(competicao_id));

-- EQUIPE_MEMBROS
create policy "equipe_membros_select" on public.equipe_membros for select to authenticated
  using (true);

create policy "equipe_membros_insert" on public.equipe_membros for insert to authenticated
  with check (aluno_id = auth.uid() or public.is_equipe_owner(equipe_id));

create policy "equipe_membros_delete" on public.equipe_membros for delete to authenticated
  using (aluno_id = auth.uid() or public.is_equipe_owner(equipe_id));

-- COMPETICAO_PARTICIPANTES
create policy "competicao_participantes_select" on public.competicao_participantes for select to authenticated
  using (true);

create policy "competicao_participantes_insert" on public.competicao_participantes for insert to authenticated
  with check (aluno_id = auth.uid() or public.is_competicao_owner(competicao_id));

create policy "competicao_participantes_update" on public.competicao_participantes for update to authenticated
  using (public.is_competicao_owner(competicao_id)) with check (public.is_competicao_owner(competicao_id));

create policy "competicao_participantes_delete" on public.competicao_participantes for delete to authenticated
  using (aluno_id = auth.uid() or public.is_competicao_owner(competicao_id));

-- PROFILES: alem do proprio perfil, autenticados leem nome/nivel/xp dos outros (ranking, autor do quiz).
create policy "profiles_select_autenticados" on public.profiles for select to authenticated
  using (true);
