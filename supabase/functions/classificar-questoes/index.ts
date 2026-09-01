// supabase/functions/classificar-questoes/index.ts
//
// Recebe questoes ja prontas (as que o professor importou de um PDF de
// prova) e devolve, para cada uma, a dificuldade e a subcategoria.
//
// Funcao separada de `gerar-questoes` de proposito:
//   - entra so texto, nao um PDF de 10 MB, entao responde em segundos e
//     nao precisa do timeout de 90 s;
//   - classificar e bem mais barato que redigir, entao roda com
//     effort "low";
//   - o modo importar nao pode ficar preso ao caminho de codigo do PDF.
//
// A chave e a mesma de gerar-questoes:
//   supabase secrets set ANTHROPIC_API_KEY=sk-ant-...

import Anthropic from "npm:@anthropic-ai/sdk";
import {
  CAMPO_DIFICULDADE,
  CAMPO_SUBCATEGORIA,
  instrucaoSubcategoria,
  normalizarNivel,
  normalizarSubcategoria,
  RUBRICA,
} from "../_shared/dificuldade.ts";
import { ehTimeout } from "../_shared/tempo.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// O quiz aceita no maximo 10 perguntas, entao classificar mais do que
// isso seria trabalho jogado fora.
const MAX_QUESTOES = 10;

// Enunciado longo nao ajuda a classificar e so gasta token. O corte e
// generoso o bastante para caber um enunciado com texto de apoio.
const MAX_CARACTERES = 1200;

// Mesma logica da gerar-questoes: menor que o teto do cliente (60 s em
// src/lib/classificarQuestoes.js), para a funcao conseguir responder
// antes de o navegador desistir. Bem mais curto que os 90 s de la porque
// aqui nao sobe PDF nenhum - so o texto ja extraido.
//
// `maxRetries: 0` pelo mesmo motivo: com o padrao de 2 tentativas extras,
// os 45 s viravam ate 135 s de relogio, o dobro do teto do cliente.
const TEMPO_LIMITE_MS = 45_000;
const MAX_TENTATIVAS = 0;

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
            description: "O indice da questao, como veio na lista enviada.",
          },
          dificuldade: CAMPO_DIFICULDADE,
          subcategoria: CAMPO_SUBCATEGORIA,
        },
        required: ["indice", "dificuldade", "subcategoria"],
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

  const linhas = [
    `Questao ${indice}:`,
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

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");

  if (!apiKey) {
    return json(
      { erro: "ANTHROPIC_API_KEY não configurada no projeto Supabase." },
      500,
    );
  }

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

  const instrucoes = [
    `Classifique as ${lista.length} questões de múltipla escolha abaixo.`,
    categoria ? `Matéria: ${categoria}.` : "",
    "",
    RUBRICA,
    "",
    instrucaoSubcategoria(subcategoriasSugeridas),
    "",
    "- Devolva uma classificação para cada questão, usando o número que aparece em 'Questao N' como 'indice'.",
    "- Não reescreva as questões. Apenas classifique.",
    "",
    lista.map((questao, i) => textoDaQuestao(questao, i)).join("\n\n"),
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const anthropic = new Anthropic({ apiKey });

    const resposta = await anthropic.messages.create(
      {
        model: "claude-opus-5",
        // Folga suficiente: a saida em si e pequena (10 objetos curtos),
        // mas no Opus 5 o raciocinio conta dentro do mesmo teto, e
        // estourar aqui devolveria JSON cortado no meio.
        max_tokens: 8000,
        output_config: {
          // Classificar com uma rubrica pronta e trabalho raso perto de
          // redigir questao nova - por isso "low" aqui e "medium" na
          // gerar-questoes.
          effort: "low",
          format: { type: "json_schema", schema: SCHEMA },
        },
        messages: [{ role: "user", content: instrucoes }],
      },
      { timeout: TEMPO_LIMITE_MS, maxRetries: MAX_TENTATIVAS },
    );

    if (resposta.stop_reason === "refusal") {
      return json({ erro: "O conteúdo das questões não pôde ser processado." }, 422);
    }

    const texto = resposta.content.find((bloco) => bloco.type === "text");

    if (!texto) {
      return json({ erro: "A IA não retornou classificações." }, 502);
    }

    const { classificacoes } = JSON.parse(texto.text);

    // Normaliza em vez de descartar: um rotulo estranho nao pode fazer o
    // professor perder a questao que ele acabou de importar. Sem nivel
    // valido, devolve string vazia - e o sinal de "herda a do quiz" que
    // criar_quiz_completo entende.
    const validas = (classificacoes ?? [])
      .filter(
        (item) =>
          item &&
          Number.isInteger(item.indice) &&
          item.indice >= 0 &&
          item.indice < lista.length,
      )
      .map((item) => ({
        indice: item.indice,
        dificuldade: normalizarNivel(item.dificuldade, ""),
        subcategoria: normalizarSubcategoria(item.subcategoria),
      }));

    return json({ classificacoes: validas });
  } catch (err) {
    console.error("Erro ao classificar questões:", err);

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

    return json({ erro: err?.message ?? "Falha ao classificar as questões." }, 500);
  }
});
