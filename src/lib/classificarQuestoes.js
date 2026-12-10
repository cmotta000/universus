// src/lib/classificarQuestoes.js
//
// Recebe as questões que o parser tirou de um PDF de prova e devolve as
// mesmas questões com dificuldade e subcategoria preenchidas pela IA.
//
// A regra que manda neste arquivo: **isto nunca lança**. O modo importar
// era offline e gratuito; passar a classificar não pode transformá-lo num
// modo que falha por causa de rede. Se a chamada der erro, timeout ou o
// professor estiver sem internet, as questões voltam do jeito que
// entraram e o erro vira um aviso amarelo na tela — a importação, que é
// o que o professor pediu, acontece de qualquer jeito.

import { supabase } from "./supabaseClient";
import { descreverErro } from "./erroEdgeFunction";

// Bem abaixo dos 120 s da geração: aqui não sobe PDF nenhum, só o texto
// das questões. Se passar disso, algo está errado e faz mais sentido
// devolver as questões sem rótulo do que segurar a tela.
//
// Precisa ser MAIOR que os 45 s da Edge Function, senão o navegador
// desiste antes e joga fora justamente a explicação que ela preparou —
// que é o erro que este par de limites existe para evitar.
export const TEMPO_LIMITE_MS = 60_000;

export async function classificarQuestoes({
  questoes,
  categoria = "",
  subcategoriasSugeridas = [],
}) {
  if (!Array.isArray(questoes) || questoes.length === 0) {
    return { questoes: questoes ?? [], aviso: "" };
  }

  try {
    const { data, error } = await supabase.functions.invoke(
      "classificar-questoes",
      {
        body: {
          // Só o que classifica. O gabarito (`correta`) fica de fora de
          // propósito: não ajuda a medir dificuldade e não há motivo
          // para mandar a resposta certa para fora da máquina.
          questoes: questoes.map((questao) => ({
            pergunta: questao.pergunta,
            alternativas: questao.alternativas,
          })),
          categoria,
          subcategoriasSugeridas,
        },
        timeout: TEMPO_LIMITE_MS,
      }
    );

    if (error) {
      return {
        questoes,
        aviso: await descreverErro(error, "classificar-questoes"),
      };
    }

    if (data?.erro) {
      return { questoes, aviso: data.erro };
    }

    if (!Array.isArray(data?.classificacoes)) {
      return { questoes, aviso: "" };
    }

    const porIndice = new Map(
      data.classificacoes.map((item) => [item.indice, item])
    );

    return {
      questoes: questoes.map((questao, i) => {
        const achado = porIndice.get(i);

        if (!achado) return questao;

        return {
          ...questao,
          dificuldade: achado.dificuldade || "",
          subcategoria: achado.subcategoria || "",
          conceito: achado.conceito || null,
          dificuldadeIa: Number.isInteger(achado.dificuldade_ia) ? achado.dificuldade_ia : null,
        };
      }),
      aviso: "",
    };
  } catch {
    // Rede caiu, DNS falhou, extensão do navegador bloqueou: nada disso
    // é motivo para o professor perder as questões que ele já importou.
    return {
      questoes,
      aviso:
        "Não foi possível classificar as questões automaticamente. Elas entraram com a dificuldade e a subcategoria do quiz — ajuste manualmente se precisar.",
    };
  }
}
