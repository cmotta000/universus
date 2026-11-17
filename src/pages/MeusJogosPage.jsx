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

const CARTAO = {
  background: "rgba(255,255,255,.03)",
  border: "1px solid rgba(255,255,255,.08)",
  borderRadius: "20px",
};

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
      <div className="d-flex justify-content-between align-items-center mb-5">
        <div>
          <h1 className="display-6 fw-bold text-white mb-1">
            Meus Jogos 🎯
          </h1>

          <p className="text-light mb-0">
            Os quizzes que você criou ficam salvos aqui.
          </p>
        </div>

        <Link
          to="/dashboard/criar-quiz"
          className="btn btn-lg"
          style={{ background: "#7C3AED", color: "#fff", border: "none" }}
        >
          ➕ Criar Quiz
        </Link>
      </div>

      {erro && <div className="alert alert-danger">{erro}</div>}
      {aviso && <div className="alert alert-success">{aviso}</div>}

      {carregando ? (
        <p className="text-light">Carregando seus quizzes...</p>
      ) : quizzes.length === 0 ? (
        <div
          className="card border-0 text-center"
          style={CARTAO}
        >
          <div className="card-body py-5">
            <h4 className="text-white">Nenhum quiz criado ainda</h4>

            <p className="text-light mb-0">
              Crie seu primeiro quiz e ele aparecerá aqui.
            </p>
          </div>
        </div>
      ) : (
        <div className="row g-4">
          {quizzes.map((quiz) => (
            <div key={quiz.id} className="col-lg-4 col-md-6">
              <div
                className="card border-0 h-100"
                style={CARTAO}
              >
                <div className="card-body d-flex flex-column">
                  <div className="d-flex justify-content-between align-items-start mb-2">
                    <h4 className="text-white mb-0">{quiz.title}</h4>

                    <span
                      className="badge"
                      style={{
                        background:
                          quiz.visibilidade === "publico"
                            ? "rgba(34,197,94,.25)"
                            : "rgba(255,255,255,.12)",
                        color: "#fff",
                      }}
                    >
                      {quiz.visibilidade === "publico"
                        ? "Público"
                        : "Privado"}
                    </span>
                  </div>

                  {/* A subcategoria e o assunto dentro da materia: aparece
                      como selo para o professor achar o quiz de relance. */}
                  {quiz.subcategoria && (
                    <span
                      className="badge mb-2 align-self-start"
                      style={{
                        background: "rgba(167,139,250,.22)",
                        color: "#A78BFA",
                      }}
                    >
                      {quiz.subcategoria}
                    </span>
                  )}

                  {quiz.description && (
                    <p className="text-light small mb-3">
                      {quiz.description}
                    </p>
                  )}

                  <p className="text-light mb-1">
                    📚 {quiz.category} · {quiz.difficulty}
                  </p>

                  <p className="text-light mb-1">
                    ❓ {quiz.qtd_perguntas ?? 0} perguntas
                  </p>

                  <p className="text-light mb-4">
                    🔑 Código: <strong>{quiz.access_code}</strong>
                  </p>

                  <div className="mt-auto d-flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-light"
                      onClick={() =>
                        setCompartilhando(compartilhando === quiz.id ? null : quiz.id)
                      }
                    >
                      {compartilhando === quiz.id ? "Fechar" : "🤝 Compartilhar"}
                    </button>

                    <button
                      type="button"
                      className="btn btn-sm btn-outline-light flex-grow-1"
                      onClick={() => alternarVisibilidade(quiz)}
                    >
                      {quiz.visibilidade === "publico"
                        ? "Tornar privado"
                        : "Tornar público"}
                    </button>

                    <button
                      type="button"
                      className="btn btn-sm btn-outline-danger"
                      onClick={() => excluir(quiz)}
                      disabled={excluindo === quiz.id}
                    >
                      {excluindo === quiz.id ? "..." : "Excluir"}
                    </button>
                  </div>

                  {compartilhando === quiz.id && <CompartilharQuiz quizId={quiz.id} />}
                </div>
              </div>
            </div>
          ))}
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
                <div className="card border-0 h-100" style={CARTAO}>
                  <div className="card-body d-flex flex-column">
                    <h4 className="text-white mb-1">{quiz.title}</h4>

                    <p className="small mb-2" style={{ color: "#A78BFA" }}>
                      de {quiz.dono_nome}
                    </p>

                    <p className="text-light mb-1">
                      📚 {quiz.category} · {quiz.difficulty}
                    </p>

                    <p className="text-light mb-4">
                      ❓ {quiz.qtd_perguntas ?? 0} perguntas
                    </p>

                    <div className="mt-auto d-flex flex-wrap gap-2">
                      <Link to="/dashboard/salas" className="btn btn-sm btn-outline-light">
                        🚪 Publicar
                      </Link>

                      <button
                        type="button"
                        className="btn btn-sm btn-outline-light flex-grow-1"
                        disabled={ocupado === quiz.id}
                        onClick={() => duplicar(quiz)}
                      >
                        {ocupado === quiz.id ? "..." : "📄 Duplicar para mim"}
                      </button>

                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger"
                        disabled={ocupado === quiz.id}
                        onClick={() => sair(quiz)}
                      >
                        Sair
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default MeusJogosPage;
