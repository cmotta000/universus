// src/pages/QuizzesAbertosPage.jsx
//
// Vitrine dos quizzes abertos: o que da para jogar agora, no ritmo do
// aluno, dentro da janela que o professor definiu. E a porta de entrada
// do modo assincrono — quem tem codigo na mao vai por "Entrar em Sala".
//
// O professor ve outra vitrine: so os quizzes que ele publicou (o banco
// ja filtra em salas_abertas), para testar e ir ao painel. Quiz de outro
// professor ele nao joga.

import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { salasAbertas } from "../lib/salaAberta";
import { entrarSala } from "../lib/salaAberta";
import { usePerfil } from "../hooks/usePerfil";
import FiltroCategoria from "../components/ui/FiltroCategoria";
import EstadoVazio from "../components/ui/EstadoVazio";
import CartaoQuizAberto from "../components/quizAberto/CartaoQuizAberto";

import "../styles/partida.css";
import "../styles/quizAberto.css";

const LIMITE = 60;

// A contagem regressiva nao precisa de segundo a segundo: o texto muda em
// minutos. Um minuto de relogio mantem a tela honesta sem pesar.
const INTERVALO_RELOGIO = 60 * 1000;

// O catalogo do filtro sai das proprias salas abertas: filtrar por uma
// materia que nao tem quiz aberto so devolveria tela vazia.
function catalogoDasSalas(linhas) {
  const porCategoria = new Map();

  for (const linha of linhas) {
    const categoria = (linha.categoria ?? "").trim();

    if (!categoria) continue;

    const atual = porCategoria.get(categoria) ?? { categoria, subcategorias: [] };
    const subcategoria = (linha.subcategoria ?? "").trim();

    if (
      subcategoria &&
      !atual.subcategorias.some((item) => item.nome === subcategoria)
    ) {
      atual.subcategorias.push({ nome: subcategoria });
    }

    porCategoria.set(categoria, atual);
  }

  return [...porCategoria.values()].sort((a, b) =>
    a.categoria.localeCompare(b.categoria, "pt-BR")
  );
}

