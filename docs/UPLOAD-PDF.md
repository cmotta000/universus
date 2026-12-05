# Upload de PDF — Universus

Como o professor transforma um PDF em perguntas do quiz, o que cada modo exige do
arquivo e onde cada regra vive no código.

> Para a visão geral da entrega de dificuldade/subcategoria — o que mudou e por
> quê — comece por `docs/DIFICULDADE-POR-PERGUNTA.md`.

- **Componente:** `src/components/UploadPdf.jsx` (usado em `CriarQuizPage`)
- **Modo "importar":** `src/lib/questoesPdf.js` — leitura no navegador
- **Modo "ia":** `src/lib/gerarQuestoes.js` → `supabase/functions/gerar-questoes/index.ts`
- **Classificação (os dois modos):** `supabase/functions/classificar-questoes/index.ts`
- **Rubrica compartilhada:** `supabase/functions/_shared/dificuldade.ts`
- **Checagem comum:** `src/lib/arquivoPdf.js`
- **Erros de Edge Function:** `src/lib/erroEdgeFunction.js`

---

## 1. Os dois modos

A tela oferece dois caminhos, e a escolha depende **do que o arquivo é** — não de
qual resultado o professor quer.

| | **Questões prontas no PDF** (`importar`) | **Gerar com IA** (`ia`) |
|---|---|---|
| O arquivo é | uma prova, lista de exercícios, simulado | material de estudo: apostila, slide, resumo, capítulo |
| Quem escreve as perguntas | ninguém — elas já existem, só são lidas | a IA, a partir do conteúdo |
| Onde processa | leitura no navegador do professor (pdf.js), classificação na Edge Function | Edge Function do Supabase → API do Google Gemini |
| **O PDF** sai da máquina | **não** | **sim** |
| **O texto das questões** sai da máquina | **sim** — vai para classificação | sim |
| Precisa de internet | só para classificar (falha não impede a importação) | sim |
| Precisa de camada de texto | **sim** | não — página escaneada funciona |
| Tamanho máximo | 20 MB | 10 MB |
| Nº de perguntas | quantas o PDF tiver (o quiz corta em 10) | o professor escolhe: 3, 5, 8 ou 10 |
| Alternativas por questão | 2 a 5, como estiverem no arquivo | sempre 4 |
| Gabarito | precisa estar no arquivo | a IA define |
| Dificuldade e subcategoria | a IA classifica; o professor ajusta | a IA classifica; o professor ajusta |
| Custo | uma chamada curta, só de texto | uma chamada com o PDF inteiro |

> **Regra prática:** se o PDF **já tem perguntas numeradas**, use *importar* — o
> arquivo fica na sua máquina e a leitura é instantânea. Se ele é **texto
> corrido**, use *IA*.

---

## 2. Requisitos que valem para os dois modos

Verificados em três camadas, nesta ordem:

**1. `accept="application/pdf,.pdf"`** (`UploadPdf.jsx:242`)
Só filtra o diálogo do sistema operacional. Não valida nada — o usuário pode
escolher "todos os arquivos" e mandar o que quiser.

**2. `validarPdf(arquivo)`** — síncrona, roda no instante da seleção
- `arquivo.type === "application/pdf"`
- `arquivo.size` dentro do limite do modo (20 MB ou 10 MB)

**3. `conferirAssinaturaPdf(arquivo)`** (`src/lib/arquivoPdf.js`) — assíncrona
Lê os primeiros 1024 bytes e procura a assinatura `%PDF-`. É necessária porque
`File.type` vem da **extensão do nome**, não do conteúdo: um `.zip` renomeado
para `.pdf` passa na etapa 2 sem problema.

Ao trocar de modo com um arquivo já selecionado, as três checagens rodam de novo
(`trocarModo`) — os limites de tamanho diferem, então um arquivo aceito num modo
pode ser recusado no outro.

**O que não é aceito em modo nenhum:** DOCX, PPTX, ODT, TXT, imagem solta (JPG,
PNG), ZIP, PDF protegido por senha.

---

## 3. Modo "Questões prontas no PDF"

O parser (`parsearQuestoes`, `src/lib/questoesPdf.js:170`) é uma função pura que
lê texto e devolve questões estruturadas. Ele não adivinha nada: ou o padrão
bate, ou a linha é descartada com um aviso na tela.

