# Contrato: Quiz Aberto

Documento de acordo entre back-end (Supabase) e front-end (React). O back-end **entrega**
exatamente estas funcoes; o front-end **consome** exatamente estes nomes e campos. Ninguem
inventa campo novo sem atualizar este arquivo.

Mesmo formato do `CONTRATO-RANKING-RESULTADOS.md`.

> **Atualizado em 2026-09-15 — o modo ao vivo nao existe mais.**
> Este documento nasceu descrevendo o quiz aberto como o *segundo* modo de jogo.
> Depois do [ADR 0004](decisoes/0004-remover-modo-ao-vivo.md) ele e o **unico**: as
> RPCs `criar_sala`, `iniciar_partida`, `revelar_resposta`, `proxima_pergunta`,
> `encerrar_partida`, `responder_pergunta` e `pergunta_da_sala` foram removidas, os
> estados `lobby`/`pergunta`/`revelacao` deixaram de existir e `src/lib/partida.js`
> foi apagado. As secoes abaixo ja refletem isso; as mencoes ao modo antigo que
> sobraram estao marcadas como historico.

> **Atualizado em 2026-10-03 — ate 3 tentativas por aluno.**
> O aluno pode jogar o mesmo quiz aberto ate 3 vezes e o professor ve uma nota so
> (maior ou media). Isso mudou o significado de `sala_jogadores.pontos/acertos` (nota
> oficial), acrescentou campos em `pergunta_aberta`, `salas_abertas` e
> `quizzes_da_turma` e criou `jogar_novamente`, `definir_criterio_nota` e
> `tentativas_da_sala`. Regra e contrato completos em
> [`TENTATIVAS-QUIZ-ABERTO.md`](TENTATIVAS-QUIZ-ABERTO.md); onde as secoes abaixo
> dizem "participacao", leia "tentativa".

---

## 0. Por que existe

*Historico:* o Universus comecou com a **partida ao vivo**, que exigia professor e turma na
mesma hora — o professor avancava a pergunta e todo mundo respondia junto. A P.O. definiu
que o quiz **nao precisa ser em tempo real** e que a feature principal e o quiz **ficar
aberto** para o aluno jogar quando quiser, dentro de uma **janela de tempo** definida pelo
professor. Em 2026-09-15 o modo ao vivo foi removido de vez
([ADR 0004](decisoes/0004-remover-modo-ao-vivo.md)) e sobrou so o que este documento
descreve.

Decisao de arquitetura: **reaproveitar as mesmas tabelas** (`salas`, `sala_jogadores`,
`sala_respostas`), em vez de criar um segundo modelo de dados. Assim ranking
(`ranking_geral`), historico do aluno (`meu_historico`), desempenho por tema
(`meu_desempenho_temas`) e o painel do professor (`detalhe_sala_professor`,
`partidas_do_professor`) continuam funcionando **sem alteracao**, porque todos leem dessas
tres tabelas e nenhum deles filtra por `estado`.

Vocabulario:

- **quiz aberto / sala aberta** — a unidade de jogo. `modo = 'assincrono'`,
  `estado = 'aberta'`.
- **janela** — o par `abre_em` / `fecha_em` da sala aberta.
- **sala ao vivo** — arquivo. Linhas com `modo = 'ao_vivo'`, todas `encerrada`, que
  seguem alimentando ranking e relatorios. Nao ha como criar uma nova.

---

## 1. Schema

### 1.1 Colunas novas

| Tabela           | Coluna                 | Tipo        | Observacao                                                              |
| ---------------- | ---------------------- | ----------- | ----------------------------------------------------------------------- |
| `salas`          | `modo`                 | text        | `'assincrono'` (default). O CHECK ainda aceita `'ao_vivo'` para as linhas arquivadas |
| `salas`          | `abre_em`              | timestamptz | nullable. `null` = ja esta aberto                                       |
| `salas`          | `fecha_em`             | timestamptz | nullable. `null` = sem prazo, so fecha quando o professor encerrar       |
| `sala_jogadores` | `pergunta_index`       | int         | NOT NULL default 0. Progresso **individual** do aluno                   |
| `sala_jogadores` | `pergunta_iniciada_em` | timestamptz | nullable. Quando a pergunta atual foi entregue para **este** aluno       |
| `sala_jogadores` | `finalizado_em`        | timestamptz | nullable. Preenchido quando o aluno termina (ou e finalizado no prazo)   |

