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
        element: (
          <RotaProtegida papel="aluno">
            <TemasPage />
          </RotaProtegida>
        ),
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
        element: (
          <RotaProtegida papel="aluno">
            <EntrarSalaPage />
          </RotaProtegida>
        ),
      },

      // Vitrine dos quizzes abertos. Uma rota so, duas visoes: o aluno ve
      // tudo o que pode jogar, o professor so os quizzes que publicou
      // (salas_abertas ja filtra por papel).
      {
        path: "quizzes-abertos",
        element: <QuizzesAbertosPage />,
      },

      // A partida. Sem RotaProtegida: o professor também entra, mas só no
      // quiz que ele publicou (modo teste) — entrar_sala barra os outros.
      {
        path: "quiz-aberto/:codigo",
        element: <JogarAbertoPage />,
      },
      {
        path: "personagem",
        element: (
          <RotaProtegida papel="aluno">
            <PersonagemPage />
          </RotaProtegida>
        ),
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