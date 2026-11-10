#!/bin/sh
# Uses the ledger already populated by supabase-db-v1supa on its first boot.
# One PostgreSQL session holds the lock across all per-migration transactions.
set -eu
export LC_ALL=C

migrations_dir=${MIGRATIONS_DIR:-/migrations}
if [ ! -d "$migrations_dir" ]; then
  echo "Migration directory is missing: $migrations_dir" >&2
  exit 1
fi
case "$migrations_dir" in
  *[!a-zA-Z0-9_./-]*) echo 'Migration directory contains unsupported characters.' >&2; exit 1 ;;
esac

migration_plan=$(mktemp)
trap 'rm -f "$migration_plan"' EXIT HUP INT TERM
cat > "$migration_plan" <<'SQL'
\set ON_ERROR_STOP on
select pg_advisory_lock(hashtextextended('universus/docker/migrations', 0));
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key,
  statements text[],
  name text
);
SQL

found=0
for migration in "$migrations_dir"/*.sql; do
  [ -f "$migration" ] || continue
  found=1
  filename=${migration##*/}
  version=${filename%%_*}
  name=${filename#*_}
  name=${name%.sql}
  case "$filename" in
    *[!a-zA-Z0-9_.-]*) echo "Unsupported migration filename: $filename" >&2; exit 1 ;;
  esac
  case "$version" in
    ''|*[!0-9]*) echo "Invalid migration version: $filename" >&2; exit 1 ;;
  esac
  if [ "${#version}" -ne 14 ] || [ "$filename" = "$version" ]; then
    echo "Expected a 14-digit version followed by an underscore: $filename" >&2
    exit 1
  fi
  cat >> "$migration_plan" <<SQL
select exists(select 1 from supabase_migrations.schema_migrations where version = '$version') as already_applied \gset
\if :already_applied
\echo Skipping $filename
\else
\echo Applying $filename
begin;
\i '$migration'
insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$name');
commit;
\endif
SQL
done

if [ "$found" -eq 0 ]; then
  echo "No SQL migration files found in $migrations_dir" >&2
  exit 1
fi
cat >> "$migration_plan" <<'SQL'
notify pgrst, 'reload schema';
select pg_advisory_unlock(hashtextextended('universus/docker/migrations', 0));
SQL
psql -X --set=ON_ERROR_STOP=1 --file="$migration_plan"