### 1.2 Estados da sala

Sao dois, e so dois:

```sql
alter table public.salas drop constraint if exists salas_estado_check;
alter table public.salas add constraint salas_estado_check
  check (estado in ('aberta', 'encerrada'));
```

| estado      | significado                                           |
| ----------- | ----------------------------------------------------- |
| `aberta`    | dentro da janela; o aluno pode entrar, jogar e retomar |
| `encerrada` | o prazo acabou ou o professor encerrou; so leitura     |

Ciclo: `aberta` -> `encerrada`, sem volta.

*Historico:* os estados `lobby`, `pergunta` e `revelacao` existiam so no modo ao vivo e
foram removidos junto com ele. As colunas `salas.pergunta_index` e
`salas.pergunta_iniciada_em` — o relogio do anfitriao — tambem sairam. Quem manda e o
`pergunta_index` de cada linha de `sala_jogadores`: o relogio e de cada aluno.

### 1.3 Indices

```sql
create index if not exists salas_abertas_idx
  on public.salas (modo, estado, fecha_em);
```

### 1.4 Correcao de RLS (gabarito) — DUAS policies, nao uma

Fechar so `sala_respostas` **nao resolve** o vazamento: fecha o caminho indireto (ler o
que os colegas marcaram) e deixa o direto aberto. `alternativas_select`, criada em
`20260729002716_rls_policies_perguntas_quiz.sql`, e um `using (true)` disfarcado:

```sql
using (exists (select 1 from public.perguntas p where p.id = pergunta_id))
```

O `EXISTS` e verdadeiro para toda alternativa cuja pergunta exista. Qualquer autenticado
faz `GET /rest/v1/alternativas?select=pergunta_id,correta` e leva o gabarito inteiro. E o
achado **B3** de `VISIBILIDADE-ALUNO.md`, ja catalogado como critico e nunca implementado.

No ao vivo a janela de exploracao era ~30 s com o professor na sala. No quiz aberto sao
dias sem supervisao, alimentando o **mesmo** `ranking_geral` e o **mesmo** XP. Por isso a
correcao entra junto com esta feature.

```sql
-- Gabarito so para o dono da pergunta ou para quem ja nao pode mais colar com ele.
create or replace function private.alternativa_revelada(p_alternativa uuid)
returns boolean language sql stable security definer
set search_path = public, pg_temp
as $$
  select
    -- este aluno ja respondeu esta pergunta
    exists (
      select 1
        from public.alternativas a
        join public.sala_respostas sr on sr.pergunta_id = a.pergunta_id
        join public.sala_jogadores sj on sj.id = sr.jogador_id
       where a.id = p_alternativa and sj.player_id = auth.uid()
    )
    -- ou a sala em que ele jogou ja encerrou (revisao pos-jogo)
    or exists (
      select 1
        from public.alternativas a
        join public.quiz_perguntas qp on qp.pergunta_id = a.pergunta_id
        join public.salas s           on s.quiz_id = qp.quiz_id
        join public.sala_jogadores sj on sj.sala_id = s.id
       where a.id = p_alternativa
         and sj.player_id = auth.uid()
         and s.estado = 'encerrada'
    );
$$;

revoke all on function private.alternativa_revelada(uuid) from public, anon, authenticated;

drop policy if exists alternativas_select on public.alternativas;
create policy alternativas_select on public.alternativas
  for select to authenticated
  using (private.is_pergunta_owner(pergunta_id) or private.alternativa_revelada(id));
```

Nao quebra nada porque quem serve pergunta durante o jogo (`pergunta_aberta`) e
`SECURITY DEFINER` e ignora RLS. O unico leitor direto da tabela e
`meuDetalhePartida` (`src/lib/relatorios.js`), que so le perguntas que o aluno **ja
respondeu** — coberto pelo primeiro ramo.

### 1.5 Correcao de RLS (respostas dos colegas)

