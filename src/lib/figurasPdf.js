// src/lib/figurasPdf.js
//
// Acha as figuras de um PDF (fotos, mapas, gráficos salvos como imagem)
// para as questões: no modo "Gerar com IA" a IA escolhe a figura de cada
// questão; no modo "importar" vale a posição (a figura é da questão em
// cujo trecho do PDF ela aparece).
//
// O recorte é feito aqui, com precisão: o pdf.js diz onde cada imagem
// embutida foi desenhada na página. A IA recebe as figuras já recortadas,
// com um rótulo (F1, F2...), e só escolhe qual questão usa qual.
//
// Limite conhecido: gráfico desenhado em vetor (linhas, não imagem) não é
// uma imagem embutida e não aparece aqui. O professor pode anexar à mão.

export const MAX_FIGURAS = 12;

// Abaixo disso é ícone, logotipo ou enfeite; acima, é a página escaneada
// inteira (a figura seria a prova toda).
const LADO_MINIMO = 0.06; // fração da largura/altura da página
const AREA_MINIMA = 0.015;
const AREA_MAXIMA = 0.85;

const LADO_IA = 768; // versão que vai para a IA: só para reconhecer
const LADO_UPLOAD = 1600; // versão que vira a imagem da pergunta

function multiplicar(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function aplicar(m, x, y) {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/**
 * Onde cada imagem embutida foi desenhada, em pixels do viewport.
 * Função pura: recebe a lista de operações do pdf.js
 * (`page.getOperatorList()`), a tabela `OPS` e `viewport.transform`.
 *
 * Toda imagem do PDF é desenhada no quadrado unitário [0,1]x[0,1]
 * transformado pela matriz corrente (CTM); a caixa é esse quadrado
 * levado para a tela.
 *
 * @returns {{x: number, y: number, largura: number, altura: number}[]}
 */
export function caixasDasImagens(fnArray, argsArray, OPS, transformViewport) {
  let ctm = [1, 0, 0, 1, 0, 0];
  const pilha = [];
  const caixas = [];

  for (let i = 0; i < fnArray.length; i += 1) {
    const fn = fnArray[i];
    const args = argsArray[i];

    if (fn === OPS.save) {
      pilha.push(ctm);
    } else if (fn === OPS.restore) {
      ctm = pilha.pop() ?? ctm;
    } else if (fn === OPS.transform) {
      ctm = multiplicar(ctm, args);
    } else if (fn === OPS.paintFormXObjectBegin) {
      // Um "form" é um desenho reaproveitável com matriz própria.
      pilha.push(ctm);
      if (Array.isArray(args?.[0]) && args[0].length === 6) {
        ctm = multiplicar(ctm, args[0]);
      }
    } else if (fn === OPS.paintFormXObjectEnd) {
      ctm = pilha.pop() ?? ctm;
    } else if (
      fn === OPS.paintImageXObject ||
      fn === OPS.paintInlineImageXObject ||
      fn === OPS.paintImageXObjectRepeat
    ) {
      const m = multiplicar(transformViewport, ctm);
      const cantos = [
        aplicar(m, 0, 0),
        aplicar(m, 1, 0),
        aplicar(m, 0, 1),
        aplicar(m, 1, 1),
      ];
      const xs = cantos.map((c) => c[0]);
      const ys = cantos.map((c) => c[1]);
      const x = Math.min(...xs);
      const y = Math.min(...ys);

      caixas.push({
        x,
        y,
        largura: Math.max(...xs) - x,
        altura: Math.max(...ys) - y,
      });
    }
  }

  return caixas;
}

/**
 * Fica só com o que parece figura de verdade e tira repetidas (a mesma
 * imagem desenhada duas vezes no mesmo lugar). Corta as caixas na página.
 */
export function filtrarCaixas(caixas, larguraPagina, alturaPagina) {
  const areaPagina = larguraPagina * alturaPagina;
  const boas = [];

  for (const bruta of caixas) {
    const x = Math.max(0, bruta.x);
    const y = Math.max(0, bruta.y);
    const largura = Math.min(larguraPagina, bruta.x + bruta.largura) - x;
    const altura = Math.min(alturaPagina, bruta.y + bruta.altura) - y;

    if (largura <= 0 || altura <= 0) continue;

    const area = (largura * altura) / areaPagina;

    if (
      largura / larguraPagina < LADO_MINIMO ||
      altura / alturaPagina < LADO_MINIMO ||
      area < AREA_MINIMA ||
      area > AREA_MAXIMA
    ) {
      continue;
    }

    const repetida = boas.some(
      (b) =>
        Math.abs(b.x - x) < 3 &&
        Math.abs(b.y - y) < 3 &&
        Math.abs(b.largura - largura) < 3 &&
        Math.abs(b.altura - altura) < 3
    );

    if (!repetida) boas.push({ x, y, largura, altura });
  }

  return boas;
}

function recortar(canvasPagina, caixa, ladoMaximo) {
  const escala = Math.min(1, ladoMaximo / Math.max(caixa.largura, caixa.altura));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(caixa.largura * escala));
  canvas.height = Math.max(1, Math.round(caixa.altura * escala));

  const ctx = canvas.getContext("2d");
  // Fundo branco: imagem com transparência vira preto em JPEG/WEBP.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(
    canvasPagina,
    caixa.x,
    caixa.y,
    caixa.largura,
    caixa.altura,
    0,
    0,
    canvas.width,
    canvas.height
  );

  return canvas;
}

function paraBlob(canvas, tipo, qualidade) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Falha ao recortar a figura."))),
      tipo,
      qualidade
    );
  });
}

function paraBase64(blob) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).replace(/^data:[^;]+;base64,/, ""));
    leitor.onerror = () => reject(new Error("Falha ao ler a figura."));
    leitor.readAsDataURL(blob);
  });
}

