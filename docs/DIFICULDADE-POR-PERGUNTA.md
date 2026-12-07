# Dificuldade e subcategoria por pergunta — guia da entrega

Este documento explica **o que mudou, por quê, e como conferir**. É o mapa da
entrega; os detalhes de cada parte estão em `docs/UPLOAD-PDF.md` (fluxo do PDF) e
em `docs/decisoes/0001-dificuldade-sem-machine-learning.md` (a decisão de fundo).

---

## 1. O problema, em uma frase

O quiz tinha **uma** dificuldade e **uma** subcategoria para o conjunto inteiro,
então o relatório dizia *"a turma vai mal em Matemática"* quando o útil seria
*"a turma vai mal em Potenciação, e a questão 4 ninguém acerta"*.

Duas descobertas mudaram o tamanho do trabalho:

- **A subcategoria já estava pronta ponta a ponta.** Colunas, formulário,
  herança e agregações do ranking já existiam desde a migration
  `20260811145401`. Só faltava preencher nas questões vindas de PDF.
- **A coluna `perguntas.dificuldade` já existia no banco**, com `CHECK` e tudo —
  mas `criar_quiz_completo` carimbava nela a dificuldade **do quiz**, igual para
  todas. A coluna existia sem nunca variar.

Ou seja: metade do caminho estava andada, e o buraco real era menor (e mais
específico) do que parecia no começo.

---

## 2. A resposta à sua pergunta: por que não Machine Learning

Você perguntou se seria "uma espécie de Machine Learning" ou "uma distinção
manual". A resposta é: **nenhum dos dois sozinho** — são três camadas.

| Camada | Quem decide | Quando | Custo |
|---|---|---|---|
| 1. Rótulo *a priori* | A IA, ao gerar ou importar | Antes de o quiz existir | ~zero |
| 2. Correção | **O professor**, no `<select>` | Antes de salvar | zero |
| 3. Dificuldade *observada* | A turma, jogando | Depois das partidas | zero |

**A camada 3 é o que substitui o ML.** Ela é o **índice de dificuldade (p)** da
teoria clássica dos testes — padrão em psicometria desde os anos 1950:

```
p = acertos / respondidas
```

> ⚠️ **O índice inverte a intuição:** p **alto** significa questão **fácil**,
> porque quase todo mundo acertou. Por isso a tela nunca mostra o número sozinho
> — sempre vem com a palavra ao lado. Se a banca perguntar só uma coisa sobre
> isso, provavelmente será esta.

Faixas usadas: `p ≥ 70%` → Fácil · `40–69%` → Médio · `< 40%` → Difícil.

**Por que treinar um modelo seria pior**, e o argumento é técnico, não de
esforço: treinar exige um dataset de questões já rotuladas por dificuldade. O
projeto não tem esse dataset, e os únicos rótulos disponíveis viriam do palpite
de quem criou o quiz — ou seja, **o modelo aprenderia a reproduzir exatamente o
palpite que queremos corrigir**. Some-se a infraestrutura de treino,
versionamento e reavaliação, que o projeto também não tem. As duas fontes que já
existem (o julgamento de uma IA que leu o material, e a taxa de acerto real dos
alunos) são mais baratas **e** mais confiáveis.

---

## 3. O que mudou, por camada

### 3.1 Banco — `20260816152852_criar_quiz_completo_dificuldade_por_pergunta.sql`

**`criar_quiz_completo` aceita dificuldade por pergunta.** O campo viaja dentro
de `p_perguntas` (que já era `jsonb`), então **a assinatura da função não mudou**
— e por isso não houve o problema do erro 300 do PostgREST que a migration da
subcategoria teve de contornar com um `drop`.

O desenho copia o que a subcategoria já fazia: **campo vazio = herda o do quiz**.
Valor preenchido mas inválido é recusado com erro claro, não salvo caladamente —
uma pergunta difícil rotulada como fácil é pior do que um erro na tela.

**Nova RPC `dificuldade_observada_professor(p_minimo, p_limite)`.** Calcula o
índice p por pergunta, lendo `sala_respostas` — tabela que já gravava acerto por
pergunta desde a migration de partida ao vivo e que **nunca tinha sido lida para
isso**. Abaixo de `p_minimo` respostas (padrão 10) ela devolve nulo em vez de
arriscar um veredito.

**Novo helper `private.normalizar_dificuldade`.** Aceita `"Fácil"`, `"facil"`,
`" MEDIO "` e devolve o valor que o `CHECK` do banco espera.

### 3.2 Edge Functions