`sala_respostas` hoje tem `select ... using (true)`: qualquer autenticado le qualquer
resposta, inclusive a coluna `correta` e o `alternativa_id`. No modo ao vivo isso era pouco
explorado porque a turma inteira estava na mesma pergunta. **No modo assincrono vira
vazamento de gabarito**: quem entra depois consulta as respostas de quem ja terminou, filtra
`correta = true` e sabe a alternativa certa antes de responder.

A policy passa a ser:

```sql
drop policy if exists sala_respostas_select on public.sala_respostas;
create policy sala_respostas_select on public.sala_respostas
  for select to authenticated
  using (
    exists (
      select 1 from public.sala_jogadores sj
       where sj.id = sala_respostas.jogador_id and sj.player_id = auth.uid()
    )
    or exists (
      select 1 from public.salas s
       where s.id = sala_respostas.sala_id and s.host_id = auth.uid()
    )
  );
```

Consumidores atuais continuam funcionando: `contarRespostas` roda como anfitriao,
`meuDetalhePartida` le so as proprias respostas, e o painel do professor usa RPC
`SECURITY DEFINER` (nao passa por RLS).

---

## 2. Camada JS (dona: back-end)

O front-end **nunca** chama `supabase.rpc` direto. Modulos:

- `src/lib/salaAberta.js` — **tudo** do jogo (professor e aluno), inclusive `entrarSala`
- `src/lib/pontuacao.js` — so formulas (pontos, XP, nivel, cores das alternativas). Nao
  fala com o Supabase

*Historico:* `src/lib/partida.js`, o modulo do ao vivo, foi apagado. `entrarSala` foi
para `salaAberta.js` e as formulas para `pontuacao.js`.

Toda funcao devolve dado pronto e lanca `Error` com mensagem em portugues quando falha.

---

## 3. Professor: publicar e administrar

### RPC `criar_sala_aberta(p_quiz_id uuid, p_abre_em timestamptz default null, p_fecha_em timestamptz default null, p_turma_id uuid default null)`

Retorna a linha de `public.salas` criada (`modo = 'assincrono'`, `estado = 'aberta'`).

Regras:

- exige `auth.uid()`;
- **`p_turma_id` e obrigatorio** e precisa ser uma turma do proprio professor — toda
  sala nasce dentro de uma turma (ver [ADR 0003](decisoes/0003-turma-como-container.md));
- o quiz precisa ser do professor, ter `visibilidade = 'publico'` **ou** ter sido
  compartilhado com ele (`quiz_compartilhamentos`, ver
  [ADR 0006](decisoes/0006-compartilhamento-quiz-professores.md)). A turma continua
  sendo a de quem abre a sala, nunca a do dono do quiz;
- o quiz precisa ter pelo menos uma pergunta;
- `p_fecha_em`, quando informado, precisa ser maior que `now()` e maior que `p_abre_em`;
- gera `codigo` de 6 caracteres por um alfabeto sem ambiguidade (sem `0`/`O`, sem `1`/`I`);
- `total_perguntas` e `tempo_por_pergunta` copiados do quiz.

O parametro mantem `default null` de proposito: se ele fosse obrigatorio na
assinatura, uma chamada sem o campo morreria com `function not found` (404 do
PostgREST, em ingles). Com o default mais o `raise`, quem chamar errado recebe uma
frase que a tela pode mostrar.

Erros (mensagens exatas, o front so repassa):

- `'Voce precisa estar logado para publicar um quiz.'`
- `'Escolha uma turma para publicar o quiz. Todo quiz aberto fica dentro de uma turma.'`
- `'Essa turma nao e sua.'`
- `'Quiz nao encontrado.'`
- `'Esse quiz e privado. Peca ao criador para publicar ou compartilhar com voce.'`
- `'Esse quiz ainda nao tem perguntas.'`
- `'A data de fechamento precisa ser no futuro.'`
- `'A data de fechamento precisa ser depois da abertura.'`

### RPC `atualizar_janela_sala(p_sala_id uuid, p_abre_em timestamptz, p_fecha_em timestamptz)`

