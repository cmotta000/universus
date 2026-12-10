// src/lib/apoioQuestao.js
//
// Questao que cita algo que nao veio junto: "de acordo com o texto",
// "observe a figura", "segundo o material". O aluno joga so com o
// enunciado e as alternativas; sem o texto ou a imagem, nao ha resposta.
//
// Mesma regra de supabase/functions/_shared/apoio.ts (la a questao gerada
// pela IA e descartada; aqui o professor e avisado e decide).

const SEM_ACENTO = {
  á: "a", à: "a", â: "a", ã: "a", ä: "a", é: "e", ê: "e", è: "e", í: "i", ì: "i", î: "i",
  ó: "o", ô: "o", õ: "o", ò: "o", ú: "u", ù: "u", û: "u", ü: "u", ç: "c",
};

function simples(texto) {
  return texto.toLowerCase().replace(/[áàâãäéêèíìîóôõòúùûüç]/g, (l) => SEM_ACENTO[l] ?? l);
}

const VERBO = "(?:observe|analise|veja|considere|com base n[oa]s?|de acordo com|segundo|conforme|a partir d[oa]s?)";
const DEITICO = "(?:acima|abaixo|a seguir|apresentad[oa]s?|mostrad[oa]s?|ao lado|anterior|lid[oa])";
const VISUAIS = "(?:imagem|figura|grafico|tabela|mapa|esquema|diagrama|ilustracao|foto|quadro|topologia)";
const TEXTOS = "(?:texto|material|artigo|trecho|fragmento|excerto|autor|leitura|passagem|apostila|pdf|documento)";
const B = "\\b";

const RE_VISUAL = new RegExp(
  `${B}${VERBO} (?:[oa]s? )?${VISUAIS}${B}` +
    `|${B}${VISUAIS} ${DEITICO}${B}` +
    `|${B}[nd][oa] (?:imagem|figura|grafico|ilustracao|foto|diagrama)${B}`,
);

const RE_TEXTO = new RegExp(
  `${B}${VERBO} (?:[oa] )?${TEXTOS}${B}` +
    `|${B}(?:texto|trecho|fragmento|excerto|passagem) ${DEITICO}${B}`,
);

const RE_CITACAO = /["“”«»][^"“”«»]{40,}["“”«»]/;

// "imagem" | "texto" | null
export function faltaApoio(enunciado, temImagem) {
  const original = enunciado ?? "";
  const t = simples(original);
  if (!temImagem && RE_VISUAL.test(t)) return "imagem";
  if (RE_TEXTO.test(t) && !RE_CITACAO.test(original) && original.length < 350) return "texto";
  return null;
}

export const AVISO_APOIO = {
  imagem: "Cita uma imagem/figura/tabela que não está na pergunta: anexe a imagem ou reescreva.",
  texto: "Cita um texto/material que o aluno não vai ver: copie o trecho para o enunciado ou reescreva.",
};
