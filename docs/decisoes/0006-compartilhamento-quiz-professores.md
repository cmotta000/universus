# ADR 0006 — Compartilhamento de quiz e de sala entre professores

## Status

Aprovado (implementado na branch `feat/compartilhar-quiz-professores`)

## Data

2026-11-14

## Contexto

Hoje cada quiz pertence a um único professor (`quizzes.creator_id`), assim como as
perguntas (`perguntas.professor_id`). Professores da mesma disciplina, ou que dividem
turmas, refazem do zero um quiz que um colega já montou ([issue #51](https://github.com/CAMPUSCEUB/universus/issues/51)).

Também não há como um segundo professor (co-docente, coordenação) **acompanhar** os
resultados de uma sala: `detalhe_sala_professor` e `tentativas_da_sala` só respondem
para `salas.host_id = auth.uid()`.

Restrições que o desenho precisava respeitar:

- **Gabarito.** `alternativas.correta` só é legível pelo dono da pergunta ou depois de
  respondida (`private.alternativa_revelada`, ver `docs/CONTRATO-QUIZ-ABERTO.md` §1.4).
  Nenhum aluno pode ganhar acesso por tabela nova.
- **Turma como container** ([ADR 0003](0003-turma-como-container.md)). Toda sala nasce
  numa turma de quem a abre.
- **Cascata.** `salas.quiz_id` é `on delete cascade`: se o dono apagar um quiz, somem as
  salas (e as respostas dos alunos) abertas com ele, inclusive as de outros professores.
- `quiz_autorizacoes` já existe, mas é de **aluno** (`aluno_id`). Reaproveitá-la para
  professor misturaria dois significados na mesma tabela.

## Decisão

São duas permissões diferentes, uma para o quiz e outra para a sala.

### 1. Quiz: compartilhar para usar, duplicar para editar

- Tabela `quiz_compartilhamentos (quiz_id, professor_id, permissao, compartilhado_por,
  created_at)`, com chave primária `(quiz_id, professor_id)`. Compartilhar de novo não
  duplica o registro.
- Só existe a permissão **`usar`**. Com ela, o colega:
  - vê o quiz completo, com o gabarito, porque a policy `alternativas_select` passou a
    aceitar `private.pergunta_compartilhada_comigo`;
  - abre salas com o quiz **nas turmas dele**, porque `criar_sala_aberta` passou a aceitar
    quiz compartilhado;
  - pode usar **"Duplicar para mim"** (`duplicar_quiz`): gera uma cópia independente,
    privada, com código novo e com a dificuldade observada zerada. A cópia é dele e pode
    ser editada e publicada à vontade.
- O colega **não** altera nem exclui o original. Isso é garantido pelo banco, não só pela
  tela: as policies de escrita continuam exigindo que ele seja o dono.
- Só o dono compartilha. O destinatário precisa ter perfil `professor`, e um e-mail de
  aluno ou inexistente é recusado com mensagem clara.
- Revogar (`revogar_compartilhamento_quiz`) tira o quiz da lista do colega e impede
  salas novas. As salas que ele já abriu continuam: o histórico, o ranking e os
  resultados são dele. O próprio destinatário pode "Sair" do compartilhamento.
- `excluir_quiz` passa a **recusar** a exclusão quando existe sala de outro professor com
  o quiz, porque a cascata apagaria os resultados das turmas dele. Nesse caso o dono tira
  o compartilhamento e mantém o quiz.

### 2. Sala: compartilhar para acompanhar (somente leitura)

- Tabela `sala_compartilhamentos (sala_id, professor_id, compartilhado_por, created_at)`.
- Quem abriu a sala dá acesso a outro professor. Esse colega vê placar, tentativas e o
  pergunta a pergunta (`detalhe_sala_professor` e `tentativas_da_sala` usam
  `private.pode_ver_sala`). A resposta traz `sala.eh_dono` para a tela esconder os
  controles.
- Configurar (ordem adaptativa, critério da nota), mudar o prazo e encerrar continuam
  restritos a quem abriu, porque essas RPCs não mudaram.

### Regras comuns

- Nenhuma das duas tabelas tem policy de escrita: tudo passa por RPCs `security definer`
  com `revoke ... from public, anon` e `grant execute ... to authenticated`, como o resto
  do projeto.
- O e-mail é procurado em `auth.users`, sem diferenciar maiúsculas de minúsculas e
  ignorando espaços nas pontas (`private.professor_por_email`, fora da API).

### RPCs

| RPC | Quem chama | O que faz |
| --- | --- | --- |
| `compartilhar_quiz(p_quiz_id, p_email)` | dono | devolve `{professor_id, nome, email, ja_tinha}` |
| `revogar_compartilhamento_quiz(p_quiz_id, p_professor_id)` | dono, ou o próprio destinatário | remove o acesso |
| `compartilhamentos_do_quiz(p_quiz_id)` | dono | lista quem tem acesso |
| `quizzes_compartilhados_comigo()` | professor | alimenta a seção "Compartilhados comigo" |
| `duplicar_quiz(p_quiz_id)` | dono, destinatário ou qualquer professor (quiz público) | devolve `{id, access_code}` da cópia |
| `compartilhar_sala(p_sala_id, p_email)` | quem abriu a sala | acesso de leitura |
| `revogar_compartilhamento_sala(p_sala_id, p_professor_id)` | quem abriu, ou o próprio destinatário | remove o acesso |
| `compartilhamentos_da_sala(p_sala_id)` | quem abriu | lista quem tem acesso |
| `salas_compartilhadas_comigo()` | professor | alimenta a seção "Salas compartilhadas comigo" |

### Telas

- **Meus Jogos:** botão "🤝 Compartilhar" em cada quiz, com campo de e-mail, a lista de
  quem tem acesso e a opção "Remover". A seção nova "Compartilhados comigo" tem os botões
  "Publicar", "Duplicar para mim" e "Sair".
- **Salas:** os quizzes compartilhados entram na lista de publicação, com o selo
  "compartilhado por …". A seção nova "Salas compartilhadas comigo" leva aos resultados.
- **Detalhe da sala:** o dono vê o botão "🤝 Compartilhar sala com professor". Quem
  recebeu vê o aviso de somente leitura e os controles desabilitados.

## Alternativas consideradas

- **Permissão `editar` (edição conjunta do mesmo quiz).** Ficou de fora. O app não tem
  tela de edição de quiz, então a permissão não teria uso agora. Além disso, edição
  concorrente mudaria perguntas de salas já abertas pelo colega e distorceria a
  dificuldade observada e o modelo da ADR 0005. A coluna `permissao` existe, com `check`
  só em `'usar'`, para acomodar `editar` depois sem nova tabela.
- **Só "Duplicar para mim", sem compartilhar.** É o caminho de menor risco, mas cada
  cópia vira um quiz separado: as correções do autor não chegam ao colega, e salas de
  turmas diferentes deixam de ser comparáveis pelo mesmo quiz. Ficou como complemento,
  não como substituto.
- **Reaproveitar `quiz_autorizacoes`.** Descartado porque essa tabela é de aluno.
  Misturar os papéis exigiria um filtro por `role` em toda policy que a lê.
- **Compartilhar a turma inteira (co-docência).** É mais amplo do que foi pedido e mexe
  na visibilidade de alunos e convites (ADR 0003). O compartilhamento de sala cobre o
  "acompanhar" sem isso. Fica como evolução possível.
- **Permitir excluir o quiz mesmo com sala de colega.** Apagaria, em cascata, as
  respostas das turmas do colega.

## Consequências

- O dono perde a possibilidade de excluir um quiz que algum colega já usou em sala.
  Isso é intencional, e a mensagem explica o motivo.
- Um professor com quiz compartilhado lê o gabarito de todas as perguntas dele. A
  confiança é entre professores, e só o dono concede.
- Quem recebe uma sala vê nomes e notas dos alunos daquela sala. É para isso que existe.
- A cópia de `duplicar_quiz` começa com a dificuldade observada zerada (`obs_n` e
  `obs_acertos`), porque as respostas da turma original não são da cópia.
- Depois de aplicar a migration fora da CLI (por exemplo, `psql` direto no stack
  Docker), é preciso recarregar o cache do PostgREST. `notify pgrst, 'reload schema'`
  nem sempre basta no Swarm; reiniciar o serviço `rest` resolve. Sem isso, as RPCs novas
  respondem com `PGRST202`.

### Como testar

```bash
# banco local (CLI ou stack Docker), com a migration aplicada
docker exec -i <container-db> psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/compartilhamento_teste.sql
# esperado: NOTICE:  compartilhamento: OK   (tudo roda numa transação desfeita no fim)
```

O teste cobre os critérios de aceite da issue #51:

- e-mail de aluno e inexistente recusados;
- compartilhar de novo não duplica;
- quem recebe não recompartilha, não altera, não exclui e não vê o gabarito sem
  compartilhamento;
- o aluno continua sem ver `correta`;
- a sala é aberta numa turma de quem recebeu;
- o dono não exclui quiz com sala de colega;
- a duplicação copia o gabarito;
- o compartilhamento de sala é somente leitura;
- revogar mantém a sala antiga e bloqueia sala nova.

## Links relacionados

- Issue [#51](https://github.com/CAMPUSCEUB/universus/issues/51)
- Migration `supabase/migrations/20261115222721_compartilhar_quiz_e_sala.sql`
- Teste `supabase/tests/compartilhamento_teste.sql`
- Front: `src/lib/compartilhamento.js`, `src/components/compartilhamento/`,
  `src/pages/MeusJogosPage.jsx`, `src/pages/SalasPage.jsx`,
  `src/pages/DetalheSalaProfessorPage.jsx`
- [ADR 0003](0003-turma-como-container.md) (turma como container)
- [ADR 0005](0005-embaralhamento-dificuldade-questoes.md) (dificuldade observada e modelo)
