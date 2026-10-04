# Tentativas no quiz aberto

Regra de negócio e contrato da funcionalidade que permite ao **mesmo aluno jogar o
mesmo quiz aberto mais de uma vez**.

- Migration: `supabase/migrations/20261004011107_tentativas_quiz_aberto.sql`
- Complementa: [`CONTRATO-QUIZ-ABERTO.md`](CONTRATO-QUIZ-ABERTO.md)

---

## 1. Regra de negócio

| #   | Regra                                                                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | O aluno pode jogar cada quiz aberto **até 3 vezes** (`salas.max_tentativas`, default `3`).                                                                          |
| R2  | Uma nova tentativa só abre **depois de finalizar a atual** e **com a janela aberta** (`estado = 'aberta'`, dentro de `abre_em`/`fecha_em`).                         |
| R3  | O professor vê **uma nota por aluno**, a **nota oficial**. O critério é da sala (`salas.criterio_nota`): **maior nota** (`'maior'`, padrão) ou **média** (`'media'`). |
| R4  | O professor pode **trocar o critério a qualquer momento**, com a sala aberta ou encerrada; a nota de todos é recalculada na hora.                                    |
| R5  | Enquanto o aluno refaz o quiz, o professor **continua vendo a nota anterior**. A nota oficial só muda quando a nova tentativa termina.                              |
| R6  | Só entram na nota as tentativas **finalizadas**. Na média, a divisão é pelo número de tentativas finalizadas (quem jogou 1 vez tem média = a única nota).           |
| R7  | Cada tentativa é uma partida nova: placar, combo, pulo, cartas e congelar o tempo **voltam a valer**.                                                               |
| R8  | **XP não é pago de novo por repetir.** O aluno recebe XP só sobre o quanto a nota oficial **supera** o que já foi creditado naquela sala. Nota que cai não tira XP.  |
| R9  | Se a janela fechar (prazo ou professor) com uma tentativa em andamento, ela é finalizada com o que foi feito — mesma regra da 1ª tentativa.                         |

### Exemplo

Quiz de 10 perguntas, aluno faz três tentativas:

| Tentativa  | Pontos | Acertos |
| ---------- | -----: | ------: |
| 1          |    600 |       5 |
| 2          |    900 |       8 |
| 3          |    300 |       3 |
| **Maior**  |    900 |       8 |
| **Média**  |    600 |       5 |

- XP: tentativa 1 paga 60; tentativa 2 paga +30 (90 − 60); tentativa 3 paga 0.
- Se o professor trocar para **média**, o placar dele passa a mostrar 600 pts; o XP
  do aluno não muda.

### Por que existe a média

Depois da 1ª tentativa o aluno **já viu o gabarito** das perguntas que respondeu (o
`responder_aberta` devolve `correta_id` e a explicação logo após cada resposta). Com
o critério **maior**, a 2ª tentativa tende a ser quase perfeita. A **média** dá ao
professor uma nota que pesa também a primeira tentativa, que é a que mede o que o
aluno sabia antes de ver as respostas.

---

## 2. Modelo de dados

### Decisão: a linha do aluno guarda a nota oficial

`sala_jogadores` continua com **uma linha por aluno por sala**. O que mudou foi o
significado das colunas:

| Coluna                            | Antes                      | Agora                                                              |
| --------------------------------- | -------------------------- | ------------------------------------------------------------------ |
| `pontos`, `acertos`, `melhor_streak` | placar da participação     | **nota oficial** (critério da sala). Na 1ª tentativa ainda em andamento acompanha o placar ao vivo, como antes |
| `tentativa_pontos`, `tentativa_acertos`, `tentativa_melhor_streak` | — | placar da **tentativa atual** (o que a tela de jogo mostra) |
| `tentativa`                       | —                          | número da tentativa atual (1..`max_tentativas`)                    |
| `tentativa_oficial`               | —                          | qual tentativa está em `sala_respostas`                            |
| `xp_creditado`                    | —                          | XP já pago por esta sala (base da regra R8)                        |
| `finalizado_em`, `pergunta_index`, ajudas | da participação     | da **tentativa atual** (zeram em `jogar_novamente`)                |

Do mesmo jeito, `sala_respostas` guarda **só as respostas da tentativa oficial** — a
de maior pontuação (desempate: mais acertos, depois a mais antiga). As demais ficam
em `sala_respostas_tentativas`. Quando uma tentativa nova termina e passa a ser a
melhor, as respostas trocam de tabela (`private.promover_tentativa`).

