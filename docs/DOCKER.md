# Docker no Universus — guia completo

Documento único sobre containers no projeto: por que existem, como o
sistema está montado, o que faz cada arquivo, como rodar no dia a dia,
como construir e **testar** a imagem, e como colocar no ar numa VPS.

**Sumário**

1. [Por que Docker neste projeto](#1-por-que-docker-neste-projeto)
2. [Arquitetura](#2-arquitetura)
3. [Mapa dos arquivos](#3-mapa-dos-arquivos)
4. [Ambiente de desenvolvimento](#4-ambiente-de-desenvolvimento)
5. [O banco de dados](#5-o-banco-de-dados)
6. [A imagem de produção](#6-a-imagem-de-produção)
7. [Testando a imagem](#7-testando-a-imagem)
8. [Deploy na VPS](#8-deploy-na-vps)
9. [Referência de comandos](#9-referência-de-comandos)
10. [Problemas comuns](#10-problemas-comuns)
11. [Glossário de Docker](#11-glossário-de-docker)

---

## 1. Por que Docker neste projeto

O problema não era abstrato. Três coisas mudavam de máquina para máquina
e ninguém controlava:

### 1.1 O Node e o `node_modules`

O Vite usa binários **compilados por plataforma** (`esbuild`, `rollup`).
Um `node_modules` instalado no Windows não roda no Linux do colega, e
versões diferentes de Node dão erros diferentes no mesmo commit. Com a
imagem, todo mundo — inclusive a VPS — usa o mesmo Node 24 e o mesmo
`npm ci`.

### 1.2 O banco de dados

Este era o pior. O schema existia **apenas dentro do projeto remoto do
Supabase**, criado à mão pelo painel. O repositório tinha 4 arquivos
`.sql`; o banco remoto tinha 21 migrações aplicadas. Quem clonasse o
projeto não tinha como recriar o banco, e qualquer alteração feita por
uma pessoa mudava o ambiente de todos na mesma hora.

As 13 migrações que faltavam foram recuperadas de
`supabase_migrations.schema_migrations` (o Supabase guarda o SQL de cada
migração aplicada), e a camada anterior a elas — as quatro tabelas
criadas direto no painel — foi reconstituída a partir do catálogo do
banco, em `20260101000000_baseline_schema_inicial.sql`.

Hoje `supabase/migrations/` recria o banco inteiro do zero: 18 migrações,
25 tabelas, 73 policies, 34 funções.

### 1.3 Diferença de sistema de arquivos

Descoberto no primeiro build de produção, que **falhou**:

```
[UNRESOLVED_IMPORT] Could not resolve '../styles/Layout.css'
```

Três componentes importavam CSS com a caixa errada (`Layout.css`,
`Sidebar.css`, `Topbar.css`) enquanto os arquivos reais são
`layout.css`, `sidebar.css`, `topbar.css`. O Windows ignora maiúsculas
no nome de arquivo; **qualquer Linux não**. O projeto simplesmente não
compilava em Linux — nem em CI, nem em VPS — e ninguém tinha como saber
desenvolvendo no Windows.

Esse é o valor concreto do Docker aqui: erros assim aparecem na sua
máquina, no momento do build, e não no dia do deploy.

---

## 2. Arquitetura

### 2.1 A forma do sistema

O Universus é um **SPA estático**. O `npm run build` gera HTML, CSS e JS.
Não existe servidor de aplicação, não existe Node rodando em produção. O
back-end inteiro é o Supabase, e **o navegador fala direto com ele**:

```
   ┌─────────────┐        arquivos          ┌──────────────────┐
   │  Navegador  │ ◄────  estáticos  ─────  │  nginx (imagem)  │
   │  do usuário │                          └──────────────────┘
   └──────┬──────┘
          │   dados, login, upload, edge functions
          ▼
   ┌──────────────────────────────────────┐
   │  Supabase                            │
   │  Postgres + RLS · Auth · Storage     │
   │  Edge Functions (Deno)               │
   └──────────────────────────────────────┘
```

Consequências práticas:

- o servidor que hospeda o site **não** intermedia chamadas ao banco;
- por isso uma VPS pequena (1 GB de RAM) dá conta;
- e uma queda dela não corrompe dado nenhum.

### 2.2 Desenvolvimento: dois grupos de containers

```
  npm run db:start                      npm run docker:dev
  (CLI do Supabase)                     (docker-compose.yml)
  ────────────────────────────          ────────────────────────────
  supabase_db          :54322           universus-web-dev    :5173
  supabase_kong (API)  :54321   ◄────   Vite + React, hot reload
  supabase_auth
  supabase_rest
  supabase_realtime
  supabase_storage
  supabase_studio      :54323
  supabase_inbucket    :54324   (e-mails de teste)
  supabase_edge_runtime         (Deno: as 2 edge functions)
  supabase_pg_meta
```

São **dois grupos separados**. A CLI do Supabase cria e gerencia os
containers dela sozinha — por isso o `docker-compose.yml` deste
repositório descreve **apenas o front**. Não adianta tentar declarar o
Postgres ali.

Como quem chama a API do Supabase é o navegador (e não o container do
Vite), o endereço correto no `.env` é `http://127.0.0.1:54321`. Não é
caso de `host.docker.internal`.

### 2.3 Produção

```
                    Internet
                       │
                       ▼
   ┌──────────────────────────────────┐
   │  VPS                             │
   │                                  │
   │   universus-proxy  :80 :443      │  Caddy: HTTPS automático
   │        │                         │  (Let's Encrypt)
   │        ▼                         │
   │   universus-web  127.0.0.1:8080  │  nginx + arquivos estáticos
   │                                  │  (~78 MB, sem Node)
   └──────────────────────────────────┘
                       │
                       ▼           (o navegador do usuário, direto)
              Supabase gerenciado
```

O container do site é publicado **só no loopback** da VPS: quem responde
à internet é o proxy, que cuida do certificado. O site não fica
alcançável em HTTP puro.

### 2.4 Os três estágios da imagem

Um único `Dockerfile`, três alvos:

```
  ┌────────────────────────────────────────────────────────┐
  │ FROM node:24-alpine AS dev                             │
  │   npm ci · vite --host                    → :5173      │  desenvolvimento
  └────────────────────────────────────────────────────────┘

  ┌────────────────────────────────────────────────────────┐
  │ FROM node:24-alpine AS build                           │
  │   npm ci · ARG VITE_* · npm run build     → /app/dist  │  intermediário
  └───────────────────────────┬────────────────────────────┘
                              │ COPY --from=build
  ┌───────────────────────────▼────────────────────────────┐
  │ FROM nginx:1.27-alpine AS prod                         │
  │   nginx.conf + /app/dist                  → :80        │  produção
  └────────────────────────────────────────────────────────┘
```

O estágio `build` é descartado: a imagem final não carrega Node,
`node_modules`, nem código-fonte. Só nginx e os arquivos gerados — 77,5 MB.

O `docker-compose.yml` aponta para `target: dev`; o
`docker-compose.prod.yml` aponta para `target: prod`. Sem `target`, o
Docker construiria o último estágio do arquivo.

### 2.5 A pegadinha do Vite: variáveis são de build

**Esta é a causa número um de deploy que "sobe mas não conecta".**

O Vite **embute** as variáveis `VITE_*` dentro do JavaScript no momento
do `npm run build`. Elas não são lidas pelo container quando ele inicia.
Na prática:

- trocar o `.env.producao` e dar `restart` **não muda nada**;
- para apontar para outro projeto Supabase é preciso **reconstruir a imagem**;
- por isso elas são passadas em `build.args`, e não em `environment`.

O `Dockerfile` falha de propósito se vierem vazias — quebrar o build é
muito mais barato do que publicar um site que tenta falar com
`undefined`.

### 2.6 O que é público e o que é secreto

A anon key vai dentro do bundle que qualquer visitante baixa. Isso é **por
desenho**: quem protege os dados é o **RLS do Postgres**, não o sigilo
dessa chave. É por isso que quase toda tabela do Universus só responde
para o papel `authenticated`.

| Chave | Pode ir para o front? | Onde mora |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | sim | `.env` / build arg |
| anon key | sim | `.env` / build arg |
| `service_role` key | **nunca** — ela ignora o RLS | secrets do Supabase |
| `ANTHROPIC_API_KEY` | **nunca** — custa por chamada | secrets do Supabase / `supabase/.env.local` |

---

## 3. Mapa dos arquivos

| Arquivo | Para que serve |
| --- | --- |
| `Dockerfile` | Os três estágios (`dev`, `build`, `prod`). Fonte única da imagem |
| `docker-compose.yml` | Ambiente de **desenvolvimento**: monta o código do host, hot reload, porta 5173 |
| `docker-compose.prod.yml` | **Produção**: nginx + Caddy (perfil `tls`), restart automático, healthcheck, rotação de log |
| `.dockerignore` | O que não entra na imagem — em especial o `node_modules` do host, que é justamente o bug que se quer eliminar |
| `docker/nginx.conf` | Fallback do SPA, MIME do `.mjs`, gzip, cache e cabeçalhos de segurança |
| `docker/Caddyfile` | Proxy HTTPS com certificado automático |
| `.env.example` | Modelo do `.env` de desenvolvimento, com os perfis local e remoto |
| `.env.producao.example` | Modelo do `.env.producao`, usado só pelo compose de produção |
| `.nvmrc` | Node 24, para quem rodar sem Docker |
| `vite.config.js` | `host: true` e polling do watcher (necessários dentro do container) |
| `supabase/config.toml` | Configuração do stack local: portas, auth apontando para :5173, secrets das edge functions |
| `supabase/migrations/` | O banco inteiro em SQL versionado — 18 arquivos, aplicados em ordem |

### 3.1 Detalhes que não são óbvios

**`.dockerignore` ignorando `node_modules`.** É proposital: o container
instala o dele com `npm ci`, com os binários da plataforma certa. Copiar
o do host reintroduz exatamente o problema que o Docker resolve.

**O volume anônimo em `/app/node_modules`** (no `docker-compose.yml`).
O bind mount `.:/app` joga a pasta do host por cima de tudo dentro do
container, inclusive por cima do `node_modules` instalado na imagem. O
volume anônimo declarado depois protege esse diretório.

**`VITE_USE_POLLING`.** Bind mount no Windows e no macOS não propaga
eventos de filesystem para dentro do container: sem polling, salvar um
arquivo não recarrega a página. Fora do Docker fica desligado, porque
polling gasta CPU à toa.

**`add_header` no nginx.** Quando um bloco `location` declara o próprio
`add_header`, ele **descarta** os herdados do `server`. Por isso os
cabeçalhos de segurança estão só no nível do `server`, e os `location`
usam apenas `expires` — que escreve o `Cache-Control` sozinho, sem
anular nada.

**O MIME do `.mjs`.** O worker do pdf.js é emitido como `.mjs`. Versões
de nginx sem esse tipo no `mime.types` entregam o arquivo como
`octet-stream`, e o navegador recusa carregar o módulo — a leitura de PDF
quebraria **só em produção**. O `docker/nginx.conf` trata isso
explicitamente.

---

## 4. Ambiente de desenvolvimento

### 4.1 Pré-requisitos

- **Docker Desktop** rodando
- **Node** apenas para chamar `npm`; a versão que roda o app vem da imagem

### 4.2 Primeira vez

```bash
git clone https://github.com/CAMPUSCEUB/universus.git
cd universus

npm install            # instala a CLI do Supabase (devDependency)
npm run db:start       # sobe o banco e aplica supabase/migrations
cp .env.example .env   # cole a anon key que o comando acima imprimiu
npm run docker:dev     # http://localhost:5173
```

O primeiro `db:start` baixa várias imagens e demora alguns minutos. Os
seguintes sobem em segundos.

### 4.3 O que acontece ao salvar um arquivo

O código está **montado** do host para dentro do container (bind mount),
não copiado. Editar `src/` recarrega a página sozinho, sem rebuild.

**Mudou `package.json`?** Aí sim a imagem precisa ser reconstruída:

```bash
npm run docker:build && npm run docker:dev
```

### 4.4 Local ou remoto

O `.env` decide contra qual Supabase o app fala; o `.env.example` traz os
dois perfis comentados.

| | Supabase local | Supabase remoto |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | `http://127.0.0.1:54321` | `https://<projeto>.supabase.co` |
| Dados | seus, descartáveis | compartilhados com o time |
| Quebrar sem medo | sim | não — o que você apagar some para todos |

Use o local para desenvolver. Depois de trocar o perfil, **reinicie o
Vite**: as variáveis são lidas só na inicialização.

### 4.5 A chave da Anthropic

As edge functions `gerar-questoes` e `classificar-questoes` leem
`ANTHROPIC_API_KEY`. Ela não entra no repositório. Coloque em
`supabase/.env.local` (já ignorado pelo git):

```
ANTHROPIC_API_KEY=sk-ant-...
```

Sem a chave, o resto do app funciona normalmente; só a geração de
questões por PDF responde erro de configuração.

---

## 5. O banco de dados

### 5.1 As migrações são a fonte da verdade

`supabase/migrations/` recria o banco inteiro — tabelas, RLS, funções,
views. **Não altere mais o schema pelo painel do Supabase.** O caminho é:

1. crie o arquivo em `supabase/migrations/`, no padrão
   `AAAAMMDDHHMMSS_descricao.sql`;
2. rode `npm run db:reset` para aplicar do zero e conferir que a ordem
   toda ainda funciona;
3. faça commit do `.sql` **junto** com o código que depende dele.

Assim o colega recebe a mudança de banco no mesmo `git pull` que traz o
código — que era exatamente o que faltava.

`npm run db:reset` é o comando mais útil do conjunto: é a prova de que as
migrações do repositório realmente recriam o banco. Rode antes de abrir
PR que mexa em `supabase/`.

### 5.2 O banco local começa vazio

Sem usuários, sem quizzes. Crie uma conta de professor pela própria tela
de cadastro do app — a confirmação de e-mail está desligada no ambiente
local (`supabase/config.toml`), então o cadastro já entra direto.

Os e-mails que o Supabase enviaria (recuperação de senha, convites)
aparecem em <http://localhost:54324>, sem sair da sua máquina.

### 5.3 Onde olhar os dados

O Supabase Studio local fica em <http://localhost:54323>: tabelas,
editor SQL, usuários, logs. Ou direto no Postgres:

```bash
docker exec -it supabase_db_universus psql -U postgres -d postgres
```

### 5.4 Publicar o schema no projeto remoto

```bash
npx supabase link --project-ref <id-do-projeto>
npx supabase db push
npx supabase functions deploy gerar-questoes
npx supabase functions deploy classificar-questoes
```

---

## 6. A imagem de produção

### 6.1 Construir

```bash
docker build --target prod -t universus-web:latest \
  --build-arg VITE_SUPABASE_URL="https://<projeto>.supabase.co" \
  --build-arg VITE_SUPABASE_ANON_KEY="<anon key>" .
```

Ou pelo compose, que lê as duas variáveis do arquivo indicado:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.producao build
```

> Repare no `--env-file`: o compose só lê o `.env` automaticamente, e
> esse é o do ambiente de desenvolvimento. Passar o arquivo errado aqui
> significa construir a imagem apontando para o Supabase **local** — um
> site que não fala com banco nenhum.

O aviso `SecretsUsedInArgOrEnv` que o Docker mostra sobre a anon key é
esperado e pode ser ignorado: como explicado em [2.6](#26-o-que-é-público-e-o-que-é-secreto),
essa chave é pública por desenho.

### 6.2 Rodar localmente

```bash
docker run --rm -p 8099:80 universus-web:latest
```

Abra <http://localhost:8099>.

---

## 7. Testando a imagem

Esta seção é o roteiro que valida a imagem **antes** de ela ir para a
VPS. Cada teste cobre uma falha que só aparece em produção.

### 7.1 Subir o container de teste

```bash
docker build --target prod -t universus-web:teste \
  --build-arg VITE_SUPABASE_URL="http://127.0.0.1:54321" \
  --build-arg VITE_SUPABASE_ANON_KEY="<anon key local>" .

docker run -d --name universus-teste -p 8099:80 universus-web:teste
```

### 7.2 Os testes automáticos

```bash
# 1. A página responde
curl -s -o /dev/null -w "%{http_code} %{content_type}\n" http://localhost:8099/
# esperado: 200 text/html

# 2. Healthcheck (usado pelo docker compose ps)
curl -s http://localhost:8099/healthz
# esperado: ok

# 3. Fallback do SPA — recarregar numa rota interna
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8099/ranking
# esperado: 200 (se der 404, o try_files do nginx não está valendo)

# 4. Arquivo inexistente ainda deve dar 404
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8099/assets/nao-existe.js
# esperado: 404

# 5. MIME do worker do pdf.js
MJS=$(docker exec universus-teste sh -c "ls /usr/share/nginx/html/assets/*.mjs | head -1 | sed 's|/usr/share/nginx/html||'")
curl -s -o /dev/null -w "%{http_code} %{content_type}\n" "http://localhost:8099$MJS"
# esperado: 200 text/javascript  (octet-stream quebra o upload de PDF)

# 6. gzip, cache longo e cabeçalho de segurança nos assets
JS=$(docker exec universus-teste sh -c "ls /usr/share/nginx/html/assets/*.js | head -1 | sed 's|/usr/share/nginx/html||'")
curl -s -H "Accept-Encoding: gzip" -D - -o /dev/null "http://localhost:8099$JS" \
  | grep -i "content-encoding\|cache-control\|x-content-type"
# esperado: gzip · max-age=31536000 · nosniff

# 7. index.html NÃO pode ficar em cache
curl -s -D - -o /dev/null http://localhost:8099/index.html | grep -i "cache-control"
# esperado: no-cache

# 8. As variáveis foram mesmo embutidas no bundle
docker exec universus-teste sh -c "grep -l '<parte da sua anon key>' /usr/share/nginx/html/assets/*.js"
# esperado: o caminho de um arquivo (se vier vazio, o build-arg não chegou)
```

Resultado dessa bateria na versão atual:

| Teste | Resultado |
| --- | --- |
| `/` | `200 text/html` |
| `/healthz` | `ok` |
| `/ranking` (fallback do SPA) | `200` |
| asset inexistente | `404` |
| `.mjs` | `200 text/javascript` |
| gzip + cache + `nosniff` | ok |
| `index.html` | `no-cache` |
| chave no bundle | confirmado |
| tamanho da imagem | 77,5 MB |

### 7.3 Os testes manuais no navegador

Três coisas que `curl` não verifica:

1. **Login funciona.** Se não, a URL ou a chave do build estão erradas.
2. **Recarregar (F5) numa rota interna** mantém a página.
3. **Upload de PDF funciona** — exercita o worker `.mjs` de verdade.

### 7.4 Inspecionar a imagem por dentro

```bash
docker images universus-web:teste                    # tamanho
docker history universus-web:teste                   # camadas
docker exec universus-teste ls -la /usr/share/nginx/html
docker exec universus-teste nginx -t                 # valida o nginx.conf
docker logs universus-teste
```

Confirme que **não** há Node nem código-fonte na imagem final:

```bash
docker exec universus-teste sh -c "which node || echo 'sem node — correto'"
```

### 7.5 Limpar depois do teste

```bash
docker rm -f universus-teste
docker rmi universus-web:teste
```

---

## 8. Deploy na VPS

### 8.1 Pré-requisitos

**Na VPS** (Ubuntu 22.04+ ou Debian 12; 1 GB de RAM já serve):

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # relogue depois disto
docker compose version
```

**No domínio:** um registro `A` apontando para o IP da VPS. Sem isso o
Let's Encrypt não emite o certificado.

**No firewall:** portas `80` e `443` abertas. A `80` é obrigatória mesmo
que o site só responda em HTTPS — é por ela que o certificado é validado.

```bash
sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw enable
```

### 8.2 Levando a imagem para lá

**a) Build na própria VPS (recomendado para este projeto).**

```bash
git clone https://github.com/CAMPUSCEUB/universus.git
cd universus
cp .env.producao.example .env.producao
nano .env.producao        # URL, anon key, domínio e e-mail
```

O build consome ~1 GB de RAM. Se a VPS for de 1 GB e o build morrer com
`Killed`, crie swap:

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

**b) Registry (GitHub Container Registry).** Melhor quando houver CI: a
imagem é construída uma vez e a VPS só baixa.

```bash
echo $GITHUB_TOKEN | docker login ghcr.io -u <usuario> --password-stdin
docker build --target prod -t ghcr.io/campusceub/universus-web:v1 \
  --build-arg VITE_SUPABASE_URL="https://<projeto>.supabase.co" \
  --build-arg VITE_SUPABASE_ANON_KEY="<anon key>" .
docker push ghcr.io/campusceub/universus-web:v1

# na VPS
docker pull ghcr.io/campusceub/universus-web:v1
docker run -d --restart unless-stopped -p 127.0.0.1:8080:80 \
  --name universus-web ghcr.io/campusceub/universus-web:v1
```

**c) Arquivo `.tar`** (sem registry, sem git na VPS):

```bash
docker save universus-web:latest | gzip > universus.tar.gz
scp universus.tar.gz usuario@ip-da-vps:~
ssh usuario@ip-da-vps "gunzip -c universus.tar.gz | docker load"
```

### 8.3 Subir com HTTPS

```bash
docker compose -f docker-compose.prod.yml --env-file .env.producao \
  --profile tls up -d --build
```

Sobe dois containers: `universus-web` (nginx, só em `127.0.0.1:8080`) e
`universus-proxy` (Caddy nas portas 80/443, que pede o certificado ao
Let's Encrypt e renova sozinho).

Verifique:

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f proxy   # emissão do certificado
curl -I https://seu-dominio.com.br
```

A primeira emissão leva alguns segundos. Falhou? Quase sempre é DNS
ainda não propagado ou porta 80 fechada.

**Sem domínio ainda?** Para testar por IP, troque a porta do serviço
`web` de `"127.0.0.1:8080:80"` para `"80:80"` e suba **sem**
`--profile tls`. Serve para validar, mas não deixe assim: sem HTTPS a
sessão do usuário trafega em texto puro.

### 8.4 Ajustar o Supabase depois do deploy

Passo esquecido com frequência — **o login quebra sem ele**. No painel,
em **Authentication → URL Configuration**:

- **Site URL:** `https://seu-dominio.com.br`
- **Redirect URLs:** adicione `https://seu-dominio.com.br/**`

Confirme também que o schema e as functions do projeto remoto estão na
versão do código publicado (comandos em [5.4](#54-publicar-o-schema-no-projeto-remoto))
e que o secret `ANTHROPIC_API_KEY` existe em **Project Settings → Edge
Functions → Secrets**.

### 8.5 Publicar uma versão nova

```bash
cd universus
git pull
docker compose -f docker-compose.prod.yml --env-file .env.producao \
  --profile tls up -d --build
```

O `--build` é obrigatório: sem ele o compose reaproveita a imagem antiga
e o `git pull` não aparece no ar.

A troca não é instantânea — o container reinicia e o site fica alguns
segundos fora. Para o porte deste projeto isso é aceitável.

Voltar atrás é um `git checkout` do commit bom seguido do mesmo comando.
E limpe as imagens antigas de vez em quando, que elas enchem o disco:

```bash
docker image prune -f
```

### 8.6 E se o Supabase também tiver que rodar na VPS?

Só faz sentido em duas situações: exigência de que o dado não saia de uma
infraestrutura específica, ou o projeto crescer além do plano gratuito.

Requisitos reais: **4 GB de RAM no mínimo**, e assumir manualmente o que
hoje é automático — backup do Postgres, atualização das imagens, SMTP
para os e-mails de autenticação e gestão do `JWT_SECRET`.

O caminho é o repositório oficial de self-hosting
(<https://supabase.com/docs/guides/self-hosting/docker>). As migrações
deste repositório aplicam nele igual. Depois, basta o `.env.producao`
apontar `VITE_SUPABASE_URL` para o novo endereço; o resto do app não
muda.

---

## 9. Referência de comandos

### 9.1 Pelos scripts do projeto

| Comando | O que faz |
| --- | --- |
| `npm run docker:dev` | Sobe o front em <http://localhost:5173> |
| `npm run docker:build` | Reconstrói a imagem de desenvolvimento (sem cache) |
| `npm run docker:down` | Derruba o front |
| `npm run db:start` | Sobe o Supabase local e aplica as migrações |
| `npm run db:stop` | Derruba o Supabase local (os dados continuam lá) |
| `npm run db:reset` | **Apaga o banco local** e reaplica todas as migrações |
| `npm run db:status` | Mostra portas e chaves do ambiente local |
| `npm run dev` | Vite direto na máquina, sem Docker |
| `npm run build` | Build de produção em `dist/` |
| `npm run lint` | ESLint em todo o projeto |

### 9.2 Docker direto

| Comando | O que faz |
| --- | --- |
| `docker compose up -d` | Sobe o dev em segundo plano |
| `docker compose logs -f web` | Acompanha o log do Vite |
| `docker compose exec web sh` | Abre um shell dentro do container |
| `docker compose down` | Para e remove os containers do dev |
| `docker compose -f docker-compose.prod.yml --env-file .env.producao build` | Constrói a imagem de produção |
| `docker compose -f docker-compose.prod.yml --env-file .env.producao --profile tls up -d --build` | Sobe produção com HTTPS |
| `docker compose -f docker-compose.prod.yml ps` | Estado dos containers de produção |
| `docker compose -f docker-compose.prod.yml down` | Derruba a produção |

### 9.3 Diagnóstico e limpeza

| Comando | O que faz |
| --- | --- |
| `docker ps` | Containers rodando |
| `docker images` | Imagens no disco |
| `docker logs <container>` | Log de um container específico |
| `docker exec -it <container> sh` | Shell dentro do container |
| `docker stats` | Consumo de CPU e memória |
| `docker image prune -f` | Remove imagens órfãs |
| `docker system df` | Quanto disco o Docker está usando |
| `docker builder prune -f` | Limpa o cache de build (resolve erros estranhos de snapshot) |

---

## 10. Problemas comuns

| Sintoma | Causa quase sempre | Solução |
| --- | --- | --- |
| Site abre, mas login/dados não funcionam | Imagem construída com URL ou anon key erradas | Reconstruir com os build-args certos — variável do Vite é build time |
| Alterei o `.env.producao` e nada mudou | Idem | Reconstruir a imagem (`--build`) |
| Deploy não reflete o `git pull` | Faltou `--build` no comando de subida | Subir de novo com `--build` |
| 404 ao recarregar em `/ranking` | `try_files` não aplicado | Conferir se `docker/nginx.conf` foi copiado para a imagem |
| Login redireciona para tela em branco | Domínio ausente na configuração de Auth | Authentication → URL Configuration ([8.4](#84-ajustar-o-supabase-depois-do-deploy)) |
| Upload de PDF quebra só em produção | MIME do `.mjs` | Já tratado no `docker/nginx.conf`; validar com o teste 5 de [7.2](#72-os-testes-automáticos) |
| Certificado não é emitido | DNS não propagado ou porta 80 fechada | Conferir `A` do domínio e o firewall |
| `Killed` durante o build na VPS | Falta de RAM | Criar swap ([8.2a](#82-levando-a-imagem-para-lá)) |
| Porta ocupada (`5173`, `54321`…) | Outra cópia do projeto rodando | `npm run docker:down` e `npm run db:stop` |
| A página não recarrega ao salvar | Polling desligado | O `docker-compose.yml` define `VITE_USE_POLLING`; fora do Docker o comportamento sem polling é o normal |
| `npm ci` falha no build | `package.json` e `package-lock.json` fora de sincronia | `npm install` no host e commitar o lock |
| "permission denied" / RLS só no local | Você não está logado no app | Quase toda tabela só responde para `authenticated`, por desenho |
| `failed to prepare extraction snapshot` | Cache do Docker corrompido | `docker builder prune -f` e construir de novo |

---

## 11. Glossário de Docker

Para quem está pegando o vocabulário agora:

| Termo | O que é, neste projeto |
| --- | --- |
| **Imagem** | O molde, pronto e imutável. `universus-web:latest` é uma imagem |
| **Container** | Uma execução da imagem. `universus-web-dev` é um container |
| **`Dockerfile`** | A receita que constrói a imagem |
| **Estágio (stage)** | Uma etapa nomeada dentro do `Dockerfile`. Aqui: `dev`, `build`, `prod` |
| **Build multi-estágio** | Construir numa imagem pesada e copiar só o resultado para uma leve — é como a imagem final tem 78 MB em vez de ~1 GB |
| **`ARG` vs `ENV`** | `ARG` existe só durante o build; `ENV` vive dentro do container. As variáveis do Vite são `ARG` porque são consumidas no build |
| **Bind mount** | Uma pasta do host aparecendo dentro do container. É o que dá hot reload |
| **Volume** | Área de dados gerenciada pelo Docker, que sobrevive ao container. Ex.: os certificados do Caddy |
| **Compose** | Descreve vários containers e como eles se ligam, num arquivo |
| **Perfil (profile)** | Serviços que só sobem quando pedidos. Aqui, `tls` liga o proxy HTTPS |
| **Healthcheck** | Comando que o Docker roda de tempos em tempos para saber se o container está de pé |
| **Registry** | Repositório de imagens (Docker Hub, GHCR) |
