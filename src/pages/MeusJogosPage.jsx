// src/pages/MeusJogosPage.jsx

import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { usePerfil } from "../hooks/usePerfil";
import { CompartilharQuiz } from "../components/compartilhamento/CompartilharQuiz";
import {
  duplicarQuiz,
  quizzesCompartilhadosComigo,
  revogarCompartilhamentoQuiz,
} from "../lib/compartilhamento";

async function buscarMeusJogos(perfilId) {
  const { data, error } = await supabase
    .from("quizzes")
    .select(
      "id, title, description, category, subcategoria, difficulty, qtd_perguntas, access_code, visibilidade, created_at"
    )
    .eq("creator_id", perfilId)
    .order("created_at", { ascending: false });

  if (error) throw error;

  // Falha aqui nao esconde os quizzes do proprio professor.
  const recebidos = await quizzesCompartilhadosComigo().catch(() => []);

  return { quizzes: data ?? [], recebidos };
}

function MeusJogosPage() {
  const { perfil } = usePerfil();

  const [quizzes, setQuizzes] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [excluindo, setExcluindo] = useState(null);
  // ADR 0006: painel de compartilhamento aberto (id do quiz) e os quizzes
  // que outros professores passaram para este.
  const [compartilhando, setCompartilhando] = useState(null);
  const [recebidos, setRecebidos] = useState([]);
  const [ocupado, setOcupado] = useState(null);
  const [aviso, setAviso] = useState("");

  const aplicar = useCallback((resultado) => {
    setQuizzes(resultado.quizzes);
    setRecebidos(resultado.recebidos);
    setErro("");
  }, []);

  // Recarga depois de uma acao do professor: mostra o carregando de novo.
  const carregar = useCallback(async () => {
    if (!perfil) return;

    try {
      setErro("");
      setCarregando(true);
      aplicar(await buscarMeusJogos(perfil.id));
    } catch (err) {
      setErro(err.message);
    } finally {
      setCarregando(false);
    }
  }, [perfil, aplicar]);

  // Carga inicial (e quando o perfil muda): o estado so muda quando a
  // resposta chega. carregando ja comeca true.
  useEffect(() => {
    if (!perfil) return;

    let ativo = true;

    buscarMeusJogos(perfil.id)
      .then((resultado) => ativo && aplicar(resultado))
      .catch((err) => ativo && setErro(err.message))
      .finally(() => ativo && setCarregando(false));

    return () => {
      ativo = false;
    };
  }, [perfil, aplicar]);

  async function alternarVisibilidade(quiz) {
    const novo = quiz.visibilidade === "publico" ? "privado" : "publico";

    const { error } = await supabase
      .from("quizzes")
      .update({ visibilidade: novo })
      .eq("id", quiz.id);

    if (error) {
      setErro(error.message);
      return;
    }

    setQuizzes((lista) =>
      lista.map((item) =>
        item.id === quiz.id ? { ...item, visibilidade: novo } : item
      )
    );
  }

  async function excluir(quiz) {
    if (!window.confirm(`Excluir o quiz "${quiz.title}"?`)) return;

    try {
      setExcluindo(quiz.id);

      const { error } = await supabase.rpc("excluir_quiz", {
        p_quiz: quiz.id,
      });

      if (error) throw error;

      setQuizzes((lista) => lista.filter((item) => item.id !== quiz.id));
    } catch (err) {
      setErro(err.message);
    } finally {
      setExcluindo(null);
    }
  }

  async function duplicar(quiz) {
    try {
      setOcupado(quiz.id);
      setErro("");
      setAviso("");

      await duplicarQuiz(quiz.id);

      setAviso(`"${quiz.title}" foi copiado para os seus quizzes. A cópia é sua: pode publicar e mudar à vontade.`);

      await carregar();
    } catch (err) {
      setErro(err.message);
    } finally {
      setOcupado(null);
    }
  }

  async function sair(quiz) {
    if (!window.confirm(`Deixar de receber "${quiz.title}"? Salas que você já abriu com ele continuam.`)) return;

    try {
      setOcupado(quiz.id);
      setErro("");

      await revogarCompartilhamentoQuiz(quiz.id, perfil.id);

      setRecebidos((lista) => lista.filter((item) => item.id !== quiz.id));
    } catch (err) {
      setErro(err.message);
    } finally {
      setOcupado(null);
    }
  }

  return (
    <div className="container-fluid">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-5">
        <div>
          <h1 className="display-6 fw-bold text-white mb-1">
            Meus Jogos 🎯
          </h1>

          <p className="text-light mb-0">
            Os quizzes que você criou ficam salvos aqui.
          </p>
        </div>

        <div className="d-flex flex-wrap gap-2">
        <Link
          to="/dashboard/criar-quiz/guia"
          className="btn-universus btn-universus-glass btn-universus-lg"
        >
          <i className="fas fa-book-open" />
          Guia
        </Link>

        <Link
          to="/dashboard/criar-quiz"
          className="btn-universus btn-universus-primary btn-universus-lg"
        >
          <i className="fas fa-plus" />
          Criar Quiz
        </Link>
        </div>
      </div>

      {erro && <div className="alert alert-danger">{erro}</div>}
      {aviso && <div className="alert alert-success">{aviso}</div>}

      {carregando ? (
        <div className="loading-screen">
          <div className="spinner" />
          <p>Carregando seus quizzes...</p>
        </div>
      ) : quizzes.length === 0 ? (
        <div className="u-panel u-empty-state">
          <div className="u-empty-state-icon">🎯</div>
          <h4>Nenhum quiz criado ainda</h4>
          <p>Crie seu primeiro quiz e ele aparecerá aqui.</p>
          <Link
            to="/dashboard/criar-quiz"
            className="btn-universus btn-universus-primary mt-2"
          >
            <i className="fas fa-plus" />
            Criar meu primeiro quiz
          </Link>
        </div>
      ) : (
        <div className="row g-4">
          {quizzes.map((quiz) => {
            const ehPublico = quiz.visibilidade === "publico";
            const painelAberto = compartilhando === quiz.id;

            return (
              <div key={quiz.id} className="col-lg-4 col-md-6">
                <article className="u-quiz-card">
                  <div className="u-quiz-card-header">
                    <h4 className="u-quiz-card-title">{quiz.title}</h4>

                    <span
                      className={`u-badge ${
                        ehPublico ? "u-badge-success" : "u-badge-neutral"
                      }`}
                    >
                      <i className={`fas ${ehPublico ? "fa-globe" : "fa-lock"}`} />
                      {ehPublico ? "Público" : "Privado"}
                    </span>
                  </div>

                  {/* A subcategoria e o assunto dentro da materia: aparece
                      como selo para o professor achar o quiz de relance. */}
                  {quiz.subcategoria && (
                    <div className="mb-2">
                      <span className="u-badge u-badge-primary">
                        {quiz.subcategoria}
                      </span>
                    </div>
                  )}

                  {quiz.description && (
                    <p className="u-quiz-card-desc">{quiz.description}</p>
                  )}

                  <div className="u-quiz-meta-list">
                    <div className="u-quiz-meta-item">
                      <i className="fas fa-book" />
                      <span>
                        {quiz.category} · {quiz.difficulty}
                      </span>
                    </div>

                    <div className="u-quiz-meta-item">
                      <i className="fas fa-circle-question" />
                      <span>{quiz.qtd_perguntas ?? 0} perguntas</span>
                    </div>
                  </div>

                  <div className="u-quiz-code-box">
                    <span className="u-quiz-code-label">
                      <i className="fas fa-key text-gold" />
                      Código de acesso
                    </span>
                    <strong className="u-quiz-code-value">
                      {quiz.access_code}
                    </strong>
                  </div>

                  <div className="u-quiz-actions">
                    <Link
                      to={`/dashboard/jogos/${quiz.id}/editar`}
                      className="btn-universus btn-universus-primary btn-universus-sm"
                      aria-label={`Editar quiz ${quiz.title}`}
                    >
                      <i className="fas fa-pen" />
                      Editar
                    </Link>

                    <button
                      type="button"
                      className={`btn-universus btn-universus-sm btn-universus-glass ${
                        painelAberto ? "is-active" : ""
                      }`}
                      onClick={() =>
                        setCompartilhando(painelAberto ? null : quiz.id)
                      }
                    >
                      <i className={`fas ${painelAberto ? "fa-times" : "fa-share-nodes"}`} />
                      {painelAberto ? "Fechar" : "Compartilhar"}
                    </button>

                    <button
                      type="button"
                      className="btn-universus btn-universus-glass btn-universus-sm flex-grow-1"
                      onClick={() => alternarVisibilidade(quiz)}
                    >
                      <i className={`fas ${ehPublico ? "fa-lock" : "fa-globe"}`} />
                      {ehPublico ? "Tornar privado" : "Tornar público"}
                    </button>

                    <button
                      type="button"
                      className="btn-universus btn-universus-danger btn-universus-sm"
                      onClick={() => excluir(quiz)}
                      disabled={excluindo === quiz.id}
                      aria-label={`Excluir quiz ${quiz.title}`}
                    >
                      <i className="fas fa-trash-alt" />
                      {excluindo === quiz.id ? "..." : "Excluir"}
                    </button>
                  </div>

                  {painelAberto && <CompartilharQuiz quizId={quiz.id} />}
                </article>
              </div>
            );
          })}
        </div>
      )}

      {/* ADR 0006: quizzes que outros professores compartilharam. */}
      {recebidos.length > 0 && (
        <>
          <h2 className="h4 text-white mt-5 mb-1">Compartilhados comigo 🤝</h2>

          <p className="text-light small mb-3">
            Publique em Salas para abrir nas suas turmas. Para mudar perguntas,
            duplique: a cópia passa a ser sua.
          </p>

          <div className="row g-4">
            {recebidos.map((quiz) => (
              <div key={quiz.id} className="col-lg-4 col-md-6">
                <article className="u-quiz-card">
                  <div className="u-quiz-card-header">
                    <h4 className="u-quiz-card-title">{quiz.title}</h4>
                    <span className="u-badge u-badge-primary">
                      de {quiz.dono_nome}
                    </span>
                  </div>

                  <div className="u-quiz-meta-list">
                    <div className="u-quiz-meta-item">
                      <i className="fas fa-book" />
                      <span>
                        {quiz.category} · {quiz.difficulty}
                      </span>
                    </div>

                    <div className="u-quiz-meta-item">
                      <i className="fas fa-circle-question" />
                      <span>{quiz.qtd_perguntas ?? 0} perguntas</span>
                    </div>
                  </div>

                  <div className="u-quiz-actions">
                    <Link
                      to="/dashboard/salas"
                      className="btn-universus btn-universus-primary btn-universus-sm"
                    >
                      <i className="fas fa-door-open" />
                      Publicar
                    </Link>

                    <button
                      type="button"
                      className="btn-universus btn-universus-glass btn-universus-sm flex-grow-1"
                      disabled={ocupado === quiz.id}
                      onClick={() => duplicar(quiz)}
                    >
                      <i className="fas fa-copy" />
                      {ocupado === quiz.id ? "..." : "Duplicar"}
                    </button>

                    <button
                      type="button"
                      className="btn-universus btn-universus-danger btn-universus-sm"
                      disabled={ocupado === quiz.id}
                      onClick={() => sair(quiz)}
                    >
                      <i className="fas fa-sign-out-alt" />
                      Sair
                    </button>
                  </div>
                </article>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default MeusJogosPage;
