// src/lib/markdownSimples.js
//
// Sem dependencias (nem Supabase): testavel na CI sem variaveis de ambiente.

// Markdown minimo (titulos, listas, paragrafos, **negrito**) em blocos,
// para a tela montar com React sem HTML cru vindo da IA.
export function blocosMarkdown(texto) {
  const blocos = [];
  let lista = null;
  let paragrafo = [];
  const fecharParagrafo = () => {
    if (paragrafo.length) blocos.push({ tipo: "p", texto: paragrafo.join(" ") });
    paragrafo = [];
  };
  for (const bruta of String(texto ?? "").split(/\r?\n/)) {
    const linha = bruta.trim();
    const titulo = linha.match(/^#{1,6}\s+(.*)$/);
    const ul = linha.match(/^[-*•]\s+(.*)$/);
    const ol = linha.match(/^\d+[.)]\s+(.*)$/);
    if (ul || ol) {
      fecharParagrafo();
      const tipo = ul ? "ul" : "ol";
      if (!lista || lista.tipo !== tipo) {
        lista = { tipo, itens: [] };
        blocos.push(lista);
      }
      lista.itens.push((ul ?? ol)[1]);
      continue;
    }
    lista = null;
    if (!linha) {
      fecharParagrafo();
    } else if (titulo) {
      fecharParagrafo();
      blocos.push({ tipo: "h", texto: titulo[1] });
    } else {
      paragrafo.push(linha);
    }
  }
  fecharParagrafo();
  return blocos;
}

// "a **b** c" -> ["a ", { negrito: "b" }, " c"]
export function trechosNegrito(texto) {
  return String(texto ?? "")
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((t) => (t.startsWith("**") && t.endsWith("**") && t.length > 4 ? { negrito: t.slice(2, -2) } : t));
}
