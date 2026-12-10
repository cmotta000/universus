// supabase/functions/classificar-pendentes/index.ts
//
// Marca o CONTEUDO das perguntas que ainda nao tem (modelo de ordem v4,
// migration 20261213120000): conceito (o assunto exato) e dificuldade_ia
// (0 a 100). Pega as perguntas criadas a mao, as de antes da v4 e as que
// a classificacao do PDF nao alcancou.
//
// So a chave de servico chama (o JWT ja foi verificado pela plataforma;
// aqui se exige role = service_role). Quem chama: o retreino semanal
// (.github/workflows/retreino-ml.yml), antes de exportar as respostas.
//
// Corpo opcional: { "lotes": 4 } (cada lote = ate 30 perguntas).
// Resposta: { classificadas, restantes }.

import {
  CAMPO_CONCEITO,
  CAMPO_DIFICULDADE_IA,
  INSTRUCAO_CONCEITO,
  normalizarConceito,
  normalizarDificuldadeIa,
  RUBRICA_DIFICULDADE_IA,
} from "../_shared/dificuldade.ts";
import { chaveIA, gerarJson } from "../_shared/ia.ts";
import { buscarCalibracao, instrucaoCalibracao } from "../_shared/calibracao.ts";

const POR_LOTE = 30;
const MAX_LOTES = 6;
const TEMPO_LIMITE_MS = 45_000;

type Pendente = {
  pergunta_id: string;
  enunciado: string;
  alternativas: string[] | null;
  categoria: string | null;
  subcategoria: string | null;
  dificuldade: string | null;
};

const SCHEMA = {
  type: "object",
  properties: {
    classificacoes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          indice: { type: "integer", description: "O numero N de [Q N]." },
          conceito: CAMPO_CONCEITO,
          dificuldade_ia: CAMPO_DIFICULDADE_IA,
        },
        required: ["indice", "conceito", "dificuldade_ia"],
        additionalProperties: false,
      },
    },
  },
  required: ["classificacoes"],
  additionalProperties: false,
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// O JWT ja passou pela verificacao de assinatura (verifyJWT); aqui so o papel.
function papelDoToken(req: Request): string | null {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const meio = token.split(".")[1];
  if (!meio) return null;
  try {
    const base64 = meio.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(base64 + "===".slice((base64.length + 3) % 4)))?.role ?? null;
  } catch {
    return null;
  }
}

async function rpc(nome: string, corpo: unknown) {
  const url = Deno.env.get("SUPABASE_URL");
  const chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resp = await fetch(`${url}/rest/v1/rpc/${nome}`, {
    method: "POST",
    headers: { apikey: chave!, Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
  });
  if (!resp.ok) throw new Error(`${nome}: HTTP ${resp.status} ${await resp.text()}`);
  return resp.json();
}

function textoDaQuestao(p: Pendente, indice: number) {
  return [
    `[Q ${indice}] (materia: ${p.categoria ?? "-"}; subcategoria: ${p.subcategoria ?? "-"}; rotulo: ${p.dificuldade ?? "-"})`,
    String(p.enunciado ?? "").slice(0, 1200),
    ...(p.alternativas ?? []).map((a) => `- ${String(a).slice(0, 300)}`),
  ].join("\n");
}

async function classificarLote(apiKey: string, lista: Pendente[], calibracao: string) {
  const instrucoes = [
    `Para cada uma das ${lista.length} questoes abaixo, diga o conceito exato e a dificuldade de 0 a 100.`,
    "",
    RUBRICA_DIFICULDADE_IA,
    calibracao,
    INSTRUCAO_CONCEITO,
    `- Devolva exatamente ${lista.length} itens, com 'indice' igual ao N de [Q N] (1 a ${lista.length}).`,
    "",
    ...lista.map((p, i) => textoDaQuestao(p, i + 1)),
  ].join("\n");

  const resultado = (await gerarJson({
    apiKey,
    partes: [{ text: instrucoes }],
    schema: SCHEMA,
    timeoutMs: TEMPO_LIMITE_MS,
    raciocinio: "low",
    maxTokens: 8000,
  })) as { classificacoes?: { indice?: unknown; conceito?: unknown; dificuldade_ia?: unknown }[] } | null;

  return (resultado?.classificacoes ?? [])
    .filter((c) => Number.isInteger(c?.indice) && (c.indice as number) >= 1 && (c.indice as number) <= lista.length)
    .map((c) => ({
      pergunta_id: lista[(c.indice as number) - 1].pergunta_id,
      conceito: normalizarConceito(c.conceito),
      dificuldade_ia: normalizarDificuldadeIa(c.dificuldade_ia),
    }))
    .filter((c) => c.conceito || c.dificuldade_ia !== null);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "Metodo nao permitido." }, 405);
  if (papelDoToken(req) !== "service_role") return json({ erro: "So a chave de servico." }, 403);

  const credencial = chaveIA();
  if ("erro" in credencial) return json({ erro: credencial.erro }, 500);

  let lotes = 4;
  try {
    lotes = Math.min(Math.max(Number((await req.json())?.lotes) || 4, 1), MAX_LOTES);
  } catch {
    // corpo vazio: padrao
  }

  let classificadas = 0;
  try {
    for (let i = 0; i < lotes; i++) {
      const pendentes = (await rpc("perguntas_sem_conteudo", { p_limite: POR_LOTE })) as Pendente[];
      if (!pendentes.length) break;
      const itens = await classificarLote(
        credencial.chave,
        pendentes,
        instrucaoCalibracao(await buscarCalibracao(req.headers.get("authorization"), pendentes[0]?.categoria ?? "")),
      );
      if (!itens.length) break;
      classificadas += Number(await rpc("gravar_conteudo_perguntas", { p_itens: itens })) || 0;
    }
    const restantes = ((await rpc("perguntas_sem_conteudo", { p_limite: 100 })) as Pendente[]).length;
    return json({ classificadas, restantes });
  } catch (err) {
    console.error("classificar-pendentes:", err);
    return json({ erro: (err as Error)?.message ?? "Falha ao classificar.", classificadas }, 500);
  }
});
