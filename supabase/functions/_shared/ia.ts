// supabase/functions/_shared/ia.ts
//
// Porta de entrada da IA para as edge functions. Hoje o provedor e a
// Anthropic (_shared/claude.ts); trocar de modelo e so AI_MODEL no env.

import { RecusaClaude } from "./claude.ts";

export { gerarJson, type Parte } from "./claude.ts";

// { chave } ou { erro } pronto para devolver ao front.
export function chaveIA(): { chave: string } | { erro: string } {
  const chave = Deno.env.get("ANTHROPIC_API_KEY")?.trim();
  return chave ? { chave } : { erro: "ANTHROPIC_API_KEY não configurada no servidor." };
}

export function ehRecusa(err: unknown): boolean {
  return err instanceof RecusaClaude;
}
