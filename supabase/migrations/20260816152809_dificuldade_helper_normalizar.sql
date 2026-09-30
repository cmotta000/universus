create or replace function private.normalizar_dificuldade(p_texto text)
returns text
language sql
immutable
set search_path = pg_temp
as $$
  select nullif(
    initcap(
      btrim(
        translate(lower(coalesce(p_texto, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
      )
    ),
    ''
  )
$$;

revoke all on function private.normalizar_dificuldade(text) from public, anon, authenticated;
