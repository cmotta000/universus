// src/lib/erroEdgeFunction.js
//
// Traduz a falha de um supabase.functions.invoke em uma frase que o
// professor entende e consegue agir sobre.
//
// Vivia dentro de gerarQuestoes.js, mas duas telas chamam Edge Function
// agora (gerar e classificar) e as duas quebram do mesmo jeito: sem isso
// aqui, a segunda repetiria as mesmas quatro checagens - ou, pior, cairia
// numa mensagem generica que manda o professor procurar no lugar errado.

// O supabase-js devolve o erro como valor, com a resposta HTTP em
// `context`. `nomeDaFuncao` entra na mensagem para o professor saber
// qual funcao publicar quando ela e a que esta faltando.
export async function descreverErro(error, nomeDaFuncao) {
  const resposta = error.context;

  // Estouro do `timeout` do invoke: o fetch é abortado e chega aqui como
  // FunctionsFetchError com um AbortError dentro, sem nenhuma resposta HTTP.
  // Precisa vir antes da checagem abaixo, senão vira "verifique se a função
  // está publicada" — que manda o professor procurar no lugar errado.
  if (resposta?.name === "AbortError" || resposta?.name === "TimeoutError") {
    return "A operação passou do tempo limite e foi cancelada. Tente um PDF menor, com menos páginas, ou peça menos perguntas.";
  }

  // Sem status HTTP o navegador bloqueou antes de receber resposta. O caso
  // mais comum não é falta de internet: quando a função não está publicada,
  // o preflight OPTIONS recebe 404 sem cabeçalhos CORS e o POST nem chega a
  // ser enviado — por isso o 404 nunca aparece aqui.
  if (!resposta || typeof resposta.status !== "number") {
    return `Não foi possível chamar a função '${nomeDaFuncao}'. Verifique se ela está publicada no Supabase e se você está online.`;
  }

  if (resposta.status === 404) {
    return `A função '${nomeDaFuncao}' não está publicada no Supabase.`;
  }

  if (resposta.status === 401 || resposta.status === 403) {
    return "Sem permissão para chamar a função. Faça login novamente.";
  }

  const corpo = await resposta
    .clone()
    .json()
    .catch(() => null);

  if (corpo?.erro) {
    return corpo.erro;
  }

  return `Falha ao chamar '${nomeDaFuncao}' (erro ${resposta.status}).`;
}
