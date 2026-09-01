// supabase/functions/_shared/tempo.ts
//
// Reconhecer "a chamada estourou o tempo" separado de "deu erro".
//
// Sem esta distincao o timeout que as funcoes configuram nao serve para
// nada: o erro cairia no catch generico, viraria 500 com a mensagem crua
// do SDK, e o professor nao saberia que o problema foi o tamanho do PDF -
// justamente a unica coisa que ele consegue resolver sozinho.

import Anthropic from "npm:@anthropic-ai/sdk";

// Tres jeitos de o mesmo estouro chegar aqui, e por isso a checagem e
// por nome e nao so por `instanceof`:
//
//   1. `APIConnectionTimeoutError` - o SDK da Anthropic percebeu que
//      passou do `timeout` que passamos na requisicao. E o caso normal.
//   2. `AbortError` / `TimeoutError` - o `fetch` do Deno abortou antes de
//      o SDK envolver o erro na classe dele.
//   3. Uma versao futura do SDK que renomeie a classe. O `instanceof`
//      quebraria calado; o nome quase certamente continua contendo
//      "Timeout".
//
// Errar para o lado de "e timeout" e barato: no pior caso o professor
// recebe "tente um PDF menor" para um erro que era outro. Errar para o
// outro lado devolve a mensagem generica de 500 e nao ajuda ninguem.
export function ehTimeout(err: unknown): boolean {
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return true;
  }

  const nome = String((err as { name?: string })?.name ?? "");

  return (
    nome === "AbortError" ||
    nome === "TimeoutError" ||
    nome.includes("Timeout")
  );
}
