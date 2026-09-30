// src/components/Sidebar.jsx

import { Link, NavLink } from "react-router-dom";
import { usePerfil } from "../hooks/usePerfil";
import "../styles/sidebar.css";

function Sidebar() {
  const { perfil } = usePerfil();

  // Criar quiz, publicar e a lista de quizzes criados sao do professor.
  // Enquanto o perfil nao carrega, trata como aluno: e melhor o professor
  // ver o menu completar do que o aluno ver o menu do professor piscar.
  const ehProfessor = perfil?.role === "professor";

  return (
    <aside className="sidebar">
      <Link className="sidebar-brand" to="/dashboard">
        <span className="sidebar-brand-icon">🌌</span>
        <span className="sidebar-brand-text">Universus</span>
      </Link>

      <nav className="sidebar-menu">
        <NavLink to="/dashboard" end className="sidebar-link">
          <i className="fas fa-home"></i>
          <span>Início</span>
        </NavLink>

        {ehProfessor && (
          <NavLink to="/dashboard/jogos" className="sidebar-link">
            <i className="fas fa-gamepad"></i>
            <span>Meus Jogos</span>
          </NavLink>
        )}

        {ehProfessor && (
          <NavLink to="/dashboard/criar-quiz" className="sidebar-link">
            <i className="fas fa-plus-circle"></i>
            <span>Criar Quiz</span>
          </NavLink>
        )}

        <NavLink to="/dashboard/pesquisa" className="sidebar-link">
          <i className="fas fa-search"></i>
          <span>Pesquisa</span>
        </NavLink>

        <NavLink to="/dashboard/resultados" className="sidebar-link">
          <i className="fas fa-chart-line"></i>
          <span>{ehProfessor ? "Resultados" : "Meus Resultados"}</span>
        </NavLink>

        {!ehProfessor && (
          <NavLink to="/dashboard/temas" className="sidebar-link">
            <i className="fas fa-bullseye"></i>
            <span>Meus Temas</span>
          </NavLink>
        )}

        <NavLink to="/dashboard/ranking" className="sidebar-link">
          <i className="fas fa-trophy"></i>
          <span>Ranking</span>
        </NavLink>

        {ehProfessor && (
          <NavLink to="/dashboard/salas" className="sidebar-link">
            <i className="fas fa-users"></i>
            <span>Salas</span>
          </NavLink>
        )}

        {/* Turmas serve aos dois: o professor administra, o aluno entra
            pelo convite e joga os quizzes de dentro. */}
        <NavLink to="/dashboard/turmas" className="sidebar-link">
          <i className="fas fa-graduation-cap"></i>
          <span>Turmas</span>
        </NavLink>

        <NavLink to="/dashboard/quizzes-abertos" className="sidebar-link">
          <i className="fas fa-door-open"></i>
          <span>Quizzes Abertos</span>
        </NavLink>

        <NavLink to="/dashboard/entrar-sala" className="sidebar-link">
          <i className="fas fa-gamepad"></i>
          <span>Entrar com Código</span>
        </NavLink>

        <NavLink to="/dashboard/personagem" className="sidebar-link">
          <i className="fas fa-user-astronaut"></i>
          <span>Meu Personagem</span>
        </NavLink>

        <NavLink to="/dashboard/configuracoes" className="sidebar-link">
          <i className="fas fa-cog"></i>
          <span>Configurações</span>
        </NavLink>
      </nav>
    </aside>
  );
}

export default Sidebar;