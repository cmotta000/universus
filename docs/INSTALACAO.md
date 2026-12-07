# Instalação em uma máquina nova

O que precisa existir **antes** do `git clone`, o que o `npm install` resolve
sozinho e o que o clone **não** traz e você precisa criar na mão.

## TL;DR

```bash
git clone https://github.com/CAMPUSCEUB/universus.git
cd universus

nvm use          # opcional, lê o .nvmrc (Node 24)
npm install      # traz tudo, inclusive a CLI do Supabase

cp .env.example .env
npm run db:start # sobe o Supabase local (precisa do Docker rodando)
# copie a anon key impressa para o .env

npm run dev      # http://localhost:5173
```

Se você **não** vai rodar o banco local, pule o `db:start` e aponte o `.env`
para o Supabase remoto do time — aí o Docker não é necessário.

---

## 1. O que instalar na máquina

Só três coisas. Todo o resto vem pelo `npm install`.

| Ferramenta | Versão | Obrigatório? | Para quê |
| --- | --- | --- | --- |
| **Git** | qualquer recente | Sim | clonar o repositório |
| **Node.js** | 24 (ver `.nvmrc`) | Sim | roda o Vite, o ESLint e a CLI do Supabase |
| **Docker Desktop** | 28+ | Só para o banco local | o `supabase start` sobe Postgres, Auth, Storage e Edge Functions em containers |

### Node.js

