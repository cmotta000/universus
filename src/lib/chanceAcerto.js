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

// Antes e depois numa lista so, por aluno x pergunta:
//   - "depois" (foto): quem ja comecou a tentativa. Vale a foto tirada no
//     inicio (probabilidade_acerto_sala), com o resultado ao lado.
//   - "antes" (previa): quem ainda nao comecou. Vale a previa calculada
//     agora (probabilidade_acerto_previa), marcada com previa: true.
// Qualquer uma das duas pode ser null (falhou): usa a outra.
export function juntarChance(fotos, previas) {
  if (!fotos && !previas) return null;

  const linhas = (fotos ?? []).map((l) => ({ ...l, previa: false }));
  const temFoto = new Set(linhas.map((l) => `${l.aluno_id}|${l.pergunta_id}`));

  for (const l of previas ?? []) {
    if (!temFoto.has(`${l.aluno_id}|${l.pergunta_id}`)) {
      linhas.push({ ...l, previa: true, resultado: "nao_iniciou" });
    }
  }

  return linhas;
}

// Perguntas que so aparecem na previa (ninguem respondeu ainda), na ordem
// do quiz, para a tela montar um card para elas.
export function perguntasSoNaPrevia(previas, respondidas) {
  const ja = new Set((respondidas ?? []).map((p) => p.pergunta_id));
  const porId = new Map();

  for (const l of previas ?? []) {
    if (!ja.has(l.pergunta_id) && !porId.has(l.pergunta_id)) {
      porId.set(l.pergunta_id, { pergunta_id: l.pergunta_id, ordem: l.ordem, enunciado: l.enunciado });
    }
  }

  return [...porId.values()].sort((a, b) => a.ordem - b.ordem);
}

// Sem calibracao boa so a faixa (mesmos cortes de private.faixa_chance).
export function formatarChance(valor, exibirPercentual) {
  if (!exibirPercentual) {
    return valor < 0.4 ? "baixa" : valor < 0.7 ? "média" : "alta";
  }
  return `${Math.round(valor * 100)}%`;
}
