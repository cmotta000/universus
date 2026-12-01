// src/pages/HomePage.jsx

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { usePerfil } from "../hooks/usePerfil";
import "../styles/home.css";

function HomePage() {
  const { perfil } = usePerfil();

  const ehProfessor = perfil?.role === "professor";

  const [estatisticas, setEstatisticas] = useState({
    quizzes: 0,
    partidas: 0,
    pontos: 0,
    aproveitamento: null,
  });

  useEffect(() => {
    if (!perfil) return;

    let ativo = true;

    async function carregar() {
      const [quizzes, partidas, tentativas] = await Promise.all([
        supabase
          .from("quizzes")
          .select("id", { count: "exact", head: true })
          .eq("creator_id", perfil.id),

        supabase
          .from("quiz_attempts")
          .select("id", { count: "exact", head: true })
          .eq("student_id", perfil.id),

        supabase
          .from("quiz_attempts")
          .select("score, correct_answers, total_questions")
          .eq("student_id", perfil.id),
      ]);

      if (!ativo) return;

      const historico = tentativas.data ?? [];

      const acertos = historico.reduce(
        (total, item) => total + (item.correct_answers ?? 0),
        0
      );

      const questoes = historico.reduce(
        (total, item) => total + (item.total_questions ?? 0),
        0
      );

      setEstatisticas({
        quizzes: quizzes.count ?? 0,
        partidas: partidas.count ?? 0,
        pontos: historico.reduce(
          (total, item) => total + (item.score ?? 0),
          0
        ),
        aproveitamento: questoes > 0 ? Math.round((acertos / questoes) * 100) : null,
      });
    }

    carregar();

    return () => {
      ativo = false;
    };
  }, [perfil]);

  const acoesRapidas = ehProfessor
    ? [
        {
          to: "/dashboard/criar-quiz",
          icon: "fa-plus-circle",
          label: "Criar Quiz",
          desc: "Crie um novo jogo para sua turma",
          gradient: "linear-gradient(135deg, #7C3AED, #5B21B6)",
          glow: "rgba(124, 58, 237, 0.4)",
          emoji: "🚀",
        },
        {
          to: "/dashboard/salas",
          icon: "fa-users",
          label: "Publicar & Acompanhar",
          desc: "Abra um quiz para a turma",
          gradient: "linear-gradient(135deg, #2563EB, #1D4ED8)",
          glow: "rgba(37, 99, 235, 0.4)",
          emoji: "📡",
        },
        {
          to: "/dashboard/resultados",
          icon: "fa-chart-line",
          label: "Resultados da Turma",
          desc: "Veja notas e quem precisa de ajuda",
          gradient: "linear-gradient(135deg, #EC4899, #BE185D)",
          glow: "rgba(236, 72, 153, 0.4)",
          emoji: "📊",
        },
      ]
    : [
        {
          to: "/dashboard/resultados",
          icon: "fa-chart-line",
          label: "Meus Resultados",
          desc: "Partidas, acertos e evolução",
          gradient: "linear-gradient(135deg, #7C3AED, #5B21B6)",
          glow: "rgba(124, 58, 237, 0.4)",
          emoji: "📈",
        },
        {
          to: "/dashboard/entrar-sala",
          icon: "fa-gamepad",
          label: "Entrar com Código",
          desc: "Digite o código e jogue agora",
          gradient: "linear-gradient(135deg, #2563EB, #1D4ED8)",
          glow: "rgba(37, 99, 235, 0.4)",
          emoji: "🎮",
        },
        {
          to: "/dashboard/personagem",
          icon: "fa-user-astronaut",
          label: "Meu Personagem",
          desc: "Personalize seu avatar espacial",
          gradient: "linear-gradient(135deg, #EC4899, #BE185D)",
          glow: "rgba(236, 72, 153, 0.4)",
          emoji: "🧑‍🚀",
        },
      ];

  const stats = [
    {
      valor: ehProfessor
        ? estatisticas.quizzes
        : estatisticas.aproveitamento === null
        ? "–"
        : `${estatisticas.aproveitamento}%`,
      label: ehProfessor ? "Quizzes Criados" : "Aproveitamento",
      icon: ehProfessor ? "fa-gamepad" : "fa-bullseye",
      color: "var(--color-primary-light)",
    },
    {
      valor: estatisticas.partidas,
      label: "Partidas Jogadas",
      icon: "fa-play-circle",
      color: "var(--color-info)",
    },
    {
      valor: estatisticas.pontos.toLocaleString("pt-BR"),
      label: "Pontos Totais",
      icon: "fa-star",
      color: "var(--color-gold)",
    },
    {
      valor: `Lv. ${perfil?.nivel ?? 1}`,
      label: "Nível",
      icon: "fa-trophy",
      color: "var(--color-success-light)",
    },
  ];

  return (
    <div className="home-page">
      {/* Cabeçalho */}
      <div className="home-header">
        <div>
          <h1 className="home-title">
            Bem-vindo, {perfil?.name ?? "Explorador"} 🚀
          </h1>
          <p className="home-subtitle">
            {ehProfessor
              ? "Crie quizzes, publique para suas turmas e acompanhe a evolução delas."
              : "Aprenda, desafie seus amigos e evolua seu personagem."}
          </p>
        </div>

        {ehProfessor && (
          <Link to="/dashboard/criar-quiz" className="home-cta-btn">
            <i className="fas fa-plus" />
            Novo Quiz
          </Link>
        )}
      </div>

      {/* Ações rápidas */}
      <div className="home-actions-grid">
        {acoesRapidas.map((acao) => (
          <Link
            key={acao.to}
            to={acao.to}
            className="home-action-card"
            style={{
              "--card-gradient": acao.gradient,
              "--card-glow": acao.glow,
            }}
          >
            <div className="home-action-bg" style={{ background: acao.gradient }} />
            <div className="home-action-top">
              <div className="home-action-icon-box">
                <i className={`fas ${acao.icon}`} />
              </div>
              <span className="home-action-emoji" aria-hidden="true">{acao.emoji}</span>
            </div>
            <h3 className="home-action-label">{acao.label}</h3>
            <p className="home-action-desc">{acao.desc}</p>
            <div className="home-action-arrow">
              <i className="fas fa-arrow-right" />
            </div>
          </Link>
        ))}
      </div>

      {/* Estatísticas */}
      <div className="home-stats-section">
        <h2 className="home-section-title">
          <i className="fas fa-chart-bar" />
          Suas Estatísticas
        </h2>
        <div className="home-stats-grid">
          {stats.map((stat, i) => (
            <div key={i} className="home-stat-card">
              <div
                className="home-stat-icon"
                style={{ color: stat.color, background: `${stat.color}18` }}
              >
                <i className={`fas ${stat.icon}`} />
              </div>
              <div className="home-stat-valor" style={{ color: stat.color }}>
                {stat.valor}
              </div>
              <div className="home-stat-label">{stat.label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default HomePage;