O `.nvmrc` fixa a versão **24**. Com [nvm](https://github.com/nvm-sh/nvm)
(ou [nvm-windows](https://github.com/coreybutler/nvm-windows)):

```bash
nvm install
nvm use
```

> Versões anteriores do README pediam "Node 20+", que é o piso das
> ferramentas. O `.nvmrc` é a versão em que o projeto é de fato desenvolvido
> e testado — em caso de dúvida, siga ele: é o que o `nvm use` lê.

Verificado nesta stack: Node `v24.14.1`, npm `11.11.0`.

### Docker Desktop

Necessário **apenas** para o perfil local (`npm run db:start`). Ele precisa
estar **rodando**, não só instalado — se o Docker estiver fechado, o
`db:start` falha com um erro de conexão com o daemon, não com uma mensagem
sobre Docker.

Quem vai trabalhar só contra o Supabase remoto do time pode pular o Docker
inteiro.

### O que **não** precisa instalar

- **CLI do Supabase** — vem como dependência de desenvolvimento
  (`supabase` no `package.json`). Os scripts `db:*` a chamam via npm. Não
  instale global: uma CLI global em outra versão diverge da que o projeto usa.
- **Deno** — as Edge Functions são escritas em Deno, mas quem as executa é o
  container do edge runtime (`deno_version = 2` no `supabase/config.toml`).
  Só instale se quiser type-check/autocomplete das functions no editor.
- **Postgres, psql** — sobem dentro do Docker.

---

## 2. O que o `npm install` traz

Um comando só. A lista abaixo é para consulta — você não instala nada disso à mão.

> O `package-lock.json` está versionado, então dá para usar **`npm ci`** em vez
> de `npm install`: ele instala exatamente as versões do lock, sem atualizar
> nada. É o comando certo para reproduzir a máquina de outra pessoa e para CI.
> O `npm install` pode subir versões dentro das faixas do `package.json`.

### Dependências de runtime

| Pacote | Para quê |
| --- | --- |
| `react`, `react-dom` | a biblioteca de UI |
| `react-router-dom` | roteamento das telas do dashboard |
| `@supabase/supabase-js` | cliente do banco, auth e RPCs |
| `bootstrap` | base de estilo |
| `@fortawesome/fontawesome-free` | ícones da sidebar |
| `three`, `@react-three/fiber`, `@react-three/drei` | o personagem 3D |
| `pdfjs-dist` | leitura de PDF no navegador, para gerar questões |

### Dependências de desenvolvimento

| Pacote | Para quê |
| --- | --- |
| `vite`, `@vitejs/plugin-react` | servidor de dev e build |
| `eslint`, `@eslint/js`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, `globals` | o `npm run lint` |
| `supabase` | a CLI usada pelos scripts `db:*` |
| `@types/react`, `@types/react-dom` | tipos para o editor |

---

## 3. O que o clone **não** traz

Estão no `.gitignore` — se você esquecer, o app sobe e quebra na primeira tela
que fala com o banco.

| Arquivo | Obrigatório? | O que colocar |
| --- | --- | --- |
| `.env` | **Sim** | copie de `.env.example` e preencha um dos dois perfis |
| `supabase/.env.local` | Não | segredos do stack local (chave da IA, Google OAuth) |
| `node_modules/` | — | resolvido pelo `npm install` |

### `.env` — escolha **um** dos dois perfis

O `.env.example` já traz os dois comentados.

**Perfil local** (recomendado para desenvolver): banco na sua máquina, dá para
quebrar e recriar à vontade.

```ini
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=<a chave que o `npm run db:start` imprime>
```

**Perfil remoto**: o projeto compartilhado do time. Use só quando precisar dos
dados reais — todo mundo escreve no mesmo banco.

```ini
VITE_SUPABASE_URL=https://<ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon key do painel>
```

> O Vite lê as variáveis **só na inicialização**. Trocou de perfil, reinicie o
> `npm run dev` — senão o app segue no banco anterior sem avisar.

### `supabase/.env.local` — opcional

Só afeta o stack local. Sem ele o app funciona; o que para são as
funcionalidades abaixo.

```bash
# Geração e classificação de questões por IA (Edge Functions).
# Sem isto, as duas functions respondem erro de configuração e o
# resto do app segue normal.
# Chave em https://platform.claude.com/settings/keys
ANTHROPIC_API_KEY=...

# Login com Google no ambiente LOCAL. São as mesmas credenciais do
# projeto remoto (painel > Authentication > Providers > Google).
SUPABASE_AUTH_GOOGLE_CLIENT_ID=...apps.googleusercontent.com
SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=GOCSPX-...
```

Para o Google funcionar local ainda faltam dois passos, descritos no
`supabase/config.toml`: cadastrar `http://127.0.0.1:54321/auth/v1/callback`
nas *Authorized redirect URIs* do OAuth Client e trocar `enabled = false` para
`true` em `[auth.external.google]`. Enquanto não fizer os dois, use e-mail e
senha no local.

---

## 4. Passo a passo

```bash
# 1. Clonar
git clone https://github.com/CAMPUSCEUB/universus.git
cd universus

# 2. Versão do Node (opcional, mas evita surpresa)
nvm use

# 3. Dependências — traz também a CLI do Supabase
npm install

# 4. Variáveis de ambiente
cp .env.example .env

# 5. Banco local (exige Docker Desktop ABERTO)
npm run db:start
```

O `db:start` cria o banco do zero a partir de `supabase/migrations/` e imprime
a `anon key` local. Cole-a no `.env` (passo 4).

```bash
# 6. Front
npm run dev
```

- App: <http://localhost:5173>
- Supabase Studio: <http://localhost:54323>

O banco local começa **vazio**. Crie uma conta de professor pela tela de
cadastro do próprio app — a confirmação de e-mail está desligada no local.

> Todo quiz publicado precisa estar dentro de uma turma. Depois de criar a conta
> de professor, o primeiro passo é criar uma turma em `/dashboard/turmas`; sem
> isso o botão de publicar fica desabilitado. Ver
> [ADR 0003](decisoes/0003-turma-como-container.md).

---

## 5. Portas usadas

Se alguma estiver ocupada, o `db:start` falha. Todas são configuráveis em
`supabase/config.toml`.

| Porta | Serviço |
| --- | --- |
| 5173 | Vite (front) |
| 54321 | API do Supabase (REST, Auth, Edge Functions) |
| 54322 | Postgres |
| 54323 | Supabase Studio |
| 54324 | Servidor de e-mail local (Inbucket) |
| 54320 | Banco *shadow* (usado em `db reset` / diff) |
| 54329 | Pooler de conexões |

---

## 6. Scripts do dia a dia

| Comando | O que faz |
| --- | --- |
| `npm run dev` | sobe o front em modo desenvolvimento |
| `npm run build` | build de produção em `dist/` |
| `npm run lint` | ESLint em todo o projeto |
| `npm run db:start` | sobe o stack local do Supabase |
| `npm run db:stop` | derruba o stack (os dados ficam) |
| `npm run db:reset` | recria o banco do zero pelas migrações — **apaga os dados locais** |
| `npm run db:status` | mostra URLs e chaves do stack local |

---

## 7. Imagem Docker do front (opcional)

O fluxo acima (`npm run dev`) **não muda**. A imagem serve para rodar o
build de produção (nginx + `dist/`) com o mesmo Node 24 do `.nvmrc`.

```bash
docker build \
  --build-arg VITE_SUPABASE_URL=https://SEU_REF.supabase.co \
  --build-arg VITE_SUPABASE_ANON_KEY=sua_anon_key \
  -t universus-web:latest .

docker run --rm -p 8080:80 universus-web:latest
# http://localhost:8080  —  healthcheck: /healthz
```

As variáveis `VITE_*` entram no bundle **no momento do build**. Trocar
depois exige reconstruir a imagem. Detalhes no cabeçalho do `Dockerfile`.

Para executar o **backend Supabase** com as imagens fornecidas, siga o
[guia Docker Compose](DOCKER.md). Ele reúne banco, Auth, REST,
Storage e Edge Functions, com credenciais geradas, volumes persistentes,
Studio opcional, migrações e testes do backend. O frontend já pronto
pode conectar-se a essa API; há um perfil opcional para testar a
integração. Esse fluxo exige
Docker Compose e Python 3, e dispensa Node e a CLI no host. Use uma stack
por vez: a CLI e o Compose compartilham as portas padrão do Supabase.

---

## 8. Quando algo não sobe

| Sintoma | Causa provável |
| --- | --- |
| `db:start` erra falando em *daemon* / *pipe* | Docker Desktop instalado mas **fechado** |
| App abre mas toda tela de dados falha | `.env` ausente, vazio, ou Vite não reiniciado após editá-lo |
| "Unsupported provider: provider is not enabled" no login Google | perfil local com `[auth.external.google] enabled = false` — use e-mail/senha ou configure as credenciais |
| Funções de IA respondem erro de configuração | falta `ANTHROPIC_API_KEY` em `supabase/.env.local` |
| RPC responde 404 / "function not found" | banco local desatualizado — `npm run db:reset` aplica as migrações novas |
| `db:start` reclama de porta em uso | outro stack do Supabase rodando; `npm run db:stop` no projeto antigo |

---

## Links

- [README](../README.md) — visão geral e como se joga
- [Docker Compose — backend Supabase](DOCKER.md)
- [Contrato do quiz aberto](CONTRATO-QUIZ-ABERTO.md)
- [ADR 0003 — Turmas](decisoes/0003-turma-como-container.md)
- [ADR 0004 — Remoção do modo ao vivo](decisoes/0004-remover-modo-ao-vivo.md)
