#!/usr/bin/env bash
# =====================================================================
# Universus - smoke test da VPS (SOMENTE LEITURA: so GET/HEAD/OPTIONS).
#
#   scripts/smoke-vps.sh https://universus.exemplo.com.br
#   scripts/smoke-vps.sh https://localhost --inseguro   # cert local (teste)
#
# Imprime OK/FALHA por teste e sai com codigo != 0 se algo falhar.
# Precisa so de bash e curl.
# =====================================================================
set -u

URL="${1:-}"
INSEGURO="${2:-}"
if [[ -z "$URL" || "$URL" != https://* ]]; then
  echo "uso: $0 https://seu-dominio [--inseguro]" >&2
  exit 2
fi
URL="${URL%/}"
HOST="${URL#https://}"
HOST="${HOST%%/*}"

CURL=(curl -sS --max-time 20)
[[ "$INSEGURO" == "--inseguro" ]] && CURL+=(-k)

falhas=0
ok()    { printf '  OK     %s\n' "$1"; }
falha() { printf '  FALHA  %s  (%s)\n' "$1" "$2"; falhas=$((falhas + 1)); }
cabecalho() { grep -i "^$2:" <<<"$1" | head -1 | tr -d '\r'; }

echo "Smoke da VPS: $URL"

# 1. HTTPS com certificado valido (sem --inseguro o curl valida a cadeia)
if "${CURL[@]}" -o /dev/null "$URL/healthz"; then
  if [[ "$INSEGURO" == "--inseguro" ]]; then ok "HTTPS responde (certificado NAO validado: --inseguro)"
  else ok "HTTPS com certificado valido"; fi
else
  falha "HTTPS com certificado valido" "curl falhou em $URL"
fi

# 2. HTTP redireciona para HTTPS
loc=$("${CURL[@]}" -o /dev/null -w '%{http_code} %{redirect_url}' "http://$HOST/" 2>/dev/null)
if [[ "$loc" =~ ^30[1278]\ https:// ]]; then ok "HTTP -> HTTPS ($loc)"; else falha "HTTP -> HTTPS" "veio '$loc'"; fi

# 3. Paginas: raiz, healthz e fallback de SPA
for caminho in / /healthz /dashboard/ranking; do
  st=$("${CURL[@]}" -o /dev/null -w '%{http_code}' "$URL$caminho")
  if [[ "$st" == 200 ]]; then ok "GET $caminho = 200"; else falha "GET $caminho = 200" "HTTP $st"; fi
done

# 4. Cabecalhos de seguranca e cache do index.html
h=$("${CURL[@]}" -I "$URL/")
for nome in X-Content-Type-Options X-Frame-Options Referrer-Policy Strict-Transport-Security; do
  v=$(cabecalho "$h" "$nome")
  if [[ -n "$v" ]]; then ok "cabecalho $v"; else falha "cabecalho $nome" "ausente"; fi
done
cc=$(cabecalho "$h" Cache-Control)
if grep -qiE 'no-cache|no-store|max-age=0' <<<"$cc"; then ok "index.html sem cache ($cc)"
else falha "index.html sem cache" "Cache-Control: '${cc:-ausente}'"; fi

# 5. Assets com cache longo; bundle sem segredo e apontando para o Supabase
html=$("${CURL[@]}" "$URL/")
mapfile -t assets < <(grep -oE '/assets/[^"]+\.js' <<<"$html" | sort -u)
if [[ ${#assets[@]} -eq 0 ]]; then
  falha "assets JS no index.html" "nenhum /assets/*.js encontrado"
else
  ah=$("${CURL[@]}" -I "$URL${assets[0]}")
  acc=$(cabecalho "$ah" Cache-Control)
  if grep -q 'max-age=31536000' <<<"$acc"; then ok "asset com cache longo ($acc)"
  else falha "asset com cache longo" "Cache-Control: '${acc:-ausente}'"; fi

  bundle=""
  for a in "${assets[@]}"; do bundle+=$("${CURL[@]}" "$URL$a"); done
  if grep -q 'service_role' <<<"$bundle"; then falha "bundle sem service_role" "encontrado no JS"
  else ok "bundle sem service_role"; fi
  # Valores de chave, nao o nome: o supabase-js tem a string literal
  # `sb_secret_` (checagem de prefixo) no proprio codigo.
  if grep -qE 'sb_secret_[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{20,}' <<<"$bundle"; then
    falha "bundle sem chave secreta" "chave sb_secret_/Anthropic (sk-ant-) no JS"
  else ok "bundle sem chave secreta (sb_secret_..., sk-ant-... da Anthropic)"; fi
  # ADR 0009: a API e o proprio dominio (Caddy -> kong).
  if grep -qF "$URL" <<<"$bundle"; then ok "bundle aponta para a API em $URL"
  elif grep -qE 'https://[a-z0-9]+\.supabase\.co' <<<"$bundle"; then falha "bundle aponta para a API em $URL" "ainda aponta para o Supabase em nuvem (Variables VITE_* do GitHub)"
  elif grep -q '127.0.0.1:54321' <<<"$bundle"; then falha "bundle aponta para a API em $URL" "aponta para 127.0.0.1:54321 (imagem de dev)"
  else falha "bundle aponta para a API em $URL" "URL nao encontrada no JS"; fi
fi

# 6. API pela VPS (Caddy -> kong): sem apikey o kong recusa (401) - prova
#    que o gateway esta no ar e protegendo; nunca 404/502.
for caminho in /auth/v1/health /rest/v1/; do
  st=$("${CURL[@]}" -o /dev/null -w '%{http_code}' "$URL$caminho")
  if [[ "$st" == 401 ]]; then ok "API $caminho sem chave = 401 (kong)"; else falha "API $caminho sem chave = 401" "HTTP $st"; fi
done
# Com a anon key do proprio bundle (publica): Auth saudavel.
anon=$(grep -oE 'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+' <<<"${bundle:-}" | head -1)
if [[ -n "$anon" ]]; then
  st=$("${CURL[@]}" -o /dev/null -w '%{http_code}' -H "apikey: $anon" "$URL/auth/v1/health")
  if [[ "$st" == 200 ]]; then ok "Auth saudavel com a anon key do bundle"; else falha "Auth saudavel com a anon key do bundle" "HTTP $st"; fi
else
  falha "anon key no bundle" "nenhum JWT encontrado no JS"
fi
# Edge Functions: o preflight CORS responde sem login.
st=$("${CURL[@]}" -o /dev/null -w '%{http_code}' -X OPTIONS \
  -H "Origin: $URL" -H 'Access-Control-Request-Method: POST' "$URL/functions/v1/gerar-questoes")
if [[ "$st" =~ ^20[04]$ ]]; then ok "Edge Function gerar-questoes (preflight $st)"; else falha "Edge Function gerar-questoes (preflight)" "HTTP $st"; fi
# enviar-imagem existe (404 = nao registrada) e recusa quem nao e
# professor logado: so a anon key publica tem de dar 401.
if [[ -n "${anon:-}" ]]; then
  st=$("${CURL[@]}" -o /dev/null -w '%{http_code}' -X POST -H "apikey: $anon" \
    -H "Authorization: Bearer $anon" -H 'Content-Type: application/json' \
    -d '{"imagemBase64":"x"}' "$URL/functions/v1/enviar-imagem")
  if [[ "$st" == 401 ]]; then ok "Edge Function enviar-imagem recusa anonimo (401)"; else falha "Edge Function enviar-imagem sem login" "HTTP $st (esperado 401)"; fi
fi

echo
if [[ $falhas -eq 0 ]]; then echo "RESULTADO: tudo OK"; exit 0; fi
echo "RESULTADO: $falhas falha(s)"; exit 1
