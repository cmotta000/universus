# Postgres do Supabase ja com o schema do Universus.
#
# A imagem oficial cria roles, schemas auth/storage/realtime etc. no
# primeiro boot (docker-entrypoint-initdb.d/migrate.sh). Este Dockerfile
# acrescenta dois passos, que rodam DEPOIS dela, em ordem alfabetica:
#
#   /etc/postgresql.schema.sql   o mesmo SQL que a Supabase CLI injeta
#                                (senhas dos roles, jwt_secret, hooks)
#   zz-universus.sh              as migrations de supabase/migrations
#
# Tudo isso so roda com o volume de dados VAZIO. Com dados existentes o
# Postgres pula o init inteiro. Nenhum dado vai dentro da imagem.
#
# Build (contexto = raiz do repositorio):
#   docker build -f docker/supabase/db/Dockerfile -t luismotta19/universus-supabase-db:v1supa .

FROM public.ecr.aws/supabase/postgres:17.11.0.003

COPY docker/supabase/db/postgresql.schema.sql /etc/postgresql.schema.sql
COPY supabase/migrations/ /docker-entrypoint-initdb.d/universus-migrations/
COPY docker/supabase/db/zz-universus.sh /docker-entrypoint-initdb.d/zz-universus.sh

CMD ["postgres", "-D", "/etc/postgresql"]
