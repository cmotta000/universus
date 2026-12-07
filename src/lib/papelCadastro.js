// src/lib/papelCadastro.js
//
// O login pelo Google nao leva metadados: o banco cria o perfil como
// aluno. A tela de cadastro guarda aqui o tipo escolhido antes de ir para
// o Google, e o /auth/callback aplica na volta pela RPC
// definir_papel_inicial (migration 20261209160000), que so age uma vez e
// so em conta recem-criada.

import { supabase } from "./supabaseClient";

const CHAVE_TIPO_CADASTRO = "universus_tipo_cadastro";

export function guardarTipoCadastro(tipo) {
  if (tipo === "professor" || tipo === "aluno") {
    sessionStorage.setItem(CHAVE_TIPO_CADASTRO, tipo);
  }
}

// Login comum (tela de entrar) nao escolhe papel: descarta o que tenha
// sobrado de um cadastro abandonado no meio.
export function descartarTipoCadastro() {
  sessionStorage.removeItem(CHAVE_TIPO_CADASTRO);
}

// Devolve true quando havia um tipo pendente e a RPC foi chamada (o perfil
// em memoria precisa ser recarregado). Nunca lanca: falhar aqui nao pode
// impedir o login; a pessoa entra com o papel que o banco ja tinha.
export async function aplicarTipoCadastroPendente() {
  const tipo = sessionStorage.getItem(CHAVE_TIPO_CADASTRO);

  if (!tipo) return false;

  sessionStorage.removeItem(CHAVE_TIPO_CADASTRO);

  const { error } = await supabase.rpc("definir_papel_inicial", {
    p_tipo: tipo,
  });

  if (error) {
    console.error("Nao foi possivel definir o papel do cadastro:", error);
  }

  return true;
}
