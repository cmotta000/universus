# ADR 0003 — Turma como o lugar onde o aluno entra, e toda sala dentro de uma

## Status

Aprovado

## Data

2026-09-07

## Contexto

Com o quiz aberto ([ADR 0002](0002-quiz-aberto-assincrono.md)) o professor passou a
publicar vários quizzes por semana. Duas coisas quebraram junto:

**Do lado do professor, o painel de resultados virou uma média sem dono.** Os KPIs
somavam *todas* as salas, a tabela listava *todas* as partidas e a lista de alunos
misturava gente que nunca esteve na mesma sala. Com duas turmas, o "72% de
aproveitamento" do topo não descreve nenhuma das duas.

**Do lado do aluno, não existia coleção.** Ele digitava um código de sala por vez,
sem nenhuma noção de que aquele quiz pertencia a um conjunto com outros. Não havia
onde "voltar depois para ver se tem quiz novo" — só a vitrine global de todos os
quizzes abertos de todos os professores.

O schema já tinha `public.turmas` (`professor_id`, `nome`) e `public.turma_alunos`
desde a migração base, criadas para os RF048/RF050 e **nunca usadas**: zero consultas
no front, zero linhas gravadas.

Duas tentativas anteriores erraram o alvo e ficam registradas porque explicam o
desenho final:

1. **Turma como rótulo** (`salas.turma_id` + um `<select>` de filtro no topo dos
   resultados). Resolvia a média sem dono, mas a turma não era *um lugar*: não tinha
   página, nem identidade, nem "dentro". E, como o vínculo só podia ser escolhido na
   criação da sala, não dava para pôr nada nela depois.
2. **Turma como pasta do professor** (página própria, criar/renomear/excluir, mover
   sala). Já era um recipiente — mas continuava invisível para o aluno, que é quem
   mais precisava da coleção.

## Decisão

**A turma é a unidade que o aluno entra, e toda sala nasce dentro de uma.**

### 1. A turma tem convite e membros

`public.turmas` ganha `codigo` (8 caracteres), `visibilidade`
(`'privada'` / `'publica'`) e `descricao`. `public.turma_alunos` finalmente vira o
que sempre foi para ser: a lista de quem entrou.

O aluno entra de dois jeitos, que são as duas metades da mesma pergunta ("onde eu
jogo?"):

- **convite** — o professor passa o código de 8 caracteres (turma privada ou pública);
- **vitrine** — as turmas públicas aparecem para qualquer aluno entrar sozinho.

O código de turma tem **8** caracteres e o de sala tem **6**. A diferença é
proposital: eles vivem em tabelas diferentes e poderiam colidir. Com tamanhos
distintos, uma tela que aceite os dois num campo só resolve sem ambiguidade — e
quando o aluno cola um código de 6 no campo de convite, dá para dizer *"isso é um
código de sala"* em vez de "convite não encontrado", que o faria conferir letra por
letra um código que está certo.

### 2. A turma organiza a navegação, não tranca a porta

**O código da sala continua sendo um atalho que funciona sempre**, para qualquer
sala, sem virar membro de nada. `entrar_sala` não foi tocada.

O que `privada` muda é a **vitrine**, não o acesso: `salas_abertas` deixou de anunciar
quizzes de turma privada para quem não é membro. Anunciar para todo mundo o quiz de
uma turma privada esvaziaria a palavra, mesmo sem bloquear quem tem o código na mão.

Essa separação entre *listar* e *entrar* é o ponto mais fácil de errar no futuro:
quem for endurecer o acesso depois precisa mexer em `entrar_sala`, não nas listagens.

### 3. Toda sala nasce dentro de uma turma

`criar_sala` e `criar_sala_aberta` recusam `p_turma_id` nulo. `mover_sala_para_turma`
move entre turmas, mas **não devolve** para "Sem turma" — recusar sala nova sem turma
e continuar permitindo desarquivar seria fechar a porta e deixar a janela aberta.

A regra mora no **banco**, não na tela. Se morasse só no front, qualquer outra porta
(uma tela nova, um script, o próprio PostgREST) voltaria a criar sala solta — que foi
exatamente como as salas órfãs apareceram: a tela de Pesquisa abria sala sem
perguntar nada.

**`salas.turma_id` continua `NULLABLE`, de propósito.** As salas abertas antes desta
regra ficam onde estão, em "Sem turma", com o histórico intacto. Empurrá-las para
dentro de alguma turma seria inventar um dado que ninguém informou. O professor as vê
num card "Sem turma" e arquiva uma a uma quando quiser — o caminho é de mão única.

## Alternativas consideradas

### Criar uma tabela nova (`pastas`, `colecoes`)

Rejeitada. `turmas` já existia com a forma certa (`professor_id` + nome livre) e RLS
pronta, e o nome é livre o bastante para "3º ano B", "Reforço" ou "Simulado ENEM".
Uma tabela nova duplicaria o conceito e deixaria `turmas`/`turma_alunos` mortas no
schema para sempre.

### Exigir ser membro para jogar um quiz de turma privada

Rejeitada por decisão de produto. Tornaria a turma um porteiro, o que quebra o caso
comum de passar um código na aula para quem ainda não entrou na turma. O preço
aceito: um código repassado no grupo do WhatsApp entra. A vitrine, essa sim, respeita
a privacidade.

### Derivar o agrupamento da matéria do quiz (`quizzes.category`)

Rejeitada. Zero migração, mas o professor não escolhe nada — e não separa duas turmas
que jogaram o mesmo quiz, que é justamente o caso que motivou tudo.

### Deixar a turma opcional

Rejeitada depois de tentada. Enquanto foi opcional, a bagunça apareceu mais rápido do
que a organização: a tela de Pesquisa abria sala sem perguntar, e cada sala solta é
uma que alguém precisa arrumar depois.

## Consequências

### Boas

- Os relatórios do professor passam a ter um dono: cada número descreve uma turma.
- O aluno entra uma vez e ganha uma coleção — "os quizzes da turma" — em vez de um
  código por quiz.
- `turma_alunos` sai do limbo: o professor vê **quem entrou** (membros) separado de
  **quem jogou** (alunos com partida). A diferença entre os dois números (30
  entraram, 12 jogaram) é o que ele precisa para cobrar a turma.
- A regra "toda sala numa turma" é do banco, então vale para qualquer porta futura.

### Custos e riscos aceitos

- **Mais um passo antes de abrir a sala.** O professor precisa ter pelo menos uma
  turma. As telas de Salas e Pesquisa desabilitam os botões com o motivo escrito e um
  atalho para criar a turma, em vez de deixar clicar e receber erro do banco.
- **Salas antigas ficam em "Sem turma"** e só saem de lá manualmente. É o preço de
  não inventar dado.
- **Turma privada não é impermeável.** Quem receber o código da sala entra. Está
  documentado acima e é uma decisão, não um descuido.
- **Excluir turma e remover membro não apagam histórico** — as partidas aconteceram.
  Os dois avisos dizem isso explicitamente, senão ninguém clica no botão com medo de
  perder as notas.

## Links relacionados

- [ADR 0002 — Quiz aberto: modo assíncrono](0002-quiz-aberto-assincrono.md)
- [Contrato do quiz aberto](../CONTRATO-QUIZ-ABERTO.md)
- Migrações: `20260906190000_agrupar_salas_por_turma.sql`,
  `20260907120000_turma_como_container.sql`,
  `20260907180000_turma_com_convite.sql`,
  `20260907210000_sala_exige_turma.sql`
