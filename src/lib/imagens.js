// src/lib/imagens.js
//
// Upload das imagens das perguntas e das alternativas (Edge Function
// enviar-imagem; regras em supabase/functions/_shared/imagens.ts).
//
// Foto de celular passa fácil de 2 MB, então a imagem é reduzida aqui
// antes de subir: no máximo 1600 px no lado maior, em WEBP. GIF sobe como
// está para não perder a animação.

import { supabase } from "./supabaseClient";
import { descreverErro } from "./erroEdgeFunction";

export const MAX_BYTES_IMAGEM = 2 * 1024 * 1024;
export const TIPOS_ACEITOS = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const LADO_MAXIMO = 1600;
const TEMPO_LIMITE_MS = 60_000;

function lerComoDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result));
    leitor.onerror = () => reject(new Error("Não foi possível ler a imagem."));
    leitor.readAsDataURL(blob);
  });
}

function carregarImagem(arquivo) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("O arquivo não parece ser uma imagem válida."));
    };
    img.src = url;
  });
}

// Devolve o próprio arquivo se ele já cabe; senão, uma versão reduzida.
export async function prepararImagem(arquivo) {
  if (!TIPOS_ACEITOS.includes(arquivo.type)) {
    throw new Error("Formato não aceito. Use PNG, JPG, GIF ou WEBP.");
  }

  if (arquivo.type === "image/gif") {
    if (arquivo.size > MAX_BYTES_IMAGEM) throw new Error("GIF maior que 2 MB.");
    return arquivo;
  }

  const img = await carregarImagem(arquivo);
  const maior = Math.max(img.naturalWidth, img.naturalHeight);

  if (maior <= LADO_MAXIMO && arquivo.size <= MAX_BYTES_IMAGEM) return arquivo;

  const escala = Math.min(1, LADO_MAXIMO / maior);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * escala);
  canvas.height = Math.round(img.naturalHeight * escala);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);

  for (const qualidade of [0.85, 0.7, 0.5]) {
    const blob = await new Promise((r) => canvas.toBlob(r, "image/webp", qualidade));
    if (blob && blob.size <= MAX_BYTES_IMAGEM) return blob;
  }

  throw new Error("Imagem grande demais mesmo depois de reduzida.");
}

// Sobe a imagem e devolve a URL pública. Lança Error com mensagem pronta
// para mostrar ao professor.
export async function enviarImagem(arquivo) {
  const pronta = await prepararImagem(arquivo);
  const imagemBase64 = await lerComoDataUrl(pronta);

  const { data, error } = await supabase.functions.invoke("enviar-imagem", {
    body: { imagemBase64 },
    timeout: TEMPO_LIMITE_MS,
  });

  if (error) {
    // A function responde {erro} com a causa (tamanho, formato, papel);
    // ela explica melhor que a mensagem genérica por status HTTP.
    const resposta = error.context;
    let motivo = "";
    if (typeof resposta?.clone === "function") {
      motivo = await resposta
        .clone()
        .json()
        .then(
          (corpo) => corpo?.erro ?? "",
          () => ""
        );
    }
    throw new Error(motivo || (await descreverErro(error, "enviar-imagem")));
  }
  if (data?.erro) throw new Error(data.erro);
  if (!data?.url) throw new Error("O servidor não devolveu o endereço da imagem.");

  return data.url;
}