function normalizar(texto) {
  return (texto ?? "")
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

function QuizzesAbertosPage() {
  const navigate = useNavigate();
  const { perfil } = usePerfil();
  const ehProfessor = perfil?.role === "professor";

  const [linhas, setLinhas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [entrando, setEntrando] = useState(null);
  const [busca, setBusca] = useState("");
  const [filtros, setFiltros] = useState({ categoria: "", subcategoria: "" });

  // Guardado em estado para que os textos de prazo se atualizem sozinhos
  // sem depender de o aluno recarregar a pagina.
  const [agora, setAgora] = useState(() => new Date());

  useEffect(() => {
    let ativo = true;

    salasAbertas(LIMITE)
      .then((dados) => {
        if (!ativo) return;

        setLinhas(dados ?? []);
        setErro("");
      })
      .catch((err) => {
        if (ativo) setErro(err.message);
      })
      .finally(() => {
        if (ativo) setCarregando(false);
      });

    return () => {
      ativo = false;
    };
  }, []);

  useEffect(() => {
    const relogio = setInterval(() => setAgora(new Date()), INTERVALO_RELOGIO);

    return () => clearInterval(relogio);
  }, []);

  const catalogo = useMemo(() => catalogoDasSalas(linhas), [linhas]);

  const visiveis = useMemo(() => {
    const termo = normalizar(busca).trim();

    return linhas.filter((linha) => {
      if (filtros.categoria && linha.categoria !== filtros.categoria) return false;
      if (filtros.subcategoria && linha.subcategoria !== filtros.subcategoria) {
        return false;
      }

      if (!termo) return true;

      return (
        normalizar(linha.quiz_titulo).includes(termo) ||
        (!ehProfessor && normalizar(linha.professor).includes(termo))
      );
    });
  }, [linhas, filtros, busca, ehProfessor]);

  const temFiltro = Boolean(filtros.categoria || busca.trim());

  async function jogar(linha) {
    try {
      setErro("");
      setEntrando(linha.sala_id);

      await entrarSala(linha.codigo);

      navigate(`/dashboard/quiz-aberto/${linha.codigo}`);
    } catch (err) {
      setErro(err.message);
      setEntrando(null);
    }
  }

  return (
    <div className="container-fluid aberto-secao">
      <div className="d-flex flex-wrap align-items-start justify-content-between gap-3 mb-4">
        <div>
          <h1 className="display-6 fw-bold text-white mb-1">
            {ehProfessor ? "Meus Quizzes Abertos 🚪" : "Quizzes Abertos 🚪"}
          </h1>

          <p className="text-light mb-0">
            {ehProfessor
              ? "Os quizzes que você publicou e ainda estão no prazo. Teste antes da turma ou vá ao painel."
              : "Jogue quando quiser, no seu ritmo — só respeite o prazo de cada quiz."}
          </p>
        </div>

        {ehProfessor ? (
          <Link to="/dashboard/salas" className="partida-botao partida-botao-claro">
            🎛️ Publicar um quiz
          </Link>
        ) : (
          <Link to="/dashboard/entrar-sala" className="partida-botao partida-botao-claro">
            🔑 Tenho um código
          </Link>
        )}
      </div>

      {erro && <div className="alert alert-danger">{erro}</div>}

      {/* Filtros */}
      <div className="partida-painel p-3 p-md-4 mb-4">
        <div className="row g-3 align-items-end">
          <div className="col-12 col-md-4 col-lg-4">
            <label className="form-label text-light small mb-1" htmlFor="busca-quiz">
              Buscar
            </label>

            <input
              id="busca-quiz"
              type="search"
              className="form-control form-control-sm"
              placeholder={ehProfessor ? "Título do quiz" : "Título do quiz ou professor"}
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>

          <FiltroCategoria
            catalogo={catalogo}
            categoria={filtros.categoria}
            subcategoria={filtros.subcategoria}
            onChange={({ categoria, subcategoria }) =>
              setFiltros({ categoria, subcategoria })
            }
          />

          <div className="col-12 col-lg-2">
            {temFiltro && (
              <button
                type="button"
                className="btn btn-sm btn-outline-light w-100"
                onClick={() => {
                  setFiltros({ categoria: "", subcategoria: "" });
                  setBusca("");
                }}
              >
                Limpar
              </button>
            )}
          </div>
        </div>
      </div>

      {carregando ? (
        <p className="text-light">Procurando quizzes abertos...</p>
      ) : visiveis.length === 0 ? (
        <EstadoVazio
          icone="🛰️"
          titulo={
            temFiltro
              ? "Nenhum quiz aberto nesse recorte"
              : ehProfessor
                ? "Você não tem quiz aberto agora"
                : "Nenhum quiz aberto por enquanto"
          }
          texto={
            temFiltro
              ? ehProfessor
                ? "Tente outra matéria ou limpe a busca."
                : "Tente outra matéria ou limpe a busca — outros professores podem ter publicado algo."
              : ehProfessor
                ? "Publique um quiz para uma turma e ele aparece aqui, pronto para você testar."
                : "Assim que um professor publicar um quiz aberto, ele aparece aqui. Se você já tem um código, entre direto pela sala."
          }
          acao={
            ehProfessor
              ? { para: "/dashboard/salas", texto: "🎛️ Publicar um quiz" }
              : { para: "/dashboard/entrar-sala", texto: "🔑 Tenho um código" }
          }
        />
      ) : (
        <>
          <div className="row g-4">
            {visiveis.map((linha) => (
              <div key={linha.sala_id} className="col-xl-4 col-lg-6">
                <CartaoQuizAberto
                  linha={linha}
                  agora={agora}
                  entrando={entrando === linha.sala_id}
                  bloqueado={Boolean(entrando)}
                  aoJogar={() => jogar(linha)}
                />
              </div>
            ))}
          </div>

          <p className="text-light small mt-4 mb-0">
            {visiveis.length} de {linhas.length} quizzes abertos.
          </p>
        </>
      )}
    </div>
  );
}

export default QuizzesAbertosPage;