**Por que assim:** ranking, histórico, painel do professor e relatórios por tema
(`ranking_geral`, `meu_historico`, `detalhe_sala_professor`, `partidas_do_professor`,
`resumo_professor`, `alunos_do_professor`, `membros_da_turma`,
`desempenho_professor_por_tema`, `dificuldade_observada_professor`, ...) leem
`sala_jogadores.pontos/acertos` e `sala_respostas`. Mantendo a nota oficial nesses
lugares, **todos continuam corretos sem nenhuma alteração** — e não há risco de uma
tela somar as três tentativas do mesmo aluno.

### Tabelas e colunas novas

| Tabela                      | Coluna / objetivo                                                                      |
| --------------------------- | -------------------------------------------------------------------------------------- |
| `salas`                     | `max_tentativas int default 3` (1..10), `criterio_nota text default 'maior'` (`'maior'`/`'media'`) |
| `sala_respostas`            | `tentativa int default 1` — de qual tentativa é a resposta                             |
| `sala_tentativas`           | uma linha por tentativa **finalizada**: `numero`, `pontos`, `acertos`, `melhor_streak`, `respondidas`, `total_perguntas`, `finalizada_em`. `unique (jogador_id, numero)` |
| `sala_respostas_tentativas` | mesmas colunas de `sala_respostas` + `tentativa`; respostas que não são da oficial     |

As duas tabelas novas têm RLS: o aluno lê as próprias linhas, o professor lê as da
própria sala. Nenhuma tela escreve nelas direto.

**Backfill:** participações finalizadas antes da migration ganham a tentativa 1 em
`sala_tentativas`, e `xp_creditado` recebe o XP que já tinham ganho.

---

## 3. Contrato (RPCs)

### Novas

#### `jogar_novamente(p_sala_id uuid)` — aluno

Abre a próxima tentativa. Zera placar da tentativa, ponteiro, relógio, `finalizado_em`
e as ajudas (pulo, cartas, congelar). Não mexe na nota oficial.

```json
{ "ok": true, "tentativa": 2, "max_tentativas": 3, "restantes": 1 }
```

Erros:

- `'Esse quiz ja foi encerrado.'`
- `'Esse quiz ainda nao abriu.'`
- `'Voce nao esta neste quiz.'`
- `'Termine a tentativa atual antes de jogar de novo.'`
- `'Voce ja usou as 3 tentativas desse quiz.'`

#### `definir_criterio_nota(p_sala_id uuid, p_criterio text)` — professor

`p_criterio` ∈ `'maior' | 'media'`. Só o anfitrião. Recalcula a nota de quem já tem
tentativa finalizada. Não paga nem devolve XP.

```json
{ "ok": true, "criterio_nota": "media", "recalculados": 27 }
```

Erros: `'So quem publicou o quiz pode mudar o criterio da nota.'`,
`'Criterio invalido. Use maior ou media.'`

#### `tentativas_da_sala(p_sala_id uuid)` — professor

Complemento de `detalhe_sala_professor` (que segue igual e já traz a nota oficial).

```json
{
  "criterio_nota": "maior",
  "max_tentativas": 3,
  "alunos": [
    {
      "player_id": "uuid",
      "tentativa_atual": 2,
      "em_andamento": true,
      "tentativas": [
        { "numero": 1, "pontos": 600, "acertos": 5, "respondidas": 10, "finalizada_em": "..." }
      ]
    }
  ]
}
```

### Alteradas (só ganharam campos — nada saiu)

| RPC                                 | Mudança                                                                                         |
| ----------------------------------- | ----------------------------------------------------------------------------------------------- |
| `pergunta_aberta`                   | `jogador.pontos/acertos/melhor_streak` = placar da **tentativa atual**. Novos: `jogador.tentativa`, `jogador.congelamento_usado`, `sala.max_tentativas`, `sala.criterio_nota` e o bloco `tentativas` (abaixo) |
| `responder_aberta`, `pular_questao_aberta` | `total_pontos`/`acertos` = placar da tentativa. Novo: `tentativa`                        |
| `finalizar_participacao`            | `pontos`/`acertos` = da tentativa. Novos: `tentativa`, `max_tentativas`, `criterio_nota`, `nota_pontos`, `nota_acertos` |
| `salas_abertas`, `quizzes_da_turma` | novas colunas `minha_tentativa` (0 = não entrou) e `max_tentativas`. `meus_pontos` = nota oficial |
| `minhas_salas_abertas`              | `finalizados` conta também quem está refazendo (já entregou uma tentativa)                      |

