// supabase/functions/gerar-questoes/index.ts
//
// Recebe um PDF (base64) e devolve questões de múltipla escolha geradas pela
// API do Gemini. A chave fica como secret no Supabase, nunca no front-end:
//   supabase secrets set GEMINI_API_KEY=...

import {
  CAMPO_DIFICULDADE,
  CAMPO_SUBCATEGORIA,
  instrucaoSubcategoria,
  normalizarNivel,
  normalizarSubcategoria,
  RUBRICA,
} from "../_shared/dificuldade.ts";
import { gerarJson, RecusaGemini } from "../_shared/gemini.ts";
import { ehTimeout } from "../_shared/tempo.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB de PDF

// Teto para a chamada ao modelo, MENOR que o do cliente de proposito.
//
// O front desiste em 120 s (`TEMPO_LIMITE_MS` em src/lib/gerarQuestoes.js).
// Se a funcao nao tivesse limite proprio, um PDF grande a faria bater no
// teto da plataforma Supabase, que derruba a conexao sem corpo de
// resposta - e o professor via so "a operacao passou do tempo limite",
// sem saber se foi o PDF, a rede ou a chave. Com os 90 s aqui, a funcao
// ainda tem 30 s de folga para responder com uma explicacao de verdade.
// Sem retry automatico (ver _shared/gemini.ts): 429 e 5xx chegam na hora
// ao professor, em vez de ele esperar varias tentativas pela mesma
// noticia.
const TEMPO_LIMITE_MS = 90_000;