Retorna a linha de `public.salas` atualizada. So o anfitriao, so `modo = 'assincrono'`, so
enquanto `estado = 'aberta'`. Mesmas validacoes de data.

> **Sala compartilhada (ADR 0006).** Um professor que recebeu a sala por
> `compartilhar_sala` le `detalhe_sala_professor` e `tentativas_da_sala`
> (`private.pode_ver_sala`), que devolvem `sala.eh_dono = false` para a tela esconder os
> controles. `atualizar_janela_sala`, `encerrar_sala_aberta` e a configuracao da sala
> continuam exigindo `host_id = auth.uid()`.

### RPC `encerrar_sala_aberta(p_sala_id uuid)`

Fecha antes do prazo. So o anfitriao. Finaliza **todos** os alunos que ainda nao
finalizaram (grava `quiz_attempts` e credita XP do que ja tinham feito) e poe
`estado = 'encerrada'`. Idempotente.

```json
{ "ok": true, "finalizados": 12, "ja_encerrada": false }
```

### RPC `minhas_salas_abertas(p_limite int default 50)`

Lista para o painel do professor, mais recente primeiro.

```
sala_id          uuid
codigo           text
quiz_id          uuid
quiz_titulo      text
categoria        text
subcategoria     text | null
dificuldade      text
estado           text          -- 'aberta' | 'encerrada'
abre_em          timestamptz | null
fecha_em         timestamptz | null
total_perguntas  int
participantes    int           -- entraram
finalizados      int           -- terminaram
media_pontos     int
media_aproveitamento int       -- 0..100
created_at       timestamptz
```

### JS — `src/lib/salaAberta.js`

```js
criarSalaAberta(quizId, { abreEm, fechaEm })  // -> sala
atualizarJanelaSala(salaId, { abreEm, fechaEm }) // -> sala
encerrarSalaAberta(salaId)                    // -> { ok, finalizados }
minhasSalasAbertas(limite = 50)               // -> linhas acima
```

`abreEm` / `fechaEm` sao `Date` ou string ISO ou `null`.

---

## 4. Aluno: descobrir os quizzes abertos

### RPC `salas_abertas(p_limite int default 60)`

Vitrine. Devolve todas as salas com `modo = 'assincrono'` e `estado = 'aberta'`, incluindo
as ainda **agendadas** (`abre_em` no futuro) — quem decide como mostrar e a tela. Ordem:
as que fecham primeiro na frente (`fecha_em` ascendente, `null` por ultimo), depois as mais
novas.

```
sala_id            uuid
codigo             text
quiz_id            uuid
quiz_titulo        text
categoria          text
subcategoria       text | null
dificuldade        text
total_perguntas    int
tempo_por_pergunta int
abre_em            timestamptz | null
fecha_em           timestamptz | null
professor          text          -- profiles.name do host
participantes      int
meu_status         text          -- 'nao_comecou' | 'em_andamento' | 'finalizado'
meus_pontos        int           -- 0 quando ainda nao comecou
minha_pergunta_index int         -- 0 quando ainda nao comecou
sou_anfitriao      boolean       -- o professor tambem ve o proprio quiz na vitrine
turma_id           uuid | null   -- null so nas salas anteriores a turma obrigatoria
turma_nome         text | null
```

Antes de responder, a funcao fecha preguicosamente as salas que passaram do `fecha_em`
(ver 6.1), entao uma sala vencida nunca aparece na vitrine.

**Filtro de visibilidade.** A vitrine nao anuncia quiz de turma **privada** para quem
nao e membro. Uma sala aparece quando:

- nao tem turma (`turma_id is null`, salas anteriores a regra); **ou**
- a turma e `publica`; **ou**
- quem chama e o anfitriao; **ou**
- quem chama e membro da turma (`turma_alunos`).

**Filtro de papel** (`20261004120000_visibilidade_aluno_professor.sql`): se quem chama
e professor (`profiles.role = 'professor'`), so as salas em que ele e o anfitriao
voltam — por cima do filtro acima. Vale igual para `quizzes_da_turma`.

Isso e sobre **listar**, nao sobre **entrar**: `entrar_sala` continua aceitando o
codigo de qualquer sala, de qualquer turma. Quem for endurecer o acesso um dia precisa
mexer em `entrar_sala`, nao aqui.

