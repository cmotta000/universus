# Histórico de mudanças

Registre aqui as mudanças relevantes por sprint ou marco avaliativo.

## Turmas

- **Turma virou o lugar onde o aluno entra.** `public.turmas` e
  `public.turma_alunos` existiam desde o schema base sem nenhum uso; agora a turma
  tem convite (código de 8 caracteres), visibilidade privada/pública e lista de
  membros.
- O aluno entra por **convite** ou pela **vitrine de turmas públicas**, e passa a ver
  todos os quizzes da turma reunidos, em vez de um código de sala por vez.
- **Toda sala nova nasce dentro de uma turma** — `criar_sala` e `criar_sala_aberta`
  recusam turma nula, e a regra mora no banco para valer em qualquer porta.
  `mover_sala_para_turma` move entre turmas, mas não devolve para "Sem turma".
- Painel do professor deixa de ser uma média sem dono: dá para ver os resultados de
  uma turma só, e cada turma tem página própria com abas de **Resultados** e
  **Quem entrou**.
- `salas_abertas` para de anunciar quizzes de turma privada para quem não é membro.
  **O acesso não mudou**: o código da sala continua entrando em qualquer sala — a
  turma organiza a navegação, não tranca a porta.
- Salas abertas antes da regra continuam em "Sem turma" com o histórico intacto;
  `salas.turma_id` segue nullable de propósito. Racional em
  [ADR 0003](docs/decisoes/0003-turma-como-container.md).

## Quiz aberto (modo assíncrono)

- Novo modo de jogo: o professor publica um quiz **aberto**, com janela de tempo
  (abertura e fechamento), e o aluno joga quando quiser, no próprio ritmo.
- Vitrine `Quizzes Abertos` para o aluno descobrir o que está disponível, continuar
  de onde parou e rever o que já concluiu.
- Painel do professor com participantes, finalizados e aproveitamento médio, além de
  edição de prazo e encerramento antecipado.
- Ranking, histórico e relatórios passam a incluir o modo aberto sem alteração, por
  reaproveitarem as tabelas da partida ao vivo — ver
  [ADR 0002](docs/decisoes/0002-quiz-aberto-assincrono.md).

### Correções de segurança que entraram junto

O modo assíncrono não criou estas falhas — tornou críticas as que já existiam, ao trocar
uma janela de 30s supervisionada por dias sem supervisão no mesmo ranking:

- **Gabarito pela API (B3).** `alternativas_select` era um `using (true)` disfarçado:
  `GET /rest/v1/alternativas?select=pergunta_id,correta` devolvia o gabarito de qualquer
  quiz. Agora só o dono da pergunta e quem já respondeu (ou já viu a revelação no ao vivo).
- **Respostas dos colegas (B4).** `sala_respostas` era leitura livre; bastava filtrar
  `correta = true` nas respostas de quem terminou antes.
- **`encerrar_partida` sem sessão.** `host_id <> auth.uid()` com `auth.uid()` nulo é `NULL`,
  e `if NULL` não dispara; sem `grant`, a função era executável pela chave anônima. Qualquer
  um encerrava a partida de qualquer professor.
- **Bônus de tempo máximo.** Pular `pergunta_aberta` deixava o tempo decorrido em 0 ms e
  rendia o bônus cheio — 400 pontos por questão no ranking compartilhado.
- **Fechamento de janela que se desfazia.** `entrar_sala` e `responder_aberta` fechavam a
  sala vencida e em seguida levantavam exceção, revertendo o próprio fechamento.

## Sprint 00 - Planejamento

- Criação do repositório.
- Definição do problema, da equipe, dos papéis e do backlog inicial.
