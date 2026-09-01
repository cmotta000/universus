-- Recuperada de supabase_migrations.schema_migrations do projeto remoto,
-- que guarda o SQL de cada migration ja aplicada.

-- O cadastro do app envia os metadados como "nome" e "tipo"; a versao anterior
-- so lia "name"/"role", entao todo mundo virava "Usuario" com papel professor.
create or replace function public.novo_usuario()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_nome text;
  v_tipo text;
begin
  v_nome := coalesce(
    nullif(new.raw_user_meta_data->>'nome', ''),
    nullif(new.raw_user_meta_data->>'name', ''),
    nullif(new.raw_user_meta_data->>'full_name', ''),
    split_part(coalesce(new.email, 'Usuario'), '@', 1)
  );

  v_tipo := lower(coalesce(
    nullif(new.raw_user_meta_data->>'tipo', ''),
    nullif(new.raw_user_meta_data->>'role', ''),
    'aluno'
  ));

  if v_tipo not in ('professor', 'aluno') then
    v_tipo := 'aluno';
  end if;

  insert into public.profiles (id, name, email, role)
  values (new.id, v_nome, new.email, v_tipo)
  on conflict (id) do nothing;

  return new;
end;
$$;
