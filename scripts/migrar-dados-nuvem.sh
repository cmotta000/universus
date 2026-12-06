#!/usr/bin/env bash
# =====================================================================
# Universus - migra os DADOS do Supabase em nuvem para a stack da VPS
# (ADR 0009). Roda UMA vez, NA VPS, por quem administra a producao.
#
#   scripts/migrar-dados-nuvem.sh            # pede a URL do banco da nuvem
#
# Na nuvem so LE (pg_dump / \copy). Na VPS, em UMA transacao:
#   esvazia public.* e auth.users/identities (seeds das migrations
#   incluidos) -> carrega os dados da nuvem -> confere as contagens.
# Qualquer erro = rollback; o banco da VPS fica como estava.
#
# Pre-requisitos:
#   - stack da VPS no ar (scripts/deploy-vps.sh) e SEM usuarios ainda;
#   - toda migration da nuvem aplicada na VPS (a VPS pode estar a frente)
#     e nenhuma tabela de public so na nuvem (o script confere os dois);
#   - URL do banco da nuvem: Dashboard > Connect > "Session pooler"
#     (IPv4, porta 5432). A conexao direta db.<ref>.supabase.co e so IPv6.
#
# A URL (com senha) e lida sem eco, passada ao container pelo ambiente
# e nunca gravada nem impressa. Faca o login Google apontar para a VPS
# so depois desta migracao (ADR 0009, passo a passo).
# =====================================================================
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE=${ENV_FILE:-.env.docker}
COMPOSE=(docker compose --env-file "$ENV_FILE" -f compose.yaml -f compose.vps.yaml --profile frontend)
psql_vps() { "${COMPOSE[@]}" exec -T db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -X "$@"; }
psql_nuvem() { "${COMPOSE[@]}" exec -T -e NUVEM_DB_URL db sh -c 'psql "$NUVEM_DB_URL" -v ON_ERROR_STOP=1 -X "$@"' psql "$@"; }

if [[ -z "${NUVEM_DB_URL:-}" ]]; then
  read -r -s -p "URL do banco da nuvem (Session pooler, com senha): " NUVEM_DB_URL; echo
fi
export NUVEM_DB_URL
[[ "$NUVEM_DB_URL" == postgres* ]] || { echo "URL invalida (esperado postgresql://...)" >&2; exit 2; }

trabalho=$(mktemp -d); trap 'rm -rf "$trabalho"' EXIT
chmod 700 "$trabalho"

echo "== 1/5 conferindo os dois lados"
ledger="select version from supabase_migrations.schema_migrations order by 1"
psql_nuvem -tAc "$ledger" | sed '/^$/d' > "$trabalho/mig_nuvem"
psql_vps -tAc "$ledger" | sed '/^$/d' > "$trabalho/mig_vps"
echo "   migrations  nuvem=$(wc -l < "$trabalho/mig_nuvem") (ultima $(tail -1 "$trabalho/mig_nuvem"))" \
     " vps=$(wc -l < "$trabalho/mig_vps") (ultima $(tail -1 "$trabalho/mig_vps"))"
# A VPS pode estar A FRENTE (migrations aditivas: os dados antigos cabem no
# schema novo). O contrario nao: o dump traria tabelas/colunas que nao existem.
faltam=$(comm -23 "$trabalho/mig_nuvem" "$trabalho/mig_vps" | paste -sd' ' -)
if [[ -n "$faltam" ]]; then
  echo "A VPS nao tem migrations que a nuvem tem: $faltam. Faca o deploy antes (nada foi alterado)." >&2; exit 1
fi
a_frente=$(comm -13 "$trabalho/mig_nuvem" "$trabalho/mig_vps" | paste -sd' ' -)
[[ -n "$a_frente" ]] && echo "   so na VPS (aditivas, ok): $a_frente"
# Tabela de public que so existe na nuvem (criada fora das migrations)
# quebraria a carga no meio: recusa antes de parar qualquer servico.
tabs="select tablename from pg_tables where schemaname = 'public' order by 1"
so_nuvem=$(comm -23 <(psql_nuvem -tAc "$tabs" | sed '/^$/d') <(psql_vps -tAc "$tabs" | sed '/^$/d') | paste -sd' ' -)
if [[ -n "$so_nuvem" ]]; then
  echo "Tabelas so na nuvem, fora das migrations: $so_nuvem. Crie uma migration para elas (nada foi alterado)." >&2; exit 1
