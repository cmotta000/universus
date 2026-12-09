// src/lib/chanceAcerto.js
//
// ADR 0007. Contas de tela da chance de acerto (so professor).

// Diferenca suavizada (0 a 1) que merece destaque.
export const DIFERENCA_GRANDE = 0.15;
// Abaixo disto, a leitura e "dentro do previsto".
export const DIFERENCA_PEQUENA = 0.08;
// Suavizacao: soma PESO_SUAVIZACAO respostas "imaginarias" exatamente no
// ritmo previsto. Com poucas respostas (1 de 3) a diferenca crua pula para
// -33/+67; suavizada, fica perto de zero e so cresce quando o padrao se
// repete. Com muitas respostas, converge para a diferenca crua.
export const PESO_SUAVIZACAO = 5;

// (acertos - esperado) / (respondidas + peso), em 0 a 1 com sinal.
export function diferencaSuavizada(acertos, esperado, respondidas) {
  if (!respondidas) return null;
  return (acertos - esperado) / (respondidas + PESO_SUAVIZACAO);
}

// Leitura da diferenca suavizada. Na tela vai so o `simbolo` (discreto,
// pensado para telao: o aluno nao ve o proprio dado em destaque); o `texto`
// fica na dica e no leitor de tela.
export function leituraDiferenca(diferenca) {
  if (diferenca == null) return null;
  const abs = Math.abs(diferenca);
  if (abs < DIFERENCA_PEQUENA) return { texto: "Dentro do previsto", nivel: "ok", simbolo: "≈" };
  const acima = diferenca > 0;
  const lado = acima ? "acima" : "abaixo";
  if (abs < DIFERENCA_GRANDE) {
    return { texto: `Um pouco ${lado} do previsto`, nivel: "leve", simbolo: acima ? "↑" : "↓" };
  }
  return { texto: `${acima ? "Acima" : "Abaixo"} do previsto`, nivel: "grande", simbolo: acima ? "↑↑" : "↓↓" };
}

// Previsto x real de quem ja respondeu (pulo fora; tempo esgotado = errou).
export function previstoVsReal(linhas) {
  const respondidas = linhas.filter((l) => l.resultado === "acertou" || l.resultado === "errou");
  if (respondidas.length === 0) return null;

  const esperado = respondidas.reduce((t, l) => t + Number(l.p_acerto), 0);
  const acertos = respondidas.filter((l) => l.resultado === "acertou").length;
  const n = respondidas.length;
  const diferenca = diferencaSuavizada(acertos, esperado, n);

  return {
    n,
    previsto: esperado / n,
    real: acertos / n,
    diferenca,
    grande: Math.abs(diferenca) >= DIFERENCA_GRANDE,
  };
}

// Nome na tela do professor. Por padrao o apelido (a tela costuma ir para
// o telao); com "Mostrar nomes" ligado, o nome real. Sem apelido: quem
// jogou antes do apelido existir, ou quem ainda nao entrou na sala.
export function nomeNaTela(linha, mostrarNomes) {
  if (mostrarNomes) return linha.nome;
  return linha.apelido || "Sem apelido";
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
//   null em `real` = ainda nao respondeu nada;
//   diferenca = suavizada, so nas perguntas que ele respondeu.
// Ordem: alfabetica (no telao, ninguem aparece no topo por ter ido mal).
export function resumoPorAluno(linhas) {
  const porAluno = new Map();

  for (const l of linhas ?? []) {
    const a = porAluno.get(l.aluno_id) ?? { aluno_id: l.aluno_id, nome: l.nome, chances: [], acertos: 0, respondidas: 0, esperado: 0, previa: false };
    a.chances.push(Number(l.p_acerto));
    if (l.resultado === "acertou" || l.resultado === "errou") {
      a.respondidas += 1;
      a.esperado += Number(l.p_acerto);
    }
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
      diferenca: diferencaSuavizada(a.acertos, a.esperado, a.respondidas),
      previa: a.previa,
    }))
    .sort((x, y) => String(x.nome ?? "").localeCompare(String(y.nome ?? ""), "pt-BR"));
}

// Sempre em % (pedido do professor: a faixa baixa/media/alta confundia).
export function formatarChance(valor) {
  return `${Math.round(Number(valor) * 100)}%`;
}
