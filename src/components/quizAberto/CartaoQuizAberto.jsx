// src/components/quizAberto/CartaoQuizAberto.jsx
//
// O card de um quiz aberto. Saiu de dentro de QuizzesAbertosPage quando a
// pagina de uma turma passou a listar os mesmos quizzes: as duas telas
// mostram exatamente a mesma coisa, e duas copias deste JSX iam divergir
// no primeiro ajuste de prazo, selo ou botao.
//
// Serve a `salas_abertas` (vitrine geral) e a `quizzes_da_turma` (dentro
// de uma turma) porque as duas RPCs devolvem o mesmo formato de linha, de
// proposito.

import { Link } from "react-router-dom";
import { rotuloTema } from "../ui/formato";
import {
  descreverAbertura,
  descreverPrazo,
  formatarDataHora,
} from "../ui/prazo";

function CartaoQuizAberto({ linha, agora, entrando, bloqueado, aoJogar }) {
  const prazo = descreverPrazo(linha.fecha_em, agora);
  const abertura = descreverAbertura(linha.abre_em, agora);
  const agendado = Boolean(abertura);

  // O professor so recebe os proprios quizzes nas vitrines e pode joga-los
  // como teste (o banco barra os dos outros). O card troca os selos de
  // aluno pelo de autor e junta o atalho para o painel ao botao de jogar.
  const meuQuiz = Boolean(linha.sou_anfitriao);

  // O relogio corre com a tela aberta: quando o prazo vira, o botao
  // precisa virar junto, senao leva a um erro de sala encerrada.
  const vencido = prazo.vencido;

  // Cada aluno pode jogar ate `max_tentativas` vezes
  // (docs/TENTATIVAS-QUIZ-ABERTO.md); `minha_tentativa` e 0 antes de entrar.
  const tentativa = linha.minha_tentativa ?? 0;
  const maxTentativas = linha.max_tentativas ?? 1;
  const podeRepetir =
    linha.meu_status === "finalizado" && tentativa > 0 && tentativa < maxTentativas;

  const total = linha.total_perguntas ?? 0;
  const feitas = linha.minha_pergunta_index ?? 0;
  const progresso = total > 0 ? Math.min(100, (feitas / total) * 100) : 0;

  const classes = [
    "partida-painel p-4 aberto-cartao",
    agendado ? "aberto-cartao-agendado" : "",
    !agendado && prazo.urgencia === "urgente" ? "aberto-cartao-urgente" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <article className={classes}>
      <div className="d-flex flex-wrap gap-2 mb-3">
        <span className={`aberto-selo aberto-selo-${prazo.urgencia}`}>
          ⏳ {prazo.texto}
        </span>

        {meuQuiz && (
          <span className="aberto-selo aberto-selo-lilas">🎛️ Publicado por você</span>
        )}

        {linha.meu_status === "finalizado" && (
          <span className="aberto-selo aberto-selo-tranquilo">
            ✅ Concluído — {linha.meus_pontos ?? 0} pts
          </span>
        )}

        {linha.meu_status === "em_andamento" && (
          <span className="aberto-selo aberto-selo-info">▶️ Em andamento</span>
        )}

        {tentativa > 0 && maxTentativas > 1 && (
          <span className="aberto-selo aberto-selo-lilas">
            🔁 Tentativa {tentativa} de {maxTentativas}
          </span>
        )}
      </div>

      <h2 className="h5 text-white mb-2">{linha.quiz_titulo}</h2>

      <p className="aberto-meta mb-1">
        📚 {rotuloTema(linha.categoria, linha.subcategoria)} · {linha.dificuldade}
      </p>

      <p className="aberto-meta mb-1">
        ❓ {total} perguntas · ⏱️ {linha.tempo_por_pergunta ?? 30}s cada
      </p>

      <p className="aberto-meta mb-1">
        👩‍🏫 {linha.professor || "Professor"} · 👥 {linha.participantes ?? 0}{" "}
        {linha.participantes === 1 ? "participante" : "participantes"}
      </p>

      {/* Só a vitrine geral manda `turma_nome`: dentro da página de uma
          turma, repetir o nome dela em cada card seria ruído. */}
      {linha.turma_nome && (
        <p className="aberto-meta mb-1">🎓 {linha.turma_nome}</p>
      )}

      {agendado && (
        <p className="aberto-meta mb-0 mt-2">
          🗓️ {abertura} ({formatarDataHora(linha.abre_em)})
        </p>
      )}

      {linha.meu_status === "em_andamento" && total > 0 && (
        <div className="mt-3">
          <div className="aberto-progresso" role="presentation">
            <div
              className="aberto-progresso-preenchimento"
              style={{ width: `${progresso}%` }}
            />
          </div>

          <p className="aberto-meta mb-0 mt-1">
            Você parou na pergunta {Math.min(feitas + 1, total)} de {total}
          </p>
        </div>
      )}

      <div className="mt-auto pt-4 d-flex flex-column gap-2">
        {podeRepetir && !vencido && !agendado ? (
          /* O botao leva a tela do quiz, que mostra o resultado desta
             tentativa e o "Jogar de novo" - a nova tentativa so abre
             quando o aluno confirma la. */
          <div className="d-flex flex-column gap-2">
            <button
              className="partida-botao w-100"
              type="button"
              disabled={bloqueado}
              onClick={aoJogar}
            >
              {entrando
                ? "Entrando..."
                : `🔁 Jogar de novo — restam ${maxTentativas - tentativa}`}
            </button>

            <Link
              to={`/dashboard/resultados/${linha.sala_id}`}
              className="partida-botao partida-botao-claro w-100 d-block text-center"
            >
              📄 Ver minhas respostas
            </Link>
          </div>
        ) : linha.meu_status === "finalizado" ? (
          <Link
            to={`/dashboard/resultados/${linha.sala_id}`}
            className="partida-botao partida-botao-claro w-100 d-block text-center"
          >
            📄 Ver minhas respostas
          </Link>
        ) : agendado ? (
          /* Status, nao acao: um <button disabled> aqui so daria ao leitor
             de tela um botao que nunca faz nada. */
          <p className="aberto-aviso mb-0">🔒 {abertura}</p>
        ) : vencido ? (
          <button className="partida-botao w-100" type="button" disabled>
            🔒 Prazo encerrado
          </button>
        ) : (
          <button
            className="partida-botao w-100"
            type="button"
            disabled={bloqueado}
            onClick={aoJogar}
          >
            {entrando
              ? "Entrando..."
              : linha.meu_status === "em_andamento"
                ? `▶️ Continuar — pergunta ${Math.min(feitas + 1, total)} de ${total}`
                : meuQuiz
                  ? "🧪 Testar quiz"
                  : "🚀 Jogar"}
          </button>
        )}

        {meuQuiz && (
          <Link
            to="/dashboard/salas"
            className="partida-botao partida-botao-claro w-100 d-block text-center"
          >
            🎛️ Ir ao painel
          </Link>
        )}
      </div>
    </article>
  );
}

export default CartaoQuizAberto;
