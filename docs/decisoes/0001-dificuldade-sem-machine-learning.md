# ADR 0001 — Dificuldade por pergunta sem Machine Learning

## Status

Aprovado

## Data

2026-08-16

## Contexto

O quiz tinha **uma** dificuldade para o conjunto inteiro, carimbada em todas as
perguntas por `criar_quiz_completo`. Na prática a coluna `perguntas.dificuldade`
existia no banco desde o começo e nunca variava: um quiz "Médio" tinha pergunta
trivial e pergunta que ninguém acertava, e as duas ficavam "Medio".

Isso é grosso demais para o que o ranking e os relatórios prometem entregar. O
aluno não erra "Matemática no nível Médio" — ele erra "Potenciação" e acerta
"Frações", e dentro do mesmo assunto há questão de um passo e questão de cinco.

A pergunta que abriu a discussão foi: **quem decide a dificuldade de cada
questão?** Três respostas estavam na mesa — um modelo de Machine Learning
treinado para classificar enunciados, a escolha manual do professor, ou o
julgamento de um LLM no momento da importação.

## Decisão

**Não usar Machine Learning.** A dificuldade é definida em três camadas, da mais
barata para a mais confiável:

| Camada | Fonte | Quando age |
|---|---|---|
| 1. Rótulo *a priori* | LLM na Edge Function, ao gerar ou importar do PDF | Antes de o quiz existir |
| 2. Correção | Professor, num `<select>` por pergunta | Antes de salvar — é a fonte da verdade |
| 3. Dificuldade *observada* | `sala_respostas`, índice **p** | Depois das partidas |

A camada 3 é o que substitui o ML: o **índice de dificuldade (p)** da teoria
clássica dos testes, a proporção de alunos que acertou a questão. É a medida
padrão em psicometria desde os anos 1950 e não precisa de treino nenhum —
apenas de contagem:

```
p = acertos / respondidas

p ≥ 0,70  →  Fácil     (quase todo mundo acertou)
0,40–0,69 →  Médio
p < 0,40  →  Difícil
```

Repare que o índice **inverte a intuição**: p alto significa questão *fácil*.
Por isso a tela nunca mostra o número sozinho — sempre acompanhado da palavra.

## Alternativas consideradas

**Treinar um classificador de texto (o "Machine Learning" da pergunta original).**
Recusado por falta de dado, não por falta de esforço. Treinar exigiria um dataset
de questões já rotuladas por dificuldade que o projeto não tem e não teria como
montar sem viés — os rótulos existentes viriam do próprio palpite de quem criou o
quiz, ou seja, o modelo aprenderia a reproduzir o palpite que queremos corrigir.
Some-se a isso a infraestrutura de treino, versionamento e reavaliação do modelo,
que o projeto não tem. As duas fontes que já existem (o julgamento de um LLM que
leu o material e a taxa de acerto real) são mais baratas **e** mais confiáveis.

**Só a distinção manual.** Funciona, mas na prática não acontece: o modo que mais
produz perguntas é a importação de PDF, e ninguém vai classificar dez questões à
mão depois de já ter o trabalho pronto na tela. Sem o rótulo automático, a coluna
continuaria uniforme — que era exatamente o problema.

**Só o rótulo da IA, sem a camada observada.** Deixaria o sistema com um palpite
melhor, mas ainda um palpite, e sem nenhum mecanismo de correção. A camada 3 é a
única que usa dado real de aluno, e ela sai quase de graça: `sala_respostas` já
grava acerto por pergunta desde a migration de partida ao vivo — o dado estava
ali, nunca lido para isso.

## Consequências

- `criar_quiz_completo` aceita `dificuldade` dentro de cada item de `p_perguntas`,
  com o mesmo desenho que a subcategoria já usava: em branco, herda a do quiz.
  A assinatura da função não mudou, então não houve o problema de 300 do PostgREST
  que a migration da subcategoria precisou contornar.
- Nova RPC `dificuldade_observada_professor`, e um painel novo em Resultados que
  lista primeiro as perguntas cujo rótulo não bateu com a prática.
- **Abaixo de 10 respostas o sistema não arrisca veredito.** Três alunos acertando
  não fazem uma pergunta ser fácil, e um rótulo errado é pior que nenhum: o
  professor mudaria a prova por causa de ruído.
- **O modo "importar" deixou de ser offline.** O PDF continua sendo lido no
  navegador e não sai da máquina, mas o *texto* das questões lidas é enviado para
  classificação. A tela avisa isso antes do clique, e a falha da classificação
  nunca derruba a importação — sem rede, as questões entram herdando os valores do
  quiz, com aviso.
- Custo de IA: zero a mais no modo "gerar" (os dois campos novos viajam na mesma
  chamada que já lia o PDF); uma chamada curta e só de texto a mais no modo
  "importar".
- A rubrica dos três níveis vive em um lugar só
  (`supabase/functions/_shared/dificuldade.ts`), usada pelas duas Edge Functions —
  se cada uma tivesse a sua, o mesmo PDF sairia "Médio" por um caminho e "Difícil"
  pelo outro, e o relatório compararia coisas medidas com régua diferente.

## Links relacionados

- Guia da entrega (comece por aqui): `docs/DIFICULDADE-POR-PERGUNTA.md`
- Migration: `supabase/migrations/20260816152852_criar_quiz_completo_dificuldade_por_pergunta.sql`
- Rubrica compartilhada: `supabase/functions/_shared/dificuldade.ts`
- Fluxo de upload e classificação: `docs/UPLOAD-PDF.md`
- Migration que criou a subcategoria (mesmo desenho de herança):
  `supabase/migrations/20260811145401_subcategoria_quiz_pergunta.sql`
