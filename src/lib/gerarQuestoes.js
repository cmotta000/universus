// src/lib/gerarQuestoes.js

import { supabase } from "./supabaseClient";
import { conferirAssinaturaPdf } from "./arquivoPdf";
import { descreverErro } from "./erroEdgeFunction";

export const TAMANHO_MAXIMO_PDF = 10 * 1024 * 1024; // 10 MB

// Teto para a chamada inteira. É o de FORA de um par: a Edge Function
// desiste do modelo em 90 s (`TEMPO_LIMITE_MS` em
// `supabase/functions/gerar-questoes/index.ts`) e usa os 30 s de folga
// para responder com uma explicação de verdade. Este limite aqui cobre
// só o caso de ela não responder nada.
//
// Sem o par, o botão fica em "Gerando..." até a plataforma derrubar a
// conexão — sem corpo de resposta e sem nenhum aviso ao professor.
export const TEMPO_LIMITE_MS = 120_000;

// O FileReader devolve "data:application/pdf;base64,XXXX" — a API precisa
// apenas da parte depois da vírgula.
function lerComoBase64(arquivo) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();

    leitor.onload = () => {
      const resultado = String(leitor.result);
      resolve(resultado.slice(resultado.indexOf(",") + 1));
    };

    leitor.onerror = () => reject(new Error("Não foi possível ler o arquivo."));

    leitor.readAsDataURL(arquivo);
  });
}

export function validarPdf(arquivo) {
  if (!arquivo) {
    return "Selecione um arquivo PDF.";
  }

  if (arquivo.type !== "application/pdf") {
    return "O arquivo precisa ser um PDF.";
  }

  if (arquivo.size > TAMANHO_MAXIMO_PDF) {
    return "O PDF precisa ter no máximo 10 MB.";
  }

  return "";
}

// Envia o PDF para a Edge Function e devolve as questões já no formato
// usado pelo formulário de criação de quiz.
export async function gerarQuestoesDoPdf({
  arquivo,
  quantidade = 5,
  alternativas = 5,
  dificuldade = "Médio",
  categoria = "",
  // As subcategorias que já existem nesta matéria. Sem elas cada PDF
  // inventa um rótulo novo ("2ª Guerra", "Segunda Guerra") e o mesmo
  // assunto vira duas linhas no relatório do professor.
  subcategoriasSugeridas = [],
  // Figuras recortadas do PDF (src/lib/figurasPdf.js). A IA devolve, em
  // cada questão, o id da figura que ela usa ("" = nenhuma).
  figuras = [],
}) {
  const problema = validarPdf(arquivo) || (await conferirAssinaturaPdf(arquivo));

  if (problema) {
    throw new Error(problema);
  }

  const pdfBase64 = await lerComoBase64(arquivo);

  const { data, error } = await supabase.functions.invoke("gerar-questoes", {
    body: {
      pdfBase64,
      quantidade,
      alternativas,
      dificuldade,
      categoria,
      subcategoriasSugeridas,
      figuras: figuras.map(({ id, pagina, base64 }) => ({ id, pagina, base64 })),
    },
    timeout: TEMPO_LIMITE_MS,
  });

  if (error) {
    throw new Error(await descreverErro(error, "gerar-questoes"));
  }

  if (data?.erro) {
    throw new Error(data.erro);
  }

  if (!Array.isArray(data?.questoes) || data.questoes.length === 0) {
    throw new Error("Nenhuma questão foi gerada a partir deste PDF.");
  }

  return data.questoes.map((questao) => ({
    pergunta: questao.pergunta,
    alternativas: questao.alternativas,
    correta: questao.correta,
    // Vazios = o formulário deixa a pergunta herdando os valores do quiz.
    dificuldade: questao.dificuldade ?? "",
    subcategoria: questao.subcategoria ?? "",
    // Conteudo para a ordem do quiz (modelo v4): vai ao banco, nao a tela.
    conceito: questao.conceito ?? null,
    dificuldadeIa: Number.isInteger(questao.dificuldade_ia) ? questao.dificuldade_ia : null,
    figura: typeof questao.figura === "string" ? questao.figura : "",
  }));
}
