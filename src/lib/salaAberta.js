// src/lib/salaAberta.js
//
// Quiz aberto: o professor publica o quiz com uma janela de tempo e
// cada aluno joga quando quiser, no próprio ritmo. Desde a remoção do
// modo ao vivo (ADR 0004) este é o único jeito de jogar no Universus, e
// este arquivo é o único cliente das RPCs de partida.
//
// O relógio é individual: quem manda é o `pergunta_index` de cada aluno
// (`sala_jogadores`), não um ponteiro da sala conduzido pelo professor.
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

// Exportado para as outras libs de RPC (compartilhamento.js) usarem o
// mesmo tratamento de erro.
export async function chamar(nome, parametros) {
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
// `turmaId` e a turma em que a sala nasce; pode ser mudada depois por
// moverSalaParaTurma (lib/professor.js).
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

// Critérios da nota oficial quando o aluno joga mais de uma vez
// (docs/TENTATIVAS-QUIZ-ABERTO.md).
export const CRITERIOS_NOTA = {
  maior: "Maior nota",
  media: "Média das tentativas",
};

// Troca o critério da sala e recalcula a nota de todo mundo. Pode ser
// feito com a sala aberta ou encerrada; não mexe em XP.
export function definirCriterioNota(salaId, criterio) {
  return chamar("definir_criterio_nota", {
    p_sala_id: salaId,
    p_criterio: criterio,
  });
}

// Complemento do detalhe da sala: `{ criterio_nota, max_tentativas,
// alunos: [{ player_id, tentativa_atual, em_andamento, tentativas: [...] }] }`.
export function tentativasDaSala(salaId) {
  return chamar("tentativas_da_sala", { p_sala_id: salaId });
}

// ADR 005: liga/desliga a ordem adaptativa da sala (do mais fácil ao mais
// difícil para CADA aluno, ajustada pelo desempenho dele no tópico). Vale
// a partir da próxima tentativa; quem está no meio de uma tentativa
// continua na ordem que já tinha. Só o professor que publicou pode chamar.
export function definirOrdemAdaptativa(salaId, ativa) {
  return chamar("definir_ordem_adaptativa", {
    p_sala_id: salaId,
    p_ativa: Boolean(ativa),
  });
}

// Proficiência do próprio aluno por tópico, já suavizada. `desvio` < 0
// significa que ele vai pior no tópico do que na média dele. Nunca expõe
// respostas corretas.
export async function minhaProficiencia() {
  return (await chamar("minha_proficiencia")) ?? [];
}

// ADR 005 v1.1: acerto do próprio aluno por tema (categoria) e subtema
// (subcategoria), do mais urgente para o menos urgente. `recomendado`
// marca o que o perfil sugere estudar. Só conta as respostas dele.
export async function meusTemasEstudo() {
  return (await chamar("meus_temas_estudo")) ?? [];
}

// --- Aluno -------------------------------------------------------------

// Porta de entrada por código. O aluno digita os 6 caracteres que o
// professor passou e o banco o coloca (ou o devolve) dentro da sala.
//
// Devolve `{ sala_id, jogador_id, codigo, modo, estado, finalizado,
// apelido, apelido_sugerido }`. `apelido` null = o aluno ainda nao
// escolheu o apelido desta sala; `apelido_sugerido` e o ultimo que usou.
// `modo` vem sempre `"assincrono"` — a chave sobreviveu à remoção do
// modo ao vivo só para não quebrar quem já lia esse JSON. `finalizado`
// diz se este aluno já terminou; quem já terminou entra normalmente e a
// tela mostra o resultado, em vez de dar erro.
export function entrarSala(codigo) {
  return chamar("entrar_sala", {
    p_codigo: (codigo ?? "").trim().toUpperCase(),
  });
}

// Apelido do aluno nesta sala: e o que o relatorio do professor mostra no
// lugar do nome. O banco normaliza os espacos, valida e recusa repetido.
export function definirApelido(salaId, apelido) {
  return chamar("definir_apelido", { p_sala_id: salaId, p_apelido: apelido });
}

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

// Pula a questão atual. Consome o `pulo_usado` do jogador e avança para
// a próxima pergunta.
export function pularAberta(salaId, perguntaIndex) {
  return chamar("pular_questao_aberta", {
    p_sala_id: salaId,
    p_pergunta_index: perguntaIndex ?? null,
  });
}

export async function congelarTempoAberta(salaId) {
  return chamar("congelar_tempo_aberta", {
    p_sala_id: salaId,
  });
}

// Ajuda das cartas (migration 20260928120000_cartas_ajuda_remoto): uma
// vez por partida o aluno vira uma carta e o banco elimina `quantidade`
// alternativas erradas (0 a 3) da pergunta atual. O indice vai junto
// pelo mesmo motivo de responderAberta: o banco recusa se a pergunta ja
// mudou. Devolve `{ quantidade, eliminadas: [id, ...] }`.
export function usarCartas(salaId, perguntaIndex, quantidade) {
  return chamar("usar_cartas", {
    p_sala_id: salaId,
    p_pergunta_index: perguntaIndex,
    p_quantidade: quantidade,
  });
}

// pergunta_aberta nao traz o estado das cartas, entao a tela pergunta a
// parte para restaurar tudo depois de um F5 (migration
// 20260929232941_cartas_guardar_eliminadas). Devolve
// `{ usadas, pergunta_index, eliminadas: [id, ...] }`; `eliminadas` so
// vale enquanto `pergunta_index` for a pergunta na tela.
export function estadoCartas(salaId) {
  return chamar("estado_cartas", { p_sala_id: salaId });
}

// "Encerrar e ver resultado": entrega o que fez sem responder o resto.
// Idempotente — o duplo clique no botão não credita XP duas vezes.
export function finalizarParticipacao(salaId) {
  return chamar("finalizar_participacao", { p_sala_id: salaId });
}

// Abre a próxima tentativa (máximo `sala.max_tentativas`, hoje 3). Só
// depois de finalizar a atual e com a janela aberta. Zera placar,
// ponteiro e ajudas da tentativa; a nota que o professor vê só muda
// quando a nova tentativa terminar. Devolve `{ tentativa, restantes }`.
export function jogarNovamente(salaId) {
  return chamar("jogar_novamente", { p_sala_id: salaId });
}