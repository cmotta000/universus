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

// Media da chance prevista de uma lista (null se vazia).
export function mediaChance(linhas) {
  if (!linhas?.length) return null;
  return linhas.reduce((t, l) => t + Number(l.p_acerto), 0) / linhas.length;
}

// Comparativo por aluno no quiz inteiro:
//   previsto = media da chance prevista nas perguntas (antes);
//   real     = acertos / respondidas (depois; pulo fora, tempo = erro);
//   null em `real` = ainda nao respondeu nada.
// Ordem: maior diferenca primeiro (onde o professor deve olhar).
export function resumoPorAluno(linhas) {
  const porAluno = new Map();

  for (const l of linhas ?? []) {
    const a = porAluno.get(l.aluno_id) ?? { aluno_id: l.aluno_id, nome: l.nome, chances: [], acertos: 0, respondidas: 0, previa: false };
    a.chances.push(Number(l.p_acerto));
    if (l.resultado === "acertou" || l.resultado === "errou") a.respondidas += 1;
    if (l.resultado === "acertou") a.acertos += 1;
    if (l.previa) a.previa = true;
    porAluno.set(l.aluno_id, a);
  }

  return [...porAluno.values()]
    .map((a) => ({
      aluno_id: a.aluno_id,
      nome: a.nome,
      perguntas: a.chances.length,
      previsto: a.chances.reduce((t, p) => t + p, 0) / a.chances.length,
      respondidas: a.respondidas,
      real: a.respondidas > 0 ? a.acertos / a.respondidas : null,
      previa: a.previa,
    }))
    .sort((x, y) => {
      const dx = x.real == null ? -1 : Math.abs(x.real - x.previsto);
      const dy = y.real == null ? -1 : Math.abs(y.real - y.previsto);
      return dy - dx || x.nome.localeCompare(y.nome);
    });
}

// Sempre em % (pedido do professor: a faixa baixa/media/alta confundia).
export function formatarChance(valor) {
  return `${Math.round(Number(valor) * 100)}%`;
}
