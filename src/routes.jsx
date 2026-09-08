// src/routes.jsx

import { createBrowserRouter } from "react-router-dom";

import Layout from "./components/Layout";
import RotaProtegida from "./components/RotaProtegida";

// Autenticação
import LoginPage from "./pages/LoginPage";
import CriarContaPage from "./pages/CriarContaPage";
import AuthCallback from "./pages/AuthCallback";

// Dashboard
import HomePage from "./pages/HomePage";
import MeusJogosPage from "./pages/MeusJogosPage";
import CriarQuizPage from "./pages/CriarQuizPage";
import PesquisaPage from "./pages/PesquisaPage";
import ResultadosPage from "./pages/ResultadosPage";
import DetalhePartidaPage from "./pages/DetalhePartidaPage";
import DetalheSalaProfessorPage from "./pages/DetalheSalaProfessorPage";
import TemasPage from "./pages/TemasPage";
import RankingPage from "./pages/RankingPage";
import SalasPage from "./pages/SalasPage";
import TurmasPage from "./pages/TurmasPage";
import DetalheTurmaPage from "./pages/DetalheTurmaPage";
import PerfilPage from "./pages/PerfilPage";
import PersonagemPage from "./pages/PersonagemPage";
import ConfiguracoesPage from "./pages/ConfiguracoesPage";
import EntrarSalaPage from "./pages/EntrarSalaPage";

// Partida ao vivo
import SalaHostPage from "./pages/SalaHostPage";
import JogarPage from "./pages/JogarPage";

// Quiz aberto (assíncrono)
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
      {
        index: true,
        element: <HomePage />,
      },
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
            <CriarQuizPage />
          </RotaProtegida>
        ),
      },
      {
        path: "pesquisa",
        element: <PesquisaPage />,
      },
      {
        path: "resultados",
        element: <ResultadosPage />,
      },

      // Detalhe da sala para o professor. Precisa vir ANTES de
      // "resultados/:salaId", senão o parâmetro engole o "turma".
      {
        path: "resultados/turma/:salaId",
        element: (
          <RotaProtegida papel="professor">
            <DetalheSalaProfessorPage />
          </RotaProtegida>
        ),
      },

      // Respostas de uma partida, pergunta a pergunta (aluno)
      {
        path: "resultados/:salaId",
        element: <DetalhePartidaPage />,
      },
      {
        path: "temas",
        element: <TemasPage />,
      },
      {
        path: "ranking",
        element: <RankingPage />,
      },
      {
        path: "salas",
        element: (
          <RotaProtegida papel="professor">
            <SalasPage />
          </RotaProtegida>
        ),
      },

      // Turmas atende os dois papéis, como "resultados": o professor
      // administra as que criou, o aluno vê as que entrou e a vitrine
      // das públicas. Sem RotaProtegida, portanto — quem decide o que
      // mostrar é a própria página, e o banco só devolve o que é de
      // quem chamou.
      {
        path: "turmas",
        element: <TurmasPage />,
      },

      // :turmaId aceita também o pseudo-id "sem-turma", que abre para o
      // professor as salas que ficaram sem turma nenhuma.
      {
        path: "turmas/:turmaId",
        element: <DetalheTurmaPage />,
      },
      {
        path: "entrar-sala",
        element: <EntrarSalaPage />,
      },

      // Vitrine dos quizzes abertos: aluno e professor veem a mesma lista
      {
        path: "quizzes-abertos",
        element: <QuizzesAbertosPage />,
      },

      // Partida assíncrona. Sem RotaProtegida: quem publicou a sala é
      // barrado pelo próprio banco, em entrar_sala.
      {
        path: "quiz-aberto/:codigo",
        element: <JogarAbertoPage />,
      },

      // Painel do professor durante a partida
      {
        path: "sala/:codigo",
        element: (
          <RotaProtegida papel="professor">
            <SalaHostPage />
          </RotaProtegida>
        ),
      },

      // Tela do aluno durante a partida
      {
        path: "jogar/:codigo",
        element: <JogarPage />,
      },
      {
        path: "personagem",
        element: <PersonagemPage />,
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