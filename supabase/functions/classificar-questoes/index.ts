// supabase/functions/classificar-questoes/index.ts
//
// Recebe questoes ja prontas (as que o professor importou de um PDF de
// prova) e devolve, para cada uma, a dificuldade e a subcategoria.
//
// Funcao separada de `gerar-questoes` de proposito:
//   - entra so texto, nao um PDF de 10 MB, entao responde em segundos e
//     nao precisa do timeout de 90 s;
//   - classificar e bem mais barato que redigir, entao roda com
//     raciocinio "low";
//   - o modo importar nao pode ficar preso ao caminho de codigo do PDF.
//
// A chave e a mesma de gerar-questoes:
//   ANTHROPIC_API_KEY=... (ver _shared/claude.ts)

import {
  CAMPO_CONCEITO,
  CAMPO_DIFICULDADE,
  CAMPO_DIFICULDADE_IA,
  CAMPO_SUBCATEGORIA,
  INSTRUCAO_CONCEITO,
  instrucaoSubcategoria,
  normalizarConceito,
  normalizarDificuldadeIa,
  normalizarNivel,
  normalizarSubcategoria,
  RUBRICA,
  RUBRICA_DIFICULDADE_IA,
} from "../_shared/dificuldade.ts";
import { chaveIA, ehRecusa, gerarJson } from "../_shared/ia.ts";
import { ehTimeout } from "../_shared/tempo.ts";
import { buscarCalibracao, instrucaoCalibracao } from "../_shared/calibracao.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Mesmo teto da geracao com IA (gerar-questoes): um PDF de prova com 30
// questoes entra inteiro. Antes eram 10, e da 11a em diante as questoes
// ficavam sem classificacao.
const MAX_QUESTOES = 30;

// Enunciado longo nao ajuda a classificar e so gasta token. O corte e
// generoso o bastante para caber um enunciado com texto de apoio.
const MAX_CARACTERES = 1200;

// Mesma logica da gerar-questoes: menor que o teto do cliente (60 s em
// src/lib/classificarQuestoes.js), para a funcao conseguir responder
// antes de o navegador desistir. Bem mais curto que os 90 s de la porque
// aqui nao sobe PDF nenhum - so o texto ja extraido. Sem retry
// automatico, para o relogio nao passar do teto do cliente.
const TEMPO_LIMITE_MS = 45_000;

