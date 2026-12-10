#!/usr/bin/env bash
# Exporta as respostas de producao (banco da VPS, ADR 0009) para o CSV que
# o treino le com --csv. O Postgres da VPS nao publica porta, entao a
# consulta roda la dentro (docker compose exec), em transacao so leitura,
# e so o CSV volta por SSH.
#
# Uso (na raiz do repo):
#   VPS=deploy@<ip> ml/exportar_eventos_vps.sh
#   SSH_CHAVE=~/.ssh/minha_chave VPS=deploy@<ip> ml/exportar_eventos_vps.sh
#
# Saida: ml/dados/producao/eventos_universus.csv (fora do git: .gitignore).
# Depois:
#   python -I ml/treinar_modelo_ordem.py --csv ml/dados/producao/eventos_universus.csv --fonte db

set -euo pipefail

: "${VPS:?Defina VPS=usuario@host da VPS de producao}"
SAIDA="${SAIDA:-ml/dados/producao/eventos_universus.csv}"
CONSULTA="ml/consultas/exportar_eventos.sql"

ssh_args=(-o BatchMode=yes -o ConnectTimeout=30)
if [[ -n "${SSH_CHAVE:-}" ]]; then
  ssh_args+=(-i "$SSH_CHAVE" -o IdentitiesOnly=yes)
fi

[[ -f "$CONSULTA" ]] || { echo "Rode na raiz do repositorio (nao achei $CONSULTA)." >&2; exit 1; }
mkdir -p "$(dirname "$SAIDA")"

# Grava num temporario e so troca no fim: um SSH que cai no meio nao deixa
# um CSV pela metade no lugar do bom.
tmp="$(mktemp "${SAIDA}.XXXX")"
trap 'rm -f "$tmp"' EXIT

ssh "${ssh_args[@]}" "$VPS" \
  "cd ~/universus && docker compose --env-file .env.docker -f compose.yaml -f compose.vps.yaml \
     exec -T -e PGOPTIONS='-c default_transaction_read_only=on' db \
     psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 -f -" \
  < "$CONSULTA" > "$tmp"

cabecalho="sessao,aluno,turma,questao,topico,rotulo,acertou,pulou,conceito,dificuldade_ia"
if [[ "$(head -1 "$tmp" | tr -d '\r')" != "$cabecalho" ]]; then
  echo "Saida inesperada (cabecalho diferente). Nada foi gravado em $SAIDA:" >&2
  head -5 "$tmp" >&2
  exit 1
fi

mv "$tmp" "$SAIDA"
trap - EXIT

linhas=$(($(wc -l < "$SAIDA") - 1))
validas=$(awk -F, 'NR > 1 && $8 == 0' "$SAIDA" | wc -l)
echo "Exportado: $SAIDA"
echo "  eventos: $linhas (validos, sem pulo: $validas; o treino exige >= 500)"
