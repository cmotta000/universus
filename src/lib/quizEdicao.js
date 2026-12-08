// src/lib/quizEdicao.js
//
// Edicao de quiz ja criado (migration 20261209150000_editar_quiz).
//
// O banco decide o que pode mudar: com aluno ja tendo jogado, o quiz fica
// "travado" e so aceita titulo, descricao, visibilidade e correcao de
// texto. A tela le `travado` daqui para desabilitar o resto antes de o
// professor perder tempo editando algo que seria recusado.

import { supabase } from "./supabaseClient";

// Banco guarda sem acento (CHECK), o formulario do quiz mostra com acento.
const ROTULO_DIFICULDADE = {
  Facil: "Fácil",
  Medio: "Médio",
  Dificil: "Difícil",
};

export async function carregarQuizParaEdicao(quizId) {
  const { data, error } = await supabase.rpc("quiz_para_edicao", {
    p_quiz: quizId,
  });

  if (error) throw new Error(error.message);

  const dificuldadeQuiz = data.dificuldade;
  const subcategoriaQuiz = data.subcategoria ?? "";

  return {
    codigo: data.access_code,
    jogadores: data.jogadores ?? 0,
    travado: Boolean(data.travado),
    quiz: {
      titulo: data.titulo ?? "",
      categoria: data.categoria ?? "",
      subcategoria: subcategoriaQuiz,
      descricao: data.descricao ?? "",
      dificuldade: ROTULO_DIFICULDADE[dificuldadeQuiz] ?? "Fácil",
      tempo: data.tempo ?? 30,
      visibilidade: data.visibilidade ?? "privado",
    },
    // O banco grava a dificuldade e a subcategoria em toda pergunta (herdadas
    // do quiz quando o professor nao escolheu). Volta como "" quando bate com
    // a do quiz, para o formulario mostrar "Herda do quiz" de novo.
    perguntas: (data.perguntas ?? []).map((p) => ({
      id: p.id,
      pergunta: p.pergunta ?? "",
      alternativas: p.alternativas ?? [],
      correta: Number.isInteger(p.correta) ? p.correta : null,
      // Migration 20261210120000: tipo e imagens ("" = sem imagem).
      tipo: p.tipo === "vf" ? "vf" : "multipla",
      imagemUrl: p.imagem_url ?? "",
      imagensAlternativas: (p.imagens_alternativas ?? []).map((url) => url ?? ""),
      subcategoria:
        p.subcategoria && p.subcategoria !== subcategoriaQuiz
          ? p.subcategoria
          : "",
      dificuldade:
        p.dificuldade && p.dificuldade !== dificuldadeQuiz ? p.dificuldade : "",
    })),
  };
}

export async function salvarEdicaoQuiz(quizId, quiz, perguntas, sinal) {
  let chamada = supabase.rpc("editar_quiz", {
    p_quiz: quizId,
    p_titulo: quiz.titulo,
    p_categoria: quiz.categoria,
    p_dificuldade: quiz.dificuldade,
    p_tempo: quiz.tempo,
    p_perguntas: perguntas,
    p_descricao: quiz.descricao.trim() || "",
    p_visibilidade: quiz.visibilidade,
    p_subcategoria: quiz.subcategoria.trim() || null,
  });

  if (sinal) chamada = chamada.abortSignal(sinal);

  const { error } = await chamada;

  if (error) throw error;
}