### 3.1 Exigência de base: camada de texto

O pdf.js extrai o texto que está **dentro** do PDF. Se o arquivo for uma
digitalização (foto de prova, scanner sem OCR), não há texto para extrair e o
professor recebe:

> *"Não consegui ler texto neste PDF. Se ele for digitalizado (imagem), será
> preciso um PDF com texto de verdade."*

Teste rápido: abra o PDF e tente **selecionar uma palavra com o mouse**. Se não
der para selecionar, é imagem — use o modo IA.

### 3.2 Formato de uma questão

```
1. Qual é a capital do Brasil?
a) São Paulo
b) Rio de Janeiro
c) Brasília
d) Salvador
e) Belo Horizonte
Resposta: C
```

**Enunciado** — precisa começar com número seguido de pontuação:

| Aceito | Não aceito |
|---|---|
| `1.` `2)` `03 -` `4:` | `1` (sem pontuação) |
| `Questão 5.` `QUESTAO 6)` | `Q5.` `Pergunta 7.` |
| `1 — Qual é...` (travessão) | `#1` `[1]` |

O número vai de 1 a 3 dígitos. O enunciado pode ocupar várias linhas — tudo o
que vier depois é anexado até aparecer a primeira alternativa.

**Alternativas** — letra de `a` a `e`, com pontuação obrigatória depois:

| Aceito | Não aceito |
|---|---|
| `a) texto` `(A) texto` | `a texto` (sem pontuação) |
| `b. texto` `c - texto` `d: texto` | `1) texto` (número) |
| | `f) texto` (passa de E) |

A pontuação é obrigatória para não confundir uma frase como *"A prova começa às
8h"* com a alternativa A.

Regras rígidas:
- **Ordem alfabética sem pular letra.** `a, b, c` funciona; `a, b, d` faz o `d`
  ser ignorado, porque só a próxima letra da sequência é aceita.
- **Mínimo 2, máximo 5.** Questão com 1 alternativa é descartada com aviso.
- Alternativas na **mesma linha** (`a) Sim b) Não c) Talvez`) são separadas
  automaticamente — desde que sejam ao menos duas e estejam em sequência.

### 3.3 As formas de marcar a resposta correta

O quiz só guarda **qual alternativa é a certa**; o formato em que o PDF traz
isso não importa. Em caso de conflito vale a primeira desta lista.

**1. Linha de resposta logo abaixo da questão** *(prioridade máxima)*

```
Resposta: C                          Letra C
Gabarito - B                         Opção correta = b
Resposta correta: (D)                Answer: c
Resposta correta é a letra A         Alternativa correta: C) Brasília
R: E
Resposta: Brasília                   →  pelo TEXTO da alternativa (sem acento/caixa)
```

Depois da letra só pode vir fim de linha ou pontuação: "Alternativa correta: a
camada física" é lida pelo texto, não como letra A.

**2. Marca na própria alternativa**

```
c) Brasília *     *c) Brasília     c) Brasília (X)     (X) c) Brasília
[x] c) Brasília   c) Brasília ✓    c) Brasília (correta)
```

Caixinha vazia `( ) a)` é aceita e não marca nada. A marca é removida do texto.

**3. Bloco de gabarito** (em geral no fim, pode estar em outra página)

```
GABARITO – USO DO INSTRUTOR      Gabarito: 1-B, 2-C, 3-A      Respostas corretas
1 B   6 B   11 B                                                Questão Resposta
2 C   7 C   12 C                 Gabarito                       1 B
                                 B C A        ← só letras, na ordem das questões

GABARITO                         1-B 2-C 3-A   ← sem cabeçalho, no fim do arquivo
Questão  | 1 | 2 | 3
Resposta | B | C | A            ← tabela horizontal
```

- Cabeçalhos: `GABARITO` (com ou sem complemento, ex. "– uso do instrutor"),
  `Respostas`, `Respostas corretas`, `Chave de respostas`, `Answer key`.
