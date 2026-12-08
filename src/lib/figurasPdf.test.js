import { describe, expect, it } from "vitest";
import { caixasDasImagens, filtrarCaixas } from "./figurasPdf";

// Códigos falsos: a função só compara com a tabela que recebe.
const OPS = {
  save: 1,
  restore: 2,
  transform: 3,
  paintFormXObjectBegin: 4,
  paintFormXObjectEnd: 5,
  paintImageXObject: 6,
  paintInlineImageXObject: 7,
  paintImageXObjectRepeat: 8,
};

// Página A4 em escala 1: o pdf.js inverte o eixo y (origem no topo).
const VIEWPORT = [1, 0, 0, -1, 0, 842];

const arred = (caixas) =>
  caixas.map((c) => [c.x, c.y, c.largura, c.altura].map(Math.round));

describe("caixasDasImagens", () => {
  it("leva o quadrado unitário da imagem para pixels da página", () => {
    const fn = [OPS.save, OPS.transform, OPS.paintImageXObject, OPS.restore];
    const args = [null, [360, 0, 0, 230, 100, 510], ["img1"], null];

    expect(arred(caixasDasImagens(fn, args, OPS, VIEWPORT))).toEqual([[100, 102, 360, 230]]);
  });

  it("acumula transformações aninhadas e desfaz no restore", () => {
    const fn = [
      OPS.save, OPS.transform, // desloca 100,110
      OPS.save, OPS.transform, OPS.paintImageXObject, OPS.restore,
      OPS.restore,
      OPS.save, OPS.transform, OPS.paintImageXObject, OPS.restore,
    ];
    const args = [
      null, [1, 0, 0, 1, 100, 110],
      null, [300, 0, 0, 228, 0, 0], ["img2"], null,
      null,
      null, [50, 0, 0, 50, 0, 0], ["img3"], null,
    ];

    expect(arred(caixasDasImagens(fn, args, OPS, VIEWPORT))).toEqual([
      [100, 504, 300, 228],
      [0, 792, 50, 50], // sem o deslocamento do primeiro bloco
    ]);
  });

  it("aplica a matriz de um form XObject", () => {
    const fn = [OPS.paintFormXObjectBegin, OPS.transform, OPS.paintImageXObject, OPS.paintFormXObjectEnd];
    const args = [[[1, 0, 0, 1, 200, 300], [0, 0, 1, 1]], [100, 0, 0, 100, 0, 0], ["img"], null];

    expect(arred(caixasDasImagens(fn, args, OPS, VIEWPORT))).toEqual([[200, 442, 100, 100]]);
  });
});

describe("filtrarCaixas", () => {
  const pagina = [595, 842];

  it("descarta ícone, página escaneada inteira e repetidas", () => {
    const caixas = [
      { x: 100, y: 102, largura: 360, altura: 230 }, // figura
      { x: 100, y: 102, largura: 360, altura: 230 }, // mesma, desenhada de novo
      { x: 540, y: 22, largura: 20, altura: 20 }, // ícone
      { x: 0, y: 0, largura: 595, altura: 842 }, // página escaneada
    ];

    expect(filtrarCaixas(caixas, ...pagina)).toEqual([{ x: 100, y: 102, largura: 360, altura: 230 }]);
  });

  it("corta a parte da figura que sai da página", () => {
    const [caixa] = filtrarCaixas([{ x: -50, y: 700, largura: 300, altura: 300 }], ...pagina);

    expect(caixa).toEqual({ x: 0, y: 700, largura: 250, altura: 142 });
  });
});
