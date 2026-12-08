// src/components/partida/CartaoAlternativa.jsx

import { CORES_ALTERNATIVA, LETRAS_ALTERNATIVA } from "../../lib/pontuacao";

function CartaoAlternativa({
  alternativa,
  indice,
  escolhida = false,
  revelando = false,
  desabilitada = false,
  eliminada = false,
  aoEscolher,
}) {
  const cor = CORES_ALTERNATIVA[indice % CORES_ALTERNATIVA.length];

  // Durante a revelacao o banco devolve o campo "correta"; antes disso
  // ele vem nulo justamente para o aluno nao conseguir espiar.
  const certa = revelando && alternativa.correta === true;
  const errada = revelando && alternativa.correta !== true;

  const classes = [
    "partida-alternativa",
    escolhida ? "partida-alternativa-escolhida" : "",
    certa ? "partida-alternativa-certa" : "",
    errada ? "partida-alternativa-errada" : "",
    eliminada && !revelando ? "partida-alternativa-eliminada" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      className={classes}
      style={{ background: cor }}
      disabled={desabilitada || eliminada}
      onClick={() => aoEscolher?.(alternativa)}
    >
      <span className="partida-alternativa-letra">
        {LETRAS_ALTERNATIVA[indice] ?? indice + 1}
      </span>

      <span className="flex-grow-1">
        {alternativa.imagem_url && (
          <img
            src={alternativa.imagem_url}
            // Alternativa só com imagem: a letra vira o nome dela para
            // leitor de tela.
            alt={alternativa.texto || `Alternativa ${LETRAS_ALTERNATIVA[indice] ?? indice + 1}`}
            className="d-block rounded mb-1"
            style={{ maxHeight: "140px", maxWidth: "100%", objectFit: "contain" }}
          />
        )}
        {alternativa.texto}
      </span>

      {certa && <i className="fas fa-check fa-lg"></i>}
      {escolhida && !revelando && <i className="fas fa-circle-check fa-lg"></i>}
    </button>
  );
}

export default CartaoAlternativa;
