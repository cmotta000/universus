# Universus

Repositório institucional de Projeto Integrador criado a partir do template do CEUB.

> **Aviso:** a parte de CI/CD deste projeto está no projeto de uma organização. Caso queira mais detalhes, entre em contato.

> **Professor(a):** Sérgio Cozzetti
>
>- Leia as AS DIRETRIZES INSTITUCIONAIS constantes no repositório [DIRETRIZES](https://github.com/CAMPUSCEUB/DIRETRIZES), em especial o [Guia dos Professores](https://github.com/CAMPUSCEUB/DIRETRIZES/guias/github-enterprise-campus-ceub.md) e o [checklist do GitHub Enterprise](https://github.com/CAMPUSCEUB/DIRETRIZES/guias/github-enterprise-campus-ceub.md).
>
> **Estudante:** Dania Sadallah; João César; Thiago França; Luís Miguel; Gabriel Teles
>
> - Leia o [guia dos alunos](docs/guia-alunos.md).


## Identificação do repositório 

| Campo | Informação |
| --- | --- |
| Instituição | CEUB |
| Organização no GitHub | CampusCEUB |
| Professor(a) responsável pela criação: | Sérgio Cozzetti |
| Equipe | Dania Sadallah; João César; Thiago França; Luís Miguel; Gabriel Teles |
| IDProjeto | Informar o ID do Projeto conforme consta no Portfólio de Projetos de TI do CEUB|

## Problema

Descreva sucintamente o problema, a oportunidade ou a necessidade que este projeto pretende tratar.

- O projeto busca atender à dificuldade dos professores em criar, aplicar e acompanhar atividades avaliativas de forma dinâmica e eficiente. Ao mesmo tempo, pretende suprir a necessidade de proporcionar aos estudantes uma experiência de aprendizagem mais **interativa, motivadora e envolvente**, utilizando recursos de gamificação para estimular a participação e o acompanhamento do desempenho.


## Solução proposta

Descreva sucintamente a solução planejada, o público atendido e o valor esperado.

- O **Universus** será uma plataforma de quizzes educacionais gamificados voltada para professores e estudantes. A solução permitirá a criação e gestão de questionários, participação dos estudantes, feedback e acompanhamento do desempenho. Por meio de recursos como **pontuação, ranking e recompensas**, busca-se aumentar o engajamento, a motivação e a participação dos alunos no processo de aprendizagem. O valor esperado é contribuir para uma experiência educacional mais **interativa, dinâmica e motivadora**.

## Estrutura deste repositório

| Item | Link |
| --- | --- |
| Backlog | Vincular o GitHub Project |
| Sprints | [sprints/README.md](sprints/README.md) |
| Entregas | [entregas/README.md](entregas/README.md) |
| Requisitos | [docs/requisitos.md](docs/requisitos.md) |
| Arquitetura | [docs/arquitetura.md](docs/arquitetura.md) |

## Como se joga

O Universus tem **um** modo de jogo: o **quiz aberto**, assíncrono.

1. O professor publica um quiz para uma turma e define a janela — quando abre e
   quando fecha. Pode deixar sem prazo.
2. O banco devolve um **código de 6 caracteres**. O professor manda esse código
   para a turma (ou o aluno acha o quiz na própria turma, sem código nenhum).
3. Cada aluno joga **quando quiser, no próprio ritmo**. O cronômetro é dele:
   recarregar a página não zera o tempo e não rende bônus de graça. Quem para no
   meio retoma de onde parou.
4. No fim (ou quando o prazo acaba) o aluno recebe o XP e o professor vê o
   resultado, pergunta a pergunta.

A pontuação depende só da dificuldade da pergunta: fácil vale 100, média 200 e
difícil 300. Responder mais rápido não dá ponto extra; o tempo é só o limite.

> **Não existe mais partida ao vivo.** O modo em que o professor abria uma sala,
> projetava o código e conduzia a turma pergunta a pergunta foi removido em
> 2026-09-15 — telas, rotas, RPCs e Realtime. As partidas ao vivo que já
> aconteceram continuam no histórico e no ranking. O porquê está no
> [ADR 0004](docs/decisoes/0004-remover-modo-ao-vivo.md).

O racional do modo assíncrono está no
[ADR 0002](docs/decisoes/0002-quiz-aberto-assincrono.md) e o contrato entre
back-end e front-end em
[docs/CONTRATO-QUIZ-ABERTO.md](docs/CONTRATO-QUIZ-ABERTO.md).

## Turmas

**Toda sala nasce dentro de uma turma.** É o que mantém os resultados de cada
grupo separados e dá ao aluno um lugar com todos os seus quizzes, em vez de um
código avulso por vez.

| | Professor | Aluno |
| --- | --- | --- |
| **Criar / entrar** | Cria a turma e escolhe se ela é privada 🔒 ou pública 🌐 | Entra pelo **convite** (código de 8 caracteres) ou pela **vitrine** de turmas públicas |
| **Dentro dela** | Painel de resultados só daquela turma + lista de quem entrou | Todos os quizzes abertos da turma, para jogar quando quiser |

Duas regras que valem a pena saber de cor:

- **A turma organiza a navegação, não tranca a porta.** O código do *quiz*
  (6 caracteres) continua funcionando sempre, para qualquer quiz publicado, sem
  precisar ser membro de nada. O que `privada` muda é a vitrine: os quizzes de uma turma
  privada não são anunciados para quem não foi convidado.
- **Código de turma tem 8 caracteres; o de quiz publicado tem 6.** Eles vivem em
  tabelas diferentes e poderiam colidir — os tamanhos distintos evitam a
  ambiguidade.

Salas abertas antes desta regra continuam em "Sem turma", com o histórico
intacto; o professor pode arquivá-las uma a uma pelo painel de resultados. O
racional completo está no
[ADR 0003](docs/decisoes/0003-turma-como-container.md).

## Compartilhar com outros professores

Um professor pode passar um **quiz** ou uma **sala** para um colega. São duas coisas
diferentes:

| | Compartilhar o quiz | Compartilhar a sala |
| --- | --- | --- |
| **Onde** | Meus Jogos → **🤝 Compartilhar** | Detalhe da sala → **🤝 Compartilhar sala com professor** |
| **Quem pode** | Só o dono do quiz | Só quem abriu a sala |
| **O colega pode** | Ver o quiz com o gabarito, publicá-lo nas turmas **dele** e duplicá-lo | Ver placar, tentativas e o pergunta a pergunta |
| **O colega não pode** | Editar, excluir nem recompartilhar o original | Mudar a configuração, o prazo nem encerrar a sala |

### Passo a passo: compartilhar um quiz

1. Em **Meus Jogos**, clique em **🤝 Compartilhar** no quiz.
2. Digite o e-mail do colega e clique em **Compartilhar**. O e-mail precisa ser de uma
   conta de **professor** já cadastrada no Universus. E-mail de aluno, inexistente ou o
   seu próprio é recusado com uma mensagem explicando o motivo. Compartilhar de novo
   com a mesma pessoa não cria registro repetido.
3. O colega aparece na lista abaixo do campo. **Remover** tira o acesso.

Do lado de quem recebe:

- O quiz aparece em **Meus Jogos → Compartilhados comigo**, com o nome do dono e três
  botões: **Publicar** (leva à tela **Salas**, onde ele escolhe uma turma dele e abre a
  sala), **Duplicar para mim** e
  **Sair** (deixa de receber o quiz).
- Em **Salas**, o quiz entra na lista de publicação com o selo "compartilhado por …".
- **Duplicar para mim** cria uma cópia só dele: privada, com código novo e com a
  dificuldade observada zerada. É o caminho para quem quer **editar** o quiz; o
  original continua intocado e as correções do dono não chegam à cópia.

O que acontece quando o acesso acaba (o dono remove ou o colega sai):

- o colega não abre salas novas com o quiz;
- as salas que ele **já abriu** continuam, com histórico, ranking e resultados dele;
- cópias feitas com "Duplicar para mim" continuam dele.

> **Por que não consigo excluir meu quiz?** Se algum colega já abriu sala com ele,
> a exclusão apagaria em cascata os resultados das turmas desse colega, então o banco
> recusa. Tire o compartilhamento: ninguém abre salas novas e o quiz fica guardado.

### Passo a passo: compartilhar uma sala

1. Abra os resultados da sala (Salas → a sala → detalhe).
2. Clique em **🤝 Compartilhar sala com professor**, informe o e-mail e confirme.
3. O colega encontra a sala em **Salas → Salas compartilhadas comigo** e vê os
   resultados com o aviso "🤝 Sala compartilhada com você"; a configuração e o
   encerramento aparecem desabilitados.

Serve para co-docência e coordenação acompanharem uma turma sem poder alterar nada.
Lembre que o colega passa a ver nomes e notas dos alunos daquela sala.

As regras ficam no banco, não só na tela: as policies de escrita continuam exigindo o
dono, e o aluno continua sem ler o gabarito antes de responder. Detalhes, RPCs e o
teste automatizado estão no
[ADR 0006](docs/decisoes/0006-compartilhamento-quiz-professores.md).

## Como rodar o projeto

### Stack

| Camada | Tecnologia |
| --- | --- |
| Front-end | React 19 + Vite 8 |
| Roteamento | React Router DOM 6 |
| Estilo | Bootstrap 5 + CSS próprio |
| 3D / visual | Three.js, React Three Fiber, Drei |
| Back-end | Supabase (Postgres, Auth, Storage, Edge Functions) |
| Leitura de PDF | pdf.js (`pdfjs-dist`) |
| Geração de questões | Edge Function `gerar-questoes` (API da Anthropic (Claude Haiku 5.5)) |
| Classificação de questões | Edge Function `classificar-questoes` (API da Anthropic (Claude Haiku 5.5)) |
| Ambiente de desenvolvimento | Vite + Supabase CLI |
| Lint | ESLint 10 |

### Pré-requisitos

- **Node.js 24** (versão do `.nvmrc`) — roda o front (Vite) e a CLI do Supabase
- **Docker Desktop** — só para o banco local; quem for usar o Supabase remoto
  do time pode pular
- **Git**

A CLI do Supabase **não** precisa ser instalada à parte: ela vem no
`npm install`. O guia completo, com o que o clone não traz e o que fazer
quando algo não sobe, está em
[docs/INSTALACAO.md](docs/INSTALACAO.md).

### Passo a passo

```bash
# 1. Clonar o repositório
git clone https://github.com/CAMPUSCEUB/universus.git
cd universus

# 2. Instalar as dependências (traz a CLI do Supabase)
npm install

# 3. Subir o Supabase local — cria o banco a partir de supabase/migrations
npm run db:start

# 4. Configurar as variáveis de ambiente
cp .env.example .env
```

> O `db:start` sobe o Supabase local pela CLI oficial. Se preferir não rodar
> nada local, pule os passos 3 e 5 e aponte o `.env` para o projeto remoto do
> time (ver abaixo).

O passo 3 imprime a `anon key` do ambiente local. Cole no `.env`:

```
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=<a chave impressa pelo db:start>
```

> O arquivo `.env` está no `.gitignore` e **nunca** deve ser commitado.
> Apenas o `.env.example`, sem valores reais, fica versionado.

```bash
# 5. Subir o front
npm run dev
```

A aplicação fica em <http://localhost:5173> e o Supabase Studio em
<http://localhost:54323>.

O banco local começa vazio: crie uma conta de professor pela tela de
cadastro do próprio app (a confirmação de e-mail está desligada no
ambiente local).

Para apontar o app para o Supabase **remoto** do time, troque as duas
variáveis do `.env` pelas credenciais do painel — os dois perfis estão
comentados no `.env.example`.

### Scripts disponíveis

| Comando | O que faz |
| --- | --- |
| `npm run db:start` | Sobe o Supabase local e aplica as migrações |
| `npm run db:stop` | Derruba o Supabase local (os dados continuam lá) |
| `npm run db:reset` | Apaga o banco local e reaplica todas as migrações do zero |
| `npm run db:status` | Mostra portas e chaves do ambiente local |
| `npm run dev` | Sobe o front com HMR em <http://localhost:5173> |
| `npm run build` | Gera o build de produção em `dist/` |
| `npm run preview` | Serve localmente o build de produção |
| `npm run lint` | Roda o ESLint em todo o projeto |

### Banco de dados e Edge Functions

`supabase/migrations/` é a **fonte da verdade** do schema: o banco inteiro
(tabelas, RLS, funções, views) é reconstruível a partir dali com
`npm run db:reset`. Mudança de banco vira arquivo `.sql` no repositório,
nunca alteração pelo painel — assim o colega recebe o schema novo no mesmo
`git pull` que traz o código.

Para publicar no projeto remoto:

```bash
npx supabase link --project-ref <id-do-projeto>
npx supabase db push
npx supabase functions deploy gerar-questoes
npx supabase functions deploy classificar-questoes
```

As duas functions precisam da variável `ANTHROPIC_API_KEY` — no `.env.docker` da VPS em produção, em `supabase/.env.local` para o ambiente local.
Detalhes em [docs/UPLOAD-PDF.md](docs/UPLOAD-PDF.md).

### Backend com Docker

Para executar o backend Supabase com as imagens fornecidas no Docker Hub:

```bash
python3 docker/scripts/setup-env.py
docker compose --env-file .env.docker --profile tools up -d --wait --wait-timeout 300
python3 docker/scripts/smoke.py --env-file .env.docker
```

A API fica em <http://localhost:54321> e o Studio em
<http://localhost:54323>. O frontend já pronto deve apontar para essa API.
As imagens do backend fornecidas
são Linux AMD64. Veja o [guia Docker](docs/DOCKER.md) para portas,
credenciais, migrações, persistência, backups e o perfil opcional de
integração com o frontend existente.

### Deploy

`npm run build` gera o site estático em `dist/` — HTML, CSS e JS prontos para
qualquer hospedagem de arquivos estáticos (Vercel, Netlify, GitHub Pages ou um
servidor web da VPS).

```bash
npm run build
npm run preview   # confere o build localmente antes de publicar
```

> As variáveis `VITE_*` são embutidas no bundle **durante o build**. Trocar o
> `.env` depois não muda nada: é preciso rodar `npm run build` de novo.

#### Deploy na VPS (Docker)

A VPS roda **a stack Docker inteira**: Postgres, Auth, REST, Realtime,
Storage, Edge Functions (Claude), Kong, o front e o Caddy com HTTPS. É o
mesmo `compose.yaml` que a CI testa, mais o overlay `compose.vps.yaml`
([ADR 0009](docs/decisoes/0009-producao-self-hosted-vps.md)). Num domínio
só, `/auth/v1`, `/rest/v1`, `/functions/v1` etc. vão para o Kong e o resto
vai para o front.

| Peça | O que é |
| --- | --- |
| `compose.vps.yaml` | Overlay de produção: Caddy 80/443, front do CD, Google OAuth, chave própria do Realtime, Kong e Studio só em 127.0.0.1 |
| `docker/scripts/setup-env.py --dominio D` | Gera **na VPS** o `.env.docker` (chmod 600) com segredos próprios; `--mostrar-anon` imprime só a ANON_KEY pública |
| `scripts/deploy-vps.sh` | pull → backup (se há dados) → migrations pendentes → `up --wait` → smoke |
| `scripts/smoke-vps.sh <URL>` | Só leitura: HTTPS, cabeçalhos, bundle sem segredo, API pelo Kong, Auth e Edge Function |
| `scripts/migrar-dados-nuvem.sh` | Uma vez: copia usuários (inclusive Google) e dados do Supabase em nuvem |
| `docker/scripts/backup.sh` + `docker/backup/` | Backup diário (pg_dump + `.env.docker`) com cópia para fora da VPS |

```bash
# na VPS (pasta sincronizada pelo CD em ~/universus)
python3 docker/scripts/setup-env.py --dominio universus.exemplo.com.br
scripts/deploy-vps.sh                              # última versão
UNIVERSUS_TAG=sha-<commit> scripts/deploy-vps.sh   # versão fixa / rollback do front
scripts/smoke-vps.sh https://universus.exemplo.com.br
```

No CD (push na main), o job `deploy-vps` copia por SSH só os arquivos que a
stack monta e roda o `deploy-vps.sh`. Só `VITE_SUPABASE_URL`
(`https://<dominio>`) e `VITE_SUPABASE_ANON_KEY` (a ANON_KEY da VPS) entram
na imagem do front. Elas vêm das *Variables* do GitHub. `SERVICE_ROLE_KEY`,
`JWT_SECRET`, as senhas e `ANTHROPIC_API_KEY` ficam só no `.env.docker` da VPS.

Login Google: no Google Cloud Console, adicione o redirect
`https://<dominio>/auth/v1/callback`. No `.env.docker`, preencha
`GOOGLE_ENABLED=true`, `GOOGLE_CLIENT_ID` e `GOOGLE_SECRET`. O passo a
passo completo da virada está na ADR 0009.

A CSP está em `Report-Only` (`docker/nginx.conf`): depois do smoke funcional
sem violações no console, troque para `Content-Security-Policy`.

### Organização do código

| Pasta | Conteúdo |
| --- | --- |
| `src/pages/` | Telas da aplicação (Home, Login, Perfil, Ranking, Jogar, Criar Quiz…) |
| `src/components/partida/` | Peças da tela de jogo do aluno (barra de tempo, alternativas, combo) |
| `src/components/` | Componentes reutilizáveis, agrupados por domínio |
| `src/hooks/` | Hooks customizados (ex.: `usePerfil`) |
| `src/lib/` | Integrações e regras auxiliares (Supabase, geração de questões, PDF) |
| `supabase/migrations/` | Migrações SQL do banco |
| `supabase/functions/` | Edge Functions em Deno |
| `docs/` | Documentação do projeto e da disciplina |
