// src/pages/DetalheTurmaPage.jsx
//
// A pagina de UMA turma, para os dois publicos:
//
//   professor -> o painel de resultados inteiro, travado nesta turma,
//                mais a lista de quem entrou;
//   aluno     -> os quizzes abertos da turma, para jogar.
//
// O painel do professor e o proprio ResultadosProfessor com `turmaFixa`:
// um segundo painel quase igual sairia de sincronia com o global no
// primeiro ajuste que alguem fizesse em um dos dois.
//
// A rota tambem aceita o pseudo-id "sem-turma" (SEM_TURMA), que abre as
// salas soltas do professor. Nao e uma linha de public.turmas, e um
// recorte - mas para quem esta navegando e mais uma gaveta, e merece a
// mesma pagina.

import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { usePerfil } from "../hooks/usePerfil";
import { SEM_TURMA } from "../lib/professor";
import { minhasTurmas, minhasTurmasAluno } from "../lib/turmas";
import ResultadosProfessor from "../components/resultados/ResultadosProfessor";
import MembrosDaTurma from "../components/turmas/MembrosDaTurma";
import TurmaAlunoDetalhe from "../components/turmas/TurmaAlunoDetalhe";
import "../styles/relatorios.css";

function DetalheTurmaPage() {
  const { turmaId } = useParams();
  const { perfil, carregando: carregandoPerfil } = usePerfil();

  const ehProfessor = perfil?.role === "professor";
  const soltas = turmaId === SEM_TURMA;

  // Só para o cabeçalho. Os painéis abaixo não dependem disto: cada um
  // recebe o id e vai ao banco sozinho.
  const [turma, setTurma] = useState(null);
  const [sumiu, setSumiu] = useState(false);

  // Aba do professor. O aluno não tem abas: dentro da turma ele só quer
  // a lista de quizzes.
  const [aba, setAba] = useState("resultados");

  useEffect(() => {
    if (soltas || carregandoPerfil || !perfil) return undefined;

    let ativo = true;

    const buscar = ehProfessor ? minhasTurmas() : minhasTurmasAluno();

    buscar
      .then((lista) => {
        if (!ativo) return;

        const achada = (lista ?? []).find((t) => t.turma_id === turmaId);

        // Turma inexistente, de outro professor ou da qual o aluno saiu:
        // os painéis devolveriam tudo vazio sem explicar nada, e a pessoa
        // ficaria olhando para uma tela em branco sem saber por quê.
        setTurma(achada ?? null);
        setSumiu(!achada);
      })
      .catch(() => {
        // Falha de rede não é "turma não existe": deixa o cabeçalho
        // genérico e o painel abaixo mostra o próprio erro.
        if (ativo) setTurma(null);
      });

    return () => {
      ativo = false;
    };
  }, [turmaId, soltas, ehProfessor, carregandoPerfil, perfil]);

  if (carregandoPerfil) {
    return <p className="text-light">Carregando...</p>;
  }

  const titulo = soltas ? "Sem turma" : (turma?.nome ?? "Turma");

  return (
    <div className="container-fluid">
      <div className="mb-4">
        <Link
          to="/dashboard/turmas"
          className="btn btn-sm btn-outline-light mb-3"
        >
          ← Minhas turmas
        </Link>

        <h1 className="display-6 fw-bold text-white mb-1">
          {soltas ? "📥" : "🎓"} {titulo}
        </h1>

        <p className="text-light mb-0">
          {soltas
            ? "Salas que foram abertas sem escolher turma. Use o seletor na tabela de partidas para arquivar cada uma."
            : ehProfessor
              ? "Participação, acertos e onde esta turma trava — só as salas dela."
              : "Os quizzes desta turma. Jogue cada um quando quiser, respeitando o prazo."}
        </p>
      </div>

      {sumiu ? (
        <div className="alert alert-warning">
          {ehProfessor
            ? "Essa turma não existe mais ou não é sua."
            : "Você não está nesta turma. Peça o convite ao professor."}{" "}
          <Link to="/dashboard/turmas" className="alert-link">
            Voltar para as turmas
          </Link>
          .
        </div>
      ) : ehProfessor ? (
        <>
          {/* As abas só existem para o professor, e só quando há uma
              turma de verdade: "Sem turma" é um recorte de salas, não
              tem membros para listar. */}
          {!soltas && (
            <ul className="nav nav-tabs mb-4">
              <li className="nav-item">
                <button
                  type="button"
                  className={`nav-link ${aba === "resultados" ? "active" : ""}`}
                  onClick={() => setAba("resultados")}
                >
                  📊 Resultados
                </button>
              </li>

              <li className="nav-item">
                <button
                  type="button"
                  className={`nav-link ${aba === "membros" ? "active" : ""}`}
                  onClick={() => setAba("membros")}
                >
                  👥 Quem entrou
                  {turma?.membros > 0 && ` (${turma.membros})`}
                </button>
              </li>
            </ul>
          )}

          {aba === "membros" && !soltas ? (
            <MembrosDaTurma turmaId={turmaId} />
          ) : (
            <ResultadosProfessor turmaFixa={turmaId} />
          )}
        </>
      ) : (
        // `key` força a remontagem ao trocar de turma: sem ela, navegar
        // de uma turma para outra deixaria os quizzes da anterior na tela
        // até a nova resposta chegar.
        <TurmaAlunoDetalhe key={turmaId} turmaId={turmaId} />
      )}
    </div>
  );
}

export default DetalheTurmaPage;