- Pares: `1-C`, `1) C`, `01: B`, `1 C`, `1 – (C)`, `Q1: C`, `Questão 1 – letra C`.
- "Só letras" só vale depois de um cabeçalho; sem cabeçalho exige pares numerados.
- Um cabeçalho só é aceito se não houver mais alternativas depois dele e se o
  bloco trouxer ao menos uma resposta; senão é falso alarme ("Respostas imunes
  inatas são..." no enunciado) e o texto segue normal.
- `FOLHA DE RESPOSTAS` / `Cartão-resposta` (a grade em branco do aluno) encerra
  as questões e nunca vira texto da última alternativa.

Exemplo real: `docs/adr/005-dados-teste/questionario_modelo_osi_15_questoes.pdf`
(testado em `src/lib/questoesPdf.test.js`).

### 3.4 O que é ignorado de propósito

- Números de página soltos, `Página 3`, `3 de 12` — removidos como rodapé
- Capa, instruções e cabeçalho antes da primeira questão numerada
- Números dentro do enunciado (*"em 1500, o Brasil..."*) não cortam a questão,
  desde que a questão atual ainda não tenha alternativas

### 3.5 Avisos que o professor pode receber

| Aviso | O que fazer |
|---|---|
| *"Questão N ignorada: enunciado vazio"* | O número existe mas o texto não foi lido — provavelmente coluna ou tabela |
| *"Questão N ignorada: encontrei X alternativa(s), o mínimo é 2"* | Alternativas fora de ordem ou sem pontuação depois da letra |
| *"Questão N: o gabarito aponta a letra E, que não existe entre as alternativas lidas"* | Gabarito e questão não batem — a resposta é zerada e o professor escolhe |
| *"Questão N: não achei a resposta correta — marque manualmente"* | A questão entra no quiz, mas sem gabarito |
| *"Nenhuma questão reconhecida"* | O PDF não segue nenhum dos padrões desta seção |

Questão sem resposta identificada **não é descartada**: ela entra no formulário
com o gabarito em branco para o professor marcar.

### 3.6 Exemplo completo de PDF válido

```
PROVA DE GEOGRAFIA — 2º BIMESTRE
Professor: João Silva

1. Qual é a capital do Brasil?
a) São Paulo
b) Rio de Janeiro
c) Brasília
d) Salvador
e) Belo Horizonte

2) Qual o maior bioma brasileiro em extensão territorial,
ocupando cerca de 49% do país?
(A) Cerrado
(B) Amazônia
(C) Mata Atlântica
(D) Caatinga

Questão 3 - O rio São Francisco nasce em qual estado?
a. Bahia
b. Minas Gerais *
c. Pernambuco
d. Alagoas

GABARITO
1-C  2-B
```

Resultado: 3 questões. A 1 e a 2 pegam o gabarito do bloco final, a 3 pega do
asterisco. A questão 2 entra com 4 alternativas — o formulário aceita.

---

## 4. Modo "Gerar com IA"

### 4.1 Como o arquivo chega ao modelo

1. `lerComoBase64` converte o PDF com `FileReader.readAsDataURL` e corta o
   prefixo `data:application/pdf;base64,`. **O arquivo cresce ~33% aqui**: 10 MB
   viram ~13,4 MB de string JSON.
2. `supabase.functions.invoke("gerar-questoes")` envia com `timeout: 120_000`.
   Junto vai `subcategoriasSugeridas` — os assuntos que já existem naquela
   matéria, para o modelo reusar um em vez de inventar um rótulo novo.
3. A Edge Function revalida o tamanho pelo próprio base64 (`length * 3 / 4`) —
   o front é burlável, o servidor não pode confiar nele.
4. O PDF vai como bloco `document` com `media_type: "application/pdf"`, junto do
   prompt de instruções e da rubrica de dificuldade (§4.6).
5. `output_config.format` (JSON Schema estrito) obriga a resposta a voltar como
   `{ questoes: [{ pergunta, alternativas, correta, dificuldade, subcategoria }] }`.
6. A validação final descarta questão sem enunciado, alternativas ou gabarito —
   mas **normaliza** dificuldade e subcategoria em vez de descartar: perder uma
   questão boa por causa de um `"Médio"` com acento seria o pior dos dois mundos.

### 4.2 O que o arquivo precisa ter

**Conteúdo, não perguntas.** O prompt manda *"Use somente informações presentes
no documento. Não invente dados."* — a qualidade das perguntas é a qualidade do
material. Um PDF com 3 parágrafos não sustenta 10 perguntas distintas, porque o
prompt também pede *"Não repita o mesmo assunto em duas questões."*

**Serve bem:** apostila, capítulo de livro, resumo, artigo, slides com texto,
material didático, transcrição de aula.

**Serve mal:** índice, sumário, lista de referências, planilha de notas, PDF só
com imagens sem legenda, ficha com pouco texto.

**PDF escaneado funciona.** Esta é a diferença prática mais importante em relação
ao modo importar: o modelo processa cada página como imagem, então uma
digitalização legível dá certo. Não está dito na interface, mas é justamente o
caso em que o professor deve escolher IA.

### 4.3 Limites da API (não checados pelo nosso código)

| Limite | Valor | O que acontece ao estourar |
|---|---|---|
| Tamanho da requisição | 32 MB | Nossos 10 MB → ~13,4 MB em base64: cabe com folga |
| Páginas por PDF | 600 | Erro 400 vindo da API |
| Custo em tokens | ~1500–3000 tokens por página | A conta sobe rápido em PDF grande |
| Limite de requisições da conta | por minuto e por dia | **429** → mensagem repassada ao professor |
| Classificadores de segurança | — | `stop_reason: "refusal"` → **422** ao professor |

Um PDF de 300 páginas cabe nos 10 MB e consome centenas de milhares de tokens de
uma vez. Tecnicamente funciona; na prática é caro e demorado. Recortar o capítulo
relevante dá perguntas melhores e mais rápidas.

### 4.4 Os timeouts, aos pares

Cada modo tem **dois** limites encadeados, e o de dentro é sempre menor:

| Modo | Edge Function → modelo | Navegador → Edge Function | Folga |
|---|---|---|---|
| `ia` | **90 s** | 120 s | 30 s |
| `importar` | **45 s** | 60 s | 15 s |

**Por que dois.** Se só o navegador tivesse limite, um PDF grande faria a função
bater no teto da plataforma Supabase — que derruba a conexão **sem corpo de
resposta**. O professor via só *"a operação passou do tempo limite"*, sem saber se
o problema foi o PDF, a rede ou a chave da API. Com o limite de dentro, a função
desiste primeiro e usa a folga para responder **504** com uma explicação de
verdade: *"Tente um PDF menor, com menos páginas, ou peça menos perguntas."* —
que é a única coisa que o professor consegue resolver sozinho.

**A pegadinha do `maxRetries`.** O `timeout` do SDK vale **por tentativa**, não
pelo relógio total, e o padrão é 2 tentativas extras. Deixar o padrão faria os
90 s virarem até 270 s — mais do que o dobro do limite do cliente, ou seja,
**pior do que não ter limite nenhum**. Por isso as duas funções passam
`maxRetries: 0` junto com o `timeout`. O efeito colateral é que um 429 (cota) ou
5xx chega na hora ao professor em vez de ser tentado de novo — o que é melhor:
ele recebe a notícia em 2 segundos em vez de esperar 4 minutos pela mesma coisa.

> Unidade: no SDK **TypeScript** o `timeout` é em **milissegundos** (no de Python
> é em segundos). Trocar os dois aqui daria um limite de 90 mil segundos — ou
> seja, limite nenhum, sem erro nenhum para avisar.

O reconhecimento do estouro fica em `supabase/functions/_shared/tempo.ts`
(`ehTimeout`). Ele confere por classe **e** por nome porque o mesmo estouro chega
de três jeitos diferentes: `APIConnectionTimeoutError` do SDK, `AbortError` do
`fetch` do Deno, ou uma classe renomeada numa versão futura do SDK — esta última
quebraria um `instanceof` caladamente.

### 4.5 Erros possíveis e o que significam

| Mensagem | Origem | Causa |
|---|---|---|
| *"A função 'gerar-questoes' não está publicada no Supabase"* | front | 404 — falta `supabase functions deploy` |
| *"A função 'classificar-questoes' não está publicada no Supabase"* | front | idem, para a função de classificação — vira **aviso**, não erro |
| *"Não foi possível chamar a função... verifique se ela está publicada"* | front | Preflight CORS falhou: função ausente ou usuário offline |
| *"Sem permissão para chamar a função"* | front | 401/403 — sessão expirada |
| *"GEMINI_API_KEY não configurada"* | Edge Function | Falta o secret em *Project Settings → Edge Functions → Secrets* |
| *"PDF maior que 10 MB"* | Edge Function | 413 — front burlado |
| *"O conteúdo do PDF não pôde ser processado"* | Edge Function | 422 — Gemini bloqueou (`blockReason` ou `finishReason: SAFETY`) |
| *"Não foi possível gerar questões a partir deste PDF"* | Edge Function | 422 — o modelo respondeu, mas nada passou na validação |
| *"A IA não retornou questões"* | Edge Function | 502 — resposta sem bloco de texto |
| *"A IA passou de 90 segundos sem responder..."* | Edge Function | 504 — timeout interno (§4.4) |
| *"A classificação passou de 45 segundos..."* | Edge Function | 504 — vira **aviso**, não erro |
| *"A operação passou do tempo limite e foi cancelada"* | front | Timeout do `invoke` — a função não respondeu nada |

---

## 5. Depois da leitura: o que os dois modos entregam

Formato idêntico, consumido por `onQuestoesGeradas` em `CriarQuizPage`:

```js
{
  pergunta: "Qual é a capital do Brasil?",
  alternativas: ["São Paulo", "Rio de Janeiro", "Brasília"],
  correta: 2,             // índice na lista; null quando o importar não achou o gabarito
  dificuldade: "Medio",   // "Facil" | "Medio" | "Dificil"; "" = herda a do quiz
  subcategoria: "Capitais" // "" = herda a do quiz
}
```

`dificuldade` e `subcategoria` vêm **sem acento** de propósito: são exatamente os
valores que o `CHECK` de `perguntas.dificuldade` aceita, então nada precisa
converter no meio do caminho. Vazio é sinal de "herda o valor do quiz" — a mesma
convenção que `criar_quiz_completo` já usava para a subcategoria.

No formulário, cada pergunta ganha um `<select>` de dificuldade e um campo de
subcategoria. O que veio da IA aparece com o selo **✨ sugerido pela IA — confira**,
que some assim que o professor mexe em qualquer um dos dois. Sem esse selo, o
professor não sabe o que revisar e a conferência humana — a camada que corrige a
IA — simplesmente não acontece.

O quiz aceita **no máximo 30 perguntas** (`LIMITE_PERGUNTAS` em
`src/pages/CriarQuizPage.jsx`). Se o PDF trouxer mais, o excedente é
descartado e a tela avisa: *"30 de 40 questões importadas (o quiz aceita no
máximo 30)."* Com o quiz cheio, o input é desabilitado. A geração por IA
continua limitada a 10 por pedido (`gerar-questoes`).

