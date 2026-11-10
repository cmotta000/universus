// supabase/functions/_shared/gemini.ts
//
// Chamada unica a API do Gemini (Google AI Studio), usada pelas duas
// edge functions. REST puro via fetch, sem SDK: uma dependencia a menos
// para o Deno baixar no cold start, e o contrato fica visivel aqui.
//
// A chave fica como secret no Supabase, nunca no front-end:
//   supabase secrets set GEMINI_API_KEY=...
// Opcional, para trocar de modelo sem novo deploy (lista em
// https://ai.google.dev/gemini-api/docs/models):
//   supabase secrets set GEMINI_MODELO=gemini-3.8-flash
//
// O Google fecha modelos antigos para chaves novas (o gemini-2.5-flash
// passou a responder "no longer available to new users"). Quando isso
// acontecer, troque o secret - nao precisa mexer no codigo.

// O modelo que ja rodava em producao com esta chave (versao 8 da
// gerar-questoes). Estavel, sem data de desligamento anunciada.
export const MODELO_PADRAO = "gemini-3.6-flash";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

// Parte de conteudo no formato da API: texto ou arquivo em base64.
export type Parte =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

// O modelo se recusou (filtro de seguranca ou bloqueio do prompt).
// Classe propria para a funcao responder 422, e nao 500.
export class RecusaGemini extends Error {
  constructor(motivo: string) {
    super(`O Gemini recusou o conteúdo (${motivo}).`);
    this.name = "RecusaGemini";
  }
}

export function modeloConfigurado(): string {
  return Deno.env.get("GEMINI_MODELO")?.trim() || MODELO_PADRAO;
}

export async function gerarJson(opcoes: {
  apiKey: string;
  partes: Parte[];
  schema: Record<string, unknown>;
  timeoutMs: number;
  // "low" para classificar, "medium" para redigir. Nao use "minimal":
  // o 3.8-flash recusa.
  raciocinio: "low" | "medium" | "high";
  maxTokens: number;
}): Promise<unknown> {
  const modelo = modeloConfigurado();

  // AbortSignal.timeout aborta com um DOMException "TimeoutError" -
  // exatamente o que ehTimeout() reconhece. Sem retry automatico: o
  // relogio fica previsivel e menor que o teto do cliente.
  const resposta = await fetch(`${ENDPOINT}/${modelo}:generateContent`, {
    method: "POST",
    signal: AbortSignal.timeout(opcoes.timeoutMs),
    headers: {
      "Content-Type": "application/json",
      // Header em vez de ?key= na URL: a chave nao aparece em log de URL.
      "x-goog-api-key": opcoes.apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: opcoes.partes }],
      generationConfig: {
        responseMimeType: "application/json",
        responseJsonSchema: opcoes.schema,
        maxOutputTokens: opcoes.maxTokens,
        thinkingConfig: { thinkingLevel: opcoes.raciocinio },
      },
    }),
  });

  const corpo = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    const mensagem = corpo?.error?.message ?? `HTTP ${resposta.status}`;

    if (resposta.status === 429) {
      throw new Error(
        "Limite de uso da API do Gemini atingido. Tente de novo em alguns minutos.",
      );
    }

    throw new Error(`Gemini respondeu ${resposta.status}: ${mensagem}`);
  }

  // Prompt bloqueado antes de gerar qualquer coisa.
  const bloqueio = corpo?.promptFeedback?.blockReason;
  if (bloqueio) {
    throw new RecusaGemini(bloqueio);
  }

  const candidato = corpo?.candidates?.[0];
  const motivoFim = candidato?.finishReason;

  if (motivoFim && ["SAFETY", "RECITATION", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"].includes(motivoFim)) {
    throw new RecusaGemini(motivoFim);
  }

  // Com thinking ligado a resposta pode vir em mais de uma parte; as
  // partes de pensamento vem marcadas com thought=true e ficam de fora.
  const texto = (candidato?.content?.parts ?? [])
    .filter((parte: { thought?: boolean; text?: string }) => !parte.thought && parte.text)
    .map((parte: { text: string }) => parte.text)
    .join("");

  if (!texto) {
    if (motivoFim === "MAX_TOKENS") {
      throw new Error("A resposta do Gemini estourou o limite de tokens.");
    }
    return null;
  }

  return JSON.parse(texto);
}
