// src/components/Topbar.jsx

import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Avatar from "./Avatar";
import { useAudioSettings } from "../hooks/useAudioSettings";
import "../styles/topbar.css";

function Topbar({ onLogout, perfil, onToggleSidebar }) {
  const navigate = useNavigate();
  const { audioSettings, isPlaying, toggleMusicPreview } = useAudioSettings();

  const [open, setOpen] = useState(false);
  const [busca, setBusca] = useState("");
  const profileRef = useRef(null);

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

  useEffect(() => {
    if (!open) return undefined;

    function aoClicarFora(evento) {
      if (profileRef.current && !profileRef.current.contains(evento.target)) {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", aoClicarFora);
    return () => document.removeEventListener("mousedown", aoClicarFora);
  }, [open]);

  function pesquisar(e) {
    e.preventDefault();

    navigate(`/dashboard/pesquisa?q=${encodeURIComponent(busca.trim())}`);
  }

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="topbar-menu-btn"
          onClick={onToggleSidebar}
          aria-label="Abrir menu de navegação"
        >
          <i className="fas fa-bars" />
        </button>

        <form className="topbar-search" onSubmit={pesquisar}>
          <i className="fas fa-search topbar-search-icon" aria-hidden="true" />
          <input
            type="text"
            placeholder="Pesquisar quizzes..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </form>
      </div>

      <div className="topbar-right">
        <button
          type="button"
          className={`topbar-audio-btn ${
            isPlaying && audioSettings.sound_enabled && audioSettings.music_enabled
              ? "playing"
              : ""
          }`}
          onClick={toggleMusicPreview}
          title={
            isPlaying && audioSettings.sound_enabled && audioSettings.music_enabled
              ? "Pausar música ambiente"
              : "Tocar música ambiente (Universo & Estudos)"
          }
          aria-label={
            isPlaying && audioSettings.sound_enabled && audioSettings.music_enabled
              ? "Pausar música ambiente"
              : "Tocar música ambiente"
          }
        >
          <i
            className={`fas ${
              isPlaying && audioSettings.sound_enabled && audioSettings.music_enabled
                ? "fa-music"
                : "fa-volume-xmark"
            }`}
            aria-hidden="true"
          />
        </button>

        {ehProfessor ? (
          <Link to="/dashboard/criar-quiz" className="enter-room-btn" title="Criar Quiz">
            <i className="fas fa-plus" />
            <span>Criar Quiz</span>
          </Link>
        ) : (
          <Link to="/dashboard/entrar-sala" className="enter-room-btn" title="Entrar em Sala">
            <i className="fas fa-gamepad" />
            <span>Entrar em Sala</span>
          </Link>
        )}

        <div className="profile" ref={profileRef}>
          <button
            type="button"
            className="profile-button"
            onClick={() => setOpen((atual) => !atual)}
            aria-expanded={open}
          >
            {ehProfessor ? (
              <img src={avatar} alt="Avatar do professor" />
            ) : (
              <Avatar
                configuracao={configuracaoAvatar}
                tamanho={36}
              />
            )}

            <span className="profile-name">{nome}</span>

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
