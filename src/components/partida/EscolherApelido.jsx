// src/components/partida/EscolherApelido.jsx
//
// Antes da primeira pergunta de cada quiz o aluno escolhe um apelido. E ele
// que aparece no relatorio da sala para o professor (que costuma ir para o
// telao na apresentacao), no lugar do nome. O cronometro so comeca depois.

import { useState } from "react";

export const APELIDO_MIN = 2;
export const APELIDO_MAX = 20;

function EscolherApelido({ sugerido = "", tituloQuiz = "", aoConfirmar }) {
  const [apelido, setApelido] = useState(sugerido ?? "");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  const limpo = apelido.trim().replace(/\s+/g, " ");
  const valido = limpo.length >= APELIDO_MIN && limpo.length <= APELIDO_MAX;

  const enviar = async (evento) => {
    evento.preventDefault();
    if (!valido || salvando) return;

    try {
      setSalvando(true);
      setErro("");
      await aoConfirmar(limpo);
    } catch (err) {
      setErro(err.message);
      setSalvando(false);
    }
  };

  return (
    <div className="row justify-content-center">
      <div className="col-lg-6">
        <form className="partida-painel-forte p-4 p-md-5" onSubmit={enviar}>
          <div style={{ fontSize: "3rem", lineHeight: 1 }} aria-hidden="true">🎭</div>

          <h1 className="h3 fw-bold text-white mt-3 mb-2">Escolha seu apelido</h1>

          {tituloQuiz && <p className="text-light mb-1">{tituloQuiz}</p>}

          <p className="text-light mb-4">
            É com ele que você aparece no relatório deste quiz quando ele é
            projetado. O professor continua sabendo quem você é. O tempo só começa
            depois que você confirmar.
          </p>

          <label htmlFor="apelido" className="form-label text-white fw-semibold">
            Apelido
          </label>
          <input
            id="apelido"
            className="form-control form-control-lg mb-2"
            value={apelido}
            maxLength={APELIDO_MAX}
            autoComplete="off"
            autoFocus
            onChange={(e) => setApelido(e.target.value)}
            aria-describedby="apelido-ajuda"
          />
          <p id="apelido-ajuda" className="small text-light mb-3">
            De {APELIDO_MIN} a {APELIDO_MAX} caracteres: letras, números, espaço, ponto, hífen ou
            sublinhado.
          </p>

          {erro && <div className="alert alert-danger py-2">{erro}</div>}

          <button type="submit" className="partida-botao" disabled={!valido || salvando}>
            {salvando ? "Salvando..." : "Começar o quiz"}
          </button>
        </form>
      </div>
    </div>
  );
}

export default EscolherApelido;
