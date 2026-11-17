# Manual de teste — stack Supabase do Universus em Docker

## Atalho: o orquestrador (Docker Compose) faz tudo isto sozinho

```powershell
python docker/supabase/orquestrar.py tudo --sem-publicar
```

Prepara a config → build das imagens → `docker compose up -d` (projeto
`universus-supabase`) → espera os 11 containers ficarem saudáveis → aplica
migrations novas → roda os testes deste manual (19 checagens) → **só se todos
passarem** e sem `--sem-publicar`, faz push das imagens `:v1supa` no Docker Hub.

| Comando | O que faz |
|---|---|
| `tudo` | ciclo completo (opções: `--sem-build`, `--sem-publicar`) |
| `testar` | só os testes, no stack que está no ar |
| `status` | containers e health (`docker compose ps -a`) |
| `logs <servico>` | últimas linhas (`db`, `auth`, `kong`, `storage`...) |
| `atualizar <servico>` | recria só esse serviço (`up --no-deps --force-recreate`) |
| `parar` | `compose down` (dados ficam nos volumes) |
| `zerar --sim` | `compose down -v`: apaga banco e Storage |
| `voltar-cli` | `parar` + `npm run db:start` |

Todo serviço tem `restart: unless-stopped`: container que cai volta sozinho e o
stack sobe junto com o Docker Desktop. O `subir` usa `--pull never`, então a
imagem testada é sempre o build local, nunca a `:v1supa` do Hub.

> CLI e compose usam **as mesmas portas**. O orquestrador para a CLI antes de
> subir (e remove o stack antigo do Swarm `universus`, se ainda existir).
> Cada um tem **seus próprios volumes**: o banco do compose é
> `universus-supabase_db-data`. Em 17/11/2026 o Swarm foi aposentado: os dados
> dele foram copiados para esse volume e o banco anterior do compose ficou em
> `universus-supabase_db-data-bak-20261117`.

O resto deste manual é o mesmo teste feito à mão, passo a passo — útil para
entender cada peça ou investigar quando o `testar` acusar falha.

---

Roteiro para conferir, do zero, que o stack do `docker-compose.yml` funciona.
Todos os comandos são **PowerShell** e rodam a partir da raiz do repositório:

```powershell
cd "C:\Users\luism\Downloads\UNIVERSUS 3\universus"
```

Leva uns 10 minutos. Cada passo diz o que você deve ver; se aparecer outra
coisa, a seção **Se algo falhar** no fim diz onde olhar.

---

## 0. Pré-requisitos (uma vez só)

| O quê | Como conferir |
|---|---|
| Docker Desktop rodando | `docker info` responde sem erro |
| Config local gerada | existe `docker\supabase\config\env\auth.env` |

Se a pasta `config` não existir (máquina nova, repo recém-clonado):

```powershell
npm run db:start                         # a CLI sobe e cria as chaves locais
python docker\supabase\gerar-config.py   # copia tudo para docker\supabase\config
npm run db:stop
```

Opcionais, em `docker\supabase\config\env\` (fora do git):

| Arquivo | Para quê | Conteúdo |
|---|---|---|
| `auth-google.env` | login com Google | ver comentário no `docker-compose.yml`, serviço `auth` |
| `segredos.env` | funções de IA | `GEMINI_API_KEY=...` |

---

## 1. Subir o stack

A CLI e o compose usam **as mesmas portas**. Nunca os dois juntos:

```powershell
npm run db:stop
docker compose -f docker/supabase/docker-compose.yml up -d
```

Para um teste **do zero** (banco vazio + migrations), apague o volume antes:

```powershell
docker compose -f docker/supabase/docker-compose.yml down -v
docker compose -f docker/supabase/docker-compose.yml up -d
```

## 2. Todos os serviços de pé

```powershell
docker compose -f docker/supabase/docker-compose.yml ps
```

**Esperado:** 11 linhas `Up`; as que têm healthcheck mostram `(healthy)`.
`rest` e `edge_runtime` não têm healthcheck — `Up` basta. O banco leva ~1 min
no primeiro boot (está rodando as migrations).

## 3. Banco e migrations

```powershell
docker compose -f docker/supabase/docker-compose.yml exec db psql -U postgres -c "select count(*) as migrations from supabase_migrations.schema_migrations;"
```

**Esperado:** `39` (ou o número de arquivos em `supabase\migrations`).

## 4. Carregar as chaves no terminal

Os passos 5 a 8 usam estas variáveis. Rode uma vez por janela do PowerShell:

```powershell
$API  = "http://127.0.0.1:54321"
$ANON = ((Get-Content docker\supabase\.env) -match '^ANON_KEY=').Split('=',2)[1]
$SRV  = ((Get-Content docker\supabase\config\env\storage.env) -match '^SERVICE_KEY=').Split('=',2)[1]
```

> `$SRV` é a service_role local: ignora o RLS. Só serve para teste aqui.

## 5. Cadastro, login e RLS

```powershell
# cadastra um usuário de teste e guarda o token
$r = Invoke-RestMethod -Method Post "$API/auth/v1/signup" `
  -Headers @{ apikey = $ANON } -ContentType "application/json" `
  -Body '{"email":"teste@example.com","password":"senha-teste-123","data":{"nome":"Teste"}}'
