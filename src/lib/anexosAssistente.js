// src/lib/anexosAssistente.js
//
// Funcoes puras para os anexos do assistente (graficos e planilhas).
// Sem dependencias: testaveis na CI sem variaveis de ambiente.

// Paleta categorica para fundo escuro, na ordem fixa (validada contra o
// fundo do app: CVD e contraste ok). Cor segue a serie, nunca a posicao.
export const CORES_SERIES = ["#338ced", "#e76624", "#00a888", "#d28e05"];

export function formatarNumero(valor, unidade = "") {
  if (valor === null || valor === undefined || Number.isNaN(valor)) return "—";
  const texto = Number.isInteger(valor)
    ? valor.toLocaleString("pt-BR")
    : valor.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  return unidade === "%" ? `${texto}%` : texto;
}

// Teto do eixo: 100 para porcentagem; senao um numero "redondo" acima do maximo.
export function tetoDoEixo(series, unidade = "") {
  const max = Math.max(0, ...series.flatMap((s) => s.valores.filter((v) => typeof v === "number")));
  if (unidade === "%") return Math.max(100, max);
  if (max <= 0) return 1;
  const ordem = 10 ** Math.floor(Math.log10(max));
  const passo = [1, 2, 2.5, 5, 10].map((m) => m * ordem).find((p) => p >= max / 4) ?? ordem * 10;
  return Math.ceil(max / passo) * passo;
}

// CSV para o Excel em portugues: separador ";", decimal com virgula, BOM
// UTF-8 (acentos certos) e aspas quando preciso.
export function paraCsv(colunas, linhas) {
  const celula = (v) => {
    if (v === null || v === undefined) return "";
    let t = typeof v === "number" ? String(v).replace(".", ",") : typeof v === "boolean" ? (v ? "sim" : "não") : String(v);
    // Evita que o Excel execute formula vinda de texto ("=", "+", "-", "@").
    if (typeof v === "string" && /^[=+\-@]/.test(t)) t = `'${t}`;
    return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const corpo = [colunas.map((c) => celula(c.nome)).join(";"), ...linhas.map((l) => l.map(celula).join(";"))];
  return "\uFEFF" + corpo.join("\r\n");
}

export function baixarCsv(nomeArquivo, colunas, linhas) {
  const blob = new Blob([paraCsv(colunas, linhas)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${nomeArquivo || "planilha"}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
