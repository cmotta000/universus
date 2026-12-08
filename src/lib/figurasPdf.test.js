import { describe, expect, it } from "vitest";
import { caixasDasImagens, figurasPorQuestao, filtrarCaixas } from "./figurasPdf";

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

describe("figurasPorQuestao", () => {
  const linha = (pagina, topo, texto) => ({ pagina, topo, texto });
  const figura = (id, pagina, topo) => ({ id, pagina, topo });

  const linhas = [
    linha(1, 0.05, "Prova de Ciências"),
    linha(1, 0.1, "1. Qual região mais produziu?"),
    linha(1, 0.4, "A) Norte"),
    linha(1, 0.5, "2) Em qual mês faz mais frio?"),
    linha(1, 0.8, "3 - Onde ocorre a fotossíntese?"),
    linha(2, 0.1, "Questão 4: Qual a hipotenusa?"),
    linha(2, 0.9, "Gabarito: 1-C, 2-C, 3-B, 4-B"),
  ];

  it("liga cada figura à questão em cujo trecho ela aparece, mesmo virando a página", () => {
    const mapa = figurasPorQuestao(
      [1, 2, 3, 4],
      linhas,
      [figura("F1", 1, 0.15), figura("F2", 1, 0.55), figura("F3", 2, 0.2)]
    );

    expect([...mapa.entries()]).toEqual([
      [1, "F1"],
      [2, "F2"],
      [4, "F3"],
    ]);
  });

  it("ignora figura antes da primeira questão e fica com uma figura por questão", () => {
    const mapa = figurasPorQuestao(
      [1, 2, 3, 4],
      linhas,
      [figura("F1", 1, 0.0), figura("F2", 1, 0.2), figura("F3", 1, 0.3)]
    );

    expect([...mapa.entries()]).toEqual([[1, "F2"]]);
  });

  it("não confunde o gabarito no fim com o início de uma questão", () => {
    // A questão 3 começa na página 1; o "3-B" do gabarito vem depois da 4.
    const mapa = figurasPorQuestao([1, 2, 3, 4], linhas, [figura("F1", 2, 0.95)]);

    expect([...mapa.entries()]).toEqual([[4, "F1"]]);
  });

  it("sem figuras ou sem linhas, nada é ligado", () => {
    expect(figurasPorQuestao([1, 2], linhas, []).size).toBe(0);
    expect(figurasPorQuestao([1, 2], [], [figura("F1", 1, 0.5)]).size).toBe(0);
  });
});
