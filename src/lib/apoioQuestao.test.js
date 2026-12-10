import { describe, expect, it } from "vitest";
import { faltaApoio } from "./apoioQuestao";

describe("faltaApoio", () => {
  it("acha o que cita texto ou imagem ausente", () => {
    expect(faltaApoio("Segundo o material, quantos bits do MAC são do fabricante?", false)).toBe("texto");
    expect(faltaApoio("De acordo com a tabela, qual o broadcast da sub-rede 2?", false)).toBe("imagem");
    expect(faltaApoio("Observe a figura e indique a camada.", false)).toBe("imagem");
    expect(faltaApoio("No gráfico abaixo, qual o maior valor?", false)).toBe("imagem");
  });

  it("nao acusa quando o apoio veio ou quando e so vocabulario", () => {
    expect(faltaApoio("Observe a figura e indique a camada.", true)).toBeNull();
    expect(faltaApoio("Qual a função da tabela ARP?", false)).toBeNull();
    expect(faltaApoio("O que a tabela de roteamento armazena?", false)).toBeNull();
    expect(faltaApoio("Qual o valor decimal do hexadecimal 4F6A?", false)).toBeNull();
    expect(
      faltaApoio('De acordo com o texto, "a máscara diz qual parte do endereço é a rede e qual é o host". O que é o host?', false),
    ).toBeNull();
  });
});
