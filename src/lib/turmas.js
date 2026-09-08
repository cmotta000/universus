// src/lib/turmas.js
//
// A turma agora atende os DOIS papéis, e por isso saiu de professor.js:
// o professor cria, convida e administra; o aluno entra por convite ou
// pela vitrine e joga os quizzes de dentro. Deixar as chamadas do aluno
// num arquivo chamado "professor" só ia confundir quem viesse depois.
//
// Regra de acesso que atravessa tudo aqui: a turma organiza a NAVEGAÇÃO,
// não tranca a porta. O código da sala continua entrando em qualquer
// sala, sem virar membro de nada. O que "privada" muda é a vitrine — os
// quizzes de uma turma privada não são anunciados para quem não foi
// convidado.

import { supabase } from "./supabaseClient";

// Mesma separação de salaAberta.js: P0001 é `RAISE EXCEPTION` sem
// SQLSTATE próprio, ou seja, as mensagens de negócio que o banco
// escreveu em português para a tela ("Convite não encontrado."). Elas
// podem ser mostradas como estão.
//
// Qualquer outro código é erro estrutural e a mensagem vem crua do
// Postgres, em inglês e às vezes com nome de tabela dentro — isso vai
// para o console, e o aluno recebe uma frase que dá para ler.
const ERRO_DE_NEGOCIO = "P0001";

const ERRO_GENERICO =
  "Não consegui completar essa ação agora. Tente de novo em instantes.";

function comoErro(nome, error) {
  if (error?.code === ERRO_DE_NEGOCIO && error.message) {
    return new Error(error.message);
  }

  console.error(`Falha inesperada na RPC ${nome}:`, error);

  return new Error(ERRO_GENERICO);
}

async function chamar(nome, parametros) {
  const { data, error } = await supabase.rpc(nome, parametros);

  if (error) throw comoErro(nome, error);

  return data;
}

// As RPCs que devolvem uma linha de `turmas` podem chegar como objeto ou
// como lista de um item, dependendo de como o PostgREST resolve o tipo.
function umaLinha(retorno) {
  return Array.isArray(retorno) ? retorno[0] : retorno;
}

// --- Professor ---------------------------------------------------------

// As turmas do professor, cada uma com o convite, a visibilidade e o
// próprio resumo (membros, salas, alunos que jogaram, aproveitamento).
//
// `membros` e `alunos` são números diferentes de propósito: entrar na
// turma e jogar um quiz dela são coisas distintas, e a diferença entre
// os dois (30 entraram, 12 jogaram) é justamente o que o professor quer
// enxergar.
export async function minhasTurmas() {
  return (await chamar("minhas_turmas")) ?? [];
}

export async function criarTurma(nome, visibilidade = "privada", descricao = null) {
  return umaLinha(
    await chamar("criar_turma", {
      p_nome: nome,
      p_visibilidade: visibilidade,
      p_descricao: descricao,
    })
  );
}

export async function atualizarTurma(turmaId, { nome, visibilidade, descricao }) {
  return umaLinha(
    await chamar("atualizar_turma", {
      p_turma_id: turmaId,
      p_nome: nome,
      p_visibilidade: visibilidade,
      p_descricao: descricao ?? null,
    })
  );
}

// Convite vazou ou a turma virou outra: troca o código e invalida o
// antigo. Quem já é membro continua membro — o convite é a porta de
// entrada, não a permissão de ficar.
export async function regerarCodigoTurma(turmaId) {
  return umaLinha(await chamar("regerar_codigo_turma", { p_turma_id: turmaId }));
}

// Some com a turma, não com o histórico: as salas voltam para "Sem
// turma" com placar, respostas e XP intactos. O retorno traz
// `salas_soltas` para a tela poder dizer quantas foram.
export function excluirTurma(turmaId) {
  return chamar("excluir_turma", { p_turma_id: turmaId });
}

export async function membrosDaTurma(turmaId) {
  return (await chamar("membros_da_turma", { p_turma_id: turmaId })) ?? [];
}

// Tirar alguém da turma não apaga o que ele jogou: as partidas dele
// continuam nos relatórios, porque aconteceram.
export function removerMembro(turmaId, alunoId) {
  return chamar("remover_membro", {
    p_turma_id: turmaId,
    p_aluno_id: alunoId,
  });
}

// Arquiva uma sala já criada. `turmaId` nulo tira a sala da turma, então
// é a mesma porta para guardar e para desarquivar.
export async function moverSalaParaTurma(salaId, turmaId) {
  return umaLinha(
    await chamar("mover_sala_para_turma", {
      p_sala_id: salaId,
      p_turma_id: turmaId || null,
    })
  );
}

// --- Aluno -------------------------------------------------------------

// O convite. Vale para turma privada e pública — o código é a prova de
// que alguém te chamou.
//
// Reentrar é idempotente: quem já é membro recebe `ja_era_membro: true`
// em vez de um erro, porque clicar duas vezes no link do convite é o
// caso comum, não um problema.
export function entrarTurma(codigo) {
  return chamar("entrar_turma", { p_codigo: codigo });
}

// Entrar pela vitrine, sem código. Só vale para turma pública: é essa a
// diferença entre pública e privada.
export function entrarTurmaPublica(turmaId) {
  return chamar("entrar_turma_publica", { p_turma_id: turmaId });
}

export function sairTurma(turmaId) {
  return chamar("sair_turma", { p_turma_id: turmaId });
}

// As turmas em que o aluno entrou, com quantos quizzes cada uma tem
// disponíveis agora e quantos ele já terminou.
export async function minhasTurmasAluno() {
  return (await chamar("minhas_turmas_aluno")) ?? [];
}

// A vitrine das turmas públicas, de todos os professores. `sou_membro`
// evita o card oferecer "Entrar" para quem já entrou.
export async function turmasPublicas(limite = 60) {
  return (await chamar("turmas_publicas", { p_limite: limite })) ?? [];
}

// Os quizzes de uma turma, no mesmo formato de `salasAbertas` — a tela
// reaproveita o mesmo card. Lança "Essa turma é privada." para quem não
// é membro nem dono.
export async function quizzesDaTurma(turmaId) {
  return (await chamar("quizzes_da_turma", { p_turma_id: turmaId })) ?? [];
}
