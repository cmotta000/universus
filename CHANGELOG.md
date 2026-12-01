# Histórico de mudanças

Registre aqui as mudanças relevantes por sprint ou marco avaliativo.

## E-mails do Auth em PT-BR e confirmação por clique

- Templates em `supabase/templates/` (confirmação, recuperação, troca de e-mail,
  convite, link de acesso, reautenticação) com a identidade do Universus, ligados no
  `supabase/config.toml` e no `compose.yaml` (servidos pelo Kong na porta interna 8088).
- Links com `token_hash` para a nova página `/auth/confirmar`, que só usa o token no
  clique: resiste a antivírus que abrem o link e funciona em outro aparelho.
- Nova página `/verifique-email`: código de 6 dígitos e reenvio com contagem regressiva.
  Substitui o `alert()` após o cadastro; o login com e-mail não confirmado leva até ela.
- `src/lib/errosAuth.js`: mensagens de erro do Auth em português nas telas de login,
  cadastro, recuperação e nova senha; links expirados mostram o motivo no callback.

## Backup agendado com retenção (issue #104, PBI #89)

- `docker/scripts/backup.sh`: `pg_dump -Fc`, tar da config do banco e do Storage,
  `.env` privado e config do repositório em `backups/universus-<data UTC>/`, com
  `SHA256SUMS`, validação do dump, `flock` e retenção local (`BACKUP_RETENTION_DAYS`,
  `BACKUP_KEEP_MIN`).
- Cópia fora da VPS por `rclone` (com retenção remota) ou `rsync`.
- Agendamento diário: `docker/backup/universus-backup.{service,timer}` e
  `crontab.example`; configuração em `docker/backup/backup.env.example`.
- `docs/DOCKER.md`: seção "Backup agendado". `backups/` no `.gitignore`.

## Compartilhamento entre professores (ADR 0006, issue #51)

O dono compartilha um **quiz** com outro professor pelo e-mail. O colega abre salas com
o quiz nas turmas dele e pode duplicá-lo para editar, mas não altera nem exclui o
original. Quem abriu uma **sala** pode dar acesso de leitura aos resultados a outro
professor.

**Banco** (`20261115222721_compartilhar_quiz_e_sala.sql`)

- Tabelas `quiz_compartilhamentos` e `sala_compartilhamentos`, sem policy de escrita
  (só por RPC).
- RPCs: `compartilhar_quiz`, `revogar_compartilhamento_quiz`,
  `compartilhamentos_do_quiz`, `quizzes_compartilhados_comigo`, `duplicar_quiz`,
  `compartilhar_sala`, `revogar_compartilhamento_sala`, `compartilhamentos_da_sala` e
  `salas_compartilhadas_comigo`.
- `alternativas_select`: o professor que recebeu o quiz vê o gabarito. Aluno não muda.
- `criar_sala_aberta` aceita quiz compartilhado.
- `detalhe_sala_professor` e `tentativas_da_sala` respondem para quem recebeu a sala e
  devolvem `sala.eh_dono`.
- `excluir_quiz` recusa a exclusão se outro professor já abriu sala com o quiz.
- Teste: `supabase/tests/compartilhamento_teste.sql`.

**Front-end**

- Meus Jogos: "🤝 Compartilhar" e a seção "Compartilhados comigo" (Publicar, Duplicar
  para mim, Sair).
- Salas: quizzes compartilhados na lista de publicação e a seção "Salas compartilhadas
  comigo".
- Detalhe da sala: "Compartilhar sala com professor" para o dono e modo somente leitura
  para quem recebeu.

## Visibilidade aluno x professor

Professor **não joga quiz de outro professor** — só o que ele mesmo publicou, como
teste. Menus e catálogos passam a ser diferentes para cada papel.

**Banco** (`20261004120000_visibilidade_aluno_professor.sql`)

- `entrar_sala`: professor só entra na própria sala; o anfitrião deixa de ser barrado.
- `salas_abertas` e `quizzes_da_turma`: professor só recebe as próprias salas.
- `private.ranking_linhas`: professor fora do ranking.
- Trigger `professor_nao_ganha_xp` em `profiles`.

**Front-end**

- `Sidebar`: um menu por papel. Professor perde Entrar com Código e Meu Personagem;
  aluno não vê Meus Jogos, Criar Quiz e Salas.
- `routes.jsx`: `temas`, `entrar-sala` e `personagem` só para aluno.
- `QuizzesAbertosPage` vira "Meus Quizzes Abertos" para o professor; `CartaoQuizAberto`
  mostra "Testar quiz" + "Ir ao painel" no quiz do próprio professor.
