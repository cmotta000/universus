// src/components/Sidebar.jsx

import { Link, NavLink } from "react-router-dom";
import { usePerfil } from "../hooks/usePerfil";
import "../styles/sidebar.css";

// Cada papel tem o proprio menu. O professor cria, publica e acompanha;
// o aluno joga, entra por codigo e cuida do personagem. Ranking, Turmas e
// Quizzes Abertos existem nos dois, mas cada pagina monta a sua visao.
//
// Esconder aqui e so conforto: as telas exclusivas tem RotaProtegida e
// quem barra de verdade (ex.: professor jogando quiz de outro) e o banco.
const MENU_PROFESSOR = [
  { para: "/dashboard", icone: "fa-home", texto: "Início", end: true },
  { para: "/dashboard/jogos", icone: "fa-gamepad", texto: "Meus Jogos" },
  { para: "/dashboard/criar-quiz", icone: "fa-plus-circle", texto: "Criar Quiz" },
  { para: "/dashboard/pesquisa", icone: "fa-search", texto: "Banco de Quizzes" },
  { para: "/dashboard/salas", icone: "fa-users", texto: "Salas" },
  { para: "/dashboard/turmas", icone: "fa-graduation-cap", texto: "Turmas" },
  {
    para: "/dashboard/quizzes-abertos",
    icone: "fa-door-open",
    texto: "Meus Quizzes Abertos",
  },
  { para: "/dashboard/resultados", icone: "fa-chart-line", texto: "Resultados" },
  { para: "/dashboard/ranking", icone: "fa-trophy", texto: "Ranking dos Alunos" },
  { para: "/dashboard/configuracoes", icone: "fa-cog", texto: "Configurações" },
];

const MENU_ALUNO = [
  { para: "/dashboard", icone: "fa-home", texto: "Início", end: true },
  { para: "/dashboard/quizzes-abertos", icone: "fa-door-open", texto: "Quizzes Abertos" },
  { para: "/dashboard/entrar-sala", icone: "fa-gamepad", texto: "Entrar com Código" },
  { para: "/dashboard/turmas", icone: "fa-graduation-cap", texto: "Minhas Turmas" },
  { para: "/dashboard/pesquisa", icone: "fa-search", texto: "Pesquisa" },
  { para: "/dashboard/resultados", icone: "fa-chart-line", texto: "Meus Resultados" },
  { para: "/dashboard/temas", icone: "fa-bullseye", texto: "Meus Temas" },
  { para: "/dashboard/ranking", icone: "fa-trophy", texto: "Ranking" },
  { para: "/dashboard/personagem", icone: "fa-user-astronaut", texto: "Meu Personagem" },
  { para: "/dashboard/configuracoes", icone: "fa-cog", texto: "Configurações" },
];

function Sidebar() {
  const { perfil } = usePerfil();

  // Enquanto o perfil nao carrega, trata como aluno: e melhor o professor
  // ver o menu trocar do que o aluno ver o menu do professor piscar.
  const menu = perfil?.role === "professor" ? MENU_PROFESSOR : MENU_ALUNO;

  return (
    <aside className="sidebar">
      <Link className="sidebar-brand" to="/dashboard">
        <span className="sidebar-brand-icon">🌌</span>
        <span className="sidebar-brand-text">Universus</span>
      </Link>

      <nav className="sidebar-menu">
        {menu.map((item) => (
          <NavLink
            key={item.para}
            to={item.para}
            end={item.end}
            className="sidebar-link"
          >
            <i className={`fas ${item.icone}`}></i>
            <span>{item.texto}</span>
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}

export default Sidebar;