
import { createBrowserRouter } from "react-router-dom";

import Layout from "./components/Layout";
import RotaProtegida from "./components/RotaProtegida";

// Autenticação
import LoginPage from "./pages/LoginPage";
import CriarContaPage from "./pages/CriarContaPage";
import RecuperarSenhaPage from "./pages/RecuperarSenhaPage";
import NovaSenhaPage from "./pages/NovaSenhaPage";
import AuthCallback from "./pages/AuthCallback";

// Dashboard
import HomePage from "./pages/HomePage";
import MeusJogosPage from "./pages/MeusJogosPage";
import CriarQuizPage from "./pages/CriarQuizPage";
import EditarQuizPage from "./pages/EditarQuizPage";
import GuiaCriarQuizPage from "./pages/GuiaCriarQuizPage";
import PesquisaPage from "./pages/PesquisaPage";
import ResultadosPage from "./pages/ResultadosPage";
import DetalhePartidaPage from "./pages/DetalhePartidaPage";
import DetalheSalaProfessorPage from "./pages/DetalheSalaProfessorPage";
import TemasPage from "./pages/TemasPage";
import RankingPage from "./pages/RankingPage";
import SalasPage from "./pages/SalasPage";
import AssistenteProfessorPage from "./pages/AssistenteProfessorPage";
import TurmasPage from "./pages/TurmasPage";
import DetalheTurmaPage from "./pages/DetalheTurmaPage";
import PerfilPage from "./pages/PerfilPage";
import PersonagemPage from "./pages/PersonagemPage";
import ConfiguracoesPage from "./pages/ConfiguracoesPage";
import EntrarSalaPage from "./pages/EntrarSalaPage";

// Quiz aberto — o único modo de jogo desde o ADR 0004
import QuizzesAbertosPage from "./pages/QuizzesAbertosPage";
import JogarAbertoPage from "./pages/JogarAbertoPage";

export const router = createBrowserRouter([
  // Login
  {
    path: "/",
    element: <LoginPage />,
  },

  // Cadastro
  {
    path: "/criar-conta",
    element: <CriarContaPage />,
  },

  {
  path: "/recuperar-senha",
  element: <RecuperarSenhaPage />,
},
{
  path: "/nova-senha",
  element: <NovaSenhaPage />,
},

  // Callback do Google OAuth
  {
    path: "/auth/callback",
    element: <AuthCallback />,
  },

  // Dashboard
  {
    path: "/dashboard",
    element: <Layout />,
    children: [
      // Página inicial — Professor e Aluno
      {
        index: true,
        element: <HomePage />,
      },

      // ==========================================
      // ROTAS EXCLUSIVAS DO PROFESSOR
      // ==========================================

      {
        path: "jogos",
        element: (
          <RotaProtegida papel="professor">
            <MeusJogosPage />
          </RotaProtegida>
        ),
      },

      {
        path: "criar-quiz",
        element: (
          <RotaProtegida papel="professor">
            <CriarQuizPage key="novo" />
          </RotaProtegida>
        ),
      },

      // Guia do professor: os tres jeitos de montar um quiz e as regras
      // de importar PDF x gerar com IA.
      {
        path: "criar-quiz/guia",
        element: (
          <RotaProtegida papel="professor">
            <GuiaCriarQuizPage />
          </RotaProtegida>
        ),
      },

      // Editar quiz ja criado (mesmo formulario da criacao).
      {
        path: "jogos/:quizId/editar",
        element: (
          <RotaProtegida papel="professor">
            <EditarQuizPage />
          </RotaProtegida>
        ),
      },

      {
        path: "salas",
        element: (
          <RotaProtegida papel="professor">
            <SalasPage />
          </RotaProtegida>
        ),
      },

      // Assistente: perguntas sobre turmas, quizzes e alunos do professor.
      {
        path: "assistente",
        element: (
          <RotaProtegida papel="professor">
            <AssistenteProfessorPage />
          </RotaProtegida>
        ),
      },

      // Detalhe da sala para o professor
      {
        path: "resultados/turma/:salaId",
        element: (
          <RotaProtegida papel="professor">
            <DetalheSalaProfessorPage />
          </RotaProtegida>
        ),
      },

      // ==========================================
      // ROTAS EXCLUSIVAS DO ALUNO
      // ==========================================

      {
        path: "temas",
        element: (
          <RotaProtegida papel="aluno">
            <TemasPage />
          </RotaProtegida>
        ),
      },

      {
        path: "entrar-sala",
        element: (
          <RotaProtegida papel="aluno">
            <EntrarSalaPage />
          </RotaProtegida>
        ),
      },

      {
        path: "personagem",
        element: (
          <RotaProtegida papel="aluno">
            <PersonagemPage />
          </RotaProtegida>
        ),
      },

      // ==========================================
      // ROTAS COMPARTILHADAS
      // ==========================================

      {
        path: "pesquisa",
        element: <PesquisaPage />,
      },

      {
        path: "resultados",
        element: <ResultadosPage />,
      },

      // Detalhes de uma partida
      {
        path: "resultados/:salaId",
        element: <DetalhePartidaPage />,
      },

      {
        path: "ranking",
        element: <RankingPage />,
      },

      // Turmas: professor administra e aluno participa
      {
        path: "turmas",
        element: <TurmasPage />,
      },

      {
        path: "turmas/:turmaId",
        element: <DetalheTurmaPage />,
      },

      // Vitrine de quizzes abertos
      {
        path: "quizzes-abertos",
        element: <QuizzesAbertosPage />,
      },

      // Partida individual de quiz aberto
      {
        path: "quiz-aberto/:codigo",
        element: <JogarAbertoPage />,
      },

      {
        path: "perfil",
        element: <PerfilPage />,
      },

      {
        path: "configuracoes",
        element: <ConfiguracoesPage />,
      },
    ],
  },
]);
