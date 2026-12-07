# ADR 0009 — Produção self-hosted na VPS com a stack Docker

## Status

Proposto (2026-12-05). Substitui a [ADR 0008](0008-deploy-vps.md).

## Data

2026-12-05

## Contexto

- A ADR 0008 punha na VPS **só o front**. Banco, Auth, Edge Functions e o
  modelo em sombra continuavam no Supabase em nuvem. Os 11 containers da
  stack (`compose.yaml`, testados em todo PR pelo `docker.yml`) serviam
  apenas para CI e testes.
- Decisão do dono do produto: a stack Docker é parte essencial da
  arquitetura. Ela passa a ser o **backend de produção**, e a VPS roda
  tudo.
- Restrições que continuam valendo:
  - nenhum segredo em arquivo versionado ou em imagem, porque o Docker Hub
    é público;
  - as migrations só podem ser aditivas;
  - o aluno nunca vê probabilidades;
  - `ml/dados/publico` fica fora de tudo.

## Decisão

1. **Uma VPS, um domínio e uma stack.** `compose.yaml` (a mesma stack
   endurecida que a CI testa) + `compose.vps.yaml` (o overlay de
   produção):

   | Serviço | Papel | Exposto |
   | --- | --- | --- |
   | `proxy` (Caddy 2.11) | HTTPS Let's Encrypt, HTTP → HTTPS, HSTS | 80/443 |
   | `web` | Front (`universus-web-producao:sha-<commit>`), read-only | só na rede interna |
   | `kong` | Gateway com `key-auth` e ACL (`docker/kong.yml`) | 127.0.0.1:54321 |
   | `auth` `rest` `realtime` `storage` `functions` | Supabase self-hosted (IA/Claude na `functions`) | rede interna |
   | `db` + `migrate` | Postgres 17 com volume e migrations pendentes | rede interna |
   | `meta` `studio` (perfil `tools`) | Administração | 127.0.0.1:54323, por túnel SSH |
   | `inbucket` | SMTP de captura até haver SMTP real | 127.0.0.1:54324 |

2. **Roteamento por caminho, no mesmo domínio** (`docker/caddy/Caddyfile`):
   - `/auth/v1`, `/rest/v1`, `/functions/v1`, `/storage/v1`,
     `/realtime/v1` e `/graphql/v1` vão para o `kong`;
   - o resto vai para o `web`.

   Com isso não existe CORS entre origens, basta um certificado e a CSP
   `connect-src 'self'` já cobre a API.

3. **Segredos gerados na VPS e só nela.**
   `python3 docker/scripts/setup-env.py --dominio <dominio>` cria o
   `.env.docker` com `chmod 600`. Ele contém JWT_SECRET, ANON_KEY,
   SERVICE_ROLE_KEY, POSTGRES_PASSWORD, SECRET_KEY_BASE,
   PG_META_CRYPTO_KEY e a chave AES do Realtime, nenhuma delas chave de
   demonstração. ANTHROPIC_API_KEY, Google OAuth e SMTP são preenchidos à
   mão nesse arquivo. A única coisa que sai da VPS é a ANON_KEY (pública),
   que vai para a Variable `VITE_SUPABASE_ANON_KEY`:
   `setup-env.py --mostrar-anon`.

4. **Deploy** (`scripts/deploy-vps.sh`), executado pelo CD ou à mão:
   1. `pull`;
   2. `db` no ar;
   3. **backup** (`docker/scripts/backup.sh`), se já houver usuários;
   4. `migrate`, que aplica só as pendentes pelo ledger
      `supabase_migrations` com advisory lock;
   5. `up --wait` da stack;
   6. `scripts/smoke-vps.sh`.

   O smoke cobre HTTPS, redirecionamento, cabeçalhos, cache, ausência de
   segredo no bundle, URL da API no bundle, 401 do kong sem chave, Auth
   saudável com a anon key e preflight da Edge Function.

5. **CD** (`deploy-vps`, que depende de `web-producao`). Um `git archive`
   leva para a VPS só o que ela monta: os dois compose, `docker/kong*`,
   `docker/caddy`, `docker/scripts`, `docker/backup`,
   `supabase/migrations`, `supabase/functions` e os scripts. Não vão
   `src/` nem `ml/`. Depois disso o job roda `deploy-vps.sh` por SSH. O
   front é a única imagem por commit (`:sha-<commit>`); as imagens da
   stack seguem fixadas por digest no `compose.yaml`.

6. **Migração do Supabase em nuvem** (uma vez, executada pelo dono:
   `scripts/migrar-dados-nuvem.sh`):
   - na nuvem, só leitura: `pg_dump --data-only` de `public` e `\copy` de
     `auth.users` e `auth.identities`, usando só as colunas que existem
     nos dois lados;
   - na VPS, uma transação: `TRUNCATE`, carga com
     `session_replication_role = replica` e conferência das contagens.
     Se a VPS já tiver usuários, o script recusa (a menos que se passe
     `FORCAR=1`). Se as migrations dos dois lados forem diferentes,
     também recusa.

