// src/lib/salaAberta.js
//
// Quiz aberto (modo assíncrono): o professor publica o quiz com uma
// janela de tempo e cada aluno joga quando quiser, no próprio ritmo.
//
// É o irmão de partida.js: mesmas tabelas no banco, mas aqui o relógio é
// individual — quem manda é o `pergunta_index` de cada aluno, não o da
// sala. Por isso as RPCs são outras (`pergunta_aberta` /
// `responder_aberta`) em vez das do modo ao vivo.
//
// A única porta de entrada por código continua sendo `entrarSala`, de
// partida.js: o aluno digita o código sem saber de que tipo é a sala e o
// banco responde com o `modo` para a tela decidir para onde ir.
//
// Contrato com o back: docs/CONTRATO-QUIZ-ABERTO.md

import { supabase } from "./supabaseClient";

// `RAISE EXCEPTION` sem SQLSTATE próprio chega no PostgREST com
// `code: "P0001"`. Essas são as mensagens de negócio que o banco escreveu
// em português para a tela ("Esse quiz já foi encerrado.") e podem ser
// mostradas como estão.
//
// Qualquer outro código é erro estrutural — violação de constraint,
// permissão, tipo, conexão — e a mensagem vem crua do Postgres, em
// inglês, às vezes com nome de tabela e valor de coluna dentro
// ("duplicate key value violates unique constraint
// sala_respostas_jogador_id_pergunta_index_key"). Isso não é texto para
// aluno nenhum ler: a tela recebe uma frase genérica e o detalhe fica no
// console, onde serve para depurar.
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

// As RPCs que devolvem uma linha de `salas` podem chegar como objeto ou
// como lista de um item, dependendo de como o PostgREST resolve o tipo.
function primeiro(retorno) {
  return Array.isArray(retorno) ? retorno[0] : retorno;
}

// A tela entrega a janela como `Date` (date picker), string ISO ou o
// valor cru de um <input type="datetime-local"> — que é local, sem fuso.
// O banco só aceita timestamptz, então normaliza tudo aqui em vez de
// deixar cada tela lembrar de converter.
//
// Vazio, nulo ou data inválida viram `null`, que no contrato significa
// "sem limite": sem `abreEm` já está aberto, sem `fechaEm` só fecha
// quando o professor encerrar.
function paraIso(valor) {
  if (valor === null || valor === undefined || valor === "") return null;

  const data = valor instanceof Date ? valor : new Date(String(valor).trim());

  return Number.isNaN(data.getTime()) ? null : data.toISOString();
}

// --- Professor ---------------------------------------------------------

// Publica o quiz. Devolve a linha de `salas` criada, já com o código de
// 6 caracteres que o professor passa para a turma.
// `turmaId` e a turma em que a sala nasce, ou null para "Sem turma".
// Como no modo ao vivo, pode ser mudada depois por moverSalaParaTurma.
export async function criarSalaAberta(
  quizId,
  { abreEm, fechaEm, turmaId } = {}
) {
  return primeiro(
    await chamar("criar_sala_aberta", {
      p_quiz_id: quizId,
      p_abre_em: paraIso(abreEm),
      p_fecha_em: paraIso(fechaEm),
      p_turma_id: turmaId || null,
    })
  );
}

// Estica ou antecipa o prazo sem republicar: o código já circulou na
// turma e trocar de sala perderia quem começou.
export async function atualizarJanelaSala(salaId, { abreEm, fechaEm } = {}) {
  return primeiro(
    await chamar("atualizar_janela_sala", {
      p_sala_id: salaId,
      p_abre_em: paraIso(abreEm),
      p_fecha_em: paraIso(fechaEm),
    })
  );
}

// Fecha antes do prazo. Quem estava no meio é finalizado com o que já
// fez (grava a tentativa e credita o XP), não perde a participação.
// Idempotente: chamar duas vezes devolve `finalizados: 0`.
export function encerrarSalaAberta(salaId) {
  return chamar("encerrar_sala_aberta", { p_sala_id: salaId });
}

// Uma linha por quiz aberto publicado pelo professor, do mais recente
// para o mais antigo, com participantes, finalizados e as médias.
export async function minhasSalasAbertas(limite = 50) {
  return (await chamar("minhas_salas_abertas", { p_limite: limite })) ?? [];
}

// --- Aluno -------------------------------------------------------------

// Vitrine: os quizzes abertos que o aluno pode jogar, o que fecha
// primeiro na frente. Inclui os agendados (`abre_em` no futuro) — quem
// decide como mostrar isso é a tela. Cada linha já traz o `meu_status`,
// então a vitrine não precisa de uma segunda chamada por card.
export async function salasAbertas(limite = 60) {
  return (await chamar("salas_abertas", { p_limite: limite })) ?? [];
}

// Estado completo da participação + a pergunta em que o aluno parou, em
// uma chamada só.
//
// É esta chamada que inicia o cronômetro daquele aluno, na primeira vez
// que a pergunta do índice atual é entregue. Recarregar a página devolve
// o mesmo `iniciada_em`, então dar F5 não zera o tempo — e também não
// rende bônus de graça.
//
// As alternativas nunca trazem `correta` e a pergunta nunca traz
// `explicacao`: o gabarito só aparece na resposta de `responderAberta`.
export function perguntaAberta(salaId) {
  return chamar("pergunta_aberta", { p_sala_id: salaId });
}

// Envia a resposta. `alternativaId` nulo = tempo esgotado (conta como
// erro, mas avança). O retorno já traz o gabarito, a pontuação e, se era
// a última pergunta, o XP ganho.
//export function responderAberta(salaId, alternativaId) {
  //return chamar("responder_aberta", {
    //p_sala_id: salaId,
    //p_alternativa_id: alternativaId ?? null,
  //});
//}

export async function responderAberta(
  salaId,
  alternativaId,
  perguntaIndex = null
) {
  return chamar("responder_aberta", {
    p_sala_id: salaId,
    p_alternativa_id: alternativaId ?? null,
    p_pergunta_index: perguntaIndex,
  });
}
export async function congelarTempoAberta(salaId) {
  return chamar("congelar_tempo_aberta", {
    p_sala_id: salaId,
  });
}

// "Encerrar e ver resultado": entrega o que fez sem responder o resto.
// Idempotente — o duplo clique no botão não credita XP duas vezes.
export function finalizarParticipacao(salaId) {
  return chamar("finalizar_participacao", { p_sala_id: salaId });
}
