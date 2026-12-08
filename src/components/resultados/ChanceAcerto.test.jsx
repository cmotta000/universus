// ADR 0007: estados do painel "Chance de acerto" e a garantia de que ele
// nunca entra na visao do aluno.
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ComparativoAlunos, PainelChanceAcerto, SeletorFonteChance, SeloOrigem } from "./ChanceAcerto";
import { diferencaSuavizada, juntarChance, leituraDiferenca, mediaChance, perguntasSoNaPrevia, previstoVsReal, resumoPorAluno } from "../../lib/chanceAcerto";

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

  it("mostra sempre o percentual, antes e depois", () => {
    render(<PainelChanceAcerto linhas={[linha({ resultado: "acertou" })]} />);
    expect(screen.getAllByText("82%").length).toBeGreaterThan(0);
    expect(screen.getByText(/Antes · chance prevista/)).toBeTruthy();
    expect(screen.getByText(/Depois · resultado/)).toBeTruthy();
    expect(screen.getByText("✅ Acertou")).toBeTruthy();
    expect(screen.getByText("100%")).toBeTruthy(); // real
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
    const nomes = screen.getAllByRole("row").slice(1).map((tr) => tr.textContent);
    expect(nomes[0]).toMatch(/^Bia/);
    expect(nomes[0]).toMatch(/sem histórico/);
    expect(nomes[1]).not.toMatch(/sem histórico/);
  });

  it("v2 experimental aparece com selo em validacao", () => {
    render(<SeloOrigem origem="v2-experimental" />);
    expect(screen.getByText(/modelo de ML \(em validação\)/)).toBeTruthy();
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
    expect(screen.getByLabelText("Abaixo do previsto").textContent).toBe("↓↓");
    expect(screen.queryByText(/do previsto/)).toBeNull();
    expect(screen.queryByText(/pontos/)).toBeNull();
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

  it("suaviza: 1 de 3 com 66% previsto nao vira -33", () => {
    const r = previstoVsReal([
      linha({ p_acerto: 0.66, resultado: "acertou" }),
      linha({ p_acerto: 0.66, resultado: "errou" }),
      linha({ p_acerto: 0.66, resultado: "errou" }),
    ]);
    expect(r.real - r.previsto).toBeCloseTo(-0.327, 2);
    expect(r.diferenca).toBeCloseTo(-0.1225, 3);
    expect(r.grande).toBe(false);
  });
});

describe("leituraDiferenca", () => {
  it("troca o numero por seta discreta (texto so na dica)", () => {
    expect(leituraDiferenca(null)).toBeNull();
    expect(leituraDiferenca(0.05).texto).toBe("Dentro do previsto");
    expect(leituraDiferenca(-0.12).texto).toBe("Um pouco abaixo do previsto");
    expect(leituraDiferenca(0.05).simbolo).toBe("≈");
    expect(leituraDiferenca(-0.12).simbolo).toBe("↓");
    expect(leituraDiferenca(0.3)).toEqual({ texto: "Acima do previsto", nivel: "grande", simbolo: "↑↑" });
  });

  it("muitas respostas convergem para a diferenca crua", () => {
    expect(diferencaSuavizada(10, 20, 30)).toBeCloseTo(-10 / 35);
    expect(diferencaSuavizada(0, 0, 0)).toBeNull();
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

  it("painel mostra a previa em % e 'ainda nao comecou'", () => {
    render(<PainelChanceAcerto linhas={juntarChance([foto], [previaAna, previaBia])} />);

    expect(screen.getByText("30%")).toBeTruthy();
    expect(screen.getByText("⏳ Ainda não começou")).toBeTruthy();
    expect(screen.getByText("✅ Acertou")).toBeTruthy();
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

describe("comparativo por aluno (antes x depois no quiz inteiro)", () => {
  const linhas = [
    linha({ aluno_id: "a1", nome: "Ana", pergunta_id: "p1", p_acerto: 0.4, resultado: "acertou" }),
    linha({ aluno_id: "a1", nome: "Ana", pergunta_id: "p2", p_acerto: 0.6, resultado: "acertou" }),
    linha({ aluno_id: "a2", nome: "Bia", pergunta_id: "p1", p_acerto: 0.7, resultado: "nao_iniciou", previa: true }),
  ];

  it("resume previsto e real por aluno, em ordem alfabetica", () => {
    const r = resumoPorAluno(linhas);
    expect(r[0]).toMatchObject({ nome: "Ana", perguntas: 2, respondidas: 2, real: 1 });
    expect(r[0].previsto).toBeCloseTo(0.5);
    expect(r[0].diferenca).toBeCloseTo(1 / 7);
    expect(r[1]).toMatchObject({ nome: "Bia", real: null, previa: true });
    expect(mediaChance(linhas)).toBeCloseTo(0.5667, 3);
    expect(mediaChance([])).toBeNull();
  });

  it("mostra a tabela com % antes, % depois e a diferenca", () => {
    render(<ComparativoAlunos linhas={linhas} />);
    expect(screen.getByText("50%")).toBeTruthy();
    expect(screen.getByText("100%")).toBeTruthy();
    expect(screen.getByLabelText("Um pouco acima do previsto").textContent).toBe("↑");
    expect(screen.queryByText(/do previsto/)).toBeNull();
    expect(screen.queryByText(/pontos/)).toBeNull();
    expect(screen.getByText("⏳ Ainda não começou")).toBeTruthy();
  });
});

describe("SeletorFonteChance (modelo ativo, 20261211140000)", () => {
  it("com v2 vem marcado, liberado, e desmarcar volta para v1", () => {
    const onTrocar = vi.fn();
    render(<SeletorFonteChance origem="v2" onTrocar={onTrocar} />);
    const caixa = screen.getByRole("checkbox", { name: /Chance pelo modelo de ML/ });
    expect(caixa.checked).toBe(true);
    expect(caixa.disabled).toBe(false);
    fireEvent.click(caixa);
    expect(onTrocar).toHaveBeenCalledWith("v1");
  });

  it("com v1, marcar escolhe o modelo (v2)", () => {
    const onTrocar = vi.fn();
    render(<SeletorFonteChance origem="v1" onTrocar={onTrocar} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /Chance pelo modelo de ML/ }));
    expect(onTrocar).toHaveBeenCalledWith("v2");
  });
});
