# ADR 0008 — Deploy na VPS: só o front + proxy HTTPS

## Status

Substituído pela [ADR 0009](0009-producao-self-hosted-vps.md) (2026-12-05): a VPS passa a rodar a stack inteira.

## Data

2026-12-05

## Contexto

- O backend de produção é o Supabase na nuvem (banco, Auth, Storage, Edge
  Functions). A inferência do modelo de ordem é SQL dentro dele; o Python
  de `ml/` só treina. Não há servidor de modelo.
- O CD publicava `luismotta19/universus-web:v1supa` construída para o stack
  local (`VITE_SUPABASE_URL=http://127.0.0.1:54321`): não serve à VPS.
- O repositório no Docker Hub é **público**: o que entra na imagem fica
  visível. No front só podem entrar `VITE_SUPABASE_URL` e
  `VITE_SUPABASE_ANON_KEY`.
- Faltavam: compose de produção, HTTPS, usuário não-root na imagem e base
  fixada. O login Google e os links de e-mail exigem HTTPS.

## Decisão

1. **Imagem separada para produção**: job `web-producao` em
   `compose-orquestrador.yml` (só no push da main ou dispatch) constrói o
   estágio `prod` com as *Variables* do repositório e publica
   `luismotta19/universus-web-producao:latest` e `:sha-<commit>`. O job falha
   se faltar variável, se a URL não for `*.supabase.co` ou se a chave for
   `sb_secret_`.
2. **Imagem sem root**: `nginxinc/nginx-unprivileged:1.27-alpine` fixada por
   digest, `USER nginx` (uid 101), porta 8080, `HEALTHCHECK /healthz`.
3. **nginx**: fallback de SPA, `/assets` com cache de 1 ano, `index.html`
   sem cache, gzip, `nosniff`, `X-Frame-Options`, `Referrer-Policy`,
   `Permissions-Policy`, `server_tokens off` e CSP em **Report-Only**
   (promover depois do smoke funcional).
4. **`docker-compose.prod.yml`**: só `web` (read_only, no-new-privileges,
   sem porta publicada) e `proxy` Caddy 2.11 fixado por digest (80/443,
   Let's Encrypt automático, HTTP→HTTPS, HSTS), `restart: unless-stopped`.
   Nenhum serviço de ML, Postgres ou Supabase local.
5. **Scripts**: `scripts/deploy-vps.sh` (pull, up, healthcheck, smoke) e
   `scripts/smoke-vps.sh <URL>` (só GET/HEAD; OK/FALHA; exit ≠ 0).
6. `.dockerignore` exclui `ml/` (ASSISTments não pode ser redistribuído) e a
   config local do stack (`docker/supabase/.env`, `config/`).

## Alternativas consideradas

- **Build na VPS**: exigiria Node e o código-fonte no servidor e perderia a
  imagem imutável por commit.
- **Mudar o `web` do stack para a URL de produção**: quebraria o `testar`,
  que confere o bundle apontando para o Kong local.
- **certbot + nginx na própria imagem**: imagem com root e renovação manual;
  o Caddy resolve certificado e renovação sozinho.
- **CSP bloqueante já**: risco de quebrar Supabase, Google Fonts, avatares e
  o worker do pdf.js sem teste em produção.

## Consequências

- O stack local continua igual (porta do host 8080); só a porta interna do
  `web` passou de 80 para 8080.
- O volume `caddy-data` guarda os certificados: apagá-lo força reemissão (o
  Let's Encrypt limita emissões por semana).
- Rollback = `UNIVERSUS_TAG=sha-<commit> scripts/deploy-vps.sh`.
- As Variables `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` precisam existir
  antes do primeiro merge com este job, senão o job falha (as outras
  imagens são publicadas mesmo assim, pelo job `stack`).
- RLS aberta de `salas`/`sala_jogadores` (`using (true)`) foi aceita para a
  demo; rever depois.

## Links relacionados

- [ADR 0005 — Docker do backend](0005-docker-backend-supabase.md)
- [ADR 0007 — Chance de acerto](0007-chance-de-acerto-professor.md)
- `docker-compose.prod.yml`, `docker/caddy/Caddyfile`, `docker/nginx.conf`,
  `Dockerfile`, `scripts/deploy-vps.sh`, `scripts/smoke-vps.sh`
