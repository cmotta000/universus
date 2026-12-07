// src/pages/EditarQuizPage.jsx
//
// A edicao usa o mesmo formulario da criacao. O `key` remonta o formulario
// ao trocar de quiz (ou ao vir da tela de criar): sem ele o React
// reaproveitaria o estado do quiz anterior.

import { useParams } from "react-router-dom";
import CriarQuizPage from "./CriarQuizPage";

function EditarQuizPage() {
  const { quizId } = useParams();

  return <CriarQuizPage key={quizId} quizId={quizId} />;
}

export default EditarQuizPage;