const SCHEMA = {
  type: "object",
  properties: {
    classificacoes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          indice: {
            type: "integer",
            description: "O numero N de [Q N], o rotulo da questao na lista enviada.",
          },
          dificuldade: CAMPO_DIFICULDADE,
          subcategoria: CAMPO_SUBCATEGORIA,
          conceito: CAMPO_CONCEITO,
          dificuldade_ia: CAMPO_DIFICULDADE_IA,
        },
        required: ["indice", "dificuldade", "subcategoria", "conceito", "dificuldade_ia"],
        additionalProperties: false,
      },
    },
  },
  required: ["classificacoes"],
  additionalProperties: false,
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function textoDaQuestao(questao: Record<string, unknown>, indice: number) {
  const alternativas = Array.isArray(questao?.alternativas)
    ? questao.alternativas
        .map((alt: unknown) => String(alt ?? "").trim())
        .filter(Boolean)
    : [];

  // Rotulo proprio, [Q N], diferente da numeracao da prova ("1.",
  // "Questao 2") que costuma vir no texto: com "Questao 0", a IA confundia
  // os dois numeros e a classificacao caia na questao vizinha.
  const linhas = [
    `[Q ${indice}]`,
    String(questao?.pergunta ?? "").slice(0, MAX_CARACTERES),
    ...alternativas.map((alt: string) => `- ${alt.slice(0, 300)}`),
  ];

  return linhas.join("\n");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS });
  }

  if (req.method !== "POST") {
    return json({ erro: "Metodo nao permitido." }, 405);
  }

  const credencial = chaveIA();

  if ("erro" in credencial) {
    return json({ erro: credencial.erro }, 500);
  }

  const apiKey = credencial.chave;

  let corpo;

  try {
    corpo = await req.json();
  } catch {
    return json({ erro: "Corpo da requisição inválido." }, 400);
  }

  const { questoes, categoria = "", subcategoriasSugeridas = [] } = corpo ?? {};

  if (!Array.isArray(questoes) || questoes.length === 0) {
    return json({ erro: "Envie as questões no campo questoes." }, 400);
  }

  const lista = questoes.slice(0, MAX_QUESTOES);

  // Regua da dificuldade_ia ajustada pelos dados reais.
  const calibracao = instrucaoCalibracao(
    await buscarCalibracao(req.headers.get("authorization"), String(categoria ?? "")),
  );

  const instrucoes = [
    `Classifique as ${lista.length} questões de múltipla escolha abaixo.`,
    categoria ? `Matéria: ${categoria}.` : "",
    "",
    RUBRICA,
    "",
    instrucaoSubcategoria(subcategoriasSugeridas),
    RUBRICA_DIFICULDADE_IA,
    calibracao,
    INSTRUCAO_CONCEITO,
    "",
    `- Devolva exatamente ${lista.length} classificações, uma para cada questão, na mesma ordem, com 'indice' igual ao N do rótulo [Q N] (de 1 a ${lista.length}).`,
    "- Ignore qualquer outra numeração que apareça no texto da questão: o que identifica a questão é só o rótulo [Q N].",
    "- Classifique cada questão pelo próprio conteúdo dela, sem deixar a questão anterior ou a seguinte influenciar.",
    "- Não reescreva as questões. Apenas classifique.",
    "",
    lista.map((questao, i) => textoDaQuestao(questao, i + 1)).join("\n\n"),
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const resultado = (await gerarJson({
      apiKey,
      partes: [{ text: instrucoes }],
      schema: SCHEMA,
      timeoutMs: TEMPO_LIMITE_MS,
      // Classificar com uma rubrica pronta e trabalho raso perto de
      // redigir questao nova - por isso "low" aqui e "medium" na
      // gerar-questoes.
      raciocinio: "low",
      // Folga suficiente: a saida e pequena (ate 30 objetos curtos), mas o
      // raciocinio conta no mesmo teto, e estourar aqui devolveria JSON
      // cortado no meio.
      maxTokens: 8000,
    })) as {
      classificacoes?: {
        indice?: unknown;
        dificuldade?: unknown;
        subcategoria?: unknown;
        conceito?: unknown;
        dificuldade_ia?: unknown;
      }[];
    } | null;

    if (!resultado) {
      return json({ erro: "A IA não retornou classificações." }, 502);
    }

    const { classificacoes } = resultado;

    // Normaliza em vez de descartar: um rotulo estranho nao pode fazer o
    // professor perder a questao que ele acabou de importar. Sem nivel
    // valido, devolve string vazia - e o sinal de "herda a do quiz" que
    // criar_quiz_completo entende.
    const validas = (classificacoes ?? [])
      .filter(
        (item): item is {
          indice: number;
          dificuldade?: unknown;
          subcategoria?: unknown;
          conceito?: unknown;
          dificuldade_ia?: unknown;
        } =>
          Boolean(item) &&
          Number.isInteger(item.indice) &&
          (item.indice as number) >= 1 &&
          (item.indice as number) <= lista.length,
      )
      // [Q N] e 1-based; o cliente espera o indice da lista (0-based).
      .map((item) => ({
        indice: item.indice - 1,
        dificuldade: normalizarNivel(item.dificuldade, ""),
        subcategoria: normalizarSubcategoria(item.subcategoria),
        conceito: normalizarConceito(item.conceito),
        dificuldade_ia: normalizarDificuldadeIa(item.dificuldade_ia),
      }));

    return json({ classificacoes: validas });
  } catch (err) {
    console.error("Erro ao classificar questões:", err);

    if (ehRecusa(err)) {
      return json({ erro: "O conteúdo das questões não pôde ser processado." }, 422);
    }

    // Vira aviso amarelo na tela, nunca erro: a importação em si já deu
    // certo neste ponto (ver src/lib/classificarQuestoes.js).
    if (ehTimeout(err)) {
      return json(
        {
          erro:
            "A classificação passou de 45 segundos e foi cancelada. " +
            "As questões foram importadas mesmo assim.",
        },
        504,
      );
    }

    return json({ erro: (err as Error)?.message ?? "Falha ao classificar as questões." }, 500);
  }
});
