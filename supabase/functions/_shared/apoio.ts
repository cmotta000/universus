// supabase/functions/_shared/apoio.ts
//
// Questao que depende de algo que nao veio junto: "de acordo com o texto",
// "observe a figura", "segundo o material". O aluno joga so com o
// enunciado e as alternativas; sem o texto ou a imagem, a questao fica
// sem resposta possivel.
//
// Mesma regra do front (src/lib/apoioQuestao.js), que avisa o professor.

const SEM_ACENTO: Record<string, string> = {
  á: "a", à: "a", â: "a", ã: "a", ä: "a", é: "e", ê: "e", è: "e", í: "i", ì: "i", î: "i",
  ó: "o", ô: "o", õ: "o", ò: "o", ú: "u", ù: "u", û: "u", ü: "u", ç: "c",
};

function simples(texto: string): string {
  return texto.toLowerCase().replace(/[áàâãäéêèíìîóôõòúùûüç]/g, (l) => SEM_ACENTO[l] ?? l);
}

// Verbo que manda olhar para algo fora do enunciado, e "acima/a seguir".
const VERBO = "(?:observe|analise|veja|considere|com base n[oa]s?|de acordo com|segundo|conforme|a partir d[oa]s?)";
const DEITICO = "(?:acima|abaixo|a seguir|apresentad[oa]s?|mostrad[oa]s?|ao lado|anterior|lid[oa])";
const VISUAIS = "(?:imagem|figura|grafico|tabela|mapa|esquema|diagrama|ilustracao|foto|quadro|topologia)";
const TEXTOS = "(?:texto|material|artigo|trecho|fragmento|excerto|autor|leitura|passagem|apostila|pdf|documento)";
const B = "\\b";

// "observe a figura", "de acordo com a tabela", "o grafico abaixo", "na figura".
// "tabela ARP" ou "tabela de roteamento" sozinhas NAO contam.
const RE_VISUAL = new RegExp(
  `${B}${VERBO} (?:[oa]s? )?${VISUAIS}${B}` +
    `|${B}${VISUAIS} ${DEITICO}${B}` +
    `|${B}[nd][oa] (?:imagem|figura|grafico|ilustracao|foto|diagrama)${B}`,
);

// "de acordo com o texto", "segundo o material", "o trecho a seguir".
const RE_TEXTO = new RegExp(
  `${B}${VERBO} (?:[oa] )?${TEXTOS}${B}` +
    `|${B}(?:texto|trecho|fragmento|excerto|passagem) ${DEITICO}${B}`,
);

// Um trecho citado de verdade dentro do enunciado (aspas com 40+ letras)
// conta como texto de apoio presente; enunciado longo (350+) tambem.
const RE_CITACAO = /["“”«»][^"“”«»]{40,}["“”«»]/;

export type FaltaApoio = "imagem" | "texto" | null;

export function faltaApoio(enunciado: string, temImagem: boolean): FaltaApoio {
  const t = simples(enunciado ?? "");
  if (!temImagem && RE_VISUAL.test(t)) return "imagem";
  if (RE_TEXTO.test(t) && !RE_CITACAO.test(enunciado ?? "") && (enunciado ?? "").length < 350) return "texto";
  return null;
}

export const REGRAS_AUTOSSUFICIENCIA = [
  "Cada questao precisa se responder SO com o enunciado e as alternativas (o aluno nao ve o PDF):",
  '- Nunca escreva "de acordo com o texto", "segundo o material", "conforme o artigo", "segundo o autor" ou parecido.',
  "  Se a questao precisa de um dado do material (uma tabela, um cenario, um exemplo, valores), COPIE esse dado para dentro do enunciado.",
  "  Ex.: em vez de \"De acordo com a tabela, qual o broadcast da sub-rede 2?\", escreva",
  "  \"A rede 192.168.0.0/26 foi dividida em 4 sub-redes de 64 enderecos. Qual o broadcast da segunda sub-rede?\".",
  '- So escreva "observe a figura", "de acordo com o grafico/imagem/tabela/esquema" quando puser o id dessa figura no campo "figura".',
  "  Tabela que esta no texto do PDF (nao e uma das figuras enviadas) entra no enunciado como texto.",
].join("\n");
