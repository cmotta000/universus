#!/usr/bin/env bash
# =====================================================================
# Universus - deploy na VPS (ADR 0009). Rodar NA VPS, na pasta que o CD
# sincroniza (~/universus): compose.yaml + compose.vps.yaml, docker/,
# supabase/migrations, supabase/functions e scripts/.
#
#   scripts/deploy-vps.sh                              # ultima imagem do front
#   UNIVERSUS_TAG=sha-<commit> scripts/deploy-vps.sh   # versao fixa / rollback
#
# Primeira vez: python3 docker/scripts/setup-env.py --dominio SEU_DOMINIO
# (gera .env.docker com segredos proprios, chmod 600). O script nunca
# imprime o .env.docker.
#
# Passos: pull -> banco no ar -> backup (se ja houver dados) -> migrations
# pendentes (ledger supabase_migrations) -> stack inteira -> smoke.
# =====================================================================
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE=${ENV_FILE:-.env.docker}
if [[ ! -f "$ENV_FILE" ]]; then
  echo "falta $ENV_FILE: rode  python3 docker/scripts/setup-env.py --dominio SEU_DOMINIO" >&2
  exit 1
fi
DOMINIO=$(grep -E '^DOMINIO=' "$ENV_FILE" | cut -d= -f2-)
: "${DOMINIO:?$ENV_FILE sem DOMINIO: gere com setup-env.py --dominio}"
export UNIVERSUS_TAG="${UNIVERSUS_TAG:-latest}"

COMPOSE=(docker compose --env-file "$ENV_FILE" -f compose.yaml -f compose.vps.yaml --profile frontend)

echo "== front: luismotta19/universus-web-producao:$UNIVERSUS_TAG  dominio: $DOMINIO"
"${COMPOSE[@]}" config --quiet
[[ "${PULL:-1}" == 1 ]] && "${COMPOSE[@]}" pull --quiet   # PULL=0: so imagens locais (teste)

echo "== banco"
"${COMPOSE[@]}" up -d --wait --wait-timeout 180 db

# Backup antes de mexer no schema (so se o banco ja tem usuarios).
usuarios=$("${COMPOSE[@]}" exec -T db psql -U postgres -tAc "select count(*) from auth.users" 2>/dev/null || echo 0)
if [[ "${usuarios//[[:space:]]/}" != 0 && -x docker/scripts/backup.sh && "${PULAR_BACKUP:-0}" != 1 ]]; then
  echo "== backup antes das migrations ($usuarios usuarios)"
  # BACKUP_CONFIG (ex.: /etc/universus/backup.env, com o destino fora da
  # VPS) e opcional: sem ele o backup fica so em ./backups.
  cfg="${BACKUP_CONFIG:-}"
  [[ -n "$cfg" && ! -f "$cfg" ]] && { echo "   (sem $cfg: backup so local)"; cfg=""; }
  ENV_FILE="$ENV_FILE" BACKUP_CONFIG="$cfg" docker/scripts/backup.sh
fi

echo "== migrations pendentes"
"${COMPOSE[@]}" run --rm migrate

echo "== stack"
"${COMPOSE[@]}" up -d --wait --wait-timeout 300 --remove-orphans
# O codigo das Edge Functions vem por volume: o container so le a versao
# nova ao ser recriado (e, se a pasta tiver sido trocada, a montagem antiga
# fica vazia e as funcoes respondem 503).
"${COMPOSE[@]}" up -d --wait --wait-timeout 120 --force-recreate functions
"${COMPOSE[@]}" ps

# O primeiro certificado pode levar alguns segundos para sair.
sleep 5
echo "== smoke"
INSEGURO=""
[[ "$DOMINIO" == localhost ]] && INSEGURO="--inseguro"
scripts/smoke-vps.sh "https://$DOMINIO" $INSEGURO
