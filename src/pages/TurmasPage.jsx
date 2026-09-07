// src/pages/TurmasPage.jsx
//
// A mesma rota atende os dois publicos, como ResultadosPage ja fazia: o
// professor administra as turmas que criou, o aluno ve as que entrou e
// as publicas que pode entrar. Aqui so decidimos qual painel montar.

import { usePerfil } from "../hooks/usePerfil";
import TurmasProfessor from "../components/turmas/TurmasProfessor";
import TurmasAluno from "../components/turmas/TurmasAluno";
import "../styles/relatorios.css";

function TurmasPage() {
  const { perfil, carregando, erro } = usePerfil();

  if (carregando) {
    return <p className="text-light">Carregando...</p>;
  }

  if (erro) {
    return (
      <div className="container-fluid">
        <div className="alert alert-danger">{erro}</div>
      </div>
    );
  }

  const ehProfessor = perfil?.role === "professor";

  return (
    <div className="container-fluid">
      {ehProfessor ? <TurmasProfessor /> : <TurmasAluno />}
    </div>
  );
}

export default TurmasPage;
