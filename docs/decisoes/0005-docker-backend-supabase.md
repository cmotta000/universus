# ADR 0005 — Backend Supabase em Docker Compose

## Status

Proposto — implementação vinculada à
[task #66](https://github.com/CAMPUSCEUB/universus/issues/66), para revisão na PR.

## Data

2026-11-10

## Contexto

A [PR #56](https://github.com/CAMPUSCEUB/universus/pull/56) entregou o
frontend Vite em uma imagem de produção nginx. O backend do Universus é
Supabase: banco, RLS, RPCs, autenticação, Storage e Edge Functions. Faltava
uma definição versionada dos serviços do backend, suas dependências,
credenciais e dados persistentes, para conectar esse frontend à stack.

Foram disponibilizadas imagens no
[Docker Hub de luismotta19/universus](https://hub.docker.com/repository/docker/luismotta19/universus/tags).
Essas imagens têm configuração específica da CLI Supabase e a imagem do
banco já contém migrações do Universus, incluindo versões fora da `main`
atual. Usar somente as tags ou o inicializador embutido sem adaptação
poderia executar SQL diferente do checkout.

## Decisão

Versionar `compose.yaml` para PostgreSQL, Auth, REST, Realtime, Storage,
Edge Functions e Kong; disponibilizar Studio e pg-meta pelo perfil
opcional `tools`. Fixar as imagens fornecidas por tag e digest.
O comando principal inicia somente o backend. O perfil `frontend`
reaproveita o Dockerfile já pronto para uma verificação conjunta opcional.

Montar `supabase/migrations/` sobre o diretório de migrações embutido da
imagem do banco. O primeiro boot aplica somente os arquivos do checkout.
Um runner posterior usa `supabase_migrations.schema_migrations` para
aplicar apenas versões novas, com transação por arquivo e lock contra
execução concorrente. O Compose condiciona os serviços dependentes à
conclusão desse runner. Não incluir seed inexistente nem dados de exemplo.

Gerar `.env.docker` privado com senhas aleatórias e JWTs `anon` e
`service_role` consistentes. Passar ao build opcional do frontend somente a URL
pública da API e a chave pública `anon`. Manter os demais segredos nos
serviços do backend e exigir JWT nas duas Edge Functions.

Persistir PostgreSQL, configuração do banco e arquivos do Storage em
volumes nomeados. Publicar API e frontend opcional em loopback por padrão;
Studio e Mailpit continuam restritos ao host. Documentar atualização,
backup e requisitos adicionais para exposição em servidor.

## Alternativas consideradas

**Usar somente `supabase start`.** Continua disponível para desenvolver com
Vite e CLI. O pedido exige uma configuração do backend com as imagens
fornecidas, independente de Node e da CLI no host.

**Criar um backend Node independente.** As regras e APIs já existem em
Supabase, SQL e Edge Functions. Um novo servidor duplicaria a arquitetura
sem resolver o empacotamento dos serviços existentes.

**Executar a imagem do banco sem montar as migrações do repositório.**
Descartada porque o SQL embutido não corresponde necessariamente à
branch executada e poderia introduzir alterações fora da entrega.

## Consequências

- O backend pode ser iniciado sem instalar Node ou Supabase CLI no
  host; Python 3 gera o ambiente e executa o smoke test.
- As imagens fornecidas são Linux AMD64. ARM exige emulação ou novas imagens.
- Atualizações do SQL precisam de novas versões de migração; um arquivo já
  aplicado não é executado novamente. Dados persistidos sobrevivem à
  recriação dos containers.
- A atualização das imagens requer validar o conjunto e seus caminhos de
  inicialização. A fixação por digest torna o ambiente reproduzível.
- O frontend existente conecta-se à URL pública da API. Seu perfil de
  integração é opcional; alterar seus build args continua exigindo
  reconstruí-lo pelo Dockerfile já pronto.
- Backups precisam abranger banco, Storage e ambiente privado. SMTP,
  HTTPS e OAuth dependem da configuração de cada implantação.
- O smoke test padrão verifica autenticação, RPCs, RLS, Storage e Edge
  Functions com contas temporárias, sem fazer chamadas pagas à API de IA.
  `--with-frontend` acrescenta a integração com o frontend opcional.

## Links relacionados

- [Guia Docker](../DOCKER.md)
- [Guia de instalação](../INSTALACAO.md)
- [Task #66](https://github.com/CAMPUSCEUB/universus/issues/66)
- [PR #56 — Docker do frontend](https://github.com/CAMPUSCEUB/universus/pull/56)