---

## 6. Como a dificuldade é decidida

Em três camadas, da mais barata para a mais confiável. A justificativa completa
(incluindo por que **não** usamos Machine Learning) está em
`docs/decisoes/0001-dificuldade-sem-machine-learning.md`.

| Camada | Fonte | Quando age |
|---|---|---|
| 1. Rótulo *a priori* | LLM, ao gerar ou importar | Antes de o quiz existir |
| 2. Correção | Professor, no `<select>` por pergunta | Antes de salvar — é a fonte da verdade |
| 3. Dificuldade *observada* | `sala_respostas`, índice **p** | Depois das partidas |

### 6.1 A rubrica (camada 1)

Vive em `supabase/functions/_shared/dificuldade.ts` e é usada pelas **duas**
Edge Functions. Se cada uma tivesse a sua, o mesmo PDF sairia "Médio" por um
caminho e "Difícil" pelo outro, e o relatório compararia coisas medidas com
régua diferente.

- **Facil** — a resposta está literalmente no material; um único passo;
  vocabulário do próprio texto.
- **Medio** — exige relacionar duas informações do material, ou aplicar um
  conceito a um caso novo.
- **Dificil** — exige inferência, comparar trechos distantes entre si, ou
  cálculo de vários passos.

A rubrica termina pedindo explicitamente que o modelo **distribua** os níveis.
Sem essa linha, um classificador de três níveis rotula quase tudo como "Medio" —
o meio é sempre a aposta segura.

