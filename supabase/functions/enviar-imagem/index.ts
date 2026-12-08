// supabase/functions/enviar-imagem/index.ts
//
// Recebe uma imagem (base64) do formulario do quiz e devolve a URL publica
// para gravar em perguntas.imagem_url ou alternativas.imagem_url.
// Regras em _shared/imagens.ts: so professor, ate 2 MB, PNG/JPG/GIF/WEBP
// conferidos pelos bytes.

import { base64ParaBytes, gravarImagem, MAX_BYTES_IMAGEM, professorDaRequisicao } from "../_shared/imagens.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ erro: "Método não permitido." }, 405);

  try {
    const professor = await professorDaRequisicao(req);
    if ("erro" in professor) return json({ erro: professor.erro }, professor.status);

    let corpo: { imagemBase64?: unknown };
    try {
      corpo = await req.json();
    } catch {
      return json({ erro: "Corpo da requisição inválido." }, 400);
    }

    if (typeof corpo.imagemBase64 !== "string" || !corpo.imagemBase64) {
      return json({ erro: "Envie a imagem no campo imagemBase64." }, 400);
    }
    // base64 ocupa ~4/3 do arquivo: recusa antes de decodificar algo enorme.
    if (corpo.imagemBase64.length > Math.ceil(MAX_BYTES_IMAGEM * 1.4) + 100) {
      return json({ erro: "Imagem maior que 2 MB." }, 413);
    }

    const bytes = base64ParaBytes(corpo.imagemBase64);
    if (!bytes) return json({ erro: "Imagem em base64 inválida." }, 400);

    const resultado = await gravarImagem(professor.id, bytes);
    if ("erro" in resultado) return json({ erro: resultado.erro }, resultado.status);

    console.log(JSON.stringify({ imagem: "gravada", bytes: bytes.length }));
    return json(resultado);
  } catch (err) {
    console.error("enviar-imagem:", err instanceof Error ? err.message : err);
    return json({ erro: "Não foi possível enviar a imagem agora. Tente de novo." }, 500);
  }
});
