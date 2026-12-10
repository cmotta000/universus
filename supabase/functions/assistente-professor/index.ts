// supabase/functions/assistente-professor/index.ts
//
// Assistente do professor: conversa em portugues sobre os dados das turmas
// dele. O Claude NAO recebe a base inteira: ele chama ferramentas, e cada
// ferramenta e uma funcao do banco (migration 20261214120000) chamada com o
// JWT do proprio professor, entao so volta o que ele ja pode ver. A
// ferramenta buscar_ajuda e o RAG da base de conhecimento (como o sistema
// funciona e como ler os numeros).
//
// Graficos e planilhas: gerar_grafico/gerar_tabela apontam para o
// resultado de uma consulta ja feita (consulta_id) e escolhem colunas. Os
// numeros saem desse resultado guardado aqui no servidor: a IA nunca
// digita um valor de grafico ou de planilha.
//
// Corpo: { mensagens: [{ role: "user" | "assistant", content: string }] }
// Resposta: { resposta, consultas: string[], anexos: Anexo[] }

import Anthropic from "npm:@anthropic-ai/sdk@1.17.0";
import { chaveIA } from "../_shared/ia.ts";
import { modeloConfigurado } from "../_shared/claude.ts";
import { buscarAjuda } from "./base_conhecimento.ts";
import { type Anexo, montarGrafico, montarTabela, paraIA } from "./anexos.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_MENSAGENS = 16;
const MAX_CARACTERES = 2000;
const MAX_RODADAS = 8;
const MAX_ANEXOS = 4;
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
    name: "evolucao",
    description:
      "Aproveitamento ao longo do tempo, por quiz aplicado (padrão) ou por semana. Filtre por turma e/ou um aluno. " +
      "Bom para gráfico de linha.",
    input_schema: {
      type: "object",
      properties: { turma_id: UUID, aluno_id: UUID, agrupar: { type: "string", enum: ["quiz", "semana"] } },
    },
  },
  {
    name: "engajamento",
    description:
      "Por quiz aplicado: alunos que entraram, terminaram, refizeram, perguntas puladas, tempo médio e matriculados. " +
      "Com turma_id, lista também os matriculados que não jogaram nenhum quiz da turma.",
    input_schema: { type: "object", properties: { turma_id: UUID, sala_id: UUID } },
  },
  {
    name: "comparar_turmas",
    description: "Uma linha por turma do professor: quizzes, alunos, respostas, aproveitamento e tempo médio.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "distribuicao_notas",
    description: "Quantos alunos estão em cada faixa de aproveitamento (0-19%, 20-39%, ... 80-100%). Bom para gráfico de barras.",
    input_schema: { type: "object", properties: { turma_id: UUID, sala_id: UUID } },
  },
  {
    name: "respostas_detalhadas",
    description:
      "Uma linha por aluno x pergunta de UM quiz aplicado (sala_id obrigatório): o que marcou, certo/errado/pulou, tempo e pontos. " +
      "Use para planilha completa de respostas.",
    input_schema: { type: "object", properties: { sala_id: UUID }, required: ["sala_id"] },
  },
  {
    name: "gerar_grafico",
    description:
      "Anexa um gráfico à resposta, montado a partir do resultado de uma consulta já feita (consulta_id). " +
      "Você escolhe a lista, o campo dos rótulos e de 1 a 4 campos numéricos. tipo 'barras' para comparar itens " +
      "(alunos, assuntos, faixas, turmas); 'linha' para evolução no tempo. Não invente valores: eles vêm da consulta.",
    input_schema: {
      type: "object",
      properties: {
        consulta_id: { type: "string", description: "O consulta_id devolvido pela consulta (ex.: c2)." },
        lista: { type: "string", description: "Nome da lista dentro do resultado, se ele for um objeto (ex.: quizzes_aplicados, quizzes, topicos). Omita se o resultado já for uma lista." },
        tipo: { type: "string", enum: ["barras", "linha"] },
        titulo: { type: "string" },
        rotulo: { type: "string", description: "Campo usado como rótulo de cada barra/ponto (ex.: nome, topico, periodo, faixa)." },
        valores: {
          type: "array",
          items: {
            type: "object",
            properties: { campo: { type: "string" }, nome: { type: "string", description: "Nome legível da série." } },
            required: ["campo"],
          },
          description: "1 a 4 campos numéricos (ex.: aproveitamento).",
        },
        unidade: { type: "string", description: "'%' para porcentagem; vazio para contagem." },
        limite: { type: "integer", description: "Máximo de barras/pontos (padrão 20, máx. 40)." },
      },
      required: ["consulta_id", "tipo", "titulo", "rotulo", "valores"],
    },
  },
  {
    name: "gerar_tabela",
    description:
      "Anexa uma planilha (com botão para baixar CSV) montada a partir do resultado de uma consulta já feita. " +
      "Escolha a lista e as colunas (campo + nome legível); sem colunas, usa todas as simples. Não invente valores.",
    input_schema: {
      type: "object",
      properties: {
        consulta_id: { type: "string" },
        lista: { type: "string" },
        titulo: { type: "string" },
        colunas: {
          type: "array",
          items: {
            type: "object",
            properties: { campo: { type: "string" }, nome: { type: "string" } },
            required: ["campo"],
          },
        },
        arquivo: { type: "string", description: "Nome do arquivo sem extensão (ex.: respostas-quiz-redes)." },
      },
      required: ["consulta_id", "titulo"],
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
- Gráficos e planilhas: quando o professor pedir (ou quando um gráfico ajudar muito), primeiro faça a consulta,
  depois chame gerar_grafico ou gerar_tabela com o consulta_id dela. Nunca escreva tabelas grandes no texto:
  anexe a planilha e comente em 2 ou 3 frases o que ela mostra. Barras para comparar itens; linha para evolução.
  Não use gráfico para um número só. "Planilha", "Excel", "CSV" e "exportar" pedem gerar_tabela.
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
    case "evolucao":
      return rpc(autorizacao, "assistente_evolucao", {
        p_turma_id: ehUuid(e.turma_id), p_aluno_id: ehUuid(e.aluno_id),
        p_agrupar: e.agrupar === "semana" ? "semana" : "quiz",
      });
    case "engajamento":
      return rpc(autorizacao, "assistente_engajamento", { p_turma_id: ehUuid(e.turma_id), p_sala_id: ehUuid(e.sala_id) });
    case "comparar_turmas":
      return rpc(autorizacao, "assistente_comparar_turmas", {});
    case "distribuicao_notas":
      return rpc(autorizacao, "assistente_distribuicao", { p_turma_id: ehUuid(e.turma_id), p_sala_id: ehUuid(e.sala_id) });
    case "respostas_detalhadas":
      if (!ehUuid(e.sala_id)) throw new Error("Informe o sala_id (use visao_geral para achar).");
      return rpc(autorizacao, "assistente_respostas", { p_sala_id: ehUuid(e.sala_id) });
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
  const guardadas = new Map<string, unknown>();
  const anexos: Anexo[] = [];
  const inicio = Date.now();

  try {
    for (let rodada = 0; rodada < MAX_RODADAS; rodada++) {
      const resposta = await cliente.messages.create({
        model: modelo,
        max_tokens: 3000,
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
        return json({ resposta: texto || "Não consegui montar uma resposta. Tente reformular.", consultas, anexos });
      }

      mensagens.push({ role: "assistant", content: resposta.content });
      const resultados: Anthropic.ToolResultBlockParam[] = [];
      for (const uso of usos) {
        const entrada = (uso.input ?? {}) as Record<string, unknown>;
        try {
          if (uso.name === "gerar_grafico" || uso.name === "gerar_tabela") {
            if (anexos.length >= MAX_ANEXOS) throw new Error(`No máximo ${MAX_ANEXOS} anexos por resposta.`);
            const id = String(entrada.consulta_id ?? "");
            if (!guardadas.has(id)) throw new Error(`consulta_id '${id}' não existe. Use o consulta_id de uma consulta feita nesta resposta.`);
            const anexo = uso.name === "gerar_grafico"
              ? montarGrafico(guardadas.get(id), entrada)
              : montarTabela(guardadas.get(id), entrada);
            anexos.push(anexo);
            const resumo = anexo.tipo === "grafico"
              ? `Gráfico anexado (${anexo.rotulos.length} itens).`
              : `Planilha anexada (${anexo.total} linhas, ${anexo.colunas.length} colunas).`;
            resultados.push({ type: "tool_result", tool_use_id: uso.id, content: resumo });
            continue;
          }
          consultas.push(uso.name);
          const dado = await executar(autorizacao, uso.name, entrada);
          const id = `c${guardadas.size + 1}`;
          guardadas.set(id, dado);
          resultados.push({ type: "tool_result", tool_use_id: uso.id, content: paraIA(id, dado) });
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
      anexos,
    });
  } catch (err) {
    console.error("assistente-professor:", err);
    if (err instanceof Anthropic.RateLimitError) return json({ erro: "Muitas perguntas seguidas. Aguarde um minuto." }, 429);
    if (err instanceof Anthropic.APIConnectionTimeoutError) return json({ erro: "A resposta demorou demais. Tente de novo." }, 504);
    return json({ erro: "Falha ao consultar o assistente." }, 500);
  }
});