Bloco `tentativas` de `pergunta_aberta`:

```json
{
  "atual": 2,
  "maximo": 3,
  "restantes": 1,
  "criterio_nota": "maior",
  "nota_pontos": 900,
  "nota_acertos": 8,
  "pode_jogar_novamente": true,
  "historico": [
    { "numero": 1, "pontos": 600, "acertos": 5, "respondidas": 10, "finalizada_em": "..." },
    { "numero": 2, "pontos": 900, "acertos": 8, "respondidas": 10, "finalizada_em": "..." }
  ]
}
```

### Helpers internos (`private`, sem endpoint)

| Função                       | Papel                                                                     |
| ---------------------------- | ------------------------------------------------------------------------- |
| `finalizar_jogador`          | continua o **único** lugar que credita XP; agora fecha a *tentativa*, grava `sala_tentativas`, recalcula a nota e promove a melhor |
| `consolidar_nota`            | aplica o critério da sala sobre `sala_tentativas` e grava em `sala_jogadores` |
| `promover_tentativa`         | põe em `sala_respostas` as respostas da melhor tentativa                  |
| `gravar_resposta`            | grava em `sala_respostas` (tentativa oficial) ou em `sala_respostas_tentativas` |
| `resposta_existe`, `contar_respostas` | olham as duas tabelas filtrando pela tentativa                   |
| `alternativa_revelada`       | ganhou o ramo de `sala_respostas_tentativas` (gabarito já visto)          |

### JS (`src/lib/salaAberta.js`)

```js
jogarNovamente(salaId)                 // aluno  -> { tentativa, restantes }
definirCriterioNota(salaId, criterio)  // professor
tentativasDaSala(salaId)               // professor
CRITERIOS_NOTA                         // { maior: "Maior nota", media: "Média das tentativas" }
```

---

## 4. Telas

| Tela                        | O que mudou                                                                                   |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| `JogarAbertoPage`           | cabeçalho mostra "tentativa X de 3"; o resultado mostra o placar da tentativa, a nota oficial com o critério, o histórico e o botão **"🔁 Jogar de novo"** enquanto houver tentativa |
| `CartaoQuizAberto`          | selo "🔁 Tentativa X de 3"; quiz concluído com tentativa sobrando ganha "Jogar de novo — restam N" |
| `DetalheSalaProfessorPage`  | seletor **"Nota de cada aluno: Maior nota / Média das tentativas"** e coluna **Tentativas** (ex.: `2 de 3 · refazendo`, `600 · 900 pts`) |

---

## 5. Consequências e limites conhecidos

- **Pergunta a pergunta usa a melhor tentativa.** Com o critério média não existe
  uma "tentativa média" para mostrar alternativa por alternativa; o detalhe do
  professor, o aproveitamento por pergunta, a dificuldade observada e o "Ver minhas
  respostas" do aluno mostram a tentativa de maior pontuação. Com média, o
  aproveitamento do aluno no placar (`acertos` médios ÷ `respondidas` da melhor) é
  aproximado.
- **Ranking com filtro de período/tema** soma respostas de `sala_respostas`, ou seja,
  da melhor tentativa — mesmo com critério média. Sem filtro ele usa a nota oficial.
- **`quiz_attempts` registra cada tentativa** (é o log do que o aluno jogou). A home
  do aluno conta "partidas" e soma pontos a partir dela, então três tentativas
  contam como três partidas ali.
- **Durante a refação**, o "Ver minhas respostas" fica bloqueado até a tentativa
  terminar (mesma regra de antes: só com a participação finalizada ou a sala
  encerrada), e o aluno conta como "não concluído" nos contadores do lado do aluno
  (`minhas_turmas_aluno`).
- **As perguntas são as mesmas e na mesma ordem** em todas as tentativas. Embaralhar
  perguntas/alternativas por tentativa fica como evolução possível.
- `max_tentativas` já é coluna da sala (1..10), mas hoje não há tela para mudar: toda
  sala nasce com 3, que é a regra de negócio.
