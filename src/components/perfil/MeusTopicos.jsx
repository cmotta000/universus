// src/components/perfil/MeusTopicos.jsx
//
// ADR 005: o acerto do aluno em cada topico, comparado com a media DELE.
// E o mesmo numero que decide a ordem adaptativa: topico abaixo da propria
// media vai para o fim da tentativa.
//
// O banco ja devolve suavizado (poucas respostas puxam para a media) e do
// pior para o melhor desvio. O topico vem normalizado (minusculo, sem
// acento), por isso so a primeira letra e ajustada na tela.

import { useEffect, useState } from "react";
import { minhaProficiencia } from "../../lib/salaAberta";
import BarraAproveitamento from "../ui/BarraAproveitamento";
import { PAINEL, CORES } from "../ui/formato";

// Abaixo disso o desvio e ruido: nao vale rotular.
const LIMIAR_DESVIO = 0.1;

function nomeDoTopico(chave) {
  return chave.charAt(0).toUpperCase() + chave.slice(1);
}

function selo(desvio) {
  if (desvio <= -LIMIAR_DESVIO) return { texto: "A reforçar", cor: CORES.vermelho };
  if (desvio >= LIMIAR_DESVIO) return { texto: "Ponto forte", cor: CORES.verde };

  return null;
}

function MeusTopicos() {
  const [linhas, setLinhas] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let ativo = true;

    minhaProficiencia()
      .then((dados) => ativo && setLinhas(dados))
      .catch((err) => ativo && setErro(err.message));

    return () => {
      ativo = false;
    };
  }, []);

  return (
    <div className="card border-0 mb-4" style={PAINEL}>
      <div className="card-body p-4">
        <h5 className="text-white mb-1">Meus tópicos</h5>
        <p className="small mb-3" style={{ color: CORES.apagado }}>
          Seu acerto em cada tópico. Nos quizzes com ordem adaptativa, os
          tópicos a reforçar aparecem mais para o fim.
        </p>

        {erro && <p className="text-light mb-0">Não foi possível carregar: {erro}</p>}

        {!erro && linhas === null && <p className="text-light mb-0">Carregando...</p>}

        {!erro && linhas?.length === 0 && (
          <p className="text-light mb-0">
            Jogue alguns quizzes para ver seus pontos fortes e fracos.
          </p>
        )}

        {!erro &&
          linhas?.map((linha) => {
            const marca = selo(Number(linha.desvio));

            return (
              <div key={linha.subcategoria} className="mb-3">
                <div className="d-flex justify-content-between align-items-center mb-1">
                  <span className="text-white">
                    {nomeDoTopico(linha.subcategoria)}
                    {marca && (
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
                    )}
                  </span>

                  <span className="small" style={{ color: CORES.apagado }}>
                    {linha.acertos} de {linha.tentativas}
                  </span>
                </div>

                <BarraAproveitamento
                  valor={Math.round(Number(linha.taxa) * 100)}
                  legenda={`Acerto em ${nomeDoTopico(linha.subcategoria)}`}
                />
              </div>
            );
          })}
      </div>
    </div>
  );
}

export default MeusTopicos;
