// src/components/resultados/DificuldadeReal.jsx
//
// Compara o rotulo que a pergunta recebeu quando foi criada (palpite do
// professor ou da IA) com a dificuldade que a turma mostrou na pratica.
//
// A medida e o indice de dificuldade (p) da teoria classica dos testes:
// a proporcao de alunos que acertou. Ele inverte a intuicao - p ALTO
// significa pergunta FACIL, porque quase todo mundo acertou -, entao a
// tela nunca mostra o numero cru sozinho: sempre vem com a palavra.
//
// As divergentes vem primeiro (o banco ja ordena assim): sao as unicas
// linhas que pedem alguma acao do professor.

import BarraAproveitamento from "../ui/BarraAproveitamento";
import { PAINEL, CORES, rotuloTema } from "../ui/formato";

// Acentos so na tela. O banco guarda sem, por causa do CHECK.
const ROTULOS = {
  Facil: "Fácil",
  Medio: "Médio",
  Dificil: "Difícil",
};

// A cor seguue o nivel, nao o aproveitamento: aqui "vermelho" quer dizer
// "dificil", nao "ruim". Uma prova precisa de questoes dificeis.
const CORES_NIVEL = {
  Facil: CORES.verde,
  Medio: CORES.ambar,
  Dificil: CORES.vermelho,
};

function nomeDoNivel(valor) {
  return ROTULOS[valor] ?? valor ?? "—";
}

function Selo({ nivel, apagado = false }) {
  return (
    <span
      className="badge"
      style={{
        background: apagado
          ? "rgba(255,255,255,.08)"
          : `${CORES_NIVEL[nivel] ?? CORES.apagado}33`,
        border: `1px solid ${CORES_NIVEL[nivel] ?? CORES.apagado}`,
        color: "#fff",
        fontWeight: 500,
      }}
    >
      {nomeDoNivel(nivel)}
    </span>
  );
}

function DificuldadeReal({ linhas = [], minimo = 10 }) {
  if (linhas.length === 0) {
    return (
      <div className="card border-0 mb-4" style={PAINEL}>
        <div className="card-body text-center py-4">
          <p className="text-light mb-0">
            Nenhuma pergunta sua foi respondida ainda.
          </p>
        </div>
      </div>
    );
  }

  const divergentes = linhas.filter((linha) => linha.divergente).length;

  return (
    <>
      {divergentes > 0 && (
        <div
          className="alert d-flex flex-wrap align-items-center gap-2 mb-3"
          style={{
            background: "rgba(245,158,11,.12)",
            border: `1px solid ${CORES.ambar}55`,
            color: "#fff",
            borderRadius: "16px",
          }}
        >
          <strong>Atenção:</strong>

          <span>
            {divergentes === 1
              ? "1 pergunta se comportou em um nível diferente do rótulo que recebeu."
              : `${divergentes} perguntas se comportaram em um nível diferente do rótulo que receberam.`}{" "}
            Vale rever o rótulo — ou a própria pergunta.
          </span>
        </div>
      )}

      <div className="card border-0 mb-4" style={PAINEL}>
        <div className="card-body p-4 d-flex flex-column gap-3">
          {linhas.map((linha) => {
            // Sem respostas suficientes o banco devolve observada nula:
            // a linha aparece, mas sem veredito. Numero pequeno não vira
            // conclusão — três alunos acertando não fazem uma pergunta
            // ser fácil.
            const semDados = !linha.dificuldade_observada;

            return (
              <div
                key={linha.pergunta_id}
                className="row g-2 align-items-center"
                style={{
                  borderLeft: linha.divergente
                    ? `3px solid ${CORES.ambar}`
                    : "3px solid transparent",
                  paddingLeft: "12px",
                }}
              >
                <div className="col-12 col-lg-5">
                  <span className="text-white small d-block">
                    {linha.enunciado}
                  </span>

                  <span
                    className="d-block"
                    style={{ fontSize: ".72rem", color: CORES.apagado }}
                  >
                    {rotuloTema(linha.categoria, linha.subcategoria)} ·{" "}
                    {linha.acertos} de {linha.respondidas} acertaram
                  </span>
                </div>

                <div className="col-7 col-lg-4">
                  <BarraAproveitamento
                    valor={linha.indice_p}
                    cor={
                      semDados
                        ? CORES.apagado
                        : CORES_NIVEL[linha.dificuldade_observada]
                    }
                    altura={8}
                    legenda={`Acerto em: ${linha.enunciado}`}
                  />
                </div>

                <div className="col-5 col-lg-3 text-end">
                  {semDados ? (
                    <>
                      <Selo nivel={linha.dificuldade_rotulada} apagado />

                      <span
                        className="d-block"
                        style={{ fontSize: ".72rem", color: CORES.apagado }}
                      >
                        {linha.respondidas} de {minimo} respostas
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="d-inline-flex align-items-center gap-1">
                        <Selo nivel={linha.dificuldade_rotulada} apagado />

                        <span style={{ color: CORES.apagado }}>→</span>

                        <Selo nivel={linha.dificuldade_observada} />
                      </span>

                      <span
                        className="d-block"
                        style={{ fontSize: ".72rem", color: CORES.apagado }}
                      >
                        rotulada → na prática ({linha.indice_p}% de acerto)
                      </span>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

export default DificuldadeReal;