7. **Backup diário para fora da VPS:** `docker/scripts/backup.sh` +
   `docker/backup/universus-backup.timer` (ou cron), com
   `BACKUP_RCLONE_REMOTE` ou `BACKUP_RSYNC_TARGET` em
   `/etc/universus/backup.env`. O backup leva o `.env.docker`, porque sem
   ele os dados não abrem (JWT_SECRET).

## Passo a passo da virada (dono)

1. **VPS:** Ubuntu 24.04, 4 GB+ de RAM, 2 vCPU e 60 GB. Instalar Docker +
   compose ≥ 2.24 e abrir só 22, 80 e 443 no firewall.
2. **DNS:** registro A do domínio para o IP da VPS.
3. **Na VPS**, em `~/universus`, com o primeiro `git archive` copiado ou um
   clone:
   - `python3 docker/scripts/setup-env.py --dominio <dominio>`;
   - preencher ANTHROPIC_API_KEY (e, quando houver, SMTP/Google) no
     `.env.docker`.
4. **GitHub:**
   - Variables `VITE_SUPABASE_URL=https://<dominio>`,
     `VITE_SUPABASE_ANON_KEY=<saída do --mostrar-anon>`, `VPS_HOST`,
     `VPS_USER` e `DOMINIO`;
   - Secrets `VPS_SSH_KEY` e `VPS_KNOWN_HOSTS`;
   - environment `producao`.
5. **Primeiro deploy:** merge na main (ou `UNIVERSUS_TAG=sha-<commit>
   scripts/deploy-vps.sh`). O smoke tem que passar.
6. **Dados:** rodar `scripts/migrar-dados-nuvem.sh` com a URL do
   *Session pooler* (IPv4). Essa URL é pedida sem eco.
7. **Google OAuth:**
   - no Google Cloud Console, adicionar o redirect
     `https://<dominio>/auth/v1/callback`;
   - no `.env.docker`, `GOOGLE_ENABLED=true`, `GOOGLE_CLIENT_ID` e
     `GOOGLE_SECRET`;
   - rodar `scripts/deploy-vps.sh`.
8. **Backup:** copiar `docker/backup/backup.env.example` para
   `/etc/universus/backup.env` com `ENV_FILE=~/universus/.env.docker` e
   um remoto, e ativar o timer.
9. **Conferência:** depois de uma semana estável, pausar o projeto em
   nuvem. Só depois apagá-lo.

## Consequências

- Uma única fonte de verdade para dev, CI e produção: a stack que a CI
  testa é a que roda.
- A VPS passa a guardar dados pessoais. Backup, atualização do SO e
  firewall viram responsabilidade nossa, e sem o backup fora da VPS a
  perda é total.
- Os JWTs dos usuários migrados continuam válidos só até expirar (1 h),
  porque o JWT_SECRET muda. Depois disso o usuário faz login de novo. As
  senhas e as identidades do Google são preservadas.
- Rollback:
  - do front: `UNIVERSUS_TAG=sha-<anterior> scripts/deploy-vps.sh`;
  - do schema: restaurar o backup tirado no início do deploy, porque as
    migrations não têm "down".
- A `ml/` continua fora da VPS. O treino roda no host com `DATABASE_URL`
  apontando para um túnel SSH até o `db`.

## Verificado localmente (2026-12-05)

Testes feitos com `COMPOSE_PROJECT_NAME=universus-vpsteste` e
`DOMINIO=localhost`, usando a CA interna do Caddy:

- `deploy-vps.sh`: 48 migrations, todos os serviços `healthy` e smoke
  18/18 OK. Rodado uma segunda vez, foi idempotente: nenhuma migration
  reaplicada e smoke OK.
- `migrar-dados-nuvem.sh` (origem = banco de teste com um usuário criado
  por signup): contagens iguais e login 200 depois da carga.
- **Bug encontrado e corrigido.** Depois de reiniciar o `auth`, o kong
  usava o IP antigo do cache de DNS e respondia 502. A correção foi
  `KONG_DNS_VALID_TTL=5` no overlay.
- Não testado no Windows: `backup.sh`, que usa `flock` (presente na VPS
  Linux).

## Arquivos

`compose.vps.yaml`, `docker/caddy/Caddyfile`, `docker/scripts/setup-env.py`
(`--dominio` e `--mostrar-anon`), `scripts/deploy-vps.sh`,
`scripts/smoke-vps.sh`, `scripts/migrar-dados-nuvem.sh`. Removido:
`docker-compose.prod.yml` (desenho da ADR 0008).
