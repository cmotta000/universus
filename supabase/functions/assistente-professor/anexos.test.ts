// Roda no Vitest do front (vite.config.js inclui supabase/functions/**/*.test.ts).
import { describe, expect, it } from "vitest";
import { montarGrafico, montarTabela, paraIA } from "./anexos.ts";
import { buscarAjuda } from "./base_conhecimento.ts";

const visao = {
  turmas: [],
  quizzes_aplicados: [
    { quiz: "Redes", aproveitamento: 70, alunos: 10, sala_id: "x" },
    { quiz: "IP", aproveitamento: 40, alunos: 8, sala_id: "y" },
  ],
};

describe("montarGrafico", () => {
  it("usa os numeros da consulta", () => {
    const g = montarGrafico(visao, {
      lista: "quizzes_aplicados", tipo: "barras", titulo: "T", rotulo: "quiz",
      valores: [{ campo: "aproveitamento" }], unidade: "%",
    });
    expect(g).toMatchObject({
      tipo: "grafico", grafico: "barras", unidade: "%", rotulos: ["Redes", "IP"],
      series: [{ nome: "Aproveitamento", valores: [70, 40] }],
    });
  });

  it("acha a lista com conteudo quando nao informada", () => {
    const g = montarGrafico(visao, { tipo: "linha", titulo: "T", rotulo: "quiz", valores: [{ campo: "alunos" }] });
    expect(g).toMatchObject({ grafico: "linha", series: [{ valores: [10, 8] }] });
  });

  it("recusa campo inexistente ou nao numerico", () => {
    const base = { lista: "quizzes_aplicados", tipo: "barras", titulo: "T" };
    expect(() => montarGrafico(visao, { ...base, rotulo: "quiz", valores: [{ campo: "quiz" }] })).toThrow(/numérico/);
    expect(() => montarGrafico(visao, { ...base, rotulo: "xx", valores: [{ campo: "alunos" }] })).toThrow(/rótulo/);
  });
});

describe("montarTabela", () => {
  it("sem colunas usa as simples e esconde ids", () => {
    const t = montarTabela(visao, { titulo: "Quizzes do mês", lista: "quizzes_aplicados" });
    expect(t).toMatchObject({ arquivo: "quizzes-do-mes", total: 2 });
    if (t.tipo === "tabela") expect(t.colunas.map((c) => c.campo)).toEqual(["quiz", "aproveitamento", "alunos"]);
  });

  it("ignora coluna que nao existe", () => {
    const t = montarTabela([{ a: 1, b: "x" }], { titulo: "x", colunas: [{ campo: "b", nome: "Bê" }, { campo: "zz" }] });
    if (t.tipo === "tabela") expect(t.colunas).toEqual([{ campo: "b", nome: "Bê" }]);
  });
});

describe("paraIA", () => {
  it("resume resultado grande", () => {
    const grande = Array.from({ length: 2000 }, (_, i) => ({ aluno: "A" + i, resultado: "certo" }));
    const p = JSON.parse(paraIA("c1", grande));
    expect(p.consulta_id).toBe("c1");
    expect(p.dados.total_de_linhas).toBe(2000);
    expect(p.dados.primeiras_20).toHaveLength(20);
  });
});

describe("buscarAjuda", () => {
  it.each([
    ["o que significa a chance de acerto?", "chance"],
    ["quanto vale cada acerto em pontos", "pontos"],
    ["como baixar uma planilha no excel", "assistente-capacidades"],
    ["aluno não consegue entrar na sala", "problemas-aluno"],
    ["por que a nota mudou quando o aluno refez", "tentativas"],
    ["como importar pdf de prova", "importar-pdf"],
  ])("%s -> %s", (pergunta, id) => {
    expect(buscarAjuda(pergunta)[0].id).toBe(id);
  });
});