$TOKEN = $r.access_token

# logado: o profile do usuário novo existe (criado pelo trigger)
Invoke-RestMethod "$API/rest/v1/profiles?select=name,email,role" `
  -Headers @{ apikey = $ANON; Authorization = "Bearer $TOKEN" }

# sem login, o RLS esconde tudo
Invoke-RestMethod "$API/rest/v1/profiles?select=id" -Headers @{ apikey = $ANON }
```

**Esperado:** a primeira consulta lista `Teste / teste@example.com / aluno`
**junto com os outros profiles** — a policy `profiles_select_autenticados`
deixa qualquer usuário logado ver todos (o ranking precisa disso). A segunda
volta **vazia**. Se a segunda listar profiles, o RLS está quebrado.

## 6. Storage (o mais importante)

O Universus ainda **não cria bucket nenhum** nas migrations; este teste cria um
temporário, exercita o ciclo inteiro e apaga no fim.

```powershell
$H = @{ apikey = $SRV; Authorization = "Bearer $SRV" }

# 6.1 criar bucket privado
Invoke-RestMethod -Method Post "$API/storage/v1/bucket" -Headers $H `
  -ContentType "application/json" -Body '{"id":"teste-manual","name":"teste-manual","public":false}'

# 6.2 upload
"ola universus" | Set-Content -Encoding ascii $env:TEMP\teste.txt
Invoke-RestMethod -Method Post "$API/storage/v1/object/teste-manual/pasta/teste.txt" `
  -Headers $H -ContentType "text/plain" -InFile $env:TEMP\teste.txt

# 6.3 download
Invoke-RestMethod "$API/storage/v1/object/teste-manual/pasta/teste.txt" -Headers $H

# 6.4 sem permissão: anon NÃO pode ler bucket privado
try { Invoke-RestMethod "$API/storage/v1/object/teste-manual/pasta/teste.txt" `
        -Headers @{ apikey = $ANON; Authorization = "Bearer $ANON" } }
catch { "bloqueado: " + $_.Exception.Response.StatusCode }

# 6.5 URL assinada (link temporário, 60 s, sem login)
$s = Invoke-RestMethod -Method Post "$API/storage/v1/object/sign/teste-manual/pasta/teste.txt" `
  -Headers $H -ContentType "application/json" -Body '{"expiresIn":60}'
Invoke-RestMethod "$API/storage/v1$($s.signedURL)"

# 6.6 o arquivo está no volume (persiste a restart)
docker compose -f docker/supabase/docker-compose.yml exec storage sh -c "find /mnt -type f"

# 6.7 limpeza
Invoke-RestMethod -Method Delete "$API/storage/v1/object/teste-manual" -Headers $H `
  -ContentType "application/json" -Body '{"prefixes":["pasta/teste.txt"]}'
