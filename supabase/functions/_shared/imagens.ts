// supabase/functions/_shared/imagens.ts
//
// Imagens das perguntas (migration 20261210120000). O upload nao passa
// por policy de storage em SQL: as migrations rodam como postgres, que nao
// e dono de storage.objects. Quem grava e a function, com a service key,
// depois de conferir o professor e o arquivo.
//
// Caminho gravado: quiz-imagens/<usuario>/<uuid>.<ext>. O banco so aceita
// URLs nesse formato (private.validar_imagem_url).

export const BUCKET = "quiz-imagens";
export const MAX_BYTES_IMAGEM = 2 * 1024 * 1024; // 2 MB

// SVG fica de fora de proposito: e XML com script, servido do mesmo
// dominio do app.
const ASSINATURAS: { ext: string; mime: string; confere: (b: Uint8Array) => boolean }[] = [
  { ext: "png", mime: "image/png", confere: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { ext: "jpg", mime: "image/jpeg", confere: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: "gif", mime: "image/gif", confere: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 },
  {
    ext: "webp",
    mime: "image/webp",
    confere: (b) =>
      b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50,
  },
];

export function tipoDaImagem(bytes: Uint8Array): { ext: string; mime: string } | null {
  if (bytes.length < 12) return null;
  const achado = ASSINATURAS.find((a) => a.confere(bytes));
  return achado ? { ext: achado.ext, mime: achado.mime } : null;
}

export function base64ParaBytes(b64: string): Uint8Array | null {
  try {
    const limpo = b64.replace(/^data:[^;]+;base64,/, "").replace(/\s/g, "");
    const bin = atob(limpo);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function ambiente() {
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const publica = Deno.env.get("SUPABASE_PUBLIC_URL") || url;
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const servico = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !anon || !servico) throw new Error("Servidor sem SUPABASE_URL ou chaves.");
  return { url, publica: publica.replace(/\/+$/, ""), anon, servico };
}

// O gateway ja exige um JWT valido, mas a anon key tambem e um JWT. Aqui
// fica a regra de negocio: so professor logado envia imagem.
export async function professorDaRequisicao(
  req: Request,
): Promise<{ id: string } | { erro: string; status: number }> {
  const { url, anon, servico } = ambiente();
  const autorizacao = req.headers.get("Authorization") ?? "";

  const r = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: anon, Authorization: autorizacao },
  });
  if (!r.ok) return { erro: "Entre na sua conta de professor para enviar imagens.", status: 401 };

  const usuario = await r.json();
  const id = typeof usuario?.id === "string" ? usuario.id : "";
  if (!/^[0-9a-f-]{36}$/.test(id)) return { erro: "Sessão inválida.", status: 401 };

  const p = await fetch(`${url}/rest/v1/profiles?id=eq.${id}&select=role`, {
    headers: { apikey: servico, Authorization: `Bearer ${servico}` },
  });
  const perfis = p.ok ? await p.json() : [];
  if (perfis?.[0]?.role !== "professor") {
    return { erro: "Apenas professores podem enviar imagens.", status: 403 };
  }

  return { id };
}

let bucketPronto = false;

// Cria o bucket publico na primeira vez. Idempotente: "ja existe" conta
// como sucesso, entao serve tambem para uma stack nova (CI, PC de colega).
async function garantirBucket() {
  if (bucketPronto) return;
  const { url, servico } = ambiente();

  const r = await fetch(`${url}/storage/v1/bucket`, {
    method: "POST",
    headers: { apikey: servico, Authorization: `Bearer ${servico}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      id: BUCKET,
      name: BUCKET,
      public: true,
      file_size_limit: MAX_BYTES_IMAGEM,
      allowed_mime_types: ASSINATURAS.map((a) => a.mime),
    }),
  });

  if (!r.ok) {
    const corpo = await r.text();
    if (!/already exists|Duplicate|409/i.test(corpo) && r.status !== 409) {
      throw new Error(`Falha ao preparar o armazenamento de imagens (HTTP ${r.status}).`);
    }
  }
  bucketPronto = true;
}

// Grava a imagem e devolve a URL publica. Confere tamanho e tipo pelos
// bytes (a extensao e o Content-Type do navegador nao valem nada).
export async function gravarImagem(
  usuarioId: string,
  bytes: Uint8Array,
): Promise<{ url: string } | { erro: string; status: number }> {
  if (bytes.length === 0) return { erro: "Imagem vazia.", status: 400 };
  if (bytes.length > MAX_BYTES_IMAGEM) return { erro: "Imagem maior que 2 MB.", status: 413 };

  const tipo = tipoDaImagem(bytes);
  if (!tipo) return { erro: "Formato não aceito. Use PNG, JPG, GIF ou WEBP.", status: 415 };

  await garantirBucket();
  const { url, publica, servico } = ambiente();
  const caminho = `${usuarioId}/${crypto.randomUUID()}.${tipo.ext}`;

  const r = await fetch(`${url}/storage/v1/object/${BUCKET}/${caminho}`, {
    method: "POST",
    headers: {
      apikey: servico,
      Authorization: `Bearer ${servico}`,
      "Content-Type": tipo.mime,
      "Cache-Control": "max-age=31536000",
      "x-upsert": "false",
    },
    body: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: tipo.mime }),
  });

  if (!r.ok) return { erro: `Falha ao gravar a imagem (HTTP ${r.status}).`, status: 502 };

  return { url: `${publica}/storage/v1/object/public/${BUCKET}/${caminho}` };
}
