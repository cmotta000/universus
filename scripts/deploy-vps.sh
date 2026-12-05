#!/usr/bin/env bash
# =====================================================================
# Universus - deploy na VPS (rodar NA VPS, na pasta com
# docker-compose.prod.yml, docker/caddy/Caddyfile e scripts/).
#
#   DOMINIO=universus.exemplo.com.br scripts/deploy-vps.sh
#   DOMINIO=... UNIVERSUS_TAG=sha-<commit> scripts/deploy-vps.sh   # versao fixa / rollback
#
# Sem segredos: a imagem do front ja traz so a URL e a anon key do
# Supabase (publicas por desenho). Pre-requisitos: Docker + compose
# plugin, DNS do dominio apontando para a VPS, portas 80/443 abertas.
# =====================================================================
set -euo pipefail

: "${DOMINIO:?defina DOMINIO, ex.: DOMINIO=universus.exemplo.com.br}"
export DOMINIO UNIVERSUS_TAG="${UNIVERSUS_TAG:-latest}"
COMPOSE=(docker compose -f docker-compose.prod.yml)

echo "== imagem: luismotta19/universus-web-producao:$UNIVERSUS_TAG  dominio: $DOMINIO"
"${COMPOSE[@]}" pull
"${COMPOSE[@]}" up -d --remove-orphans

echo "== aguardando o front ficar saudavel"
for _ in $(seq 1 30); do
  estado=$(docker inspect --format '{{.State.Health.Status}}' "$("${COMPOSE[@]}" ps -q web)" 2>/dev/null || echo "?")
  [[ "$estado" == healthy ]] && break
  sleep 2
done
"${COMPOSE[@]}" ps

# O primeiro certificado pode levar alguns segundos para sair.
sleep 5
echo "== smoke"
"$(dirname "$0")/smoke-vps.sh" "https://$DOMINIO"
