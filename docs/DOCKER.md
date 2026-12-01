# Backend Supabase com Docker Compose

O `compose.yaml` inicia o backend Supabase do Universus:
PostgreSQL 17, Auth, REST, Realtime, Storage, Edge Functions e gateway Kong.
O perfil `tools` acrescenta Studio e pg-meta. O serviço chamado `inbucket`
usa a imagem fornecida de **Mailpit**, para capturar e-mails locais.

O frontend pronto da [PR #56](https://github.com/CAMPUSCEUB/universus/pull/56)
pode apontar para essa API. O perfil opcional `frontend` reaproveita seu
Dockerfile para verificar a integração. A entrega do backend está registrada na
[task #66](https://github.com/CAMPUSCEUB/universus/issues/66) e no
[ADR 0005](decisoes/0005-docker-backend-supabase.md).

## Preparar e iniciar

É necessário Git, Python 3 e Docker Engine/Desktop com Docker Compose v2 ou
superior. Node e a CLI do Supabase ficam dispensados neste fluxo. As imagens
fornecidas no [Docker Hub](https://hub.docker.com/repository/docker/luismotta19/universus/tags)
possuem somente a plataforma **Linux AMD64**; uma máquina ARM precisa de
emulação compatível ou de imagens reconstruídas para sua arquitetura.

Na raiz do repositório:

```bash
python3 docker/scripts/setup-env.py
docker compose --env-file .env.docker config --quiet
docker compose --env-file .env.docker --profile tools up -d --wait --wait-timeout 300
```

O script cria `.env.docker` com permissão `0600`, senhas aleatórias e JWTs
`anon`/`service_role` assinados pelo mesmo segredo. Ele preserva um arquivo
existente e nunca imprime credenciais. O exemplo `.env.docker.example`
documenta as opções; não use valores vazios de exemplo como credenciais.
Guarde `.env.docker` com os backups. Alterar a senha do arquivo em um volume
já inicializado exige também alterar os papéis do banco; recriar apenas o
container não troca senhas persistidas.

Na primeira inicialização, o Docker baixa as imagens do backend.
Os serviços aguardam suas dependências e os healthchecks; o
container `migrate` termina com código zero depois de conferir as migrações.
Para subir apenas os serviços da aplicação, omita `--profile tools`.

| Endereço padrão | Serviço |
| --- | --- |
| <http://localhost:54321> | Gateway da API: `/auth/v1`, `/rest/v1`, `/storage/v1`, `/functions/v1`, `/realtime/v1` |
| <http://localhost:54323> | Studio, com `--profile tools` |
| <http://localhost:54324> | Caixa de e-mails do Mailpit |

O PostgreSQL não publica uma porta no host. Studio e Mailpit ficam em
`127.0.0.1`. `BIND_HOST=127.0.0.1` também limita a API ao host
por padrão. Ajuste as portas no `.env.docker` antes de subir se já estiverem
ocupadas. A stack Compose e `npm run db:start` da CLI usam as mesmas portas
padrão; escolha um fluxo por vez.

## URLs, autenticação e segredos

`SITE_URL` é a URL do frontend que o usuário já abre no navegador.
`SUPABASE_PUBLIC_URL` é
a URL da API alcançável por esse navegador. Por padrão são
`http://localhost:8080` e `http://localhost:54321`. Ao mudar de host ou porta,
atualize as duas e os redirecionamentos permitidos. O endereço na porta
8080 atende o perfil opcional de integração; ajuste `SITE_URL` para o
endereço do frontend existente no seu ambiente.

Configure o frontend existente com `VITE_SUPABASE_URL` igual à URL pública
da API e `VITE_SUPABASE_ANON_KEY` igual à `ANON_KEY` deste ambiente.
O Vite incorpora esses valores no bundle durante o build; alterar esse
destino exige reconstruir a imagem do frontend pelo fluxo já existente.
A URL pública nunca deve ser um nome interno como `http://kong:8000`:
quem acessa a API é o navegador. Os containers usam esse endereço interno
entre si.

`ANON_KEY` é pública e o banco aplica RLS a suas requisições. A chave
`SERVICE_ROLE_KEY`, `JWT_SECRET`, as senhas e `GEMINI_API_KEY` ficam no
servidor. Não coloque esses segredos em variáveis `VITE_*`, commits,
prints ou descrições de tasks. `docker compose config` sem `--quiet`
expande o ambiente e pode exibi-los.

O cadastro local aceita e-mail/senha, com confirmação de e-mail desligada
por padrão (`ENABLE_EMAIL_AUTOCONFIRM=true`). Os e-mails enviados ficam no
Mailpit. Para gerar e classificar questões, acrescente sua
`GEMINI_API_KEY` ao `.env.docker` e recrie o serviço:

```bash
docker compose --env-file .env.docker up -d --force-recreate functions
```

### E-mails do Auth

Os e-mails de confirmação, recuperação de senha, troca de e-mail, convite,
link de acesso e reautenticação usam os templates em PT-BR de
`supabase/templates/`. O Kong os serve na porta interna `8088` (não
publicada; `docker/kong-email-templates.conf`) e o GoTrue os busca por
`GOTRUE_MAILER_TEMPLATES_*`; os assuntos ficam em `GOTRUE_MAILER_SUBJECTS_*`.
Os mesmos arquivos valem para `npm run db:start` e, no Supabase Cloud, são
enviados com `supabase config push` (seções `[auth.email.template.*]` do
`supabase/config.toml`).

Os links apontam para `SITE_URL/auth/confirmar?token_hash=...&type=...`.
A página só chama `verifyOtp` quando a pessoa clica no botão, de modo que
antivírus e filtros que abrem o link antes não gastam o token, e funciona
em qualquer navegador ou aparelho. O e-mail de confirmação também traz o
código de 6 dígitos, aceito em `/verifique-email`. Ao editar um template,
mantenha `{{ .SiteURL }}`, `{{ .TokenHash }}` e o `type` do link. Para ver
os e-mails localmente, use `ENABLE_EMAIL_AUTOCONFIRM=false`, recrie `auth`
e abra o Mailpit.

Sem a chave, as duas Edge Functions respondem com erro de configuração e
as demais funcionalidades continuam disponíveis. O runtime exige JWT nas
duas funções; `OPTIONS` atende o preflight CORS.

## Integração opcional com o frontend pronto

Para verificar os dois juntos, habilite o perfil `frontend`. Ele utiliza
o Dockerfile e o nginx entregues na PR #56 e passa somente a URL pública
e a chave `anon` aos build args. O frontend fica em
<http://localhost:8080>, com healthcheck em `/healthz`.

```bash
docker compose --env-file .env.docker --profile tools --profile frontend up -d --build --wait --wait-timeout 300
python3 docker/scripts/smoke.py --env-file .env.docker --with-frontend
```

O comando principal de inicialização do backend dispensa esse perfil e
não executa o build do frontend. Ao parar ou retomar uma stack que incluiu
esse serviço, acrescente `--profile frontend` aos comandos de ciclo de vida.

## Banco, migrações e persistência

As imagens Supabase estão fixadas por **tag e digest** no Compose. Elas
têm ajustes próprios da CLI e não devem ser trocadas isoladamente por
imagens oficiais de outra versão. No perfil opcional `frontend`, a imagem
é construída do código deste checkout pelo Dockerfile existente.

A imagem do banco contém um schema Supabase inicial e SQL do Universus.
Para impedir que migrações mais novas embutidas na imagem sejam aplicadas
fora da branch atual, o Compose monta `supabase/migrations/` sobre o
diretório de migrações da imagem. Na entrega de 10/11/2026, a `main`
contém 36 arquivos. No primeiro boot, o inicializador executa os arquivos
desse checkout e registra suas versões em
`supabase_migrations.schema_migrations`.

O serviço `migrate` consulta o mesmo histórico: pula versões já aplicadas
e executa cada nova migração em uma transação, com lock no banco para
impedir dois runners concorrentes. Se uma migração falhar, o runner sai
com erro e os serviços dependentes não iniciam. Corrija a causa e execute-o
novamente. Crie sempre um novo arquivo para mudanças futuras; editar o
SQL de uma versão já aplicada não faz o runner executá-la outra vez.

Não há seed de aplicação nesta entrega: `supabase/config.toml` referencia
`seed.sql`, mas esse arquivo não existe no repositório. O Compose não cria
usuários ou quizzes de demonstração. Cadastre a primeira conta pelo app.

| Volume Compose | Conteúdo |
| --- | --- |
| `db-data` | Dados persistentes do PostgreSQL |
| `db-config` | Configuração persistente utilizada pela imagem do banco |
| `storage-data` | Arquivos gravados pelo Storage |

Os nomes efetivos recebem o prefixo do projeto Compose (padrão
`universus`). `stop`, `start` e `down` preservam esses volumes. Mantenha o
mesmo nome de projeto e o mesmo `.env.docker` para reencontrar seus dados.

## Atualizar sem recriar os dados

Antes de atualizar, faça backup do banco, do Storage e do arquivo privado
de ambiente. Traga a nova versão do código e aplique novas migrações:

```bash
git pull --ff-only
docker compose --env-file .env.docker run --rm migrate
docker compose --env-file .env.docker --profile tools up -d --wait --wait-timeout 300
docker compose --env-file .env.docker restart rest functions
python3 docker/scripts/smoke.py --env-file .env.docker
```

O runner também envia ao PostgREST a notificação de atualização do schema.
O restart deixa explícita a atualização do cache REST e dos módulos das
Edge Functions montados do checkout. Atualizações das próprias imagens ou de versão maior do
PostgreSQL exigem um plano de migração específico e teste de restauração;
não se resolvem apenas alterando a tag.

## Verificar e diagnosticar

```bash
docker compose --env-file .env.docker --profile tools ps -a
docker compose --env-file .env.docker logs --tail 100 db migrate auth rest functions kong
python3 docker/scripts/smoke.py --env-file .env.docker
```

O smoke test padrão usa somente a biblioteca padrão do Python e verifica
o backend: Auth, upload e download em um bucket privado do Storage,
cadastro e login, o trigger do perfil, a
RPC `minhas_turmas`, RLS de personagens entre duas contas, JWT obrigatório
e CORS das duas Edge Functions. Cria duas contas temporárias e as remove
pela API administrativa ao terminar, junto com os dados dependentes.
O objeto e o bucket temporários também são removidos. A opção
`--with-frontend` acrescenta `/healthz` e a rota SPA `/ranking` do frontend
quando o perfil de integração estiver ativo.
Execute-o em uma stack sob seu controle. O teste precisa da confirmação
automática de e-mail do perfil local. Nenhuma chamada paga à Anthropic é
realizada: as funções recebem corpos inválidos ou uma chave ausente.

`migrate` deve aparecer como `Exited (0)`; os serviços com healthcheck
devem ficar `healthy`. Caso o `--wait` falhe, consulte o serviço com erro
antes de repetir o comando. Falhas de porta geralmente indicam outro
Supabase local, e falhas de autenticação após reutilizar um volume podem
indicar que o arquivo de credenciais foi trocado.

## Parar, retomar e fazer backup

```bash
docker compose --env-file .env.docker --profile tools stop
docker compose --env-file .env.docker --profile tools start

# Remove os containers e a rede; mantém os volumes e seus dados.
docker compose --env-file .env.docker --profile tools down
```

Para um backup consistente, interrompa novas gravações e pare os serviços
que escrevem antes de copiar banco e arquivos. Mantenha o banco ligado
para executar `pg_dump`:

```bash
umask 077
mkdir -p backups
docker compose --env-file .env.docker --profile tools stop auth rest functions storage realtime meta studio
docker compose --env-file .env.docker exec -T db pg_dump -U postgres -d postgres -Fc > backups/postgres.dump
docker compose --env-file .env.docker run --rm --no-deps --entrypoint /bin/sh db -c 'tar -C /etc/postgresql-custom -czf - .' > backups/db-config.tar.gz
docker compose --env-file .env.docker run --rm --no-deps --entrypoint /bin/sh storage -c 'tar -C /var/lib/storage -czf - .' > backups/storage.tar.gz
cp .env.docker backups/env.docker
docker compose --env-file .env.docker --profile tools up -d --wait --wait-timeout 300
```

O dump inclui o banco da aplicação, Auth, políticas e histórico de
migrações; os bytes de objetos do Storage e a configuração persistente do
banco ficam nos arquivos separados. Guarde também os arquivos de
configuração desta versão do repositório. Antes de
confiar no backup, teste `pg_restore` e a restauração do Storage em um
projeto Compose separado, com portas e volumes próprios.

### Backup agendado

`docker/scripts/backup.sh` automatiza os passos acima. Cada execução cria
`backups/universus-<data UTC>/` com `postgres.dump`, `db-config.tar.gz`,
`storage.tar.gz`, `env.docker`, `repo-config.tar.gz` (compose, `docker/`,
migrações e funções desta versão), `MANIFEST` e `SHA256SUMS`. O dump é
conferido com `pg_restore --list` e os `.tar.gz` com `gzip -t` antes de o
diretório ser publicado; um backup que falha não deixa diretório parcial.

```bash
docker/scripts/backup.sh --dry-run   # mostra destino, retenção e remotos
docker/scripts/backup.sh             # backup com a stack ligada
```

Configuração (variáveis de ambiente ou arquivo indicado em `BACKUP_CONFIG`;
modelo em `docker/backup/backup.env.example`):

| Variável | Padrão | Uso |
| --- | --- | --- |
| `ENV_FILE` | `.env.docker` | Arquivo de ambiente do Compose |
| `BACKUP_DIR` | `./backups` | Destino local (ignorado pelo git) |
| `BACKUP_RETENTION_DAYS` | `7` | Remove backups locais mais antigos |
| `BACKUP_KEEP_MIN` | `3` | Mantém sempre os N mais recentes |
| `BACKUP_STOP_WRITERS` | `0` | `1` para os serviços que gravam durante a cópia |
| `BACKUP_RCLONE_REMOTE` | — | Cópia fora da VPS via `rclone` (S3, B2, Drive…) |
| `BACKUP_REMOTE_RETENTION_DAYS` | `30` | Retenção no remoto `rclone` |
| `BACKUP_RSYNC_TARGET` | — | Cópia fora da VPS via `rsync`/SSH |

O `pg_dump` já é um snapshot consistente do banco. Com
`BACKUP_STOP_WRITERS=0` (padrão) o site continua no ar, mas um upload feito
durante a cópia pode ficar só no banco ou só no Storage; use `1` quando
puder aceitar cerca de um minuto de indisponibilidade. Sem destino remoto o
script avisa que o backup existe só na VPS: configure ao menos um.

Agendamento diário com systemd (recomendado):

```bash
sudo install -d -m 700 /etc/universus
sudo install -m 600 docker/backup/backup.env.example /etc/universus/backup.env
sudo cp docker/backup/universus-backup.{service,timer} /etc/systemd/system/
# Ajuste User= e WorkingDirectory= no .service para o usuário e o checkout reais.
sudo systemctl daemon-reload
sudo systemctl enable --now universus-backup.timer
sudo systemctl start universus-backup.service   # primeira execução manual
journalctl -u universus-backup.service -n 50
```

O timer roda às 03:30 com atraso aleatório de até 15 minutos e
`Persistent=true` executa o backup perdido se a VPS estava desligada.
Sem systemd, use `docker/backup/crontab.example`. Um `flock` impede duas
execuções simultâneas. O usuário do serviço precisa acessar o Docker.

`docker compose down -v` **apaga os volumes**, incluindo banco e arquivos do
Storage. Use somente para descartar um ambiente e depois de conferir o
nome do projeto e seus backups.

## Uso em servidor

Esta configuração inicia com URLs HTTP locais, e-mails capturados e
cadastro sem confirmação. Para acesso externo, configure domínio, proxy
com HTTPS para aplicação e API, suporte a WebSocket e as URLs públicas
correspondentes. Configure SMTP real e confirmação de e-mail antes de
oferecer cadastro público. Mantenha Studio e Mailpit restritos ao host ou
acesse-os por túnel SSH.

O login Google não é habilitado por esta configuração. Para adicioná-lo,
configure o provedor no Auth e as credenciais OAuth no servidor, com
redirect para `https://SUA_API/auth/v1/callback` no Google. O
`supabase/config.toml` configura a stack da CLI; ele não altera as
variáveis dos containers deste Compose.

Referências: [self-hosting oficial do Supabase](https://supabase.com/docs/guides/self-hosting/docker),
[guia de instalação](INSTALACAO.md) e
[Dockerfile do frontend](../Dockerfile).