### 6.2 A dificuldade observada (camada 3)

`dificuldade_observada_professor` calcula o **índice de dificuldade (p)** da
teoria clássica dos testes: a proporção de alunos que acertou a questão.

```
p = acertos / respondidas

p ≥ 70%   →  Facil     (quase todo mundo acertou)
40% a 69% →  Medio
p < 40%   →  Dificil
```

O índice **inverte a intuição** — p alto significa questão *fácil*. Por isso a
tela nunca mostra o número sozinho: sempre vem com a palavra ao lado.

Abaixo de **10 respostas** a RPC devolve `dificuldade_observada` nula em vez de
arriscar um veredito. Três alunos acertando não fazem uma pergunta ser fácil, e
um rótulo errado é pior que nenhum: o professor mudaria a prova por causa de
ruído.

O resultado aparece no painel *"O rótulo bateu com a realidade?"* em Resultados,
com as perguntas divergentes primeiro — são as únicas que pedem ação.

---

## 7. Configuração necessária

Os dois modos precisam de configuração agora, porque os dois classificam.

> **Estado em 2026-11-09:** as duas funções voltaram para o **Google Gemini**,
> o único provedor de IA do projeto. A migração para a Anthropic (`f7918ad`)
> nunca chegou à produção e foi revertida no código. O secret `GEMINI_API_KEY`
> já existe no projeto.