| Arquivo | Papel |
|---|---|
| `_shared/dificuldade.ts` | **A rubrica**, num lugar só |
| `_shared/tempo.ts` | `ehTimeout` — distingue estouro de tempo de erro comum |
| `gerar-questoes/index.ts` | Ganhou 2 campos no schema + a rubrica no prompt |
| `classificar-questoes/index.ts` | **Nova** — classifica questões já importadas |

**Por que a rubrica é compartilhada:** se cada função tivesse a sua, o mesmo PDF
sairia "Médio" por um caminho e "Difícil" pelo outro, e o relatório compararia
coisas medidas com régua diferente.

**Detalhe que vale saber:** a rubrica termina pedindo explicitamente que a IA
*distribua* os níveis. Sem essa linha, um classificador de três níveis rotula
quase tudo como "Médio" — o meio é sempre a aposta segura.

**Custo:** no modo "gerar", **zero a mais** — os dois campos viajam na mesma
chamada que já lia o PDF. No modo "importar", uma chamada curta e só de texto.

### 3.3 Front-end

- `CriarQuizPage.jsx` — `<select>` de dificuldade por pergunta, ao lado do campo
  de subcategoria. O que veio da IA aparece com o selo **✨ sugerido pela IA —
  confira**, que some assim que você mexe em qualquer um dos dois campos.
- `classificarQuestoes.js` — **nunca lança**. Ver §4.
- `erroEdgeFunction.js` — o tradutor de erros saiu de dentro de
  `gerarQuestoes.js` para ser usado pelas duas libs.
- `DificuldadeReal.jsx` — o painel novo em Resultados.

**Por que o selo existe:** sem ele você não sabe o que revisar, e a camada 2
(sua correção) simplesmente não acontece na prática. O selo é o que transforma
"a IA chutou" em "a IA sugeriu e o professor confirmou".

---

## 4. As três decisões que mudaram promessas antigas

Estas são as partes que vale você entender bem, porque mudam comportamento que
já estava documentado.

### 4.1 O modo importar deixou de ser offline

Você escolheu *"classificar sempre com IA"*. Isso significa:

| Antes | Agora |
|---|---|
| PDF fica na máquina | PDF **continua** na máquina |
| Nada sai da máquina | O **texto das questões lidas** é enviado |
| Não precisa de internet | Precisa, mas **falha não impede a importação** |

A tela avisa isso **antes** de você clicar em Importar. E a garantia que sustenta
a mudança: **falha de classificação nunca derruba a importação**. Sem rede, as
questões entram herdando os valores do quiz, com aviso amarelo. Uma importação
que era offline e gratuita não podia virar uma que falha por causa de rede.

> Se quiser reverter só esta parte, é um `if` em `UploadPdf.jsx:executar()` — a
> classificação é uma etapa isolada, não está entranhada no parser.

### 4.2 Os timeouts, aos pares *(a correção que você pediu agora)*

A função `gerar-questoes` **tinha** um timeout interno de 90 s que se perdeu
quando o projeto migrou do Gemini para a Anthropic. Recolocado, e o mesmo padrão
aplicado à função nova:

| Modo | Edge Function → IA | Navegador → Function | Folga |
|---|---|---|---|
| `ia` | **90 s** | 120 s | 30 s |
| `importar` | **45 s** | 60 s | 15 s |

**Por que dois limites.** Se só o navegador tivesse limite, um PDF grande faria a
função bater no teto da plataforma Supabase — que derruba a conexão **sem corpo
de resposta**. Você via *"passou do tempo limite"* e não sabia se o problema foi
o PDF, a rede ou a chave. Com o limite de dentro, a função desiste primeiro e usa
a folga para responder **504 com explicação**: *"Tente um PDF menor..."*.

**A pegadinha que quase estragou tudo.** O `timeout` do SDK vale **por
tentativa**, não pelo relógio total — e o padrão são 2 tentativas extras. Deixar
o padrão faria os 90 s virarem até **270 s**, mais que o dobro do limite do
cliente: **pior do que não ter limite nenhum**. Por isso as duas funções passam
`maxRetries: 0` junto com o `timeout`.

Confirmei isso lendo o tipo do SDK, não de memória:

```
timeout?: number;   // "…wait for a response from the server before timing out
                    //  a single request"  ← por requisição, não pelo total
maxRetries?: number;  // @default 2
```

O efeito colateral é que um 429 (cota estourada) chega na hora em vez de ser
retentado — o que é melhor: você recebe a notícia em 2 segundos em vez de esperar
4 minutos pela mesma coisa.

> Unidade: no SDK **TypeScript** o `timeout` é em **milissegundos** (no de Python
> é em segundos). Trocar os dois daria um limite de 90 mil segundos — limite
> nenhum, e sem erro nenhum avisando.

### 4.3 A migração para a Anthropic existe no git, mas nunca foi publicada

