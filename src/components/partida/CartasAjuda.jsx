// src/components/partida/CartasAjuda.jsx
//
// Ajuda das cartas, no estilo Show do Milhao: uma vez por partida o
// aluno vira uma de quatro cartas e o valor dela (0 a 3) e quantas
// alternativas erradas somem da pergunta. Quem sorteia as alternativas
// e o banco (usar_cartas); aqui so se escolhe a quantidade.

function CartasAjuda({
  usadas = false,
  ativas = false,
  cartas = [],
  escolhida = null,
  desabilitada = false,
  aoAtivar,
  aoEscolher,
}) {
  // Ja gastou em outra pergunta: some da tela.
  if (usadas && !ativas) {
    return null;
  }

  if (!ativas) {
    return (
      <button
        type="button"
        className="partida-cartas-botao"
        disabled={desabilitada}
        onClick={aoAtivar}
      >
        🃏 Cartas
      </button>
    );
  }

  return (
    <div className="partida-painel p-3 mb-4 text-center" aria-label="Ajuda das cartas">
      <p className="text-light small mb-3">
        {escolhida
          ? escolhida.valor === 0
            ? "Que azar! Nenhuma alternativa foi eliminada."
            : `${escolhida.valor} alternativa${escolhida.valor > 1 ? "s" : ""} errada${
                escolhida.valor > 1 ? "s" : ""
              } eliminada${escolhida.valor > 1 ? "s" : ""}.`
          : "Escolha uma carta: ela elimina de 0 a 3 alternativas erradas."}
      </p>

      <div className="d-flex flex-wrap gap-3 justify-content-center">
        {cartas.map((carta) => {
          const selecionada = escolhida?.id === carta.id;
          const virada = Boolean(escolhida);

          return (
            <button
              key={carta.id}
              type="button"
              className={[
                "partida-carta",
                virada ? "partida-carta-virada" : "",
                selecionada ? "partida-carta-escolhida" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-label={virada ? `Carta ${carta.valor}` : "Carta virada para baixo"}
              aria-pressed={selecionada}
              disabled={virada || desabilitada}
              onClick={() => aoEscolher?.(carta)}
            >
              {virada ? carta.valor : "?"}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default CartasAjuda;
