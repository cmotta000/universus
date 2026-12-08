// Parser de questões do PDF (src/lib/questoesPdf.js).
//
// A fixture é o texto que o pdf.js + remontarLinhas extraem de
// docs/adr/005-dados-teste/questionario_modelo_osi_15_questoes.pdf:
// 15 questões, uma "FOLHA DE RESPOSTAS" em branco e o gabarito numa página
// separada com o cabeçalho "GABARITO – USO DO INSTRUTOR".
import { describe, expect, it } from "vitest";
import { parsearQuestoes } from "./questoesPdf";
import textoOsi from "./__fixtures__/questionario-osi-15.txt?raw";

// Prova curta usada nos formatos abaixo: a certa é B, C, A.
const CORPO = [
  "1. Capital do Brasil?",
  "a) Rio de Janeiro",
  "b) Brasília",
  "c) Salvador",
  "2. Quanto é 2 + 2?",
  "a) 3",
  "b) 5",
  "c) 4",
  "3. Cor do céu limpo?",
  "a) Azul",
  "b) Verde",
  "c) Roxo",
].join("\n");

const letras = (texto) =>
  parsearQuestoes(texto).questoes.map((q) => (q.correta === null ? "?" : "ABCDE"[q.correta])).join("");

describe("parsearQuestoes: questionário OSI (PDF real)", () => {
  it("lê as 15 questões com o gabarito da última página", () => {
    const { questoes, avisos } = parsearQuestoes(textoOsi);

    expect(questoes).toHaveLength(15);
    expect(avisos).toEqual([]);
    expect(letras(textoOsi)).toBe("BCBBABCABABCABC");
  });

  it("a folha de respostas em branco não vira continuação da última alternativa", () => {
    const ultima = parsearQuestoes(textoOsi).questoes.at(-1);

    expect(ultima.numero).toBe(15);
    expect(ultima.alternativas).toEqual(["Aplicação.", "Transporte.", "Física.", "Sessão."]);
  });

  it("junta enunciado quebrado em duas linhas", () => {
    expect(parsearQuestoes(textoOsi).questoes[9].pergunta).toBe(
      "Qual camada oferece serviços de rede diretamente utilizados por aplicações, como navegação web e transferência de arquivos?"
    );
  });
});

describe("parsearQuestoes: gabarito em bloco, em qualquer formato", () => {
  it.each([
    ["cabeçalho simples, um por linha", "Gabarito\n1-B\n2-C\n3-A"],
    ["cabeçalho com complemento", "GABARITO – USO DO INSTRUTOR\n1) B 2) C 3) A"],
    ["na mesma linha do cabeçalho", "Gabarito: 1-B, 2-C, 3-A"],
    ["'Respostas corretas' + tabela", "Respostas corretas\nQuestão Resposta\n1 B\n2 C\n3 A"],
    ["letra entre parênteses", "Gabarito oficial\n01 – (B)\n02 – (C)\n03 – (A)"],
    ["Q1: B", "Chave de respostas\nQ1: B Q2: C Q3: A"],
    ["'Questão 1 – letra B'", "Gabarito\nQuestão 1 – letra B\nQuestão 2 – letra C\nQuestão 3 – letra A"],
    ["tabela horizontal", "GABARITO\nQuestão | 1 | 2 | 3\nResposta | B | C | A"],
    ["só as letras, em ordem", "Gabarito\nB C A"],
    ["minúsculas", "gabarito\n1-b 2-c 3-a"],
    ["sem cabeçalho, no fim", "1-B 2-C 3-A"],
  ])("%s", (_, gabarito) => {
    const { questoes, avisos } = parsearQuestoes(`${CORPO}\n${gabarito}`);

    expect(letras(`${CORPO}\n${gabarito}`)).toBe("BCA");
    expect(avisos).toEqual([]);
    // O gabarito nunca vira texto de alternativa.
    expect(questoes[2].alternativas).toEqual(["Azul", "Verde", "Roxo"]);
  });
});

describe("parsearQuestoes: resposta junto da questão", () => {
  const umaQuestao = (resposta) =>
    `1. Capital do Brasil?\na) Rio de Janeiro\nb) Brasília\nc) Salvador\n${resposta}`;

  it.each([
    "Resposta: B",
    "Resposta correta: (B)",
    "Gabarito - B",
    "R: B",
    "Letra B",
    "Alternativa correta: B) Brasília",
    "Resposta correta é a letra B",
    "Opção correta = b",
    "Answer: B",
    "Resposta: Brasília",
    "Gabarito: brasilia",
  ])("%s", (resposta) => {
    const { questoes } = parsearQuestoes(umaQuestao(resposta));

    expect(questoes[0].correta).toBe(1);
    expect(questoes[0].alternativas).toEqual(["Rio de Janeiro", "Brasília", "Salvador"]);
  });
});

