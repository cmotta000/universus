import { describe, expect, it } from "vitest";
import { blocosMarkdown, trechosNegrito } from "./markdownSimples";

describe("blocosMarkdown", () => {
  it("separa titulo, paragrafo e listas", () => {
    const b = blocosMarkdown("## Resumo\nA turma foi bem.\nMuito bem.\n\n- Ana: 90%\n- Bia: 40%\n1. Retomar frações");
    expect(b).toEqual([
      { tipo: "h", texto: "Resumo" },
      { tipo: "p", texto: "A turma foi bem. Muito bem." },
      { tipo: "ul", itens: ["Ana: 90%", "Bia: 40%"] },
      { tipo: "ol", itens: ["Retomar frações"] },
    ]);
  });

  it("nao interpreta HTML", () => {
    expect(blocosMarkdown("<img src=x onerror=alert(1)>")).toEqual([
      { tipo: "p", texto: "<img src=x onerror=alert(1)>" },
    ]);
  });
});

describe("trechosNegrito", () => {
  it("marca so o que esta entre **", () => {
    expect(trechosNegrito("a **b** c")).toEqual(["a ", { negrito: "b" }, " c"]);
    expect(trechosNegrito("sem nada")).toEqual(["sem nada"]);
  });
});
