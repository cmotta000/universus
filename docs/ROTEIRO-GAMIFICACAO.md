# Roteiro — "Congelar tempo" e "Pular pergunta"

> **Documento temporário.** Serve para dividir as duas tasks entre a equipe.
> Pode ser apagado depois que as features entrarem.

Levantamento de onde o código realmente está, o que já existe no schema e as
armadilhas que fazem as duas features darem errado em silêncio.

---

## 0. Leia isto antes de abrir qualquer arquivo

Três coisas no repositório vão enganar quem começar pelo nome:

### 0.1. `ajudas_utilizadas` já existe — e **não serve como está**

`supabase/migrations/20260715222357_gameplay_gamificacao_competicoes.sql:29`

```sql
CREATE TABLE public.ajudas_utilizadas (
  attempt_id uuid NOT NULL REFERENCES public.quiz_attempts(id) ...,
  tipo text NOT NULL CHECK (tipo IN ('pular_pergunta','cartas','eliminar_alternativas')),
  ...
);
```

Parece pronta — `'pular_pergunta'` está literalmente no CHECK. **Mas a FK aponta
para `quiz_attempts`, e a linha de `quiz_attempts` só nasce quando a participação
TERMINA**, dentro de `private.finalizar_jogador`. Durante a partida o attempt não
existe, então não há `attempt_id` para gravar.

Além disso `'congelar_tempo'` não está no CHECK.

**Decisão a tomar:** criar uma tabela nova ligada a `sala_jogadores` (recomendado,
é onde o jogo acontece) ou trocar a FK e o CHECK desta. Não assuma que ela está
pronta.

### 0.2. `BarraTempo` já tem `congelado` — com outro significado

`src/components/partida/BarraTempo.jsx`

A prop existe e para o `setInterval`, mas hoje ela significa *"o aluno já
respondeu, pare de contar"*:

- `JogarAbertoPage.jsx` → `congelado={Boolean(escolhida) || vencidaNaAbertura}`

Reaproveitar essa prop para o poder vai misturar dois estados diferentes.
E — mais importante — **congelar a barra não congela nada**: veja 0.3.

### 0.3. O relógio que vale é o do servidor

Este é o ponto central das duas tasks. A barra na tela é só um desenho; quem
decide a pontuação é o Postgres, comparando `now()` com
`sala_jogadores.pergunta_iniciada_em` — **o timestamp de cada aluno**.

Em `responder_aberta`:

```sql
v_ms := greatest(0, (extract(epoch from (now() - v_jog.pergunta_iniciada_em)) * 1000)::int);
...
if v_ms > v_limite_ms + 1500 then v_correta := false; end if;
```

**Consequência:** se você congelar só no front, o aluno vê a barra parada, clica
tranquilo e o banco marca a resposta como fora do prazo. O poder tem que mexer no
timestamp do servidor.

> Esta era a parte difícil enquanto existia o modo ao vivo, em que o relógio era
> da sala inteira e um aluno não podia empurrá-lo sozinho. Com a remoção do modo
> ([ADR 0004](decisoes/0004-remover-modo-ao-vivo.md)) sobrou só o relógio
> individual, e as duas tasks ficaram bem mais simples.

### 0.4. Bug pré-existente que as duas tasks vão pisar

`src/pages/JogarAbertoPage.jsx:157` chama:

```js
const retorno = await responderAberta(salaId, alternativaId, perguntaIndex);
```

Mas `src/lib/salaAberta.js:148` recebe **dois** parâmetros:

```js
export function responderAberta(salaId, alternativaId) {
  return chamar("responder_aberta", { p_sala_id: salaId, p_alternativa_id: alternativaId ?? null });
}
```

O terceiro argumento é descartado em silêncio. Ou seja, `p_pergunta_index` nunca
chega ao banco e esta trava de `responder_aberta` **nunca dispara**:

```sql
if p_pergunta_index is not null and p_pergunta_index <> v_index then
  raise exception 'Essa nao e a sua pergunta atual. Recarregue a tela.';
end if;
```

Ela existe justamente para impedir que a resposta da pergunta N seja gravada na
N+1 quando o índice do cliente e o do servidor divergem. **Pular pergunta torna
essa divergência muito mais provável** (duas abas, um pulo e uma resposta em
corrida). Conserte isto **antes** — é uma linha:

```js
export function responderAberta(salaId, alternativaId, perguntaIndex = null) {
  return chamar("responder_aberta", {
    p_sala_id: salaId,
    p_alternativa_id: alternativaId ?? null,
    p_pergunta_index: perguntaIndex,
  });
}
```

