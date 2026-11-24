// src/lib/compartilhamento.js
//
// Compartilhamento entre professores (ADR 0006):
//
// - Quiz: o dono passa o quiz para um colega pelo e-mail. O colega usa o
//   quiz para abrir salas nas proprias turmas e pode duplicar para ter uma
//   copia editavel. Ele nao altera nem exclui o original.
// - Sala: quem abriu a sala da acesso de leitura aos resultados (placar,
//   tentativas, pergunta a pergunta). Configurar e encerrar continua sendo
//   so de quem abriu.
//
// Todas as regras ficam no banco (migration 20261115222721); estas funcoes
// so chamam as RPCs. As mensagens de erro de negocio ("O e-mail ... e de
// um aluno.") chegam prontas para a tela.

import { chamar } from "./salaAberta";

// --- Quiz ---------------------------------------------------------------

// Devolve { professor_id, nome, email, ja_tinha }. Repetir nao duplica.
export function compartilharQuiz(quizId, email) {
  return chamar("compartilhar_quiz", { p_quiz_id: quizId, p_email: email });
}

// O dono tira o acesso de alguem; o destinatario pode passar o proprio id
// para sair do compartilhamento.
export function revogarCompartilhamentoQuiz(quizId, professorId) {
  return chamar("revogar_compartilhamento_quiz", {
    p_quiz_id: quizId,
    p_professor_id: professorId,
  });
}

// [{ professor_id, nome, email, permissao, compartilhado_em }] — so o dono.
export async function compartilhamentosDoQuiz(quizId) {
  return (await chamar("compartilhamentos_do_quiz", { p_quiz_id: quizId })) ?? [];
}

// Quizzes que outros professores passaram para mim, com `dono_nome`.
export async function quizzesCompartilhadosComigo() {
  return (await chamar("quizzes_compartilhados_comigo")) ?? [];
}

// Copia independente (privada, codigo novo). Devolve { id, access_code }.
export async function duplicarQuiz(quizId) {
  const retorno = await chamar("duplicar_quiz", { p_quiz_id: quizId });

  return Array.isArray(retorno) ? retorno[0] : retorno;
}

// --- Sala ---------------------------------------------------------------

export function compartilharSala(salaId, email) {
  return chamar("compartilhar_sala", { p_sala_id: salaId, p_email: email });
}

export function revogarCompartilhamentoSala(salaId, professorId) {
  return chamar("revogar_compartilhamento_sala", {
    p_sala_id: salaId,
    p_professor_id: professorId,
  });
}

// [{ professor_id, nome, email, compartilhado_em }] — so quem abriu a sala.
export async function compartilhamentosDaSala(salaId) {
  return (await chamar("compartilhamentos_da_sala", { p_sala_id: salaId })) ?? [];
}

// Salas de outros professores que posso acompanhar (somente leitura).
export async function salasCompartilhadasComigo() {
  return (await chamar("salas_compartilhadas_comigo")) ?? [];
}
