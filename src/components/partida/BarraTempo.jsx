import { useEffect, useRef, useState } from "react";

function segundosRestantes(
  iniciadaEm,
  tempo,
  congelamentoIniciadoEm,
  congelamentoAte
) {
  if (!iniciadaEm) return tempo;

  const agora = Date.now();
  const inicioPergunta = new Date(iniciadaEm).getTime();

  let tempoCongelado = 0;

  if (congelamentoIniciadoEm && congelamentoAte) {
    const inicioCongelamento =
      new Date(congelamentoIniciadoEm).getTime();

    const fimCongelamento =
      new Date(congelamentoAte).getTime();

    tempoCongelado =
      Math.max(
        0,
        Math.min(agora, fimCongelamento) -
          inicioCongelamento
      ) / 1000;
  }

  const passado =
    (agora - inicioPergunta) / 1000;

  return Math.max(
    0,
    tempo - passado + tempoCongelado
  );
}

function BarraTempo({
  iniciadaEm,
  tempo = 30,
  congelado = false,
  congelamentoIniciadoEm = null,
  congelamentoAte = null,
  aoEsgotar,
}) {
  const [restante, setRestante] = useState(() =>
    segundosRestantes(
      iniciadaEm,
      tempo,
      congelamentoIniciadoEm,
      congelamentoAte
    )
  );

  const jaAvisou = useRef(false);

  // "Agora" vem do relogio de 100 ms abaixo, nao de Date.now() no render:
  // o render fica puro e a tela continua atualizando 10x por segundo.
  const [agora, setAgora] = useState(() => Date.now());

  const congelamentoAtivo =
    Boolean(congelamentoIniciadoEm) &&
    Boolean(congelamentoAte) &&
    agora <
      new Date(congelamentoAte).getTime();

  useEffect(() => {
    console.log("CONGELAMENTO", {
      congelamentoIniciadoEm,
      congelamentoAte,
      congelamentoAtivo,
      agora: new Date().toISOString(),
    });
  }, [
    congelamentoIniciadoEm,
    congelamentoAte,
    congelamentoAtivo,
  ]);

  useEffect(() => {
    const relogio = setInterval(() => {
      const valor = segundosRestantes(
        iniciadaEm,
        tempo,
        congelamentoIniciadoEm,
        congelamentoAte
      );

      setRestante(valor);
      setAgora(Date.now());

      if (
        valor <= 0 &&
        !jaAvisou.current &&
        !congelado &&
        !congelamentoAtivo
      ) {
        jaAvisou.current = true;
        aoEsgotar?.();
      }
    }, 100);

    return () => clearInterval(relogio);
  }, [
    iniciadaEm,
    tempo,
    congelado,
    congelamentoIniciadoEm,
    congelamentoAte,
    congelamentoAtivo,
    aoEsgotar,
  ]);

  const percentual =
    tempo > 0
      ? (restante / tempo) * 100
      : 0;

  const critico =
    !congelado &&
    !congelamentoAtivo &&
    restante <= 5 &&
    restante > 0;

  return (
    <div className="d-flex align-items-center gap-3">
      <span
        className={`fw-bold ${
          critico
            ? "partida-tempo-critico"
            : ""
        }`}
        style={{
          minWidth: "110px",
          fontSize: "1.4rem",
          color: congelamentoAtivo
            ? "#60A5FA"
            : restante <= 5
            ? "#EF4444"
            : "#FFF",
        }}
      >
        {congelamentoAtivo
          ? "❄️ CONGELADO"
          : `${Math.ceil(restante)}s`}
      </span>

      <div className="partida-tempo flex-grow-1">
        <div
          className={`partida-tempo-preenchimento ${
            critico
              ? "partida-tempo-critico"
              : ""
          }`}
          style={{
            width: `${percentual}%`,
          }}
        />
      </div>
    </div>
  );
}

export default BarraTempo;