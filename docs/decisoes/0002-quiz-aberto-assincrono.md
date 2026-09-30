# ADR 0002 — Quiz aberto: modo assíncrono sobre as tabelas da partida ao vivo

## Status

Aprovado — **parcialmente substituído** pelo
[ADR 0004](0004-remover-modo-ao-vivo.md).

A decisão de fundo (o quiz é assíncrono; cada aluno tem o próprio relógio) continua
valendo e é hoje o único modo de jogo. O que caiu foi a premissa de que os **dois**
modos conviveriam: o modo ao vivo foi removido em 2026-09-15. Leia este ADR como o
registro de por que o assíncrono existe, e o 0004 como o registro de por que ele
ficou sozinho.

## Data

2026-09-06

## Contexto

O único jeito de um aluno jogar no Universus era a **partida ao vivo**: o professor
abria uma sala, projetava o código, esperava a turma entrar no lobby e avançava as
perguntas uma a uma. Todo mundo respondia a mesma pergunta ao mesmo tempo, e o
Realtime do Supabase mantinha as telas em sincronia.

Isso amarra o produto ao horário de aula. Quem faltou não joga; quem chegou atrasado
não entra ("A partida já começou"); o professor não consegue deixar uma atividade
para a semana; e a sala inteira depende de o professor estar com a tela aberta do
começo ao fim.

Na conversa com a P.O. isso mudou de figura em dois pontos:

1. **O quiz não precisa ser em tempo real.** A sincronia entre alunos nunca foi o
   valor do produto — era um detalhe de implementação herdado do formato Kahoot.
2. **Ficar aberto para o aluno jogar é a feature principal**, dentro de uma **janela
   de tempo** que o professor define.

A pergunta técnica que se abriu: onde mora esse segundo modo?

## Decisão

**Reaproveitar as tabelas da partida ao vivo** (`salas`, `sala_jogadores`,
`sala_respostas`), separando os dois modos por uma coluna `salas.modo`
(`'ao_vivo'` / `'assincrono'`), em vez de criar um segundo modelo de dados para o
quiz aberto.

O que muda no schema é pequeno e aditivo:

| Onde | O quê | Para quê |
|---|---|---|
| `salas.modo` | `'ao_vivo'` \| `'assincrono'` | separa os dois fluxos |
| `salas.abre_em` / `salas.fecha_em` | `timestamptz` nulos | a janela definida pelo professor |
| `salas.estado` | passa a aceitar `'aberta'` | ciclo `aberta` → `encerrada` |
| `sala_jogadores.pergunta_index` | `int` | **progresso individual** de cada aluno |
| `sala_jogadores.pergunta_iniciada_em` | `timestamptz` | cronômetro individual |
| `sala_jogadores.finalizado_em` | `timestamptz` | marca o fim da participação |

A inversão que faz o modo assíncrono funcionar cabe em uma linha: **no ao vivo quem
guarda a pergunta atual é a sala; no quiz aberto é o jogador.** O resto — pontuação
(100 base + até 100 de bônus de tempo × combo de até 2.0x), gravação em
`sala_respostas`, XP no fim — é idêntico nos dois modos, de propósito.

O contrato completo entre back e front está em
[CONTRATO-QUIZ-ABERTO.md](../CONTRATO-QUIZ-ABERTO.md).

### Consequência imediata: relatórios e ranking saem de graça

`ranking_geral`, `minha_posicao_ranking`, `meu_historico`, `meu_desempenho_temas`,
`resumo_professor`, `partidas_do_professor` e `detalhe_sala_professor` já leem
dessas três tabelas e **nenhum deles filtra por `estado`**. Com a decisão acima, o
quiz aberto entra no ranking, no histórico do aluno e no painel do professor sem
uma linha de alteração nessas funções — e, mais importante, as duas modalidades
ficam **comparáveis entre si**, porque pontuam pela mesma fórmula.

### Fechamento preguiçoso, sem cron

A janela é fechada na primeira chamada que tocar na sala depois do `fecha_em`
(`entrar_sala`, `pergunta_aberta`, `responder_aberta`, `salas_abertas`,
`minhas_salas_abertas`). Não há agendador.

## Alternativas consideradas

**Tabelas próprias (`quiz_aberto`, `quiz_aberto_participacao`, …).** Modelo mais
limpo no papel: nenhuma coluna que só serve para um dos modos. Recusada pelo custo
de arrasto — ranking, histórico, desempenho por tema e o painel do professor
teriam de virar `UNION` entre dois conjuntos de tabelas, em sete funções SQL que
hoje funcionam. Um modo novo não pode custar a reescrita do que já está entregue.

**Reusar `quiz_attempts` + `respostas_aluno` como armazenamento do modo aberto.**
Seriam as tabelas "naturais" para uma tentativa individual. Recusada porque
`quiz_attempts` guarda o placar final e não sabe de qual sala veio — é justamente o
motivo, já registrado em `src/lib/relatorios.js`, de o histórico do aluno nascer de
`sala_jogadores` e não dali. Escolher esse caminho deixaria o aluno sem o detalhe
pergunta a pergunta no modo que mais vai ser usado.