describe("parsearQuestoes: alternativa marcada", () => {
  it.each([
    ["asterisco antes", "*b) Brasília"],
    ["asterisco depois", "b) Brasília *"],
    ["(X) antes", "(X) b) Brasília"],
    ["[x] antes", "[x] b) Brasília"],
    ["(X) depois", "b) Brasília (X)"],
    ["✓ depois", "b) Brasília ✓"],
    ["(correta) depois", "b) Brasília (correta)"],
  ])("%s", (_, linhaB) => {
    const texto = `1. Capital do Brasil?\n( ) a) Rio de Janeiro\n${linhaB}\n( ) c) Salvador`;
    const { questoes } = parsearQuestoes(texto);

    expect(questoes[0].correta).toBe(1);
    expect(questoes[0].alternativas[1]).toBe("Brasília");
  });
});

describe("parsearQuestoes: o que não pode virar resposta", () => {
  it("enunciado que começa com 'Respostas' não é gabarito", () => {
    const texto = "1. Sobre o sistema imune:\nRespostas imunes inatas sao\na) rapidas\nb) lentas\nResposta: A";
    const { questoes } = parsearQuestoes(texto);

    expect(questoes).toHaveLength(1);
    expect(questoes[0].pergunta).toContain("Respostas imunes inatas");
    expect(questoes[0].correta).toBe(0);
  });

  it("'Alternativa correta: a camada física' é texto, não a letra A", () => {
    const texto = "1. Onde ficam os bits?\na) Rede\nb) Transporte\nc) Física\nAlternativa correta: a camada física";

    expect(parsearQuestoes(texto).questoes[0].correta).toBe(2);
  });

  it("sem resposta em lugar nenhum: avisa e deixa para o professor", () => {
    const { questoes, avisos } = parsearQuestoes(CORPO);

    expect(questoes.every((q) => q.correta === null)).toBe(true);
    expect(avisos).toHaveLength(3);
  });

  it("alternativa numérica no fim não é confundida com gabarito sem cabeçalho", () => {
    const texto = "1. Quantas camadas tem o OSI?\na) 4\nb) 5\nc) 7";
    const { questoes } = parsearQuestoes(texto);

    expect(questoes[0].alternativas).toEqual(["4", "5", "7"]);
    expect(questoes[0].correta).toBeNull();
  });
});

// Cabeçalhos reais que quebravam a leitura (simulado de Redes 2014.2 e
// lista de exercícios de enlace): "Questão N" sem pontuação, em caixa
// alta, número repetido na linha seguinte, endereço IP no começo da linha
// e questão discursiva sem alternativas no meio da prova.
describe("cabeçalhos de questão", () => {
  it('"Questão N" sem pontuação, QUESTÃO em caixa alta e número repetido', () => {
    const texto = [
      "INSTRUÇÕES",
      "1. Use caneta preta.",
      "2. Desligue o celular.",
      "Questão 1",
      "1. Qual camada roteia pacotes?",
      "(A) Enlace",
      "(B) Rede",
      "QUESTÃO 2 - DISCURSIVA",
      "Explique o DNS.",
      "QUESTÃO 3",
      "Qual comando configura rota estática?",
      "(A) ip route",
      "172.16.1.0 255.255.255.0",
      "(B) router rip",
      "Questão 4",
      "– Qual é a porta do HTTP?",
      "(A) 80",
      "(B) 25",
    ].join("\n");

    const { questoes, avisos } = parsearQuestoes(texto);

    expect(questoes.map((q) => q.numero)).toEqual([1, 3, 4]);
    expect(questoes[0].pergunta).toBe("Qual camada roteia pacotes?");
    expect(questoes[1].alternativas[0]).toBe("ip route 172.16.1.0 255.255.255.0");
    expect(questoes[2].pergunta).toBe("Qual é a porta do HTTP?");
    expect(avisos).toContain("Questão 2 ignorada: encontrei 0 alternativa(s), o mínimo é 2.");
  });

  it("questão discursiva numerada não engole a seguinte", () => {
    const texto = [
      "1. Quanto é 2 + 2?",
      "a) 3",
      "b) 4",
      "2. Explique o que é um quadro.",
      "3. Qual protocolo resolve endereço MAC?",
      "a) ARP",
      "b) DNS",
    ].join("\n");

    const { questoes } = parsearQuestoes(texto);

    expect(questoes.map((q) => q.numero)).toEqual([1, 3]);
    expect(questoes[1].pergunta).toBe("Qual protocolo resolve endereço MAC?");
    expect(questoes[1].alternativas).toEqual(["ARP", "DNS"]);
  });
});
