// src/pages/PesquisaPage.jsx

import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { usePerfil } from "../hooks/usePerfil";
import { criarSalaAberta } from "../lib/salaAberta";
import { minhasTurmas } from "../lib/turmas";

// Cores usadas só para dar identidade visual aos cards.
const CORES = ["#7C3AED", "#2563EB", "#EC4899", "#10B981", "#F59E0B"];

function PesquisaPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { perfil } = usePerfil();

  // Quem publica o quiz e o professor. O aluno entra pelo codigo.
  const ehProfessor = perfil?.role === "professor";

  const [quizzes, setQuizzes] = useState([]);
  const [searchTerm, setSearchTerm] = useState(searchParams.get("q") ?? "");
  const [carregando, setCarregando] = useState(true);
  const [publicando, setPublicando] = useState(null);
  const [publicado, setPublicado] = useState(null);
  const [erro, setErro] = useState("");

  // Era daqui que saíam as salas órfãs: esta tela abria sala sem
  // perguntar nada. Agora toda sala nasce numa turma, então a escolha
  // precisa existir aqui também — senão o botão só produziria erro.
  const [turmas, setTurmas] = useState([]);
  const [turma, setTurma] = useState("");

  const termo = searchParams.get("q") ?? "";

  useEffect(() => {
    let ativo = true;

    async function carregar() {
      try {
        setErro("");
        setCarregando(true);

        let consulta = supabase
          .from("quizzes")
          .select(
            "id, title, description, category, subcategoria, difficulty, qtd_perguntas, access_code, profiles(name)"
          )
          .eq("visibilidade", "publico")
          .order("created_at", { ascending: false })
          .limit(60);

        if (termo) {
          consulta = consulta.ilike("title", `%${termo}%`);
        }

        const { data, error } = await consulta;

        if (error) throw error;
        if (!ativo) return;

        setQuizzes(data ?? []);
      } catch (err) {
        if (ativo) setErro(err.message);
      } finally {
        if (ativo) setCarregando(false);
      }
    }

    carregar();

    return () => {
      ativo = false;
    };
  }, [termo]);

  useEffect(() => {
    if (!ehProfessor) return undefined;

    let ativo = true;

    minhasTurmas()
      .then((lista) => {
        if (ativo) setTurmas(lista ?? []);
      })
      // Falhar aqui não derruba a busca: o professor continua vendo os
      // quizzes, só não consegue abrir sala sem a lista de turmas.
      .catch(() => {
        if (ativo) setTurmas([]);
      });

    return () => {
      ativo = false;
    };
  }, [ehProfessor]);

  function pesquisar(e) {
    e.preventDefault();

    setSearchParams(searchTerm.trim() ? { q: searchTerm.trim() } : {});
  }

  // Publica o quiz para a turma escolhida, aberto na hora e sem prazo de
  // fechamento. Quem quiser agendar a janela usa a tela de Salas, que tem
  // o formulário completo; aqui o valor é o atalho: achou o quiz na
  // vitrine, põe no ar em um clique.
  async function publicar(quiz) {
    try {
      setErro("");
      setPublicando(quiz.id);

      const sala = await criarSalaAberta(quiz.id, {
        abreEm: new Date(),
        fechaEm: null,
        turmaId: turma,
      });

      setPublicado({ codigo: sala.codigo, titulo: quiz.title });
    } catch (err) {
      setErro(err.message);
    } finally {
      setPublicando(null);
    }
  }

  return (
    <div className="container-fluid position-relative">
      {/* Cabeçalho */}
      <div className="mb-5 text-center">
        <h1 className="display-5 fw-bold text-white">Pesquisar Quizzes 🔍</h1>
        <p className="text-light fs-5">
          Encontre quizzes públicos criados por outros jogadores e desafie seus
          amigos!
        </p>
      </div>

      {/* Campo de pesquisa */}
      <form className="mb-4 text-center" onSubmit={pesquisar}>
        <input
          type="text"
          className="form-control w-50 mx-auto"
          placeholder="Digite o nome do quiz..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          style={{
            borderRadius: "20px",
            padding: "10px 20px",
            fontSize: "1.1rem",
          }}
        />
      </form>

      {/* Só o professor publica, então só ele vê a escolha da turma. */}
      {ehProfessor && (
        <div className="d-flex flex-wrap justify-content-center align-items-center gap-2 mb-4">
          <label htmlFor="turma-pesquisa" className="text-light small mb-0">
            🎓 Publicar para:
          </label>

          <select
            id="turma-pesquisa"
            className="form-select form-select-sm bg-dark text-white border-secondary"
            style={{ maxWidth: "240px" }}
            value={turma}
            disabled={turmas.length === 0}
            onChange={(evento) => setTurma(evento.target.value)}
          >
            <option value="">
              {turmas.length === 0
                ? "Você ainda não tem turmas"
                : "Escolha uma turma..."}
            </option>

            {turmas.map((item) => (
              <option key={item.turma_id} value={item.turma_id}>
                {item.nome}
              </option>
            ))}
          </select>

          {turmas.length === 0 && (
            <Link to="/dashboard/turmas" className="btn btn-sm btn-outline-light">
              + Criar uma turma
            </Link>
          )}
        </div>
      )}

      {erro && <div className="alert alert-danger">{erro}</div>}

      {/* Código recém-publicado, para mandar no grupo da turma */}
      {publicado && (
        <div className="alert alert-success d-flex flex-wrap align-items-center gap-3">
          <span>
            <strong>{publicado.titulo}</strong> publicado. Código:{" "}
            <strong style={{ letterSpacing: ".15em" }}>{publicado.codigo}</strong>
          </span>

          <Link to="/dashboard/salas" className="btn btn-sm btn-outline-dark">
            Ver em Salas
          </Link>

          <button
            type="button"
            className="btn-close ms-auto"
            aria-label="Fechar aviso de publicação"
            onClick={() => setPublicado(null)}
          ></button>
        </div>
      )}

      {/* Listagem de quizzes */}
      {carregando ? (
        <p className="text-center text-light">Buscando quizzes...</p>
      ) : (
        <div className="row g-4">
          {quizzes.length > 0 ? (
            quizzes.map((quiz, indice) => (
              <div key={quiz.id} className="col-lg-4 col-md-6">
                <div
                  className="card border-0 shadow-lg h-100"
                  style={{
                    background: CORES[indice % CORES.length],
                    color: "#fff",
                    borderRadius: "20px",
                  }}
                >
                  <div className="card-body text-center py-5">
                    <i className="fas fa-question-circle fa-4x mb-4"></i>

                    <h3>{quiz.title}</h3>

                    {/* Matéria · assunto ajuda a escolher o quiz certo antes
                        de publicar. */}
                    <p className="small mb-2">
                      <span
                        className="badge"
                        style={{
                          background: "rgba(0,0,0,.25)",
                          color: "#fff",
                        }}
                      >
                        {quiz.category}
                        {quiz.subcategoria ? ` · ${quiz.subcategoria}` : ""}
                      </span>
                    </p>

                    <p className="mb-1">
                      {quiz.description || `Quiz de ${quiz.category}`}
                    </p>

                    <p className="small mb-1">
                      {quiz.qtd_perguntas ?? 0} perguntas · {quiz.difficulty}
                    </p>

                    {quiz.profiles?.name && (
                      <p className="small mb-0">por {quiz.profiles.name}</p>
                    )}

                    {ehProfessor ? (
                      <button
                        className="btn btn-light mt-3"
                        style={{ borderRadius: "20px" }}
                        disabled={publicando === quiz.id || !turma}
                        title={
                          !turma ? "Escolha a turma no topo da página" : undefined
                        }
                        onClick={() => publicar(quiz)}
                      >
                        {publicando === quiz.id
                          ? "Publicando..."
                          : "🚪 Publicar quiz"}
                      </button>
                    ) : (
                      <p className="small mb-0 mt-3 opacity-75">
                        Peça o código ao seu professor para jogar.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="text-center text-light">
              <p>Nenhum quiz encontrado.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default PesquisaPage;