fi
n_vps=$(psql_vps -tAc "select count(*) from auth.users")
if [[ "$n_vps" != 0 && "${FORCAR:-0}" != 1 ]]; then
  echo "A VPS ja tem $n_vps usuarios: recusei para nao sobrescrever (FORCAR=1 apaga e recarrega)." >&2; exit 1
fi

echo "== 2/5 lendo a nuvem (somente leitura)"
# public: pg_dump so de dados (as tabelas ja existem pelas migrations).
"${COMPOSE[@]}" exec -T -e NUVEM_DB_URL db sh -c \
  'pg_dump "$NUVEM_DB_URL" --data-only --schema=public --no-owner --no-privileges --no-comments' \
  > "$trabalho/public.sql"
# auth: so usuarios e identidades (Google), e so as colunas que existem
# nos dois lados (a versao do Auth da nuvem pode ter colunas a mais).
for tabela in users identities; do
  cols_vps=$(psql_vps -tAc "select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_schema='auth' and table_name='$tabela' and is_generated='NEVER'")
  cols_nuvem=$(psql_nuvem -tAc "select string_agg(column_name, ',') from information_schema.columns where table_schema='auth' and table_name='$tabela'")
  comuns=$(comm -12 <(tr , '\n' <<<"$cols_vps" | sort) <(tr , '\n' <<<"$cols_nuvem" | sort) | paste -sd, -)
  # mantem a ordem da VPS
  cols=$(tr , '\n' <<<"$cols_vps" | grep -Fxf <(tr , '\n' <<<"$comuns") | paste -sd, -)
  echo "$cols" > "$trabalho/$tabela.cols"
  psql_nuvem -c "\\copy (select $cols from auth.$tabela) to stdout" > "$trabalho/$tabela.copy"
  echo "   auth.$tabela: $(wc -l < "$trabalho/$tabela.copy") linhas"
done
contagem_sql="select (select count(*) from auth.users)||' usuarios, '||(select count(*) from public.profiles)||' perfis, '||(select count(*) from public.sala_respostas)||' respostas'"
c_nuvem=$(psql_nuvem -tAc "$contagem_sql")
echo "   nuvem: $c_nuvem"

echo "== 3/5 parando quem escreve no banco"
"${COMPOSE[@]}" stop auth rest functions storage realtime >/dev/null
# Se a carga falhar, a transacao volta atras: religa os servicos mesmo assim,
# para o site nao ficar sem Auth/API (aconteceu em 2026-12-06).
trap 'rm -rf "$trabalho"; "${COMPOSE[@]}" up -d --wait --wait-timeout 300 >/dev/null || true' EXIT

echo "== 4/5 carregando na VPS (uma transacao)"
{
  echo "begin;"
  echo "set session_replication_role = replica;"
  echo "do \$\$ declare t text; begin"
  echo "  select string_agg(format('%I.%I', schemaname, tablename), ', ') into t from pg_tables where schemaname = 'public';"
  echo "  execute 'truncate ' || t || ', auth.identities, auth.users cascade';"
  echo "end \$\$;"
  for tabela in users identities; do
    echo "copy auth.$tabela ($(cat "$trabalho/$tabela.cols")) from stdin;"
    cat "$trabalho/$tabela.copy"
    echo '\.'
  done
  # o dump abre com SETs proprios (search_path vazio etc.): isola em um bloco
  grep -vE '^(SET transaction_timeout|\\restrict|\\unrestrict)' "$trabalho/public.sql"
  echo "set session_replication_role = origin;"
  echo "commit;"
} > "$trabalho/carga.sql"
psql_vps -q < "$trabalho/carga.sql" > /dev/null

echo "== 5/5 conferindo e religando"
trap 'rm -rf "$trabalho"' EXIT   # a carga deu certo: o up abaixo basta
c_vps=$(psql_vps -tAc "$contagem_sql")
echo "   nuvem: $c_nuvem"
echo "   vps:   $c_vps"
"${COMPOSE[@]}" up -d --wait --wait-timeout 300 >/dev/null
if [[ "$c_nuvem" == "$c_vps" ]]; then echo "RESULTADO: dados migrados e conferidos"; exit 0; fi
echo "RESULTADO: contagens diferentes - confira antes de virar o DNS/Google" >&2; exit 1