- `JogarAbertoPage`: aviso de modo teste e sem bloco de XP para professor.
- `Topbar`, `HomePage` e `RankingPage` com atalhos/textos por papel.

## Até 3 tentativas no quiz aberto

O aluno pode jogar o mesmo quiz aberto até **3 vezes**. O professor vê **uma nota**
por aluno — a **maior** ou a **média** das tentativas, à escolha dele em cada sala.
XP só é pago sobre o que a nota oficial supera. Regra e contrato em
[`docs/TENTATIVAS-QUIZ-ABERTO.md`](docs/TENTATIVAS-QUIZ-ABERTO.md).

**Banco** (`20261004011107_tentativas_quiz_aberto.sql`)

- `salas.max_tentativas` (3) e `salas.criterio_nota` (`maior`/`media`).
- `sala_jogadores.pontos/acertos/melhor_streak` passam a ser a nota oficial; o placar
  da tentativa em andamento vai para `tentativa_*`.
- Novas tabelas `sala_tentativas` e `sala_respostas_tentativas`.
- Novas RPCs `jogar_novamente`, `definir_criterio_nota` e `tentativas_da_sala`.
- `pergunta_aberta`, `responder_aberta`, `pular_questao_aberta`, `salas_abertas`,
  `quizzes_da_turma` e `minhas_salas_abertas` ganharam campos; nada foi removido.

**Front-end**

- `JogarAbertoPage`: "tentativa X de 3", nota oficial e histórico no resultado, botão
  "Jogar de novo".
- `CartaoQuizAberto`: selo da tentativa e "Jogar de novo — restam N".
- `DetalheSalaProfessorPage`: seletor do critério da nota e coluna de tentativas.

## Remoção do modo ao vivo

O Universus passa a ter **um** modo de jogo: o quiz aberto (assíncrono). O modo em
que o professor era orquestrador — abria a sala, projetava o código, esperava a
turma no lobby e avançava a pergunta para todo mundo ao mesmo tempo — saiu inteiro.
Racional em [ADR 0004](docs/decisoes/0004-remover-modo-ao-vivo.md).

**Front-end**

- Removidas as telas `SalaHostPage` (painel do professor durante a partida) e
  `JogarPage` (tela do aluno ao vivo), com as rotas `/dashboard/sala/:codigo` e
  `/dashboard/jogar/:codigo`.
- Removidos o hook `useSala` — **o único assinante de Realtime do projeto** — e o
  componente `Placar`.
- `src/lib/partida.js` deixou de existir. As fórmulas de pontuação, XP e nível
  viraram `src/lib/pontuacao.js`; `entrarSala` foi para `src/lib/salaAberta.js`,
  que agora é o único cliente das RPCs de jogo.
- `SalasPage` perdeu a seção "Salas ao vivo" e o botão "Abrir sala ao vivo": sobrou
  publicar, que é o que existe.
- `PesquisaPage` trocou "🚀 Abrir sala" por "🚪 Publicar quiz" — publica na hora,
  sem prazo, e mostra o código.
- `EntrarSalaPage` não roteia mais por modo: todo código leva ao quiz aberto.
- `partida.css` perdeu as regras do lobby, do placar ao vivo e do código projetado.

**Banco** (`20260915233245_remover_partida_ao_vivo.sql`)

- Removidas as RPCs `criar_sala`, `iniciar_partida`, `revelar_resposta`,
  `proxima_pergunta`, `encerrar_partida`, `responder_pergunta` e
  `pergunta_da_sala`.
- `entrar_sala` perdeu o galho do ao vivo. Continua devolvendo a chave `modo`, que
  agora sai sempre `'assincrono'`.
- `private.alternativa_revelada` não libera mais gabarito por estado `revelacao`,
  que deixou de existir — só por `encerrada`.
- `salas` perdeu `pergunta_index` e `pergunta_iniciada_em` (o relógio do
  anfitrião). Os estados válidos agora são só `aberta` e `encerrada`; os defaults
  viraram `'assincrono'` e `'aberta'`.
- `salas`, `sala_jogadores` e `sala_respostas` saíram da publicação
  `supabase_realtime`.
- **Nada foi apagado.** As salas ao vivo que já rodaram continuam em `public.salas`
  com `modo = 'ao_vivo'`, alimentando ranking e relatórios. As que ficaram presas em
  `lobby`/`pergunta`/`revelacao` foram fechadas, sem crédito de XP — nunca chegaram
  ao fim.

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