// O formulario mostra 5 campos (A-E), mas aceita de 2 a 5. Quem chama
// decide (src/lib/gerarQuestoes.js manda `alternativas`), entao o schema
// e montado por requisicao.
const montarSchema = (porQuestao: number) => ({
  type: "object",
  properties: {
    questoes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          pergunta: {
            type: "string",
            description: "O enunciado da pergunta.",
          },
          alternativas: {
            type: "array",
            description: `Exatamente ${porQuestao} alternativas.`,
            items: { type: "string" },
            minItems: porQuestao,
            maxItems: porQuestao,
          },
          correta: {
            type: "integer",
            description: `Índice (0 a ${porQuestao - 1}) da alternativa correta.`,
            minimum: 0,
            maximum: porQuestao - 1,
          },
          // Sai de graca: e a mesma chamada e o mesmo PDF. Quem acabou de
          // escrever a questao e quem melhor sabe o quanto ela exige.
          dificuldade: CAMPO_DIFICULDADE,
          subcategoria: CAMPO_SUBCATEGORIA,
        },
        // Os dois campos novos sao obrigatorios: com o schema estrito,
        // campo opcional so produz resposta inconsistente entre questoes.
        required: [
          "pergunta",
          "alternativas",
          "correta",
          "dificuldade",
          "subcategoria",
        ],
        additionalProperties: false,
      },
    },
  },
  required: ["questoes"],
  additionalProperties: false,
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS });
  }

  if (req.method !== "POST") {
    return json({ erro: "Método não permitido." }, 405);
  }

  const apiKey = Deno.env.get("GEMINI_API_KEY");

  if (!apiKey) {
    return json(
      { erro: "GEMINI_API_KEY não configurada no projeto Supabase." },
      500,
    );
  }

  let corpo;

  try {
    corpo = await req.json();
  } catch {
    return json({ erro: "Corpo da requisição inválido." }, 400);
  }

  const {
    pdfBase64,
    quantidade = 5,
    alternativas = 5,
    dificuldade = "Médio",
    categoria = "",
    subcategoriasSugeridas = [],
  } = corpo ?? {};

  if (typeof pdfBase64 !== "string" || !pdfBase64) {
    return json({ erro: "Envie o PDF no campo pdfBase64." }, 400);
  }

  // O base64 ocupa ~4/3 do tamanho original do arquivo.
  if ((pdfBase64.length * 3) / 4 > MAX_BYTES) {
    return json({ erro: "PDF maior que 10 MB." }, 413);
  }

  const total = Math.min(Math.max(Number(quantidade) || 5, 1), 10);
  const porQuestao = Math.min(Math.max(Number(alternativas) || 5, 2), 5);

  // Sem acento e ja validado: e o valor que vira fallback de qualquer
  // questao cujo rotulo o modelo devolver fora do enum.
  const nivelDoQuiz = normalizarNivel(dificuldade, "Medio");

  const instrucoes = [
    `Gere exatamente ${total} questões de múltipla escolha em português do Brasil`,
    "com base no conteúdo do PDF anexado.",
    "",
    "Regras:",
    `- Cada questão tem exatamente ${porQuestao} alternativas.`,
    `- Apenas uma alternativa é correta; as outras ${porQuestao - 1} devem ser plausíveis, mas erradas.`,
    `- O campo "correta" é o índice (0 a ${porQuestao - 1}) da alternativa correta.`,
    "- Use somente informações presentes no documento. Não invente dados.",
    "- Não numere as alternativas (nada de \"a)\", \"1.\" etc.) — apenas o texto.",
    "- Não repita o mesmo assunto em duas questões.",
    // Antes esta linha pedia que TODAS as questoes tivessem o mesmo
    // nivel, e era o motivo de a coluna dificuldade nunca variar. Agora
    // ela e o centro de gravidade do conjunto, nao um carimbo.
    `- O quiz como um todo é de nível ${dificuldade}: a maior parte das questões deve ficar nesse nível, mas varie.`,
    categoria ? `- Contexto/matéria: ${categoria}.` : "",
    "",
    RUBRICA,
    "",
    instrucaoSubcategoria(subcategoriasSugeridas),
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const resultado = (await gerarJson({
      apiKey,
      partes: [
        { inlineData: { mimeType: "application/pdf", data: pdfBase64 } },
        { text: instrucoes },
      ],
      schema: montarSchema(porQuestao),
      timeoutMs: TEMPO_LIMITE_MS,
      raciocinio: "medium",
      maxTokens: 16000,
    })) as { questoes?: unknown[] } | null;

    if (!resultado) {
      return json({ erro: "A IA não retornou questões." }, 502);
    }

    const { questoes } = resultado;

    // Descarta qualquer questão fora do formato esperado pelo formulário.
    // O enunciado, as alternativas e o gabarito sao inegociaveis: sem
    // eles nao ha questao.
    const validas = (questoes ?? [])
      .filter(
        (q) =>
          q &&
          typeof q.pergunta === "string" &&
          Array.isArray(q.alternativas) &&
          q.alternativas.length === porQuestao &&
          q.alternativas.every((alt) => typeof alt === "string" && alt.trim()) &&
          Number.isInteger(q.correta) &&
          q.correta >= 0 &&
          q.correta < porQuestao,
      )
      // Ja os dois rotulos sao normalizados, nunca motivo de descarte:
      // jogar fora uma questao boa por causa de um "Médio" com acento
      // seria o pior dos dois mundos. Nivel invalido cai na dificuldade
      // do quiz; subcategoria vazia vira null e o banco herda a do quiz.
      .map((q) => ({
        ...q,
        dificuldade: normalizarNivel(q.dificuldade, nivelDoQuiz),
        subcategoria: normalizarSubcategoria(q.subcategoria),
      }));

    if (validas.length === 0) {
      return json(
        { erro: "Não foi possível gerar questões a partir deste PDF." },
        422,
      );
    }

    return json({ questoes: validas.slice(0, total) });
  } catch (err) {
    console.error("Erro ao gerar questões:", err);

    if (err instanceof RecusaGemini) {
      return json(
        { erro: "O conteúdo do PDF não pôde ser processado." },
        422,
      );
    }

    // O timeout precisa de tratamento proprio: sem ele, os 90 s acima
    // nao servem para nada. O professor receberia a mensagem generica de
    // 500 e nao saberia que o problema foi o tamanho do PDF - que e
    // justamente a unica coisa que ele consegue resolver sozinho.
    if (ehTimeout(err)) {
      return json(
        {
          erro:
            "A IA passou de 90 segundos sem responder e a geração foi cancelada. " +
            "Tente um PDF menor, com menos páginas, ou peça menos perguntas.",
        },
        504,
      );
    }

    return json(
      { erro: err?.message ?? "Falha ao gerar as questões." },
      500,
    );
  }
});