// Número que abre uma questão: "1.", "02)", "3 -", "Questão 4".
// Mesmo cabeçalho do leitor de questões (questoesPdf.js): "Questão 4"
// (pontuação opcional) ou "4." (número com pontuação, sem casas decimais).
const RE_INICIO_QUESTAO = /^(?:quest[ãa]o\s*(?:n[º°o.]\s*)?0*(\d{1,3})(?!\d)|0*(\d{1,3})\s*[.)\-–—:](?!\d))/i;

/**
 * Liga cada figura à questão em cujo trecho do PDF ela aparece. Função pura.
 *
 * A questão N "começa" na primeira linha que abre com o número N depois do
 * começo da questão anterior (assim um "1-C" do gabarito no fim não conta).
 * A figura é da última questão que começou antes dela; figura antes da
 * primeira questão (capa, texto de apoio) fica de fora. Cada questão fica
 * com uma figura só, a primeira.
 *
 * @param {number[]} numeros números das questões, na ordem do PDF
 * @param {{pagina: number, topo: number, texto: string}[]} linhas
 * @param {{id: string, pagina: number, topo: number}[]} figuras
 * @returns {Map<number, string>} número da questão -> id da figura
 */
export function figurasPorQuestao(numeros, linhas, figuras) {
  const antes = (a, b) => a.pagina < b.pagina || (a.pagina === b.pagina && a.topo <= b.topo);
  const ordenadas = [...linhas].sort((a, b) => a.pagina - b.pagina || a.topo - b.topo);

  const inicios = [];
  let cursor = 0;
  for (const numero of numeros) {
    const achada = ordenadas.findIndex((linha, i) => {
      if (i < cursor) return false;
      const m = RE_INICIO_QUESTAO.exec(linha.texto.trim());
      return m && Number(m[1] ?? m[2]) === numero;
    });
    if (achada === -1) continue;
    inicios.push({ numero, ...ordenadas[achada] });
    cursor = achada + 1;
  }

  const resultado = new Map();
  for (const figura of [...figuras].sort((a, b) => a.pagina - b.pagina || a.topo - b.topo)) {
    const dona = inicios.filter((inicio) => antes(inicio, figura)).at(-1);
    if (dona && !resultado.has(dona.numero)) resultado.set(dona.numero, figura.id);
  }
  return resultado;
}

// Linhas de texto da página com a altura relativa (0 = topo), para saber
// onde cada questão começa.
function linhasComPosicao(itens, alturaPagina, pagina) {
  const porAltura = new Map();
  for (const item of itens) {
    if (!item.str || !item.str.trim()) continue;
    const y = Math.round(item.transform[5]);
    if (!porAltura.has(y)) porAltura.set(y, []);
    porAltura.get(y).push({ x: item.transform[4], texto: item.str });
  }
  return [...porAltura.entries()].map(([y, pedacos]) => ({
    pagina,
    topo: 1 - y / alturaPagina,
    texto: pedacos
      .sort((a, b) => a.x - b.x)
      .map((p) => p.texto)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim(),
  }));
}

/**
 * Lê as figuras do PDF e as linhas de texto com posição, no navegador.
 *
 * @param {File} arquivo
 * @returns {Promise<{
 *   figuras: {id: string, pagina: number, topo: number, base64: string, imagem: Blob}[],
 *   linhas: {pagina: number, topo: number, texto: string}[]
 * }>}
 *   `base64` (JPEG pequeno) vai para a IA; `imagem` (WEBP até 1600 px)
 *   é o que sobe se alguma questão usar a figura.
 */
export async function lerFigurasDoPdf(arquivo, { maximo = MAX_FIGURAS } = {}) {
  const pdfjs = await import("pdfjs-dist/build/pdf.mjs");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const tarefa = pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) });
  const documento = await tarefa.promise;
  const figuras = [];
  const linhas = [];

  try {
    for (let numero = 1; numero <= documento.numPages; numero += 1) {
      const pagina = await documento.getPage(numero);
      const base = pagina.getViewport({ scale: 1 });

      linhas.push(
        ...linhasComPosicao((await pagina.getTextContent()).items, base.height, numero)
      );

      if (figuras.length >= maximo) {
        pagina.cleanup();
        continue;
      }

      // Escala que deixa a página com ~2000 px de largura: o recorte de uma
      // figura de meia página ainda sai com ~1000 px.
      const viewport = pagina.getViewport({ scale: Math.min(3, 2000 / base.width) });

      const operacoes = await pagina.getOperatorList();
      const caixas = filtrarCaixas(
        caixasDasImagens(operacoes.fnArray, operacoes.argsArray, pdfjs.OPS, viewport.transform),
        viewport.width,
        viewport.height
      );

      if (caixas.length > 0) {
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await pagina.render({ canvas, canvasContext: canvas.getContext("2d"), viewport }).promise;

        for (const caixa of caixas) {
          if (figuras.length >= maximo) break;

          const paraIa = await paraBlob(recortar(canvas, caixa, LADO_IA), "image/jpeg", 0.8);
          const imagem = await paraBlob(recortar(canvas, caixa, LADO_UPLOAD), "image/webp", 0.88);

          figuras.push({
            id: `F${figuras.length + 1}`,
            pagina: numero,
            topo: caixa.y / viewport.height,
            base64: await paraBase64(paraIa),
            imagem,
          });
        }
      }

      pagina.cleanup();
    }
  } finally {
    await tarefa.destroy();
  }

  return { figuras, linhas };
}

/** Só as figuras (modo "Gerar com IA"). */
export async function extrairFigurasDoPdf(arquivo, opcoes) {
  return (await lerFigurasDoPdf(arquivo, opcoes)).figuras;
}