1. Chave em <https://aistudio.google.com/apikey>
2. Supabase → *Project Settings → Edge Functions → Secrets* → `GEMINI_API_KEY`
   (já configurado)
3. Publicar as duas funções:

```bash
supabase functions deploy gerar-questoes
supabase functions deploy classificar-questoes
```

4. Aplicar as migrations `20260816152809` a `20260816153020` (dificuldade por pergunta).

No **ambiente local** a chave nao passa pelo painel:
coloque-a em `supabase/.env.local` (ignorado pelo git) e o `npm run db:start` a
injeta nas duas funcoes — ver o bloco `[edge_runtime.secrets]` em
`supabase/config.toml`. Sem a chave, so a geracao por IA para; o resto do app
continua funcionando.

Modelo em uso: `gemini-3.6-flash` (padrão em `supabase/functions/_shared/gemini.ts`).
Para trocar sem novo deploy, crie o secret `GEMINI_MODELO` com outro nome da
[lista de modelos](https://ai.google.dev/gemini-api/docs/models) — útil quando o
Google aposenta um modelo para chaves novas. `gerar-questoes` roda com
`thinkingLevel: "medium"` (redigir questão nova); `classificar-questoes` com
`"low"` — classificar com uma rubrica pronta é trabalho bem mais raso. As duas
chamam a API REST direto (`fetch`), sem SDK, com `AbortSignal.timeout` e sem
retry automático.

**Se `classificar-questoes` não estiver publicada**, o modo importar continua
funcionando: as questões entram herdando os valores do quiz e um aviso amarelo
explica o que faltou. A importação nunca é desfeita por causa da classificação.

---

## 8. Arquivos

| Arquivo | Papel |
|---|---|
| `src/components/UploadPdf.jsx` | Tela: escolha do modo, input, validação na seleção, mensagens |
| `src/lib/arquivoPdf.js` | `conferirAssinaturaPdf` — usada pelos dois modos |
| `src/lib/questoesPdf.js` | Modo importar: parser puro + leitura via pdf.js |
| `src/lib/gerarQuestoes.js` | Modo IA: base64, `invoke` com timeout |
| `src/lib/classificarQuestoes.js` | Classificação do modo importar — **nunca lança** |
| `src/lib/erroEdgeFunction.js` | Traduz falha de `invoke` em frase acionável (as duas libs) |
| `supabase/functions/_shared/dificuldade.ts` | Rubrica, fragmentos de schema e normalizadores |
| `supabase/functions/_shared/tempo.ts` | `ehTimeout` — distingue estouro de tempo de erro comum |
| `supabase/functions/gerar-questoes/index.ts` | Prompt, chamada com o PDF, schema, validação |
| `supabase/functions/classificar-questoes/index.ts` | Classificação só de texto |
| `src/components/resultados/DificuldadeReal.jsx` | Painel rotulada × observada |
