import { Link, NavLink } from "react-router-dom";
import { usePerfil } from "../hooks/usePerfil";
import LogoUniversus from "./LogoUniversus";
import "../styles/sidebar.css";

function Sidebar({ aberta = false, aoFechar }) {
  const { perfil, carregando } = usePerfil();

  const ehProfessor = perfil?.role === "professor";
  const ehAluno = perfil?.role === "aluno";

  function handleNavegar() {
    aoFechar?.();
  }

  return (
    <aside className={`sidebar ${aberta ? "open" : ""}`}>
      <div className="sidebar-brand-row">
        <Link className="sidebar-brand" to="/dashboard" onClick={handleNavegar}>
          <LogoUniversus variante="compacto" />
        </Link>

        <button
          type="button"
          className="sidebar-close-btn"
          onClick={handleNavegar}
          aria-label="Fechar menu"
        >
          <i className="fas fa-times" />
        </button>
      </div>

      {carregando ? (
        <nav className="sidebar-menu">
          <span className="sidebar-link">
            Carregando menu...
          </span>
        </nav>
      ) : (
        <nav className="sidebar-menu">

          <NavLink to="/dashboard" end className="sidebar-link" onClick={handleNavegar}>
            <i className="fas fa-home"></i>
            <span>Início</span>
          </NavLink>

          {ehProfessor && (
            <>
              <NavLink to="/dashboard/jogos" className="sidebar-link" onClick={handleNavegar}>
                <i className="fas fa-gamepad"></i>
                <span>Meus Jogos</span>
              </NavLink>

              <NavLink to="/dashboard/criar-quiz" end className="sidebar-link" onClick={handleNavegar}>
                <i className="fas fa-plus-circle"></i>
                <span>Criar Quiz</span>
              </NavLink>

              <NavLink to="/dashboard/criar-quiz/guia" className="sidebar-link" onClick={handleNavegar}>
                <i className="fas fa-book-open"></i>
                <span>Guia do Professor</span>
              </NavLink>
            </>
          )}

          <NavLink to="/dashboard/pesquisa" className="sidebar-link" onClick={handleNavegar}>
            <i className="fas fa-search"></i>
            <span>Pesquisa</span>
          </NavLink>

          <NavLink to="/dashboard/resultados" className="sidebar-link" onClick={handleNavegar}>
            <i className="fas fa-chart-line"></i>
            <span>
              {ehProfessor ? "Resultados" : "Meus Resultados"}
            </span>
          </NavLink>

          {ehAluno && (
            <NavLink to="/dashboard/temas" className="sidebar-link" onClick={handleNavegar}>
              <i className="fas fa-bullseye"></i>
              <span>Meus Temas</span>
            </NavLink>
          )}

          <NavLink to="/dashboard/ranking" className="sidebar-link" onClick={handleNavegar}>
            <i className="fas fa-trophy"></i>
            <span>Ranking</span>
          </NavLink>

          {ehProfessor && (
            <NavLink to="/dashboard/salas" className="sidebar-link" onClick={handleNavegar}>
              <i className="fas fa-users"></i>
              <span>Salas</span>
            </NavLink>
          )}

          {ehProfessor && (
            <NavLink to="/dashboard/assistente" className="sidebar-link" onClick={handleNavegar}>
              <i className="fas fa-robot"></i>
              <span>Assistente</span>
            </NavLink>
          )}

          <NavLink to="/dashboard/turmas" className="sidebar-link" onClick={handleNavegar}>
            <i className="fas fa-graduation-cap"></i>
            <span>Turmas</span>
          </NavLink>

          <NavLink to="/dashboard/quizzes-abertos" className="sidebar-link" onClick={handleNavegar}>
            <i className="fas fa-door-open"></i>
            <span>Quizzes Abertos</span>
          </NavLink>

          {ehAluno && (
            <>
              <NavLink to="/dashboard/entrar-sala" className="sidebar-link" onClick={handleNavegar}>
                <i className="fas fa-gamepad"></i>
                <span>Entrar com Código</span>
              </NavLink>

              <NavLink to="/dashboard/personagem" className="sidebar-link" onClick={handleNavegar}>
                <i className="fas fa-user-astronaut"></i>
                <span>Meu Personagem</span>
              </NavLink>
            </>
          )}

          <NavLink to="/dashboard/configuracoes" className="sidebar-link" onClick={handleNavegar}>
            <i className="fas fa-cog"></i>
            <span>Configurações</span>
          </NavLink>

        </nav>
      )}
    </aside>
  );
}

export default Sidebar;
