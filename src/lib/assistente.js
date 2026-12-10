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
  return {
    resposta: String(data?.resposta ?? ""),
    consultas: data?.consultas ?? [],
    anexos: Array.isArray(data?.anexos) ? data.anexos : [],
  };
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