### RPC `quizzes_da_turma(p_turma_id uuid)`

Os quizzes abertos de **uma** turma, no **mesmo formato de linha** de `salas_abertas`
(menos `turma_id`/`turma_nome`, que seriam repetidos em toda linha) — de proposito, para
as duas telas usarem o mesmo card.

Listar o conteudo de uma turma privada exige ser membro ou dono; turma publica lista
para qualquer um, para o aluno poder espiar antes de entrar.

Erros:

- `'Voce precisa estar logado para ver os quizzes da turma.'`
- `'Essa turma e privada. Peca o convite ao professor.'`

### JS

```js
salasAbertas(limite = 60)   // lib/salaAberta.js -> linhas acima
quizzesDaTurma(turmaId)     // lib/turmas.js     -> mesmo formato, uma turma so
```

---

## 5. Aluno: jogar

### RPC `entrar_sala(p_codigo text)`

A unica porta de entrada por codigo.

```json
{
  "sala_id": "uuid",
  "jogador_id": "uuid",
  "codigo": "ABC123",
  "modo": "assincrono",
  "estado": "aberta | encerrada",
  "finalizado": false
}
```

`modo` sai **sempre** `'assincrono'`: a chave sobreviveu a remocao do modo ao vivo so
para nao quebrar quem ja lia esse JSON. Nao ha mais roteamento por modo.

Comportamento:

- entra a qualquer momento enquanto a janela estiver aberta (nao existe "a partida ja comecou");
- reentrada sempre permitida — o aluno retoma de onde parou;
- quem **ja terminou** entra normalmente com `finalizado: true` (a tela mostra o resultado, nao da erro);
- antes de `abre_em`: erro `'Esse quiz ainda nao abriu. Ele abre em <data>.'`;
- depois de `fecha_em` ou com `estado = 'encerrada'`: erro `'Esse quiz ja foi encerrado.'`;
- professor so entra na sala que ele mesmo publicou (modo teste); sala de outro
  professor devolve `'Professores so podem jogar os quizzes que eles mesmos publicaram.'`
  (`20261004120000_visibilidade_aluno_professor.sql`; antes o anfitriao era barrado e os
  demais professores jogavam como aluno);
- professor nao entra no ranking (`private.ranking_linhas` filtra `role`) e nao ganha
  XP (trigger `professor_nao_ganha_xp` em `profiles`). `finalizar_participacao` ainda
  devolve `xp_ganho` calculado; a tela ignora XP quando o papel e professor.

Uma sala ao vivo arquivada esta sempre em `encerrada`, entao cai na guarda do prazo e
devolve `'Esse quiz ja foi encerrado.'` — que e exatamente o que ela e.

### RPC `pergunta_aberta(p_sala_id uuid)`

Estado completo da participacao do aluno + a pergunta em que ele esta. Serve a tela inteira
com **uma** chamada. Tambem e o que **inicia o cronometro** daquele aluno: na primeira vez
que a pergunta do indice atual e entregue, grava `sala_jogadores.pergunta_iniciada_em = now()`.
Nas chamadas seguintes (F5, reconexao) devolve o mesmo `iniciada_em` — recarregar a pagina
**nao** zera o tempo.

```json
{
  "status": "em_andamento",
  "sala": {
    "id": "uuid", "codigo": "ABC123", "estado": "aberta", "modo": "assincrono",
    "abre_em": null, "fecha_em": "2026-09-13T23:59:00Z",
    "total_perguntas": 10, "tempo_por_pergunta": 30,
    "quiz_titulo": "Revolucao Francesa", "categoria": "Historia",
    "subcategoria": "Idade Moderna", "dificuldade": "Medio"
  },
  "jogador": {
    "id": "uuid", "pontos": 430, "acertos": 3, "streak": 2,
    "melhor_streak": 2, "pergunta_index": 3, "finalizado_em": null
  },
  "pergunta": {
    "pergunta_id": "uuid", "index": 3, "total": 10,
    "enunciado": "...", "imagem_url": null,
    "tempo": 30, "iniciada_em": "2026-09-06T14:03:11Z",
    "alternativas": [{ "id": "uuid", "texto": "...", "ordem": 0 }]
  }
}
```

