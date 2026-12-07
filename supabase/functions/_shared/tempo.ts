// supabase/functions/_shared/tempo.ts
//
// Reconhecer "a chamada estourou o tempo" separado de "deu erro".
//
// Sem esta distincao o timeout que as funcoes configuram nao serve para
// nada: o erro cairia no catch generico, viraria 500 com a mensagem crua
// do fetch, e o professor nao saberia que o problema foi o tamanho do
// PDF - justamente a unica coisa que ele consegue resolver sozinho.
//
// A chamada ao Claude (_shared/claude.ts) converte o timeout do SDK num
// erro de nome "TimeoutError" (o mesmo nome do DOMException que um
// AbortSignal.timeout geraria). A checagem e por
// nome, e nao por classe, para cobrir tambem o "AbortError" de um abort
// manual e qualquer variacao futura que contenha "Timeout".
//
// Errar para o lado de "e timeout" e barato: no pior caso o professor
// recebe "tente um PDF menor" para um erro que era outro. Errar para o
// outro lado devolve a mensagem generica de 500 e nao ajuda ninguem.
export function ehTimeout(err: unknown): boolean {
  const nome = String((err as { name?: string })?.name ?? "");

  return (
    nome === "AbortError" ||
    nome === "TimeoutError" ||
    nome.includes("Timeout")
  );
}
