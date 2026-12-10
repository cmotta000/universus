// src/lib/assistente.js
//
// Conversa com o assistente do professor (edge function
// assistente-professor). O historico fica so no navegador (sessionStorage):
// o servidor nao guarda a conversa.

import { supabase } from "./supabaseClient";
import { descreverErro } from "./erroEdgeFunction";

// Maior que o prazo da funcao (100 s), para a explicacao dela chegar.
export const TEMPO_LIMITE_MS = 120_000;
const CHAVE = "universus.assistente.conversa";
const MAX_GUARDADAS = 30;

export async function perguntarAssistente(mensagens) {
  const { data, error } = await supabase.functions.invoke("assistente-professor", {
    body: { mensagens: mensagens.map(({ role, content }) => ({ role, content })) },
    timeout: TEMPO_LIMITE_MS,
  });
  if (error) throw new Error(await descreverErro(error, "assistente-professor"));
  if (data?.erro) throw new Error(data.erro);
  return { resposta: String(data?.resposta ?? ""), consultas: data?.consultas ?? [] };
}

export function conversaSalva() {
  try {
    const lista = JSON.parse(sessionStorage.getItem(CHAVE) ?? "[]");
    return Array.isArray(lista) ? lista.filter((m) => m && typeof m.content === "string") : [];
  } catch {
    return [];
  }
}

export function salvarConversa(mensagens) {
  try {
    sessionStorage.setItem(CHAVE, JSON.stringify(mensagens.slice(-MAX_GUARDADAS)));
  } catch {
    // sessionStorage cheio ou bloqueado: a conversa so nao sobrevive ao F5.
  }
}

export function limparConversa() {
  try {
    sessionStorage.removeItem(CHAVE);
  } catch {
    // nada a fazer
  }
}

// Markdown minimo (titulos, listas, paragrafos, **negrito**) em blocos,
// para a tela montar com React sem HTML cru vindo da IA.
export function blocosMarkdown(texto) {
  const blocos = [];
  let lista = null;
  let paragrafo = [];
  const fecharParagrafo = () => {
    if (paragrafo.length) blocos.push({ tipo: "p", texto: paragrafo.join(" ") });
    paragrafo = [];
  };
  for (const bruta of String(texto ?? "").split(/\r?\n/)) {
    const linha = bruta.trim();
    const titulo = linha.match(/^#{1,6}\s+(.*)$/);
    const ul = linha.match(/^[-*•]\s+(.*)$/);
    const ol = linha.match(/^\d+[.)]\s+(.*)$/);
    if (ul || ol) {
      fecharParagrafo();
      const tipo = ul ? "ul" : "ol";
      if (!lista || lista.tipo !== tipo) {
        lista = { tipo, itens: [] };
        blocos.push(lista);
      }
      lista.itens.push((ul ?? ol)[1]);
      continue;
    }
    lista = null;
    if (!linha) {
      fecharParagrafo();
    } else if (titulo) {
      fecharParagrafo();
      blocos.push({ tipo: "h", texto: titulo[1] });
    } else {
      paragrafo.push(linha);
    }
  }
  fecharParagrafo();
  return blocos;
}

// "a **b** c" -> ["a ", { negrito: "b" }, " c"]
export function trechosNegrito(texto) {
  return String(texto ?? "")
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((t) => (t.startsWith("**") && t.endsWith("**") && t.length > 4 ? { negrito: t.slice(2, -2) } : t));
}
