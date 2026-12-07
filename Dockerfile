# =====================================================================
# Universus - imagem do front (Vite + React).
#
# Tres estagios:
#   dev    servidor de desenvolvimento com hot reload
#   build  gera os arquivos estaticos em /app/dist
#   prod   nginx servindo esses arquivos (alvo padrao)
#
# Build de producao (as VITE_* entram no bundle no build-time):
#
#   docker build \
#     --build-arg VITE_SUPABASE_URL=https://SEU_REF.supabase.co \
#     --build-arg VITE_SUPABASE_ANON_KEY=sua_anon_key \
#     -t universus-web:latest .
#
#   docker run --rm -p 8080:8080 universus-web:latest
#   # http://localhost:8080  |  health: /healthz
#
# O fluxo local sem Docker continua o mesmo: npm install && npm run dev
# (veja docs/INSTALACAO.md). O banco NAO vive nesta imagem — e o
# Supabase (remoto ou `npm run db:start`).
# =====================================================================


# ---------------------------------------------------------------------
# dev - o que roda na maquina de quem desenvolve
# ---------------------------------------------------------------------
FROM node:24-alpine AS dev

WORKDIR /app

# Dependencias numa camada separada do codigo: enquanto o
# package-lock.json nao mudar, o docker reaproveita o cache.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

EXPOSE 5173

# --host expoe o servidor fora do container; sem isso o Vite escuta so
# em 127.0.0.1 e a porta publicada nao responde.
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]


# ---------------------------------------------------------------------
# build - gera o site estatico
#
# ATENCAO: o Vite embute as variaveis VITE_* no bundle no momento do
# build. Elas sao ARG (build time), nao variaveis de container: mudar o
# .env da VPS depois NAO muda a aplicacao ja construida - e preciso
# reconstruir a imagem.
#
# A anon key ficar dentro do bundle e por desenho: ela e publica, e
# quem protege os dados e o RLS do Postgres. O que NUNCA pode entrar
# aqui e a service_role key ou a ANTHROPIC_API_KEY - essas vivem no
# servidor, nas edge functions.
# ---------------------------------------------------------------------
FROM node:24-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY

ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL
ENV VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY

# Falha aqui e muito mais barata do que descobrir no navegador: sem as
# variaveis, o build passa e gera um site que tenta falar com
# "undefined".
RUN test -n "$VITE_SUPABASE_URL" \
    || (echo "ERRO: VITE_SUPABASE_URL nao foi passada como build-arg." && exit 1)
RUN test -n "$VITE_SUPABASE_ANON_KEY" \
    || (echo "ERRO: VITE_SUPABASE_ANON_KEY nao foi passada como build-arg." && exit 1)

RUN npm run build


# ---------------------------------------------------------------------
# prod - o que roda na VPS
#
# So nginx e arquivos estaticos: sem Node, sem node_modules, sem codigo
# fonte. A imagem final fica na casa das dezenas de MB.
#
# nginx-unprivileged: roda como o usuario nginx (uid 101), nunca root, e
# por isso escuta na 8080 (porta < 1024 exige root). Base fixada por
# digest: o mesmo build gera a mesma imagem. O HTTPS fica no proxy
# (docker-compose.prod.yml + Caddy), nao aqui.
# ---------------------------------------------------------------------
FROM nginxinc/nginx-unprivileged:1.27-alpine@sha256:65e3e85dbaed8ba248841d9d58a899b6197106c23cb0ff1a132b7bfe0547e4c0 AS prod

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

USER nginx

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --quiet --spider http://127.0.0.1:8080/healthz || exit 1

CMD ["nginx", "-g", "daemon off;"]
