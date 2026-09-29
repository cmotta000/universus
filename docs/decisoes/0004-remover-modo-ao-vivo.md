# ADR 0004 — Remover o modo ao vivo: um modo de jogo só

## Status

Aprovado — substitui a parte do [ADR 0002](0002-quiz-aberto-assincrono.md) que
mantinha os dois modos convivendo.

## Data

2026-09-15

## Contexto

Desde o [ADR 0002](0002-quiz-aberto-assincrono.md) o Universus tinha **dois** modos
de jogo sobre as mesmas tabelas:

| Modo | Quem é o relógio | Como funcionava |
| --- | --- | --- |
| Ao vivo | `salas.pergunta_index` | O professor abria a sala, projetava o código, esperava a turma no lobby e avançava a pergunta para todo mundo ao mesmo tempo |
| Quiz aberto | `sala_jogadores.pergunta_index` | O professor publica com um prazo e cada aluno joga sozinho, no próprio ritmo |

O modo ao vivo põe o professor como **orquestrador**: nada anda sem ele. A sala fica
presa ao horário da aula, quem faltou não joga, quem chega atrasado ouve "A partida já
começou", e se a tela do professor cair a turma inteira para. Era exatamente o
problema que o quiz aberto foi criado para resolver — e, resolvido, o modo ao vivo
virou custo sem contrapartida:

1. **Custo de código.** Duas telas inteiras (`SalaHostPage`, `JogarPage`), um hook de
   Realtime (`useSala`), sete RPCs no banco e um galho a mais em toda função que
   toca `salas`.
2. **Custo de manutenção dobrado.** Cada regra nova de jogo precisava ser pensada e
   escrita duas vezes, com semânticas diferentes — o
   [roteiro de gamificação](../ROTEIRO-GAMIFICACAO.md) gastava uma seção inteira
   explicando por que "congelar tempo" não dava para implementar no ao vivo, já que
   o timestamp é da sala e não do aluno.
3. **Custo de superfície de segurança.** O estado `revelacao` existia só para o ao
   vivo e aparecia dentro da policy que decide quem pode ler `alternativas.correta`.
4. **Uso real perto de zero.** Das salas criadas até aqui, as ao vivo que chegaram ao
   fim couberam nos dedos, e nenhuma turma dependia delas.

A P.O. decidiu: o produto tem **um** modo de jogo, o assíncrono.

## Decisão

**Remover o modo ao vivo inteiro** — telas, rotas, hook, RPCs, estados de sala e
Realtime — mantendo o histórico das partidas que já aconteceram.

O que sai:

| Camada | Removido |
| --- | --- |
| Telas | `src/pages/SalaHostPage.jsx`, `src/pages/JogarPage.jsx` |
| Rotas | `/dashboard/sala/:codigo`, `/dashboard/jogar/:codigo` |
| Hook | `src/hooks/useSala.js` (o único assinante de Realtime do projeto) |
| Componente | `src/components/partida/Placar.jsx` |
| Módulo | `src/lib/partida.js` |
| RPCs | `criar_sala`, `iniciar_partida`, `revelar_resposta`, `proxima_pergunta`, `encerrar_partida`, `responder_pergunta`, `pergunta_da_sala` |
| Colunas | `salas.pergunta_index`, `salas.pergunta_iniciada_em` (o relógio do anfitrião) |
| Estados | `lobby`, `pergunta`, `revelacao` — sobram `aberta` e `encerrada` |
| Realtime | `salas`, `sala_jogadores` e `sala_respostas` saem da publicação `supabase_realtime` |

O que fica, e por quê:

- **As linhas de `salas` com `modo = 'ao_vivo'`.** Elas alimentam `ranking_geral`,
  `meu_historico` e os relatórios do professor. Apagá-las mudaria o ranking de quem
  jogou. Viram arquivo: dá para ler, não dá para criar mais nenhuma.
- **A coluna `salas.modo`.** Sem ela o arquivo perderia a etiqueta que diz o que
  aquelas linhas foram. O default vira `'assincrono'` e o CHECK **continua**
  aceitando os dois valores de propósito: apertá-lo faria qualquer `UPDATE` numa
  linha antiga falhar, inclusive o `mover_sala_para_turma` que o professor usa para
  arquivar sala velha. Ninguém consegue escrever `'ao_vivo'` de novo — não existe
  policy de `INSERT` em `salas`, e a única função que insere é `criar_sala_aberta`,
  que grava o valor fixo.
