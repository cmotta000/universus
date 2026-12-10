// supabase/functions/_shared/calibracao.ts
//
// "Treino" da classificacao da IA pelos dados reais. A dificuldade que a IA
// da (dificuldade_ia, 0-100) entra na previsao do modelo de ordem; se ela
// erra a regua, a previsao erra junto. Antes de classificar, as funcoes
// buscam por conceito a taxa REAL de erro dos alunos (public.calibracao_conteudo)
// e mandam no pedido, ao lado do que a IA tinha estimado.
//
// Falha aqui nunca derruba a geracao: sem calibracao, segue sem ela.

type Linha = {
  conceito: string;
  subcategoria: string | null;
  respostas: number;
  taxa_erro: number;
  dificuldade_ia_media: number | null;
};

// `autorizacao`: o "Bearer ..." de quem chamou (professor) ou o da chave
// de servico. A RPC confere o papel.
export async function buscarCalibracao(autorizacao: string | null, categoria: string): Promise<Linha[]> {
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !autorizacao) return [];
  try {
    const resp = await fetch(`${url}/rest/v1/rpc/calibracao_conteudo`, {
      method: "POST",
      headers: { apikey: anon, Authorization: autorizacao, "Content-Type": "application/json" },
      body: JSON.stringify({ p_categoria: categoria || null, p_limite: 25 }),
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) return [];
    const linhas = await resp.json();
    return Array.isArray(linhas) ? linhas : [];
  } catch {
    return [];
  }
}

export function instrucaoCalibracao(linhas: Linha[]): string {
  if (!linhas.length) return "";
  return [
    "Calibracao pelos dados reais (respostas dos alunos neste sistema). Para cada conceito: a % real de alunos",
    "que ERRAM e a dificuldade_ia media que voce deu antes. Use como regua: questao do mesmo conceito e do mesmo",
    "tipo deve receber dificuldade_ia perto da % real; se voce costumava subestimar/superestimar, corrija.",
    ...linhas.map((l) =>
      `- ${l.conceito}${l.subcategoria ? ` (${l.subcategoria})` : ""}: erro real ${l.taxa_erro}% em ${l.respostas} respostas` +
      (l.dificuldade_ia_media != null ? `; voce tinha dado ${l.dificuldade_ia_media}` : "")
    ),
  ].join("\n");
}
