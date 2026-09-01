-- Recuperada de supabase_migrations.schema_migrations do projeto remoto,
-- que guarda o SQL de cada migration ja aplicada.

CREATE OR REPLACE FUNCTION public.novo_usuario()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
  INSERT INTO public.profiles (id, name, email, role)
  VALUES (
    new.id,
    COALESCE(new.raw_user_meta_data->>'name', new.raw_user_meta_data->>'full_name', 'Usuario'),
    new.email,
    COALESCE(new.raw_user_meta_data->>'role', 'professor')
  );
  RETURN new;
END;
$function$;
