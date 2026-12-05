#!/usr/bin/env bash
# Backup agendado da stack Compose do Universus (issue #104).
#
# Gera um diretório datado com:
#   postgres.dump      pg_dump -Fc do banco inteiro (app, Auth, Storage metadata)
#   db-config.tar.gz   volume /etc/postgresql-custom
#   storage.tar.gz     bytes dos objetos do Storage
#   env.docker         arquivo privado de ambiente
#   repo-config.tar.gz compose.yaml, docker/ e supabase/ desta versão
#   MANIFEST, SHA256SUMS
# Aplica retenção local e, opcionalmente, envia a cópia para fora da VPS.
#
# Configuração por variáveis de ambiente (ou arquivo em BACKUP_CONFIG):
#   ENV_FILE              arquivo de ambiente do Compose   (padrão: .env.docker)
#   BACKUP_DIR            destino local                    (padrão: ./backups)
#   BACKUP_RETENTION_DAYS apaga backups locais mais velhos (padrão: 7)
#   BACKUP_KEEP_MIN       nunca deixa menos que N backups  (padrão: 3)
#   BACKUP_STOP_WRITERS   1 = para os serviços que gravam durante a cópia
#   BACKUP_RCLONE_REMOTE  ex.: "b2:universus-backups"  (envio via rclone)
#   BACKUP_RSYNC_TARGET   ex.: "user@host:/srv/backups/universus" (via rsync)
#   BACKUP_REMOTE_RETENTION_DAYS retenção no remoto rclone (padrão: 30)
#
# Uso: docker/scripts/backup.sh [--dry-run]
set -euo pipefail
export LC_ALL=C
umask 077

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$repo_root"

if [[ -n "${BACKUP_CONFIG:-}" ]]; then
  # shellcheck disable=SC1090
  source "$BACKUP_CONFIG"
fi

ENV_FILE=${ENV_FILE:-.env.docker}
BACKUP_DIR=${BACKUP_DIR:-$repo_root/backups}
BACKUP_RETENTION_DAYS=${BACKUP_RETENTION_DAYS:-7}
BACKUP_KEEP_MIN=${BACKUP_KEEP_MIN:-3}
BACKUP_STOP_WRITERS=${BACKUP_STOP_WRITERS:-0}
BACKUP_RCLONE_REMOTE=${BACKUP_RCLONE_REMOTE:-}
BACKUP_RSYNC_TARGET=${BACKUP_RSYNC_TARGET:-}
BACKUP_REMOTE_RETENTION_DAYS=${BACKUP_REMOTE_RETENTION_DAYS:-30}
WRITERS=(auth rest functions storage realtime meta studio)

dry_run=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry_run=1 ;;
    -h|--help) sed -n '2,25p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "Argumento desconhecido: $arg" >&2; exit 2 ;;
  esac
done

