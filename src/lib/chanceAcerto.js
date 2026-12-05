// src/lib/chanceAcerto.js
//
// ADR 0007. Contas de tela da chance de acerto (so professor).

// Diferenca entre previsto e real (0 a 1) que merece destaque.
export const DIFERENCA_GRANDE = 0.2;

// Previsto x real de quem ja respondeu (pulo fora; tempo esgotado = errou).
export function previstoVsReal(linhas) {
  const respondidas = linhas.filter((l) => l.resultado === "acertou" || l.resultado === "errou");
  if (respondidas.length === 0) return null;

  const previsto = respondidas.reduce((t, l) => t + Number(l.p_acerto), 0) / respondidas.length;
  const real = respondidas.filter((l) => l.resultado === "acertou").length / respondidas.length;

  return { n: respondidas.length, previsto, real, grande: Math.abs(real - previsto) >= DIFERENCA_GRANDE };
}

// Sem calibracao boa so a faixa (mesmos cortes de private.faixa_chance).
export function formatarChance(valor, exibirPercentual) {
  if (!exibirPercentual) {
    return valor < 0.4 ? "baixa" : valor < 0.7 ? "média" : "alta";
  }
  return `${Math.round(valor * 100)}%`;
}