---

## 1. Onde cada coisa mora

| Camada | Arquivo | Papel |
| --- | --- | --- |
| Tela do aluno | `src/pages/JogarAbertoPage.jsx` | onde os botões dos poderes entram |
| Cronômetro | `src/components/partida/BarraTempo.jsx` | conta a partir de `iniciada_em` |
| Alternativa | `src/components/partida/CartaoAlternativa.jsx` | usada por `eliminar_alternativas`, se virar task |
| Cliente RPC | `src/lib/salaAberta.js` | `perguntaAberta`, `responderAberta` |
| Fórmulas | `src/lib/pontuacao.js` | pontos, XP, nível — só conta, não fala com o banco |
| Regra de jogo | migração nova + `responder_aberta`, `pergunta_aberta` | pontuação e avanço |
| Relatório do aluno | `src/lib/relatorios.js` | interpreta as respostas gravadas |
| Cartão de resposta | `src/components/resultados/CartaoPergunta.jsx` | mostra "sem alternativa = tempo esgotado" |

> As definições atuais de `responder_aberta` / `pergunta_aberta` estão em
> `supabase/migrations/20260906120000_quiz_aberto_assincrono.sql`. **Não edite
> migrações já aplicadas** — crie uma nova com `create or replace function`.

---

## 2. Task A — Congelar tempo

Há um modo de jogo só, então não há escopo a decidir: vale para todo mundo.

### Desenho

Não invente um estado novo de "congelado". **Empurre o `pergunta_iniciada_em`
daquele aluno para frente.** Isso resolve as duas pontas de uma vez:

- `pergunta_aberta` já devolve `iniciada_em`, e o `BarraTempo` conta a partir
  dele → o cronômetro ganha os segundos sozinho, sem estado novo no front;
- `responder_aberta` calcula `v_ms` do mesmo campo → o bônus de tempo fica
  coerente com o que o aluno viu.

### Passos

1. **Migração nova** (`supabase/migrations/<timestamp>_congelar_tempo.sql`):

   - tabela para registrar o uso — ver 0.1. Sugestão:

     ```sql
     create table public.ajudas_na_sala (
       id             uuid primary key default gen_random_uuid(),
       jogador_id     uuid not null references public.sala_jogadores(id) on delete cascade,
       pergunta_index int  not null,
       tipo           text not null check (tipo in ('congelar_tempo','pular_pergunta')),
       usada_em       timestamptz not null default now(),
       unique (jogador_id, pergunta_index, tipo)  -- um uso por pergunta
     );
     ```

     O `unique` é a trava contra duplo clique — não confie no `disabled` do botão.

   - RPC `congelar_tempo(p_sala_id uuid, p_pergunta_index int)`:
     - exige `auth.uid()`; acha o `sala_jogadores` do aluno naquela sala;
     - recusa se `finalizado_em` não for nulo, se a sala não estiver `aberta`,
       ou se `pergunta_iniciada_em` for nulo (ele nem abriu a pergunta);
     - confere `p_pergunta_index = sala_jogadores.pergunta_index`;
     - `update sala_jogadores set pergunta_iniciada_em = pergunta_iniciada_em + interval '15 seconds'`;
     - insere em `ajudas_na_sala` (o `unique` faz a idempotência);
     - devolve o novo `iniciada_em` para a tela redesenhar a barra.
     - `security definer` + `revoke ... from public, anon` + `grant ... to authenticated`,
       como todas as outras RPCs do projeto.

2. **`src/lib/salaAberta.js`** — exportar `congelarTempo(salaId, perguntaIndex)`
   usando o `chamar()` que já existe (ele traduz erro `P0001` em mensagem legível).

3. **`src/pages/JogarAbertoPage.jsx`** — botão do poder:
   - desabilitado quando `escolhida`, `ocupado`, ou o poder já foi usado nesta pergunta;
   - no sucesso, atualizar o `iniciada_em` no estado da pergunta (o `BarraTempo`
     é montado com `key={pergunta_id}`, então **trocar a prop `iniciadaEm` basta**;
     não force remontagem, senão a barra pisca).

### Cuidados

- `pergunta_iniciada_em` **volta a `NULL` a cada resposta** (fim de
  `responder_aberta`). Por isso o registro de uso é por `(jogador, pergunta_index)`,
  não por jogador.