> **Atualização 2026-12-07:** a IA das duas funções passou a ser o **Claude
> Haiku 5.5** (API da Anthropic, `_shared/claude.ts`, variável
> `ANTHROPIC_API_KEY`). O histórico abaixo fica como registro.

> **Atualização 2026-11-09 — decidido: o projeto fica no Gemini.** O código
> das duas funções voltou para a API do Google Gemini (`_shared/gemini.ts`,
> modelo `gemini-3.6-flash`, secret `GEMINI_API_KEY`, que já existe). Os campos
> de dificuldade e subcategoria, a rubrica e os timeouts de 90 s / 45 s foram
> mantidos, e a `gerar-questoes` voltou a aceitar de 2 a 5 alternativas, como a
> versão 8. O texto abaixo fica como registro do que aconteceu.

Este é o item mais importante desta seção, e o que mais confunde.

| Onde | O que roda |
|---|---|
| **Código commitado** (`f7918ad`) | API da **Anthropic**, `claude-opus-5`, secret `ANTHROPIC_API_KEY` |
| **Função publicada** (versão 8) | API do **Google Gemini**, `gemini-3.6-flash`, secret `GEMINI_API_KEY` |

Alguém migrou o código para a Anthropic e commitou, mas **nunca rodou
`supabase functions deploy`**. Então a produção continua no Gemini até hoje, e
funciona — o secret `GEMINI_API_KEY` está configurado.

Consequências práticas:

1. **`ANTHROPIC_API_KEY` não está configurado no projeto.** Publicar a
   `gerar-questoes` sem criar esse secret antes **derruba a geração por IA**, que
   hoje funciona.
2. O `README.md` e o `UPLOAD-PDF.md` que mandavam configurar `GEMINI_API_KEY`
   **não estavam errados sobre a produção** — descreviam a função publicada com
   precisão. O descompasso era entre a documentação e o código commitado.
   Corrigi os dois para a Anthropic porque é para onde o projeto vai, mas isso
   só passa a valer **depois do deploy** (ver §6.2).
3. O timeout de 90 s "perdido" (§4.2) nunca saiu da produção — ele está vivo na
   versão Gemini publicada. O que o perdeu foi a reescrita para a Anthropic que
   está no git. O efeito é o mesmo assim que o deploy acontecer, e por isso foi
   recolocado.

---

## 5. O bug que o teste pegou (e que só um teste real pegaria)

Ao aplicar a migration e rodar um quiz de teste de verdade, a criação de quiz
quebrou:

```
ERROR: 42501: permission denied for function normalizar_dificuldade
CONTEXT: PL/pgSQL function criar_quiz_completo(...) line 33
```

**A causa:** `criar_quiz_completo` **não** é `SECURITY DEFINER` — ela roda como o
próprio professor, para as políticas de RLS valerem nos inserts. Eu tinha
revogado o helper novo de `authenticated`, copiando o padrão de
`private.chave_tema`. Só que `chave_tema` é chamada **apenas de dentro de funções
`SECURITY DEFINER`**, e a minha não é.

**A correção** foi seguir o padrão certo — o de `private.is_quiz_owner`, que já
tem `grant` para `authenticated` justamente por ser chamada em contexto de RLS.
Não abre superfície de API: o schema `private` não está entre os expostos pelo
PostgREST.

**A lição, que vale registrar:** revisar o SQL lendo não teria pego isso. Só
executar a função como o papel real (`set local role authenticated`) pegou.

---

## 6. Como verificar você mesmo

### 6.1 O que já foi verificado

A migration **já está aplicada** no projeto `otxvqphwtuldkrglfwxh` e testada:

| Teste | Resultado |
|---|---|
| 4 perguntas com níveis diferentes | `Facil / Dificil / Dificil / Medio` ✓ |
| Última sem dificuldade própria | Herdou `Medio` do quiz ✓ |
| `"Difícil"` com acento | Virou `Dificil` ✓ |
| `"banana"` como dificuldade | Erro claro, transação revertida ✓ |
| RPC nova chamada sem login | 0 linhas — trava do `auth.uid()` ✓ |
| Quiz de teste | Apagado; banco limpo ✓ |
| Advisor de segurança | Nada novo — a RPC aparece no mesmo aviso que todas as outras do painel ✓ |

### 6.2 O que falta você fazer

> **Atualização 2026-11-09:** os passos abaixo valiam para a Anthropic. Agora
> basta publicar as duas funções — o secret `GEMINI_API_KEY` já existe:
>
> ```bash
> npx supabase functions deploy gerar-questoes classificar-questoes --project-ref otxvqphwtuldkrglfwxh
> ```

**1. Criar o secret `ANTHROPIC_API_KEY`** — este passo vem primeiro e não é
opcional (ver §4.3):