log() { printf '%s [backup] %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "ERRO: $*" >&2; exit 1; }

for n in "$BACKUP_RETENTION_DAYS" "$BACKUP_KEEP_MIN" "$BACKUP_REMOTE_RETENTION_DAYS"; do
  [[ "$n" =~ ^[0-9]+$ ]] || die "retenção deve ser um inteiro: $n"
done
[[ -f "$ENV_FILE" ]] || die "arquivo de ambiente ausente: $ENV_FILE"
command -v docker >/dev/null || die "docker não encontrado"

compose=(docker compose --env-file "$ENV_FILE")

mkdir -p "$BACKUP_DIR"
exec 9>"$BACKUP_DIR/.lock"
flock -n 9 || die "outro backup já está em execução"

stamp=$(date -u +%Y%m%dT%H%M%SZ)
final="$BACKUP_DIR/universus-$stamp"
work="$BACKUP_DIR/.partial-$stamp"

stopped=0
cleanup() {
  local status=$?
  if [[ $stopped -eq 1 ]]; then
    log "religando serviços"
    "${compose[@]}" --profile tools start "${WRITERS[@]}" >/dev/null 2>&1 || true
  fi
  rm -rf "$work"
  [[ $status -eq 0 ]] || log "backup falhou (status $status)"
}
trap cleanup EXIT

if [[ $dry_run -eq 1 ]]; then
  log "dry-run: destino $final; retenção ${BACKUP_RETENTION_DAYS}d (mínimo $BACKUP_KEEP_MIN)"
  log "dry-run: remoto rclone='${BACKUP_RCLONE_REMOTE:-—}' rsync='${BACKUP_RSYNC_TARGET:-—}'"
  exit 0
fi

"${compose[@]}" exec -T db pg_isready -h 127.0.0.1 -U postgres >/dev/null \
  || die "o serviço db não está pronto"

mkdir -p "$work"

if [[ "$BACKUP_STOP_WRITERS" == 1 ]]; then
  log "parando serviços que gravam: ${WRITERS[*]}"
  stopped=1
  "${compose[@]}" --profile tools stop "${WRITERS[@]}" >/dev/null
fi

log "pg_dump"
"${compose[@]}" exec -T db pg_dump -U postgres -d postgres -Fc > "$work/postgres.dump"
"${compose[@]}" exec -T db pg_restore --list < "$work/postgres.dump" >/dev/null \
  || die "dump gerado não é legível pelo pg_restore"

log "config persistente do banco"
"${compose[@]}" run --rm --no-deps -T --entrypoint /bin/sh db \
  -c 'tar -C /etc/postgresql-custom -czf - .' > "$work/db-config.tar.gz"

log "objetos do Storage"
"${compose[@]}" run --rm --no-deps -T --entrypoint /bin/sh storage \
  -c 'tar -C /var/lib/storage -czf - .' > "$work/storage.tar.gz"

if [[ $stopped -eq 1 ]]; then
  log "religando serviços"
  "${compose[@]}" --profile tools start "${WRITERS[@]}" >/dev/null
  stopped=0
fi

log "ambiente e configuração do repositório"
cp "$ENV_FILE" "$work/env.docker"
tar -czf "$work/repo-config.tar.gz" --exclude='docker/supabase/edge/main' \
  compose.yaml docker supabase/migrations supabase/functions

{
  echo "created_utc=$stamp"
  echo "git_commit=$(git rev-parse HEAD 2>/dev/null || echo unknown)"
  echo "compose_project=$("${compose[@]}" config --format json 2>/dev/null | python3 -c 'import json,sys;print(json.load(sys.stdin)["name"])' 2>/dev/null || echo universus)"
  echo "stopped_writers=$BACKUP_STOP_WRITERS"
} > "$work/MANIFEST"

for f in postgres.dump db-config.tar.gz storage.tar.gz; do
  [[ -s "$work/$f" ]] || die "arquivo vazio: $f"
done
gzip -t "$work/db-config.tar.gz" "$work/storage.tar.gz" "$work/repo-config.tar.gz"
(cd "$work" && sha256sum -- * > SHA256SUMS)

mv "$work" "$final"
log "backup local pronto: $final ($(du -sh "$final" | cut -f1))"

# Retenção local: remove backups mais velhos que N dias, mantendo os
# BACKUP_KEEP_MIN mais recentes mesmo que estejam vencidos.
mapfile -t all < <(find "$BACKUP_DIR" -maxdepth 1 -type d -name 'universus-*' | sort -r)
cutoff=$(date -u -d "-${BACKUP_RETENTION_DAYS} days" +%Y%m%dT%H%M%SZ)
for i in "${!all[@]}"; do
  (( i < BACKUP_KEEP_MIN )) && continue
  name=$(basename "${all[$i]}")
  if [[ "${name#universus-}" < "$cutoff" ]]; then
    log "retenção: removendo $name"
    rm -rf -- "${all[$i]}"
  fi
done
find "$BACKUP_DIR" -maxdepth 1 -type d -name '.partial-*' -mmin +720 -exec rm -rf -- {} +

# Cópia fora da VPS.
if [[ -n "$BACKUP_RCLONE_REMOTE" ]]; then
  command -v rclone >/dev/null || die "BACKUP_RCLONE_REMOTE definido, mas rclone não está instalado"
  log "enviando para $BACKUP_RCLONE_REMOTE"
  rclone copy "$final" "$BACKUP_RCLONE_REMOTE/$(basename "$final")" --immutable
  rclone check "$final" "$BACKUP_RCLONE_REMOTE/$(basename "$final")" --one-way
  rclone delete "$BACKUP_RCLONE_REMOTE" --min-age "${BACKUP_REMOTE_RETENTION_DAYS}d" --rmdirs || \
    log "aviso: falha na retenção remota"
fi
if [[ -n "$BACKUP_RSYNC_TARGET" ]]; then
  command -v rsync >/dev/null || die "BACKUP_RSYNC_TARGET definido, mas rsync não está instalado"
  log "enviando para $BACKUP_RSYNC_TARGET"
  rsync -a --chmod=go-rwx "$final" "$BACKUP_RSYNC_TARGET/"
fi
if [[ -z "$BACKUP_RCLONE_REMOTE$BACKUP_RSYNC_TARGET" ]]; then
  log "aviso: nenhum destino remoto configurado; o backup existe só nesta máquina"
fi

log "concluído"
