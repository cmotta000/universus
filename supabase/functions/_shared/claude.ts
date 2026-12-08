// supabase/functions/_shared/claude.ts
//
// Chamada unica a API da Anthropic (Claude), usada pelas duas edge
// functions via _shared/ia.ts. Recebe o PDF inteiro (bloco "document") e
// devolve o JSON no schema que a function mandou (structured outputs).
//
// A chave fica so no backend (env do container de functions, via
// .env.docker na VPS):
//   ANTHROPIC_API_KEY=sk-ant-...
// Opcional, para trocar de modelo sem mexer no codigo:
//   AI_MODEL=claude-sonnet-5-5

import Anthropic from "npm:@anthropic-ai/sdk@1.17.0";

// Parte de conteudo: texto, PDF ou imagem (PNG/JPEG/GIF/WEBP) em base64.
export type Parte =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

export const MODELO_PADRAO = "claude-haiku-5-5";

// US$ por milhao de tokens (entrada, saida), so para o log de custo.
// Haiku 5.5: prompts acima de 100 mil tokens custam 0,50 / 2,50.
const PRECOS: Record<string, (entrada: number) => [number, number]> = {
  "claude-haiku-5-5": (entrada) => (entrada > 100_000 ? [0.5, 2.5] : [0.1, 0.5]),
  "claude-sonnet-5-5": () => [2, 10],
  "claude-opus-5-5": () => [4, 20],
};

// O modelo se recusou (stop_reason "refusal"). Classe propria para a
// funcao responder 422, e nao 500.
export class RecusaClaude extends Error {
  constructor(motivo: string) {
    super(`O Claude recusou o conteúdo (${motivo}).`);
    this.name = "RecusaClaude";
  }
}

export function modeloConfigurado(): string {
  return Deno.env.get("AI_MODEL")?.trim() || MODELO_PADRAO;
}

// Structured outputs nao aceitam restricoes numericas (minimum/maximum),
// de tamanho de string nem de tamanho de array (minItems/maxItems). As
// functions ja conferem tudo isso depois (alternativas, indice da
// correta), entao basta tira-las do schema enviado.
const NAO_SUPORTADAS = new Set([
  "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf",
  "minLength", "maxLength", "minItems", "maxItems", "uniqueItems",
]);

function limparSchema(no: unknown): unknown {
  if (Array.isArray(no)) return no.map(limparSchema);
  if (!no || typeof no !== "object") return no;
  return Object.fromEntries(
    Object.entries(no as Record<string, unknown>)
      .filter(([chave]) => !NAO_SUPORTADAS.has(chave))
      .map(([chave, valor]) => [chave, limparSchema(valor)]),
  );
}

// Parte -> bloco de conteudo da Anthropic. O PDF vai inteiro, como bloco
// "document" em base64.
const MIMES_IMAGEM = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
type MimeImagem = (typeof MIMES_IMAGEM)[number];

function ehPdf(parte: Parte): boolean {
  return "inlineData" in parte && parte.inlineData.mimeType === "application/pdf";
}

function paraBloco(parte: Parte): Anthropic.ContentBlockParam {
  if ("inlineData" in parte && (MIMES_IMAGEM as readonly string[]).includes(parte.inlineData.mimeType)) {
    return {
      type: "image",
      source: {
        type: "base64",
        media_type: parte.inlineData.mimeType as MimeImagem,
        data: parte.inlineData.data,
      },
    };
  }
  if ("inlineData" in parte) {
    return {
      type: "document",
      source: {
        type: "base64",
        media_type: "application/pdf",
        data: parte.inlineData.data,
      },
    };
  }
  return { type: "text", text: parte.text };
}

// Erro com nome "TimeoutError": e o que ehTimeout() (_shared/tempo.ts)
// reconhece, para a function responder 504 com a dica de PDF menor.
function erroDeTempo(): Error {
  const err = new Error("A chamada ao Claude passou do tempo limite.");
  err.name = "TimeoutError";
  return err;
}

export async function gerarJson(opcoes: {
  apiKey: string;
  partes: Parte[];
  schema: Record<string, unknown>;
  timeoutMs: number;
  raciocinio: "low" | "medium" | "high";
  maxTokens: number;
}): Promise<unknown> {
  const modelo = modeloConfigurado();

  // Sem retry automatico: 429 e 5xx chegam na hora ao professor, e o
  // relogio fica menor que o teto do cliente.
  const client = new Anthropic({
    apiKey: opcoes.apiKey,
    maxRetries: 0,
    timeout: opcoes.timeoutMs,
  });

  const inicio = Date.now();
  let resposta: Anthropic.Message;

  try {
    resposta = await client.messages.create({
      model: modelo,
      max_tokens: opcoes.maxTokens,
      // PDF antes de tudo, como a documentacao recomenda. O resto mantem a
      // ordem de quem chamou: cada figura vem logo depois do seu rotulo.
      messages: [{
        role: "user",
        content: [
          ...opcoes.partes.filter(ehPdf).map(paraBloco),
          ...opcoes.partes.filter((p) => !ehPdf(p)).map(paraBloco),
        ],
      }],
      output_config: {
        effort: opcoes.raciocinio,
        format: {
          type: "json_schema",
          schema: limparSchema(opcoes.schema) as Record<string, unknown>,
        },
      },
    });
  } catch (err) {
    if (err instanceof Anthropic.APIConnectionTimeoutError) throw erroDeTempo();
    if (err instanceof Anthropic.AuthenticationError) {
      throw new Error("Chave da API da Anthropic inválida (ANTHROPIC_API_KEY).");
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new Error("Limite de uso da API do Claude atingido. Tente de novo em alguns minutos.");
    }
    if (err instanceof Anthropic.APIError && (err.status === 529 || (err.status ?? 0) >= 500)) {
      throw new Error("O serviço de IA está sobrecarregado no momento. Tente de novo em alguns minutos.");
    }
    if (err instanceof Anthropic.APIError) {
      throw new Error(`Claude respondeu ${err.status}: ${err.message}`);
    }
    throw err;
  }

  // Tokens e custo estimado; nunca o conteudo do PDF.
  const { input_tokens: entrada, output_tokens: saida } = resposta.usage;
  const [pe, ps] = (PRECOS[modelo] ?? (() => [0, 0]))(entrada);
  console.log(JSON.stringify({
    ia: "anthropic",
    modelo,
    entrada,
    saida,
    custo_usd: Number(((entrada * pe + saida * ps) / 1e6).toFixed(5)),
    ms: Date.now() - inicio,
    stop_reason: resposta.stop_reason,
  }));

  if (resposta.stop_reason === "refusal") {
    throw new RecusaClaude(resposta.stop_details?.category ?? "refusal");
  }

  const texto = resposta.content
    .filter((bloco): bloco is Anthropic.TextBlock => bloco.type === "text")
    .map((bloco) => bloco.text)
    .join("");

  if (resposta.stop_reason === "max_tokens") {
    throw new Error("A resposta do Claude estourou o limite de tokens.");
  }

  if (!texto) return null;

  return JSON.parse(texto);
}