- `status`: `'em_andamento'` | `'finalizado'` | `'agendada'` (antes de `abre_em`) | `'fechada'` (janela vencida/encerrada).
- `pergunta` vem `null` quando `status != 'em_andamento'`.
- As alternativas **nunca** trazem `correta`, e a pergunta **nunca** traz `explicacao`.
  O gabarito so aparece na resposta de `responder_aberta`.
- Se o aluno ainda nao esta na sala, a funcao devolve erro; a tela chama `entrar_sala` antes.

### RPC `responder_aberta(p_sala_id uuid, p_alternativa_id uuid)`

Unica porta de escrita da resposta. `p_alternativa_id` pode ser `null` (tempo esgotado).

Pontuacao (as mesmas contas repetidas em `src/lib/pontuacao.js`, so para a tela poder
mostrar o resultado antes de o servidor responder):

- acerto vale so pela dificuldade da pergunta (`private.pontos_da_dificuldade`):
  Facil = 100, Medio = 200, Dificil = 300 — velocidade e combo nao entram na conta
  (migration `20261020180000_pontuacao_por_dificuldade.sql`);
- o tempo continua sendo o limite **daquele aluno** (`now() - sala_jogadores.pergunta_iniciada_em`);
- tolerancia de 1500 ms; passou disso, conta como erro (0 ponto) mas **avanca** — assim
  quem fecha o navegador no meio nao trava a participacao.

Efeitos: grava em `sala_respostas` com `pergunta_index` do **aluno**, atualiza pontos/
acertos/streak, incrementa `sala_jogadores.pergunta_index`, zera `pergunta_iniciada_em`.
Se era a ultima pergunta, finaliza a participacao (secao 6.2).

```json
{
  "correta": true,
  "pontos": 200,
  "dificuldade": "Medio",
  "streak": 3,
  "correta_id": "uuid",
  "explicacao": "texto ou null",
  "tempo_ms": 18240,
  "total_pontos": 598,
  "acertos": 4,
  "proximo_index": 4,
  "total_perguntas": 10,
  "finalizado": false,
  "xp_ganho": null,
  "xp_total": null,
  "nivel": null
}
```

`xp_ganho` / `xp_total` / `nivel` so vem preenchidos quando `finalizado = true`.

Erros:

- `'Voce nao esta neste quiz.'`
- `'Esse quiz ja foi encerrado.'`
- `'Voce ja terminou esse quiz.'`
- `'Voce ja respondeu esta pergunta.'`
- `'Abra a pergunta antes de responder.'` — sem `pergunta_iniciada_em` nao ha relogio, e
  aceitar a resposta daria bonus de tempo maximo para quem pula `pergunta_aberta`
- `'Esse quiz ainda nao abriu.'`

### RPC `finalizar_participacao(p_sala_id uuid)`

O aluno entrega o que fez e sai (botao "Encerrar e ver resultado"). Idempotente.

```json
{ "ok": true, "ja_finalizado": false, "pontos": 598, "acertos": 4,
  "total_perguntas": 10, "respondidas": 5, "xp_ganho": 59, "xp_total": 1240, "nivel": 3 }
```

### JS

```js
perguntaAberta(salaId)                 // -> payload da secao acima
responderAberta(salaId, alternativaId) // -> payload da secao acima
finalizarParticipacao(salaId)          // -> { ok, pontos, ... }
```

---

## 6. Regras de ciclo de vida

### 6.1 Fechamento preguicoso

Nao ha cron. Uma sala aberta cuja `fecha_em` ja passou e fechada na primeira chamada que
tocar nela. Fechar significa: finalizar quem ficou pelo caminho (6.2) e por
`estado = 'encerrada'`.

**Detectar e fechar sao coisas diferentes.** Um `raise exception` em plpgsql aborta a
transacao inteira da RPC — inclusive o fechamento que ela mesma acabou de gravar. Entao:

