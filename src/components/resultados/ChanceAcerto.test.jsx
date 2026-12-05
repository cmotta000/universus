// ADR 0007: estados do painel "Chance de acerto" e a garantia de que ele
// nunca entra na visao do aluno.
import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PainelChanceAcerto, SeloOrigem } from "./ChanceAcerto";
import { juntarChance, perguntasSoNaPrevia, previstoVsReal } from "../../lib/chanceAcerto";

afterEach(cleanup);

const linha = (extra) => ({
  aluno_id: "a1",
  nome: "Ana",
  pergunta_id: "p1",
  p_acerto: 0.82,
  faixa: "alta",
  origem: "v1",
  exibir_percentual: false,
  n_hist: 12,
  cold_start: false,
  media_esperada: 0.55,
  resultado: "pendente",
  ...extra,
});

describe("PainelChanceAcerto", () => {
  it("mostra carregando", () => {
    render(<PainelChanceAcerto estado="carregando" />);
    expect(screen.getByText(/Carregando a chance de acerto/)).toBeTruthy();
  });

  it("mostra erro amigavel", () => {
    render(<PainelChanceAcerto estado="erro" />);
    expect(screen.getByText(/Não foi possível carregar a chance de acerto/)).toBeTruthy();
  });

  it("mostra vazio quando nao ha snapshot", () => {
    render(<PainelChanceAcerto estado="ok" linhas={[]} />);
    expect(screen.getByText(/Ainda não há estimativa/)).toBeTruthy();
  });

  it("sem calibracao mostra so a faixa, com texto e icone, sem percentual", () => {
    render(<PainelChanceAcerto linhas={[linha()]} />);
    expect(screen.getByText(/▲ alta/)).toBeTruthy();
    expect(screen.queryByText(/82%/)).toBeNull();
    expect(screen.getAllByText(/não é nota/).length).toBeGreaterThan(0);
    expect(screen.getByText("estimativa v1")).toBeTruthy();
  });

  it("com calibracao mostra o percentual arredondado", () => {
    render(<PainelChanceAcerto linhas={[linha({ exibir_percentual: true })]} />);
    expect(screen.getByText(/\(82%\)/)).toBeTruthy();
  });

  it("ordena da menor para a maior chance e marca sem historico", () => {
    render(
      <PainelChanceAcerto
        linhas={[
          linha({ aluno_id: "a1", nome: "Ana", p_acerto: 0.8 }),
          linha({ aluno_id: "a2", nome: "Bia", p_acerto: 0.3, faixa: "baixa", cold_start: true }),
        ]}
      />
    );
    const nomes = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(nomes[0]).toMatch(/^Bia/);
    expect(nomes[0]).toMatch(/sem histórico/);
    expect(nomes[1]).not.toMatch(/sem histórico/);
  });

  it("v2 experimental aparece com selo em validacao", () => {
    render(<SeloOrigem origem="v2-experimental" />);
    expect(screen.getByText(/v2 em validação/)).toBeTruthy();
  });

  it("destaca diferenca grande entre previsto e real", () => {
    render(
      <PainelChanceAcerto
        linhas={[
          linha({ aluno_id: "a1", p_acerto: 0.9, resultado: "errou" }),
          linha({ aluno_id: "a2", nome: "Bia", p_acerto: 0.8, resultado: "errou" }),
        ]}
      />
    );
    expect(screen.getByText(/diferença grande/)).toBeTruthy();
  });
});

describe("previstoVsReal", () => {
  it("ignora pulo e pendente", () => {
    const r = previstoVsReal([
      linha({ p_acerto: 0.6, resultado: "acertou" }),
      linha({ p_acerto: 0.4, resultado: "errou" }),
      linha({ p_acerto: 0.9, resultado: "pulou" }),
      linha({ p_acerto: 0.9, resultado: "pendente" }),
    ]);
    expect(r.n).toBe(2);
    expect(r.previsto).toBeCloseTo(0.5);
    expect(r.real).toBeCloseTo(0.5);
    expect(r.grande).toBe(false);
  });
});

describe("visao do aluno", () => {
  // O aluno joga em JogarAbertoPage (lib/salaAberta.js). Nenhum dos dois
  // pode tocar no painel nem na RPC de probabilidade.
  const arquivos = ["src/pages/JogarAbertoPage.jsx", "src/lib/salaAberta.js"];

  it.each(arquivos)("%s nao usa a chance de acerto", (arquivo) => {
    const fonte = readFileSync(arquivo, "utf-8");
    expect(fonte).not.toMatch(/ChanceAcerto|probabilidade_acerto|probabilidadeAcerto|p_acerto/);
  });
});

describe("antes e depois (previa + foto)", () => {
  const foto = linha({ aluno_id: "a1", nome: "Ana", resultado: "acertou" });
  const previaAna = linha({ aluno_id: "a1", nome: "Ana", p_acerto: 0.5, ja_iniciou: true });
  const previaBia = linha({ aluno_id: "a2", nome: "Bia", p_acerto: 0.3, faixa: "baixa", ja_iniciou: false });

  it("quem ja comecou fica com a foto; quem nao comecou, com a previa", () => {
    const juntas = juntarChance([foto], [previaAna, previaBia]);

    expect(juntas).toHaveLength(2);
    expect(juntas.find((l) => l.nome === "Ana")).toMatchObject({ previa: false, p_acerto: 0.82, resultado: "acertou" });
    expect(juntas.find((l) => l.nome === "Bia")).toMatchObject({ previa: true, resultado: "nao_iniciou" });
  });

  it("se uma das consultas falhar, usa a outra; se as duas falharem, null", () => {
    expect(juntarChance(null, [previaBia])).toHaveLength(1);
    expect(juntarChance([foto], null)).toHaveLength(1);
    expect(juntarChance(null, null)).toBeNull();
  });

  it("painel mostra o selo de previa e 'ainda nao comecou'", () => {
    render(<PainelChanceAcerto linhas={juntarChance([foto], [previaAna, previaBia])} />);

    expect(screen.getByText("prévia")).toBeTruthy();
    expect(screen.getByText("ainda não começou")).toBeTruthy();
    expect(screen.getByText("✅ acertou")).toBeTruthy();
    expect(screen.getByText(/Antes de começar: prévia/)).toBeTruthy();
  });

  it("perguntas so da previa saem na ordem do quiz, sem repetir as respondidas", () => {
    const previas = [
      { ...previaBia, pergunta_id: "p3", ordem: 2, enunciado: "Terceira" },
      { ...previaBia, pergunta_id: "p2", ordem: 1, enunciado: "Segunda" },
      { ...previaAna, pergunta_id: "p2", ordem: 1, enunciado: "Segunda" },
      { ...previaBia, pergunta_id: "p1", ordem: 0, enunciado: "Primeira" },
    ];

    expect(perguntasSoNaPrevia(previas, [{ pergunta_id: "p1" }]).map((p) => p.enunciado))
      .toEqual(["Segunda", "Terceira"]);
  });
});
