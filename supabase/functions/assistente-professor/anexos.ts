// supabase/functions/assistente-professor/anexos.ts
//
// Graficos e planilhas do assistente, montados a partir do resultado REAL
// de uma consulta (nunca de numeros digitados pela IA). Sem Deno nem rede:
// testavel com node (ver anexos.test.mjs).

const MAX_LINHAS_TABELA = 5000;
const MAX_PONTOS_GRAFICO = 40;
// Resultado grande vai resumido para a IA (o anexo usa o resultado inteiro).
const MAX_CARACTERES_PARA_IA = 14_000;

type Linha = Record<string, unknown>;
type Coluna = { campo: string; nome: string };
export type Anexo =
  | { tipo: "grafico"; grafico: "barras" | "linha"; titulo: string; unidade: string;
      rotulos: string[]; series: { nome: string; valores: (number | null)[] }[] }
  | { tipo: "tabela"; titulo: string; arquivo: string; colunas: Coluna[]; linhas: unknown[][]; total: number };

// A lista de linhas de um resultado: ele mesmo, ou a chave `lista` dele.
export function linhasDe(resultado: unknown, lista?: unknown): Linha[] {
  let alvo = resultado;
  if (!Array.isArray(alvo) && alvo && typeof alvo === "object") {
    const obj = alvo as Record<string, unknown>;
    const chave = typeof lista === "string" && lista in obj
      ? lista
      : Object.keys(obj).find((k) => Array.isArray(obj[k]) && (obj[k] as unknown[]).length) ??
        Object.keys(obj).find((k) => Array.isArray(obj[k]));
    alvo = chave ? obj[chave] : null;
  }
  if (!Array.isArray(alvo)) throw new Error("Essa consulta não tem uma lista para usar. Informe 'lista'.");
  return alvo.filter((l) => l && typeof l === "object" && !Array.isArray(l)) as Linha[];
}

const simples = (v: unknown) => v === null || ["string", "number", "boolean"].includes(typeof v);
const nomeLegivel = (campo: string) => campo.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export function montarGrafico(resultado: unknown, e: Record<string, unknown>): Anexo {
  const linhas = linhasDe(resultado, e.lista);
  if (!linhas.length) throw new Error("A consulta voltou vazia: não há o que desenhar.");
  const rotulo = String(e.rotulo ?? "");
  if (!(rotulo in linhas[0])) throw new Error(`Campo de rótulo '${rotulo}' não existe. Campos: ${Object.keys(linhas[0]).join(", ")}`);
  const valores = (Array.isArray(e.valores) ? e.valores : []).slice(0, 4) as { campo?: string; nome?: string }[];
  if (!valores.length) throw new Error("Informe de 1 a 4 campos em 'valores'.");
  for (const v of valores) {
    if (!v?.campo || !linhas.some((l) => typeof l[v.campo!] === "number")) {
      throw new Error(`Campo '${v?.campo}' não é numérico nesta consulta.`);
    }
  }
  const limite = Math.min(Math.max(Number(e.limite) || 20, 2), MAX_PONTOS_GRAFICO);
  const usadas = linhas.slice(0, limite);
  return {
    tipo: "grafico",
    grafico: e.tipo === "linha" ? "linha" : "barras",
    titulo: String(e.titulo ?? "").slice(0, 120) || "Gráfico",
    unidade: e.unidade === "%" ? "%" : "",
    rotulos: usadas.map((l) => String(l[rotulo] ?? "—").slice(0, 40)),
    series: valores.map((v) => ({
      nome: String(v.nome || nomeLegivel(v.campo!)).slice(0, 40),
      valores: usadas.map((l) => (typeof l[v.campo!] === "number" ? (l[v.campo!] as number) : null)),
    })),
  };
}

export function montarTabela(resultado: unknown, e: Record<string, unknown>): Anexo {
  const linhas = linhasDe(resultado, e.lista);
  const campos = new Set(linhas.flatMap((l) => Object.keys(l)));
  let colunas: Coluna[] = (Array.isArray(e.colunas) ? e.colunas : [])
    .filter((c): c is { campo: string; nome?: string } => typeof c?.campo === "string" && campos.has(c.campo))
    .map((c) => ({ campo: c.campo, nome: String(c.nome || nomeLegivel(c.campo)).slice(0, 40) }));
  if (!colunas.length) {
    colunas = [...campos]
      .filter((c) => !c.endsWith("_id") && linhas.every((l) => simples(l[c] ?? null)))
      .map((c) => ({ campo: c, nome: nomeLegivel(c) }));
  }
  if (!colunas.length) throw new Error("Nenhuma coluna simples para a planilha.");
  const arquivo = String(e.arquivo || e.titulo || "planilha")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "planilha";
  return {
    tipo: "tabela",
    titulo: String(e.titulo ?? "").slice(0, 120) || "Planilha",
    arquivo,
    colunas,
    linhas: linhas.slice(0, MAX_LINHAS_TABELA).map((l) => colunas.map((c) => (simples(l[c.campo] ?? null) ? l[c.campo] ?? null : JSON.stringify(l[c.campo])))),
    total: linhas.length,
  };
}

// O que a IA ve de um resultado: tudo se for pequeno; senao, as primeiras
// linhas de cada lista e o total.
export function paraIA(consultaId: string, dado: unknown): string {
  const inteiro = JSON.stringify({ consulta_id: consultaId, dados: dado });
  if (inteiro.length <= MAX_CARACTERES_PARA_IA) return inteiro;
  const cortar = (v: unknown) =>
    Array.isArray(v) ? { total_de_linhas: v.length, primeiras_20: v.slice(0, 20), aviso: "lista cortada para a conversa; gráfico e planilha usam todas as linhas" } : v;
  const resumo = Array.isArray(dado)
    ? cortar(dado)
    : dado && typeof dado === "object"
      ? Object.fromEntries(Object.entries(dado as Record<string, unknown>).map(([k, v]) => [k, cortar(v)]))
      : dado;
  return JSON.stringify({ consulta_id: consultaId, dados: resumo }).slice(0, MAX_CARACTERES_PARA_IA * 2);
}
