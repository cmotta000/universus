// src/lib/conta.js
//
// Exclusao da propria conta (migration 20261209140000_excluir_minha_conta).
// O banco apaga so quem chamou (auth.uid()) e tudo o que pendura na conta
// vai junto pela cascata.

import { supabase } from "./supabaseClient";

export async function excluirMinhaConta() {
  const { error } = await supabase.rpc("excluir_minha_conta");

  if (error) throw new Error(error.message);

  // A conta ja nao existe no servidor: limpar so a sessao local. O signOut
  // global tentaria revogar um token de usuario apagado e devolveria erro.
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});

  // Rascunhos de quiz e preferencias desta conta neste navegador.
  try {
    Object.keys(window.localStorage)
      .filter((chave) => chave.startsWith("universus:"))
      .forEach((chave) => window.localStorage.removeItem(chave));
  } catch {
    // Armazenamento bloqueado: nada a limpar.
  }
}
