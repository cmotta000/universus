// src/components/compartilhamento/CompartilharQuiz.jsx
//
// PainelCompartilhar ligado as RPCs de quiz e de sala (ADR 0006).

import { useCallback } from "react";
import PainelCompartilhar from "./PainelCompartilhar";
import {
  compartilhamentosDaSala,
  compartilhamentosDoQuiz,
  compartilharQuiz,
  compartilharSala,
  revogarCompartilhamentoQuiz,
  revogarCompartilhamentoSala,
} from "../../lib/compartilhamento";

export function CompartilharQuiz({ quizId }) {
  const listar = useCallback(() => compartilhamentosDoQuiz(quizId), [quizId]);
  const compartilhar = useCallback((email) => compartilharQuiz(quizId, email), [quizId]);
  const revogar = useCallback(
    (professorId) => revogarCompartilhamentoQuiz(quizId, professorId),
    [quizId]
  );

  return (
    <PainelCompartilhar
      descricao="O colega usa o quiz para abrir salas nas turmas dele e pode duplicar para editar. Ele não altera nem exclui o seu."
      listar={listar}
      compartilhar={compartilhar}
      revogar={revogar}
    />
  );
}

export function CompartilharSala({ salaId }) {
  const listar = useCallback(() => compartilhamentosDaSala(salaId), [salaId]);
  const compartilhar = useCallback((email) => compartilharSala(salaId, email), [salaId]);
  const revogar = useCallback(
    (professorId) => revogarCompartilhamentoSala(salaId, professorId),
    [salaId]
  );

  return (
    <PainelCompartilhar
      descricao="O colega acompanha os resultados desta sala (placar, tentativas e pergunta a pergunta), sem poder mudar a configuração nem encerrar."
      listar={listar}
      compartilhar={compartilhar}
      revogar={revogar}
    />
  );
}
