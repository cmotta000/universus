// src/lib/pontuacao.js
//
// As formulas de pontuacao, XP e nivel — as mesmas que rodam no banco,
// repetidas aqui so para a tela poder mostrar o resultado antes de o
// servidor responder. Quem decide de verdade e sempre o Postgres
// (funcoes SECURITY DEFINER); se as duas contas divergirem, a do banco
// ganha.
//
// Este arquivo nasceu da parte de src/lib/partida.js que sobreviveu a
// remocao do modo ao vivo (ADR 0004): nao fala com o Supabase, nao sabe
// o que e sala, so faz conta.

// Cores das alternativas, na ordem em que aparecem na tela.
// Uma cor por alternativa, ate E. Sem a quinta, o indice 4 daria a volta
// pelo modulo e a alternativa E ficaria com a mesma cor da A.
export const CORES_ALTERNATIVA = [
  "#7C3AED",
  "#2563EB",
  "#EC4899",
  "#F59E0B",
  "#06B6D4",
];

export const LETRAS_ALTERNATIVA = ["A", "B", "C", "D", "E", "F"];

export const XP_POR_NIVEL = 500;

export function xpDaPartida(pontos) {
  return Math.max(0, Math.round((pontos ?? 0) / 10));
}

export function nivelDoXp(xp) {
  return Math.max(1, Math.floor((xp ?? 0) / XP_POR_NIVEL) + 1);
}

export function progressoDoNivel(xp) {
  return ((xp ?? 0) % XP_POR_NIVEL) / XP_POR_NIVEL;
}

// Combo: 1.0x sem sequencia, +0.2x por acerto seguido, teto de 2.0x.
export function multiplicadorDoCombo(streak) {
  return Math.min(2, 1 + 0.2 * (streak ?? 0));
}