- **A chave `modo` no retorno de `entrar_sala`.** Sai sempre `'assincrono'`, só para
  não quebrar quem já lia esse JSON.
- **A pasta `src/components/partida/` e o `src/styles/partida.css`.** "Partida" nunca
  quis dizer "ao vivo": é a sessão de jogo de um aluno, e o banco continua chamando
  assim (`partidas_do_professor`). As regras de CSS do lobby, do placar ao vivo e do
  código projetado no telão foram apagadas.

A parte de `src/lib/partida.js` que não falava com o Supabase — as fórmulas de
pontuação, XP e nível, e as cores das alternativas — virou `src/lib/pontuacao.js`.

## Alternativas consideradas

**Deixar o modo ao vivo desligado por feature flag.** Zero risco de perder algo, mas
mantém os dois caminhos vivos no código e no banco: cada regra nova continuaria
custando o dobro, e uma flag desligada é exatamente o tipo de código que ninguém
testa e todo mundo quebra. Descartada — a decisão da P.O. é de produto, não um
experimento reversível.

**Apagar também as linhas de `salas` do modo ao vivo.** Deixaria o banco mais limpo,
mas mexe no ranking e no histórico de alunos que jogaram de verdade. Um aluno perder
pontos porque a equipe removeu uma tela é inaceitável. Descartada.

**Dropar a coluna `salas.modo` e reescrever as 17 funções que a filtram.** É a
remoção mais completa, e foi a primeira ideia. Descartada por dois motivos: o
histórico perderia a etiqueta que explica o que aquelas linhas são, e reescrever 17
funções que hoje funcionam para ganhar uma coluna a menos é risco sem retorno. O
filtro `modo = 'assincrono'` que essas funções já fazem é, de graça, o que mantém as
salas arquivadas fora da vitrine do aluno.

## Consequências

- **Nada mais usa Realtime.** O projeto deixa de depender de WebSocket. As três
  tabelas saem da publicação lógica, o que também para de escrever WAL à toa.
- **Toda sala em `lobby`, `pergunta` ou `revelacao` foi fechada pela migração.** Sem
  as RPCs do anfitrião elas não teriam como andar nem como fechar, e ficariam
  penduradas para sempre na listagem do professor. Pontos e respostas de quem chegou
  a jogar foram preservados; **não** houve crédito de XP nem `quiz_attempts` novo —
  essas partidas nunca chegaram ao fim, e inventar um resultado agora sujaria o
  histórico.
- **A tela de Pesquisa mudou de verbo.** O botão "🚀 Abrir sala" virou
  "🚪 Publicar quiz": publica na hora, sem prazo de fechamento, e mostra o código.
  Quem quiser agendar a janela usa a tela de Salas, que tem o formulário completo.
- **`private.alternativa_revelada` ficou mais restrita.** O galho que liberava o
  gabarito para quem estava numa sala em `revelacao` saiu; sobrou `encerrada`, que é
  a revisão pós-jogo. Menos superfície, mesma função.
- **O roteiro de gamificação encolheu.** A seção "por que congelar tempo no ao vivo é
  outro problema" deixou de existir: não há outro problema, há um modo só.
- **O aluno perde o quiz síncrono.** É a troca consciente: a plataforma deixa de
  servir ao "jogo de aula inteira ao mesmo tempo". Se algum dia isso voltar a ser
  requisito, volta como decisão nova, não como código adormecido.

## Links relacionados

- [ADR 0002 — Quiz aberto: modo assíncrono](0002-quiz-aberto-assincrono.md) —
  parcialmente substituído por este
- [ADR 0003 — Turma como container](0003-turma-como-container.md)
- [Contrato do quiz aberto](../CONTRATO-QUIZ-ABERTO.md)
- [Roteiro de gamificação](../ROTEIRO-GAMIFICACAO.md)
- Migração: `supabase/migrations/20260915233245_remover_partida_ao_vivo.sql`
- Migração original do modo removido, mantida no histórico:
  `supabase/migrations/20260805210509_partida_ao_vivo_funcoes.sql`
