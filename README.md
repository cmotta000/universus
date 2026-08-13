# Universus

Repositório institucional de Projeto Integrador criado a partir do template do CEUB.

> **Professor(a):** Sérgio Cozzeti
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
| Professor(a) responsável pela criação: | [Informar DRT e o(a) nome do professor(a)] |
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
| Geração de questões | Edge Function `gerar-questoes` (Google Gemini) |
| Lint | ESLint 10 |

### Pré-requisitos

- Node.js 20 ou superior
- Conta e projeto no Supabase

### Passo a passo

```bash
# 1. Clonar o repositório
git clone https://github.com/CAMPUSCEUB/universus.git
cd universus

# 2. Instalar as dependências
npm install

# 3. Configurar as variáveis de ambiente
cp .env.example .env
```

Preencha o `.env` com as credenciais do projeto Supabase
(Painel do Supabase → Project Settings → API):

```
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

> O arquivo `.env` está no `.gitignore` e **nunca** deve ser commitado.
> Apenas o `.env.example`, sem valores reais, fica versionado.

```bash
# 4. Subir o ambiente de desenvolvimento
npm run dev
```

### Scripts disponíveis

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Sobe o servidor de desenvolvimento com HMR |
| `npm run build` | Gera o build de produção em `dist/` |
| `npm run preview` | Serve localmente o build de produção |
| `npm run lint` | Roda o ESLint em todo o projeto |

### Banco de dados e Edge Functions

As migrações do Supabase ficam em `supabase/migrations/` e as Edge Functions em
`supabase/functions/`. Para aplicá-las num projeto novo, use a
[Supabase CLI](https://supabase.com/docs/guides/local-development):

```bash
supabase link --project-ref <id-do-projeto>
supabase db push
supabase functions deploy gerar-questoes
```

A function `gerar-questoes` precisa da variável `GEMINI_API_KEY` configurada nos
secrets do Supabase.

### Organização do código

| Pasta | Conteúdo |
| --- | --- |
| `src/pages/` | Telas da aplicação (Home, Login, Perfil, Ranking, Jogar, Criar Quiz…) |
| `src/components/` | Componentes reutilizáveis, agrupados por domínio |
| `src/hooks/` | Hooks customizados (ex.: `usePerfil`) |
| `src/lib/` | Integrações e regras auxiliares (Supabase, geração de questões, PDF) |
| `supabase/migrations/` | Migrações SQL do banco |
| `supabase/functions/` | Edge Functions em Deno |
| `docs/` | Documentação do projeto e da disciplina |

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
| Geração de questões | Edge Function `gerar-questoes` (Google Gemini) |
| Lint | ESLint 10 |

### Pré-requisitos

- Node.js 20 ou superior
- Conta e projeto no Supabase

### Passo a passo

```bash
# 1. Clonar o repositório
git clone https://github.com/CAMPUSCEUB/universus.git
cd universus

# 2. Instalar as dependências
npm install

# 3. Configurar as variáveis de ambiente
cp .env.example .env
```

Preencha o `.env` com as credenciais do projeto Supabase
(Painel do Supabase → Project Settings → API):

```
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

> O arquivo `.env` está no `.gitignore` e **nunca** deve ser commitado.
> Apenas o `.env.example`, sem valores reais, fica versionado.

```bash
# 4. Subir o ambiente de desenvolvimento
npm run dev
```

### Scripts disponíveis

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Sobe o servidor de desenvolvimento com HMR |
| `npm run build` | Gera o build de produção em `dist/` |
| `npm run preview` | Serve localmente o build de produção |
| `npm run lint` | Roda o ESLint em todo o projeto |

### Banco de dados e Edge Functions

As migrações do Supabase ficam em `supabase/migrations/` e as Edge Functions em
`supabase/functions/`. Para aplicá-las num projeto novo, use a
[Supabase CLI](https://supabase.com/docs/guides/local-development):

```bash
supabase link --project-ref <id-do-projeto>
supabase db push
supabase functions deploy gerar-questoes
```

A function `gerar-questoes` precisa da variável `GEMINI_API_KEY` configurada nos
secrets do Supabase.

### Organização do código

| Pasta | Conteúdo |
| --- | --- |
| `src/pages/` | Telas da aplicação (Home, Login, Perfil, Ranking, Jogar, Criar Quiz…) |
| `src/components/` | Componentes reutilizáveis, agrupados por domínio |
| `src/hooks/` | Hooks customizados (ex.: `usePerfil`) |
| `src/lib/` | Integrações e regras auxiliares (Supabase, geração de questões, PDF) |
| `supabase/migrations/` | Migrações SQL do banco |
| `supabase/functions/` | Edge Functions em Deno |
| `docs/` | Documentação do projeto e da disciplina |