**Sala ao vivo sem professor (auto-avanço por timer no servidor).** Manteria uma
implementação só, com um job avançando `pergunta_index` no relógio. Recusada porque
exige agendador (`pg_cron` ou Edge Function periódica), continua obrigando os alunos
ao mesmo ritmo e não resolve o caso "entrei na quinta, o quiz abriu na segunda".

**Cron para fechar as janelas.** Recusada por ora: `pg_cron` é mais uma peça de
infraestrutura para manter e a leitura preguiçosa cobre 100% dos casos em que o
fechamento é observável — nenhuma tela lê uma sala vencida sem antes fechá-la.

## Consequências

**Positivas**

- Quiz aberto entra em ranking, histórico e relatórios sem alterar as funções de
  agregação existentes.
- As duas modalidades pontuam igual e são comparáveis.
- O professor publica uma atividade e sai; não precisa ficar com a tela aberta.
- O aluno retoma de onde parou: `pergunta_index` e `pergunta_iniciada_em` são
  persistidos por jogador, então F5 não zera o cronômetro nem devolve a pergunta já
  respondida.

**Negativas e trade-offs**

- `salas` passa a ter colunas que só valem para um dos modos (`pergunta_index` e
  `pergunta_iniciada_em` ficam ociosas no assíncrono; `abre_em`/`fecha_em` ficam
  ociosas no ao vivo). É o preço de não bifurcar o modelo.
- Toda função que lê `salas` precisa saber que existem dois modos. As telas do
  professor passam a filtrar por `modo`.
- Sem cron, uma sala vencida continua com `estado = 'aberta'` no banco até alguém
  tocar nela. É invisível para o usuário, mas quem consultar a tabela direto vê um
  estado desatualizado.

**Segurança — dois vazamentos de gabarito, corrigidos junto**

A revisão de código mostrou que o modo assíncrono não cria os vazamentos: ele
transforma em crítico o que já era tolerável. A diferença é a supervisão. No ao vivo
a janela de exploração é de ~30 segundos com o professor na sala; no quiz aberto são
dias sem ninguém olhando — alimentando o **mesmo** `ranking_geral` e o **mesmo** XP em
`profiles`. Os dois caminhos foram fechados nesta migration:

1. **Direto (`alternativas_select`)** — a policy era
   `using (exists (select 1 from perguntas p where p.id = pergunta_id))`, verdadeira
   para toda alternativa cuja pergunta exista: um `using (true)` disfarçado. Um
   `GET /rest/v1/alternativas?select=pergunta_id,correta` devolvia o gabarito inteiro.
   É o achado **B3** de [VISIBILIDADE-ALUNO.md](../VISIBILIDADE-ALUNO.md), catalogado
   como crítico e nunca implementado. Agora o gabarito só abre para o dono da pergunta
   ou para quem já não pode colar com ele — quem respondeu aquela pergunta, ou quem
   está numa sala ao vivo já revelada.
2. **Indireto (`sala_respostas_select`)** — era `using (true)`: bastava consultar as
   respostas de quem já terminou e filtrar `correta = true`. Agora cada um lê apenas as
   próprias respostas; o professor lê as das salas dele. É o achado **B4** do mesmo
   documento.

Três correções de autorização entraram no mesmo pacote:

- `encerrar_partida` comparava `host_id <> auth.uid()` sem checar sessão. Em SQL,
  `uuid <> NULL` é `NULL`, e `if NULL then` não dispara — a verificação de dono passava
  direto para quem chamasse sem token. Como a função nascera sem `grant` (portanto com
  `EXECUTE` para `PUBLIC`), um POST com a chave anônima encerrava a partida de qualquer
  professor no meio da aula.
- `responder_aberta` calculava o bônus de tempo com `coalesce(pergunta_iniciada_em, now())`.
  Quem pulasse `pergunta_aberta` tinha `0 ms` de tempo decorrido e levava o bônus máximo:
  400 pontos por questão contra ~150-250 de quem joga honesto, no ranking compartilhado.
  Responder agora exige o carimbo do cronômetro.
- O fechamento preguiçoso era desfeito por quem o disparava: `entrar_sala` e
  `responder_aberta` chamavam o fechamento e em seguida um `raise exception`, que aborta
  a transação e reverte o trabalho. Detectar e fechar viraram coisas separadas.

## Links relacionados

- [Contrato Quiz Aberto](../CONTRATO-QUIZ-ABERTO.md)
- [Contrato Ranking e Resultados](../CONTRATO-RANKING-RESULTADOS.md)
- `supabase/migrations/20260805210509_partida_ao_vivo_funcoes.sql` — o modo ao vivo
- `supabase/migrations/20260906120000_quiz_aberto_assincrono.sql` — esta decisão em SQL
