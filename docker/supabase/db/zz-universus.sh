#!/bin/sh
# Aplica as migrations do Universus no primeiro boot do banco.
#
# Roda depois do migrate.sh da imagem oficial (ordem alfabetica do
# docker-entrypoint-initdb.d). Usa o role `postgres`, o mesmo com que a
# Supabase CLI aplica migrations, e registra cada uma na tabela que a
# CLI usa - assim `supabase migration list --db-url ...` reconhece o
# banco como em dia.
set -eu

export PGHOST="${POSTGRES_HOST:-/var/run/postgresql}"
export PGDATABASE="${POSTGRES_DB:-postgres}"
export PGPASSWORD="${POSTGRES_PASSWORD:-}"

dir="/docker-entrypoint-initdb.d/universus-migrations"

psql -v ON_ERROR_STOP=1 --no-password --no-psqlrc -U postgres <<'EOSQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text not null primary key,
  statements text[],
  name text
);
EOSQL

for sql in "$dir"/*.sql; do
	arquivo=$(basename "$sql" .sql)
	versao=${arquivo%%_*}
	nome=${arquivo#*_}
	echo "$0: migration $arquivo"
	psql -v ON_ERROR_STOP=1 --no-password --no-psqlrc -U postgres -f "$sql"
	psql -v ON_ERROR_STOP=1 --no-password --no-psqlrc -U postgres \
		-v versao="$versao" -v nome="$nome" <<'EOSQL'
insert into supabase_migrations.schema_migrations (version, name)
values (:'versao', :'nome') on conflict (version) do nothing;
EOSQL
done
