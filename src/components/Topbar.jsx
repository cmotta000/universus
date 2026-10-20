// src/components/Topbar.jsx

import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Avatar from "./Avatar";
import "../styles/topbar.css";

function Topbar({ onLogout, perfil }) {
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [busca, setBusca] = useState("");

  const nome = perfil?.name ?? "Jogador";
  const ehProfessor = perfil?.role === "professor";

  const avatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(
    nome
  )}&background=7B2FF7&color=fff`;

  const configuracaoAvatar = perfil?.avatar_config ?? {
    modelo: "masculino",
    cabelo: 1,
    olhos: 1,
    nariz: 1,
    boca: 1,
  };

  function pesquisar(e) {
    e.preventDefault();

    navigate(`/dashboard/pesquisa?q=${encodeURIComponent(busca.trim())}`);
  }

  return (
    <header className="topbar">
      <form className="topbar-search" onSubmit={pesquisar}>
        <input
          type="text"
          placeholder="Pesquisar quizzes..."
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
      </form>

      <div className="topbar-right">
        {ehProfessor ? (
          <Link to="/dashboard/criar-quiz" className="enter-room-btn">
            ➕ Criar Quiz
          </Link>
        ) : (
          <Link to="/dashboard/entrar-sala" className="enter-room-btn">
            🎮 Entrar em Sala
          </Link>
        )}

        <div className="profile">
          <button
            type="button"
            className="profile-button"
            onClick={() => setOpen((atual) => !atual)}
          >
            {ehProfessor ? (
              <img src={avatar} alt="Avatar do professor" />
            ) : (
              <Avatar
                configuracao={configuracaoAvatar}
                tamanho={40}
              />
            )}

            <span>{nome}</span>

            <i className="fas fa-chevron-down"></i>
          </button>

          {open && (
            <div className="profile-menu">
              <Link
                to="/dashboard/perfil"
                onClick={() => setOpen(false)}
              >
                👤 Meu Perfil
              </Link>

              {!ehProfessor && (
                <Link
                  to="/dashboard/personagem"
                  onClick={() => setOpen(false)}
                >
                  🚀 Meu Personagem
                </Link>
              )}

              <Link
                to="/dashboard/configuracoes"
                onClick={() => setOpen(false)}
              >
                ⚙️ Configurações
              </Link>

              <hr />

              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onLogout();
                }}
              >
                🚪 Sair
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export default Topbar;