*Supabase → Project Settings → Edge Functions → Secrets → `ANTHROPIC_API_KEY`*

**2. Publicar a `gerar-questoes`**, e só depois do passo 1:

```bash
supabase functions deploy gerar-questoes
```

> ⚠️ **Publicar sem o secret derruba a geração por IA**, que hoje funciona no
> Gemini. Enquanto o secret não existir, é melhor deixar a versão 8 no ar.
> Se publicar antes e quebrar, dá para voltar: o código da versão Gemini está
> em `git show f7918ad:supabase/functions/gerar-questoes/index.ts` — mas essa
> versão **não** tem os campos novos de dificuldade/subcategoria.

**Já publicada:** `classificar-questoes` (versão 1). Ela também precisa do
secret. **Se falhar por qualquer motivo**, o modo importar continua funcionando —
as questões entram sem classificação, com aviso amarelo.

### 6.3 Teste ponta a ponta (`npm run dev`)

1. Criar quiz "Matemática / Médio", modo **IA**, com uma apostila → as questões
   chegam com dificuldades **variadas** e subcategoria própria, cada uma com o
   selo de sugestão.
2. Trocar a dificuldade de uma pergunta na mão, salvar, e conferir no SQL abaixo
   que o valor salvo é o **seu**, não o da IA.
3. Modo **importar** com um PDF de prova → as questões entram classificadas.
4. **Teste do degradê:** repetir o passo 3 com o DevTools em *Offline*. As
   questões precisam entrar assim mesmo, com aviso amarelo. **Se a importação
   falhar aqui, a implementação está errada.**
5. Abrir uma sala, responder com 2 contas, e ver o painel novo em Resultados.

```sql
-- Conferir o que foi salvo (troque o id)
select qp.ordem, p.enunciado, p.dificuldade, p.subcategoria
from quiz_perguntas qp
join quizzes q   on q.id = qp.quiz_id
join perguntas p on p.id = qp.pergunta_id
where q.id = '<id do quiz>'
order by qp.ordem;

-- O painel novo, com piso de 1 resposta para ver dado cedo
select * from dificuldade_observada_professor(1);
```

---

## 7. O que **não** foi feito

Para ficar explícito, e para você decidir se entra em outra sprint:

- **Nada foi commitado.** Todos os arquivos estão no diretório de trabalho.
- **As Edge Functions não foram publicadas** (§6.2) — não tenho o CLI do Supabase
  nem o Deno aqui, então também **não consegui type-checar** os dois arquivos
  `.ts` localmente. O SDK foi conferido baixando o pacote e lendo os tipos, mas a
  compilação de verdade só acontece no `deploy`.
- **Fallback de recusa** (`fallbacks: "default"`) não foi ligado. A API pode
  recusar um PDF por classificador de segurança; hoje isso vira um 422 com
  mensagem clara, sem tentar outro modelo. É uma linha a mais em cada função, se
  você quiser.
- **O bloco duplicado do `README.md`** (a seção de stack e setup aparece duas
  vezes) é anterior a esta entrega e foi deixado como está — corrigi só as
  referências à API dentro das duas cópias.
- **5 erros de lint pré-existentes** (`react-hooks/set-state-in-effect` em
  `usePerfil.js`, `MeusJogosPage`, `PerfilPage`, `PersonagemPage` e um
  `no-unused-vars` em `AuthCallback`) continuam lá — nenhum é de arquivo tocado
  por esta entrega.

---

## 8. Mapa dos arquivos

**Novos**

```
supabase/migrations/20260816152852_criar_quiz_completo_dificuldade_por_pergunta.sql
supabase/functions/_shared/dificuldade.ts        rubrica + normalizadores
supabase/functions/_shared/tempo.ts              ehTimeout
supabase/functions/classificar-questoes/index.ts
src/lib/classificarQuestoes.js                   nunca lança
src/lib/erroEdgeFunction.js                      extraído de gerarQuestoes.js
src/components/resultados/DificuldadeReal.jsx    painel rotulada × observada
docs/decisoes/0001-dificuldade-sem-machine-learning.md
docs/DIFICULDADE-POR-PERGUNTA.md                 este arquivo
```

**Modificados**

```
supabase/functions/gerar-questoes/index.ts       schema, rubrica, timeout
src/pages/CriarQuizPage.jsx                      select + selo por pergunta
src/components/UploadPdf.jsx                     etapa de classificação + aviso
src/components/resultados/ResultadosProfessor.jsx
src/lib/gerarQuestoes.js  src/lib/professor.js  src/lib/arquivoPdf.js
docs/UPLOAD-PDF.md                               corrigido (era Gemini)
README.md                                        corrigido (era GEMINI_API_KEY)
```