Invoke-RestMethod -Method Delete "$API/storage/v1/bucket/teste-manual" -Headers $H
```

**Esperado:**

| Passo | Resultado |
|---|---|
| 6.1 | `name: teste-manual` |
| 6.2 | `Key: teste-manual/pasta/teste.txt` |
| 6.3 | `ola universus` |
| 6.4 | `bloqueado: BadRequest` — HTTP 400 com `NoSuchKey` no corpo: o Storage finge que o arquivo não existe, em vez de dizer "sem permissão" |
| 6.5 | `ola universus` |
| 6.6 | um caminho em `/mnt/stub/stub/teste-manual/pasta/teste.txt/...` |
| 6.7 | `Successfully deleted` |

**Pelo navegador:** Studio → http://127.0.0.1:54323 → **Storage** → New bucket →
arraste um arquivo → clique nele → *Get URL*. É o mesmo teste, visual.

> Quando o app passar a usar Storage, o bucket e as policies de `storage.objects`
> devem nascer numa migration — senão o stack novo sobe sem eles. Usuário
> logado só consegue fazer upload se houver policy permitindo.

## 7. Edge functions

```powershell
Invoke-RestMethod -Method Post "$API/functions/v1/classificar-questoes" `
  -Headers @{ apikey = $ANON; Authorization = "Bearer $TOKEN" } -ContentType "application/json" `
  -Body '{"questoes":[{"pergunta":"Quanto e 2+2?","alternativas":["3","4","5","6"]}]}'
```

**Esperado:**
- **sem** `segredos.env`: erro `GEMINI_API_KEY não configurada` — prova que o
  Kong validou o JWT e a função rodou;
- **com** `segredos.env`: `classificacoes` com `dificuldade` e `subcategoria`.

A função exige um **JWT válido** — e a anon key conta como um (o Kong a repassa
como token; no Supabase da nuvem é igual). Quem barra visitante é o código da
função, não o gateway. Para ver o gateway recusar, mande um token inválido:

```powershell
try { Invoke-RestMethod -Method Post "$API/functions/v1/classificar-questoes" `
        -Headers @{ apikey = $ANON; Authorization = "Bearer token-invalido" } `
        -ContentType "application/json" -Body '{}' }
catch { "recusado: " + [int]$_.Exception.Response.StatusCode }
```

**Esperado:** `recusado: 401`.

## 8. Front no navegador

1. http://localhost:8080 → tela de login.
2. Entre com `teste@example.com` / `senha-teste-123` → **dashboard**.
3. Recarregue a página em `/ranking`: precisa abrir, não 404.
4. *(com `auth-google.env`)* Sair → **Entrar com Google** → escolher conta →
   volta logado no dashboard.

## 9. Ferramentas

| O quê | Onde | Esperado |
|---|---|---|
| Studio | http://127.0.0.1:54323 | painel com as tabelas do Universus |
| E-mails | http://127.0.0.1:54324 | caixa do Mailpit (e-mails de auth caem aqui) |
| Postgres direto | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` | conecta no DBeaver/psql |

## 10. Limpar e voltar para a CLI

```powershell
# apaga o usuário de teste
docker compose -f docker/supabase/docker-compose.yml exec db psql -U postgres -c "delete from auth.users where email='teste@example.com';"

docker compose -f docker/supabase/docker-compose.yml down      # para, mantém dados
# ou: ... down -v                                              # para e zera tudo
npm run db:start                                               # volta para a CLI
```

---

## Se algo falhar

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| `port is already allocated` no `up` | CLI ainda rodando | `npm run db:stop` |
| `db` nunca fica healthy | migration quebrou no 1º boot | `docker compose -f docker/supabase/docker-compose.yml logs db` e procure `ERROR`; corrija e rode `down -v` + `up` |
| Passo 3 mostra menos de 39 | volume antigo, de antes de uma migration nova | `down -v` + `up` (zera dados) |
| `env file ... not found` | falta `config\` | seção 0 |
| `Invalid API key` / 401 em tudo | chaves de outra geração | rode `gerar-config.py` de novo e `up -d --force-recreate` |
| Storage 6.1 dá 401/403 | `$SRV` vazio | refaça o passo 4 na mesma janela |
| Google: `provider is not enabled` | sem `auth-google.env` | crie o arquivo e `up -d auth` |
| Google: `redirect_uri_mismatch` | URI não cadastrada no client | Google Cloud → client → adicionar `http://127.0.0.1:54321/auth/v1/callback` (pode levar minutos para valer) |
| Função: `GEMINI_API_KEY não configurada` | falta `segredos.env` | crie e `up -d edge_runtime` |

Logs de qualquer serviço:

```powershell
docker compose -f docker/supabase/docker-compose.yml logs -f <servico>   # db, auth, storage, kong...
```
