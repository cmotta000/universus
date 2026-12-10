// supabase/functions/assistente-professor/index.ts
//
// Assistente do professor: conversa em portugues sobre os dados das turmas
// dele. O Claude NAO recebe a base inteira: ele chama ferramentas, e cada
// ferramenta e uma funcao do banco (migration 20261214120000) chamada com o
// JWT do proprio professor, entao so volta o que ele ja pode ver. A
// ferramenta buscar_ajuda e o RAG da base de conhecimento (como o sistema
// funciona e como ler os numeros).
//
// Corpo: { mensagens: [{ role: "user" | "assistant", content: string }] }
// Resposta: { resposta: string, consultas: string[] }

import Anthropic from "npm:@anthropic-ai/sdk@1.17.0";
import { chaveIA } from "../_shared/ia.ts";
import { modeloConfigurado } from "../_shared/claude.ts";
import { buscarAjuda } from "./base_conhecimento.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_MENSAGENS = 16;
const MAX_CARACTERES = 2000;
const MAX_RODADAS = 6;
// Abaixo do limite de 150 s da edge function e dos 120 s do cliente.
const PRAZO_MS = 100_000;

const UUID = { type: "string", description: "Id (uuid) obtido de outra consulta. Omita para não filtrar." };

const FERRAMENTAS: Anthropic.Tool[] = [
  {
    name: "visao_geral",
    description:
      "Lista as turmas do professor e os quizzes aplicados (salas) com data, nº de alunos e aproveitamento geral. " +
      "Use primeiro para descobrir turma_id e sala_id a partir do nome da turma ou do quiz.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "listar_alunos",
    description:
      "Desempenho de cada aluno (pior aproveitamento primeiro): respondidas, acertos, puladas, aproveitamento, " +
      "tempo médio, última atividade e tendência (últimas 10 respostas x antes). Filtre por turma e/ou sala.",
    input_schema: {
      type: "object",
      properties: { turma_id: UUID, sala_id: UUID, limite: { type: "integer", description: "Padrão 60." } },
    },
  },
  {
    name: "desempenho_por_topico",
    description:
      "Aproveitamento por assunto, do pior para o melhor. nivel: 'subcategoria' (padrão), 'conceito' (mais fino) " +
      "ou 'categoria' (matéria). Filtre por turma, sala e/ou um aluno.",
    input_schema: {
      type: "object",
      properties: {
        turma_id: UUID,
        sala_id: UUID,
        aluno_id: UUID,
        nivel: { type: "string", enum: ["subcategoria", "conceito", "categoria"] },
      },
    },
  },
  {
    name: "historico_aluno",
    description:
      "Histórico de um aluno: cada quiz que ele fez (data, acertos, aproveitamento) e os assuntos fortes e fracos. " +
      "Aceita o nome (ou parte dele) ou o aluno_id. Se houver mais de um aluno com o nome, devolve os candidatos.",
    input_schema: {
      type: "object",
      properties: { aluno: { type: "string", description: "Nome, parte do nome ou aluno_id." } },
      required: ["aluno"],
    },
  },
  {
    name: "perguntas_mais_erradas",
    description:
      "Perguntas com menor aproveitamento (mínimo 3 respostas), com a resposta certa e a alternativa errada mais marcada.",
    input_schema: {
      type: "object",
      properties: { turma_id: UUID, sala_id: UUID, limite: { type: "integer", description: "Padrão 10." } },
    },
  },
  {
    name: "buscar_ajuda",
    description:
      "Busca na base de conhecimento do Universus: como o sistema funciona (salas, tentativas, nota, chance de acerto, " +
      "ordem adaptativa, apelido, criar quiz, IA) e como interpretar os números. Use antes de explicar uma funcionalidade.",
    input_schema: {
      type: "object",
      properties: { consulta: { type: "string" } },
      required: ["consulta"],
    },
  },
];

const SISTEMA = `Você é o assistente do professor no Universus, uma plataforma de quizzes gamificados.
Responda SEMPRE em português do Brasil, de forma direta e curta (no máximo uns 12 itens ou 3 parágrafos), em Markdown simples.

Regras:
- Todo número sobre alunos, turmas e quizzes tem de vir de uma ferramenta nesta conversa. Nunca invente nem estime dado.
- Se não souber o turma_id ou sala_id, chame visao_geral primeiro. Se o nome do aluno for ambíguo, pergunte qual dos candidatos.
- Para explicar uma funcionalidade ou como ler um número, use buscar_ajuda e responda com base nela; se a base não cobrir, diga que não sabe.
- Diga quando a amostra é pequena (menos de 5 respostas por aluno ou tópico) e trate como indício.
- Seja respeitoso com os alunos: descreva desempenho, não rotule pessoas ("está com 40% em frações", e não "é fraco").
- Termine, quando fizer sentido, com 1 ou 2 sugestões práticas para a aula.
- Você só consulta; não altera notas, quizzes nem salas. Se pedirem isso, explique onde o professor faz na plataforma.
- Os nomes são reais: se o professor disser que vai projetar a tela, sugira usar só iniciais.`;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

