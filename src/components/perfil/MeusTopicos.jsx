// src/components/perfil/MeusTopicos.jsx
//
// ADR 005 v1.1: o acerto do aluno por TEMA (categoria) e SUBTEMA
// (subcategoria), comparado com a media DELE, e a sugestao do que estudar.
//
// O banco (meus_temas_estudo) ja devolve suavizado (poucas respostas puxam
// para a media), do mais urgente para o menos urgente, e marca o que vale
// recomendar. Sao os mesmos topicos que a ordem adaptativa usa: nos quizzes
// com ela ligada, errar um subtema traz a proxima pergunta dele logo em
// seguida.

import { useEffect, useMemo, useState } from "react";
import { meusTemasEstudo } from "../../lib/salaAberta";
import BarraAproveitamento from "../ui/BarraAproveitamento";
import { PAINEL, CORES } from "../ui/formato";

// Abaixo disso o desvio e ruido: nao vale rotular.
const LIMIAR_DESVIO = 0.1;
const MAX_SUGESTOES = 3;

function nomeSubtema(linha) {
  return linha.subtema || "Geral";
}

function selo(linha) {
  if (linha.recomendado) return { texto: "Estudar mais", cor: CORES.vermelho };

  const desvio = Number(linha.desvio);
  if (desvio <= -LIMIAR_DESVIO) return { texto: "A reforçar", cor: CORES.ambar };
  if (desvio >= LIMIAR_DESVIO) return { texto: "Ponto forte", cor: CORES.verde };

  return null;
}

function Selo({ marca }) {
  if (!marca) return null;

  return (
    <span
      className="badge ms-2"
      style={{
        background: `${marca.cor}33`,
        border: `1px solid ${marca.cor}`,
        color: "#fff",
        fontWeight: 500,
      }}
    >
      {marca.texto}
    </span>
  );
}

// Agrupa por tema mantendo a ordem do banco (mais urgente primeiro).
function agruparPorTema(linhas) {
  const grupos = new Map();

  for (const linha of linhas) {
    if (!grupos.has(linha.tema)) grupos.set(linha.tema, []);
    grupos.get(linha.tema).push(linha);
  }

  return [...grupos.entries()].map(([tema, subtemas]) => {
    const acertos = subtemas.reduce((soma, l) => soma + l.acertos, 0);
    const respostas = subtemas.reduce((soma, l) => soma + l.respostas, 0);

    return { tema, subtemas, acertos, respostas };
  });
}

function MeusTopicos() {
  const [linhas, setLinhas] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let ativo = true;

    meusTemasEstudo()
      .then((dados) => ativo && setLinhas(dados))
      .catch((err) => ativo && setErro(err.message));

    return () => {
      ativo = false;
    };
  }, []);

  const sugestoes = useMemo(
    () => (linhas ?? []).filter((l) => l.recomendado).slice(0, MAX_SUGESTOES),
    [linhas]
  );
  const temas = useMemo(() => agruparPorTema(linhas ?? []), [linhas]);

  return (
    <>
      {!erro && sugestoes.length > 0 && (
        <div
          className="card border-0 mb-4"
          style={{ ...PAINEL, border: `1px solid ${CORES.vermelho}55` }}
        >
          <div className="card-body p-4">
            <h5 className="text-white mb-1">📚 O que estudar agora</h5>
            <p className="small mb-3" style={{ color: CORES.apagado }}>
              Os subtemas em que você mais erra, comparados com a sua média.
              Nos quizzes com ordem adaptativa, quando você erra um deles, a
              próxima pergunta do mesmo subtema vem logo em seguida.
            </p>

            <ol className="mb-0 ps-3">
              {sugestoes.map((linha) => (
                <li key={`${linha.tema}|${linha.subtema}`} className="text-white mb-2">
                  <strong>{linha.tema}</strong>
                  <span style={{ color: CORES.apagado }}> › </span>
                  <strong>{nomeSubtema(linha)}</strong>
                  <span className="small ms-2" style={{ color: CORES.apagado }}>
                    errou {linha.erros} de {linha.respostas} (
                    {Math.round((linha.acertos / linha.respostas) * 100)}% de acerto)
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}

      <div className="card border-0 mb-4" style={PAINEL}>
        <div className="card-body p-4">
          <h5 className="text-white mb-1">Meus temas</h5>
          <p className="small mb-3" style={{ color: CORES.apagado }}>
            Seu acerto em cada tema e subtema. Pulos não contam; tempo
            esgotado conta como erro.
          </p>

          {erro && <p className="text-light mb-0">Não foi possível carregar: {erro}</p>}

          {!erro && linhas === null && <p className="text-light mb-0">Carregando...</p>}

          {!erro && linhas?.length === 0 && (
            <p className="text-light mb-0">
              Jogue alguns quizzes para ver seus pontos fortes e fracos.
            </p>
          )}

          {!erro &&
            temas.map((grupo) => (
              <div key={grupo.tema} className="mb-4">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <h6 className="text-white mb-0">{grupo.tema}</h6>
                  <span className="small" style={{ color: CORES.apagado }}>
                    {grupo.acertos} de {grupo.respostas}
                  </span>
                </div>

                {grupo.subtemas.map((linha) => (
                  <div key={`${linha.tema}|${linha.subtema}`} className="mb-3 ps-3">
                    <div className="d-flex justify-content-between align-items-center mb-1">
                      <span className="text-white">
                        {nomeSubtema(linha)}
                        <Selo marca={selo(linha)} />
                      </span>

                      <span className="small" style={{ color: CORES.apagado }}>
                        {linha.acertos} de {linha.respostas}
                      </span>
                    </div>

                    <BarraAproveitamento
                      valor={Math.round(Number(linha.taxa) * 100)}
                      legenda={`Acerto em ${grupo.tema} › ${nomeSubtema(linha)}`}
                    />
                  </div>
                ))}
              </div>
            ))}
        </div>
      </div>
    </>
  );
}

export default MeusTopicos;
