import { describe, expect, it } from "vitest";
import { formatarNumero, paraCsv, tetoDoEixo } from "./anexosAssistente";

describe("paraCsv", () => {
  it("gera CSV para o Excel em portugues", () => {
    const csv = paraCsv(
      [{ nome: "Aluno" }, { nome: "Tempo (s)" }, { nome: "Terminou" }],
      [["Ana; Maria", 3.5, true], ['Bia "B"', 2, false], ["=SOMA(A1)", null, null]],
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv.slice(1).split("\r\n")).toEqual([
      "Aluno;Tempo (s);Terminou",
      '"Ana; Maria";3,5;sim',
      '"Bia ""B""";2;não',
      "'=SOMA(A1);;",
    ]);
  });
});

describe("tetoDoEixo", () => {
  it("porcentagem vai a 100; contagem arredonda para cima", () => {
    expect(tetoDoEixo([{ valores: [40, 70] }], "%")).toBe(100);
    expect(tetoDoEixo([{ valores: [3, 17, null] }])).toBe(20);
    expect(tetoDoEixo([{ valores: [0] }])).toBe(1);
  });
});

describe("formatarNumero", () => {
  it("formata em pt-BR", () => {
    expect(formatarNumero(1234)).toBe("1.234");
    expect(formatarNumero(2.55, "")).toBe("2,6");
    expect(formatarNumero(70, "%")).toBe("70%");
    expect(formatarNumero(null)).toBe("—");
  });
});