async function rpc(autorizacao: string, nome: string, args: Record<string, unknown>) {
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const resp = await fetch(`${url}/rest/v1/rpc/${nome}`, {
    method: "POST",
    headers: { apikey: anon!, Authorization: autorizacao, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(15_000),
  });
  const texto = await resp.text();
  if (!resp.ok) {
    let msg = texto;
    try {
      msg = JSON.parse(texto)?.message ?? texto;
    } catch { /* texto cru */ }
    const err = new Error(msg);
    (err as Error & { status?: number }).status = resp.status;
    throw err;
  }
  return texto ? JSON.parse(texto) : null;
}

const ehUuid = (v: unknown) =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null;

async function executar(autorizacao: string, nome: string, e: Record<string, unknown>): Promise<unknown> {
  switch (nome) {
    case "visao_geral":
      return rpc(autorizacao, "assistente_visao_geral", {});
    case "listar_alunos":
      return rpc(autorizacao, "assistente_alunos", {
        p_turma_id: ehUuid(e.turma_id), p_sala_id: ehUuid(e.sala_id), p_limite: Number(e.limite) || 60,
      });
    case "desempenho_por_topico":
      return rpc(autorizacao, "assistente_topicos", {
        p_turma_id: ehUuid(e.turma_id), p_sala_id: ehUuid(e.sala_id), p_aluno_id: ehUuid(e.aluno_id),
        p_nivel: ["subcategoria", "conceito", "categoria"].includes(String(e.nivel)) ? e.nivel : "subcategoria",
      });
    case "historico_aluno":
      return rpc(autorizacao, "assistente_aluno", { p_aluno: String(e.aluno ?? "").slice(0, 80) });
    case "perguntas_mais_erradas":
      return rpc(autorizacao, "assistente_perguntas_dificeis", {
        p_turma_id: ehUuid(e.turma_id), p_sala_id: ehUuid(e.sala_id), p_limite: Number(e.limite) || 10,
      });
    case "buscar_ajuda":
      return buscarAjuda(String(e.consulta ?? "")).map((s) => ({ titulo: s.titulo, texto: s.texto }));
    default:
      throw new Error(`Ferramenta desconhecida: ${nome}`);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ erro: "Método não permitido." }, 405);

  const autorizacao = req.headers.get("authorization") ?? "";
  if (!/^Bearer\s+\S+/i.test(autorizacao)) return json({ erro: "Faça login." }, 401);

  const credencial = chaveIA();
  if ("erro" in credencial) return json({ erro: credencial.erro }, 500);

  let corpo: { mensagens?: { role?: string; content?: unknown }[] };
  try {
    corpo = await req.json();
  } catch {
    return json({ erro: "Corpo da requisição inválido." }, 400);
  }

  const historico = (Array.isArray(corpo?.mensagens) ? corpo.mensagens : [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-MAX_MENSAGENS)
    .map((m) => ({ role: m.role as "user" | "assistant", content: (m.content as string).slice(0, MAX_CARACTERES) }));

  // A conversa precisa comecar e terminar com o professor.
  while (historico.length && historico[0].role !== "user") historico.shift();
  if (!historico.length || historico[historico.length - 1].role !== "user") {
    return json({ erro: "Envie a pergunta no campo mensagens." }, 400);
  }

  // Barra quem nao e professor antes de gastar com a IA.
  try {
    await rpc(autorizacao, "assistente_visao_geral", {});
  } catch (err) {
    const status = (err as Error & { status?: number }).status;
    if (status === 401) return json({ erro: "Sessão expirada. Entre de novo." }, 401);
    return json({ erro: "O assistente é só para professores." }, 403);
  }

  const cliente = new Anthropic({ apiKey: credencial.chave, maxRetries: 1, timeout: PRAZO_MS });
  const modelo = Deno.env.get("ASSISTENTE_MODEL")?.trim() || modeloConfigurado();
  const mensagens: Anthropic.MessageParam[] = [...historico];
  const consultas: string[] = [];
  const inicio = Date.now();

  try {
    for (let rodada = 0; rodada < MAX_RODADAS; rodada++) {
      const resposta = await cliente.messages.create({
        model: modelo,
        max_tokens: 2000,
        system: SISTEMA,
        tools: FERRAMENTAS,
        messages: mensagens,
      });

      const usos = resposta.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      if (resposta.stop_reason !== "tool_use" || !usos.length) {
        const texto = resposta.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim();
        console.log(JSON.stringify({ assistente: modelo, rodadas: rodada + 1, consultas, ms: Date.now() - inicio }));
        return json({ resposta: texto || "Não consegui montar uma resposta. Tente reformular.", consultas });
      }

      mensagens.push({ role: "assistant", content: resposta.content });
      const resultados: Anthropic.ToolResultBlockParam[] = [];
      for (const uso of usos) {
        consultas.push(uso.name);
        try {
          const dado = await executar(autorizacao, uso.name, (uso.input ?? {}) as Record<string, unknown>);
          resultados.push({ type: "tool_result", tool_use_id: uso.id, content: JSON.stringify(dado).slice(0, 40_000) });
        } catch (err) {
          resultados.push({
            type: "tool_result", tool_use_id: uso.id, is_error: true,
            content: `Erro na consulta: ${(err as Error).message}`.slice(0, 500),
          });
        }
      }
      mensagens.push({ role: "user", content: resultados });

      if (Date.now() - inicio > PRAZO_MS) break;
    }
    return json({
      resposta: "A pergunta exigiu consultas demais. Tente algo mais específico (uma turma, um quiz ou um aluno).",
      consultas,
    });
  } catch (err) {
    console.error("assistente-professor:", err);
    if (err instanceof Anthropic.RateLimitError) return json({ erro: "Muitas perguntas seguidas. Aguarde um minuto." }, 429);
    if (err instanceof Anthropic.APIConnectionTimeoutError) return json({ erro: "A resposta demorou demais. Tente de novo." }, 504);
    return json({ erro: "Falha ao consultar o assistente." }, 500);
  }
});