| Funcao | O que faz |
| ------ | --------- |
| `pergunta_aberta`, `finalizar_participacao`, `salas_abertas`, `minhas_salas_abertas` | **fecham** de fato (retornam normalmente, o commit persiste) |
| `entrar_sala`, `responder_aberta` | so **detectam** (`fecha_em <= now()`) e levantam o erro. Nunca chamam o fechamento antes de um `raise`, senao o trabalho seria revertido e a sala ficaria eternamente `'aberta'` |

Sem essa separacao, 30 alunos abrindo o link de uma sala vencida rodariam o fechamento 30
vezes e o desfariam 30 vezes, e a sala nunca sairia de `'aberta'`.

### 6.3 Guardas e permissoes

Toda funcao publica leva `revoke all ... from public, anon` + `grant execute ... to
authenticated`. Isso valeu tambem para `entrar_sala`, que nasceu sem `grant` e portanto
com `EXECUTE` para `PUBLIC`.

Guarda de sessao: `auth.uid()` **nunca** pode ser comparado sozinho. `v_sala.host_id <>
auth.uid()` com `auth.uid()` nulo devolve `NULL`, e `if NULL then` nao dispara — a
verificacao de dono passa direto para quem chama sem token. A forma correta e
`if auth.uid() is null or v_sala.host_id <> auth.uid() then raise ...`.

### 6.2 Finalizacao de um aluno (helper `private.finalizar_jogador`)

Idempotente por `finalizado_em`: se ja tem valor, nao faz nada (nunca credita XP duas vezes).
Caso contrario:

1. insere `quiz_attempts` (`score` = pontos, `total_questions` = total da sala,
   `correct_answers` = acertos, `status = 'concluido'`, `pergunta_atual_index` = quantas
   respondeu, `completed_at = now()`);
2. credita XP no perfil: `xp += round(pontos / 10)`, `nivel = floor(xp / 500) + 1` — mesma
   conta de `xpDaPartida` em `src/lib/pontuacao.js`;
3. grava `finalizado_em = now()`.

E o **unico** lugar do banco que credita XP. Tres caminhos chegam nele (ultima pergunta
respondida, botao "encerrar e ver resultado", fechamento da janela) e nenhum paga duas
vezes.

---

## 7. Impacto no que ja existe

| Consumidor                                        | Impacto                                                                            |
| ------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `ranking_geral`, `minha_posicao_ranking`          | nenhum — le `sala_jogadores`, sem filtro de estado. Quiz aberto entra no ranking    |
| `meu_historico`, `meu_desempenho_temas`           | nenhum — idem                                                                      |
| `partidas_do_professor`, `resumo_professor`       | nenhum — as salas abertas passam a aparecer junto                                  |
| `detalhe_sala_professor`                          | nenhum — agrega das mesmas tabelas                                                 |
| `meuDetalhePartida` (`src/lib/relatorios.js`)     | **muda**: hoje exige `sala.estado === 'encerrada'`. Passa a liberar tambem quando o aluno tem `finalizado_em` |
| `SalasPage`                                       | e a tela de publicar. A secao "Salas ao vivo" e o botao "Abrir sala ao vivo" foram removidos |
| `PesquisaPage`                                    | o botao "Abrir sala" virou "Publicar quiz" (publica agora, sem prazo)              |

---

## 8. Telas (dona: front-end)

| Rota                              | Arquivo                            | Quem       |
| --------------------------------- | ---------------------------------- | ---------- |
| `/dashboard/quizzes-abertos`      | `src/pages/QuizzesAbertosPage.jsx`  | todos      |
| `/dashboard/quiz-aberto/:codigo`  | `src/pages/JogarAbertoPage.jsx`     | aluno      |
| `/dashboard/salas`                | `src/pages/SalasPage.jsx`           | professor  |
| `/dashboard/entrar-sala`          | `src/pages/EntrarSalaPage.jsx`      | todos      |

`EntrarSalaPage` nao roteia mais por modo: todo codigo valido leva a
`/dashboard/quiz-aberto/:codigo`.

*Historico:* as rotas `/dashboard/sala/:codigo` (painel do anfitriao) e
`/dashboard/jogar/:codigo` (tela do aluno ao vivo) nao existem mais.
