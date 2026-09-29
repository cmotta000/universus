// src/components/turmas/TurmaAlunoDetalhe.jsx
//
// Os quizzes de UMA turma, do lado do aluno. E a tela que da sentido ao
// convite: ele entra uma vez e encontra tudo o que a turma tem aberto,
// em vez de um codigo de sala por quiz.
//
// O card e o mesmo de Quizzes Abertos, de proposito: `quizzes_da_turma`
// devolve o mesmo formato de `salas_abertas` justamente para as duas
// telas nao divergirem.

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { quizzesDaTurma } from "../../lib/turmas";
import { entrarSala } from "../../lib/salaAberta";
import CartaoQuizAberto from "../quizAberto/CartaoQuizAberto";
import EstadoVazio from "../ui/EstadoVazio";

import "../../styles/partida.css";
import "../../styles/quizAberto.css";

// A contagem regressiva nao precisa de segundo a segundo: o texto muda
// em minutos. Um minuto de relogio mantem a tela honesta sem pesar.
const INTERVALO_RELOGIO = 60 * 1000;

function TurmaAlunoDetalhe({ turmaId }) {
  const navigate = useNavigate();

  const [linhas, setLinhas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [entrando, setEntrando] = useState(null);

  // Guardado em estado para que os textos de prazo se atualizem sozinhos
  // sem depender de o aluno recarregar a pagina.
  const [agora, setAgora] = useState(() => new Date());

  useEffect(() => {
    let ativo = true;

    // O `setCarregando(true)` fica DENTRO da promise, não solto no corpo
    // do efeito: mexer no estado ali de forma síncrona dispara uma
    // renderização em cascata (é a regra react-hooks/set-state-in-effect
    // que o projeto inteiro segue).
    quizzesDaTurma(turmaId)
      .then((dados) => {
        if (!ativo) return;

        setLinhas(dados ?? []);
        setErro("");
      })
      .catch((err) => {
        if (ativo) setErro(err.message);
      })
      .finally(() => {
        if (ativo) setCarregando(false);
      });

    return () => {
      ativo = false;
    };
  }, [turmaId]);

  useEffect(() => {
    const relogio = setInterval(() => setAgora(new Date()), INTERVALO_RELOGIO);

    return () => clearInterval(relogio);
  }, []);

  async function jogar(linha) {
    try {
      setErro("");
      setEntrando(linha.sala_id);

      // Continua entrando pelo codigo da sala: a turma organiza a
      // navegacao, quem coloca o aluno dentro da partida e a mesma
      // `entrar_sala` de sempre.
      await entrarSala(linha.codigo);

      navigate(`/dashboard/quiz-aberto/${linha.codigo}`);
    } catch (err) {
      setErro(err.message);
      setEntrando(null);
    }
  }

  if (carregando) {
    return <p className="text-light">Carregando os quizzes da turma...</p>;
  }

  if (erro) {
    return <div className="alert alert-danger">{erro}</div>;
  }

  if (linhas.length === 0) {
    return (
      <EstadoVazio
        icone="📭"
        titulo="Nenhum quiz aberto nesta turma agora"
        texto="Quando o professor publicar um quiz para esta turma, ele aparece aqui. Vale a pena voltar depois."
        acao={{ para: "/dashboard/turmas", texto: "← Minhas turmas" }}
      />
    );
  }

  return (
    <div className="aberto-secao">
      <div className="row g-4">
        {linhas.map((linha) => (
          <div key={linha.sala_id} className="col-12 col-md-6 col-xl-4 d-flex">
            <CartaoQuizAberto
              linha={linha}
              agora={agora}
              entrando={entrando === linha.sala_id}
              bloqueado={Boolean(entrando)}
              aoJogar={() => jogar(linha)}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

export default TurmaAlunoDetalhe;
