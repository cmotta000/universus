// src/lib/professor.js
//
// Painel da turma. Todas as RPCs daqui filtram por salas.host_id =
// auth.uid() dentro do banco, entao o professor so enxerga as proprias
// salas e o aluno que chamar recebe lista vazia - nao existe parametro
// de "de quem sao os dados" para alguem forjar.
//
// A turma (public.turmas) apenas refina POR CIMA desse recorte: entrar
// numa turma nunca amplia o que o professor ve, so estreita.

import { supabase } from "./supabaseClient";

async function chamar(nome, parametros) {
  const { data, error } = await supabase.rpc(nome, parametros);

  if (error) throw new Error(error.message);

  return data;
}

// O recorte viaja pela tela como um valor unico de <select> ou como um
// parametro de rota, porque os dois so carregam um valor. Sao tres
// estados e o banco os recebe como um par de parametros:
//
//   TODAS     ("" ou null) -> nenhum filtro
//   SEM_TURMA              -> so as salas soltas
//   "<uuid>"               -> so as salas daquela turma
//
// Traduzir num lugar so evita a tela ter que lembrar da combinacao
// (p_turma_id, p_sem_turma) em cinco chamadas diferentes.
export const TODAS = "";
export const SEM_TURMA = "sem-turma";

function filtroDeTurma(turma) {
  if (turma === SEM_TURMA) {
    return { p_turma_id: null, p_sem_turma: true };
  }

  return { p_turma_id: turma || null, p_sem_turma: false };
}

// As turmas em si (criar, convidar, administrar, entrar) moram em
// lib/turmas.js: elas atendem os dois papeis, e aqui so vivem os
// relatorios do professor.
//
// "Todas" e "Sem turma" nao sao turmas: sao recortes que a tela
// acrescenta ao seletor, nao linhas de public.turmas.

// KPIs do topo do painel. Vem como jsonb unico para a tela nao precisar
// somar nada.
export async function resumoProfessor(turma = TODAS) {
  const resumo = await chamar("resumo_professor", filtroDeTurma(turma));

  return (
    resumo ?? {
      quizzes: 0,
      salas: 0,
      partidas_encerradas: 0,
      alunos_unicos: 0,
      respondidas: 0,
      acertos: 0,
      aproveitamento: 0,
      media_participantes: 0,
    }
  );
}

// Uma linha por sala aberta pelo professor, da mais recente para a mais
// antiga.
export async function partidasDoProfessor(limite = 50, turma = TODAS) {
  return (
    (await chamar("partidas_do_professor", {
      p_limite: limite,
      ...filtroDeTurma(turma),
    })) ?? []
  );
}

// Placar da sala + acerto por pergunta + distribuicao das alternativas.
// Lanca "Essa sala nao e sua." quando o professor nao e o anfitriao.
export function detalheSalaProfessor(salaId) {
  return chamar("detalhe_sala_professor", { p_sala_id: salaId });
}

// ADR 0007. Chance de acerto de cada aluno por pergunta, lida do snapshot
// gravado no inicio da tentativa. Dono ou professor com quem a sala foi
// compartilhada; aluno e outros professores recebem erro no banco.
// Nunca chamar isto na visao do aluno.
export async function probabilidadeAcertoSala(salaId, perguntaId = null) {
  return (
    (await chamar("probabilidade_acerto_sala", {
      p_sala_id: salaId,
      p_pergunta_id: perguntaId,
    })) ?? []
  );
}

// Previa da chance ANTES de o aluno comecar: calculada agora, para os
// alunos da turma da sala (e quem ja entrou). Mesmo acesso da anterior.
export async function probabilidadeAcertoPrevia(salaId, perguntaId = null) {
  return (
    (await chamar("probabilidade_acerto_previa", {
      p_sala_id: salaId,
      p_pergunta_id: perguntaId,
    })) ?? []
  );
}

// So o dono: "v1" (padrao) ou "v2_experimental". A v2 promovida e
// configuracao no banco, nao passa por aqui.
export function definirFonteChance(salaId, fonte) {
  return chamar("definir_fonte_chance", { p_sala_id: salaId, p_fonte: fonte });
}

// Aproveitamento da turma por materia/subcategoria, pior primeiro.
export async function desempenhoProfessorPorTema(turma = TODAS) {
  return (
    (await chamar("desempenho_professor_por_tema", filtroDeTurma(turma))) ?? []
  );
}

// Uma linha por pergunta ja respondida nas salas do professor, com o
// rotulo que ela recebeu ao ser criada e a dificuldade que a turma
// mostrou na pratica (indice p = acertos / respondidas). As divergentes
// vem primeiro - sao as unicas que pedem acao.
//
// `minimo` e o piso de respostas para arriscar um veredito: abaixo dele
// o banco devolve dificuldade_observada nula em vez de rotular no ruido.
export async function dificuldadeObservada(minimo = 10, turma = TODAS) {
  return (
    (await chamar("dificuldade_observada_professor", {
      p_minimo: minimo,
      ...filtroDeTurma(turma),
    })) ?? []
  );
}

// Todos os alunos que ja passaram pelas salas do professor, somados.
export async function alunosDoProfessor(limite = 100, turma = TODAS) {
  return (
    (await chamar("alunos_do_professor", {
      p_limite: limite,
      ...filtroDeTurma(turma),
    })) ?? []
  );
}