- A tolerância de rede de 1,5 s (`v_limite_ms + 1500`) continua valendo por cima.
- Quantos usos por partida? Por pergunta, por sala, ou um estoque no perfil? É
  decisão de produto — mas a trava tem que estar **no banco**, não no botão.

---

## 3. Task B — Pular pergunta

O aluno avança sozinho (`sala_jogadores.pergunta_index`), então "pular" é
literalmente pular: gravar a resposta como não respondida e andar o ponteiro dele.

### Passos

1. **Migração nova**:

   - `alter table public.sala_respostas add column if not exists pulada boolean not null default false;`

     **Isto não é opcional.** Sem a coluna, o pulo fica indistinguível de "tempo
     esgotado", porque os dois gravam `alternativa_id = null`. O relatório do
     aluno já assume isso — `src/lib/relatorios.js` tem, literalmente:
     `// Sem alternativa marcada = tempo esgotado.`

   - RPC `pular_pergunta(p_sala_id uuid, p_pergunta_index int)`, espelhando o
     final de `responder_aberta`:
     - mesmas guardas (logado, é jogador, sala `aberta`, não finalizado, índice bate);
     - insere em `sala_respostas` com `alternativa_id = null`, `correta = false`,
       `pontos = 0`, `pulada = true`;
     - `update sala_jogadores set pergunta_index = pergunta_index + 1,
       pergunta_iniciada_em = null` (+ decisão sobre `streak`, abaixo);
     - se `v_proximo >= total_perguntas`, chamar `private.finalizar_jogador(...)`
       — **não esqueça**, é o que grava o `quiz_attempts` e credita o XP;
     - registrar em `ajudas_na_sala` (mesma tabela da Task A).

   - **Ajustar as métricas** para não contar pulos como erro:

     `dificuldade_observada_professor` calcula `p = acertos / respondidas`. Uma
     pergunta muito pulada apareceria como "difícil" sem ninguém ter errado nada.
     Adicionar `and not sr.pulada` ao CTE `respostas` dessa função, e avaliar o
     mesmo em `desempenho_professor_por_tema` e no aproveitamento de
     `partidas_do_professor` / `minhas_turmas`.

     > Grep para achar todos: `grep -rn "filter (where sr.correta)" supabase/migrations/`

2. **`src/lib/salaAberta.js`** — exportar `pularPergunta(salaId, perguntaIndex)`.

3. **`src/pages/JogarAbertoPage.jsx`** — botão "Pular", reaproveitando o caminho
   que o `tempoEsgotado` já usa (linha ~194): ele também avança sem resposta.

4. **`src/components/resultados/CartaoPergunta.jsx`** e **`src/lib/relatorios.js`**
   — mostrar "Pulada" em vez de "Tempo esgotado" quando `pulada = true`. Se
   esquecerem, o aluno vê o relatório dizendo que perdeu no tempo.

### Decisão de produto a bater antes de codar

- Pular **zera o streak**? Hoje errar zera (`v_streak := 0`) e acertar soma. Um
  pulo que preserva o combo é bem mais poderoso do que parece — o combo chega a
  2.0x e vale para o ranking, que é o mesmo para todo mundo.
- Pulo conta em `respondidas` no resultado final? Ele entra em `sala_respostas`,
  então hoje contaria. Ver `private.finalizar_jogador`, que faz
  `select count(*) from sala_respostas where jogador_id = ...`.

---

## 4. Ordem sugerida

1. Consertar o `responderAberta` (0.4) — cinco minutos, e as duas tasks dependem.
2. Decidir: onde registrar o uso? Pulo zera o streak?
3. Criar a tabela de uso das ajudas (uma migração só, serve às duas tasks).
4. Task A e Task B em paralelo — elas só se encontram nessa tabela e no `JogarAbertoPage`.

## 5. Antes de abrir o PR

```bash
npm run lint     # não pode aumentar a contagem de erros
npm run build
npm run db:reset # aplica as migrações do zero — pega SQL que só quebra em execução
```

- Testar com **duas abas** na mesma pergunta: é o cenário que a trava de
  `p_pergunta_index` protege.
- Testar o poder na **última** pergunta: é onde `finalizar_jogador` entra e o XP
  é creditado.
- Conferir no Studio (<http://localhost:54323>) que `sala_respostas` e a tabela de
  ajudas ficaram coerentes.
- Corpos `plpgsql` só são checados **em execução** — uma função com erro de coluna
  é criada sem reclamar e só quebra quando alguém clica.
