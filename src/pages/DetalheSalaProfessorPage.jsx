// src/pages/DetalheSalaProfessorPage.jsx
//
// Detalhe de uma sala para o professor: placar final e o desempenho pergunta
// a pergunta. E aqui que ele descobre qual questao derrubou a turma.

import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
  definirFonteChance,
  detalheSalaProfessor,
  probabilidadeAcertoPrevia,
  probabilidadeAcertoSala,
} from "../lib/professor";
import { juntarChance, perguntasSoNaPrevia } from "../lib/chanceAcerto";
import {
  CRITERIOS_NOTA,
  definirCriterioNota,
  definirOrdemAdaptativa,
  tentativasDaSala,
} from "../lib/salaAberta";
import { formatarData } from "../lib/relatorios";
import CartaoKpi from "../components/ui/CartaoKpi";
import BarraAproveitamento from "../components/ui/BarraAproveitamento";
import AvatarInicial from "../components/ui/AvatarInicial";
import CartaoPergunta from "../components/resultados/CartaoPergunta";
import {
  AVISO_CHANCE,
  ComparativoAlunos,
  PainelChanceAcerto,
  SeletorFonteChance,
  SeloOrigem,
} from "../components/resultados/ChanceAcerto";
import { CompartilharSala } from "../components/compartilhamento/CompartilharQuiz";
import {
  PAINEL,
  CORES,
  MEDALHAS,
  corAproveitamento,
  percentual,
  rotuloTema,
} from "../components/ui/formato";
import "../styles/relatorios.css";

// "2 de 3" e o placar de cada tentativa entregue, para o professor ver de
// onde saiu a nota oficial.
function ColunaTentativas({ aluno, maximo }) {
  if (!aluno) return "—";

  const entregues = aluno.tentativas ?? [];

  return (
    <>
      <div className="fw-semibold">
        {aluno.tentativa_atual} de {maximo}
        {aluno.em_andamento && entregues.length > 0 && " · refazendo"}
      </div>

      {entregues.length > 0 && (
        <div style={{ color: CORES.apagado }}>
          {entregues.map((item) => `${item.pontos}`).join(" · ")} pts
        </div>
      )}
    </>
  );
}

function DetalheSalaProfessorPage() {
  const { salaId } = useParams();
  const { hash } = useLocation();

  const [detalhe, setDetalhe] = useState(null);
  const [tentativas, setTentativas] = useState(null);
  const [carregando, setCarregando] = useState(true);
  // Criterio da nota e ordem adaptativa: um salvamento por vez.
  const [salvandoConfig, setSalvandoConfig] = useState(false);
  const [erro, setErro] = useState("");
  // Troca de criterio recalcula a nota no banco; a versao sobe para
  // recarregar placar e tentativas com os numeros novos.
  const [versao, setVersao] = useState(0);
  const [compartilhando, setCompartilhando] = useState(false);
  // ADR 0007: chance de acerto. "Depois" = foto do inicio da tentativa;
  // "antes" = previa calculada agora para quem ainda nao comecou.
  // null = falhou; carrega uma vez ao abrir a sala (e quando a versao
  // sobe), nunca a cada resposta.
  const [chance, setChance] = useState(null);
  const [previas, setPrevias] = useState(null);
  const [estadoChance, setEstadoChance] = useState("carregando");

  useEffect(() => {
    let ativo = true;

    async function carregar() {
      try {
        setErro("");

        // As tentativas sao complemento: se falharem, o placar ainda
        // aparece (so sem a coluna de tentativas).
        const [dados, porAluno, fotos, previa] = await Promise.all([
          detalheSalaProfessor(salaId),
          tentativasDaSala(salaId).catch(() => null),
          // Complemento tambem: se falhar, so o painel mostra o aviso.
          probabilidadeAcertoSala(salaId).catch(() => null),
          probabilidadeAcertoPrevia(salaId).catch(() => null),
        ]);

        if (!ativo) return;

        const chances = juntarChance(fotos, previa);

        setDetalhe(dados);
        setTentativas(porAluno);
        setChance(chances);
        setPrevias(previa);
        setEstadoChance(chances ? "ok" : "erro");
      } catch (err) {
        if (ativo) setErro(err.message);
      } finally {
        if (ativo) setCarregando(false);
      }
    }

    carregar();

    return () => {
      ativo = false;
    };
  }, [salaId, versao]);

  async function trocarOrdemAdaptativa(ativa) {
    try {
      setSalvandoConfig(true);
      setErro("");

      await definirOrdemAdaptativa(salaId, ativa);

      setVersao((atual) => atual + 1);
    } catch (err) {
      setErro(err.message);
    } finally {
      setSalvandoConfig(false);
    }
  }

  async function trocarFonteChance(fonte) {
    try {
      setSalvandoConfig(true);
      setErro("");

      await definirFonteChance(salaId, fonte);

      setVersao((atual) => atual + 1);
    } catch (err) {
      setErro(err.message);
    } finally {
      setSalvandoConfig(false);
    }
  }

  async function trocarCriterio(criterio) {
    if (!criterio || criterio === tentativas?.criterio_nota) return;

    try {
      setSalvandoConfig(true);
      setErro("");

      await definirCriterioNota(salaId, criterio);

      setVersao((atual) => atual + 1);
    } catch (err) {
      setErro(err.message);
    } finally {
      setSalvandoConfig(false);
    }
  }

  // Vindo de Salas com "#chance": rola ate o quadro da chance.
  useEffect(() => {
    if (!carregando && hash === "#chance") {
      document.getElementById("chance")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [carregando, hash]);

  if (carregando) {
    return <p className="text-light">Carregando a partida...</p>;
  }

  if (!detalhe) {
    return (
      <div className="container-fluid">
        <div className="alert alert-danger">
          {erro || "Partida não encontrada."}
        </div>

        <Link to="/dashboard/resultados" className="btn btn-outline-light">
          ← Voltar aos resultados
        </Link>
      </div>
    );
  }

  const { sala, jogadores = [], perguntas = [] } = detalhe;

  const respondidas = jogadores.reduce(
    (total, jogador) => total + (jogador.respondidas ?? 0),
    0
  );

  const acertos = jogadores.reduce(
    (total, jogador) => total + (jogador.acertos ?? 0),
    0
  );

  const aproveitamento = percentual(acertos, respondidas);

  const mediaPontos =
    jogadores.length > 0
      ? Math.round(
          jogadores.reduce((total, jogador) => total + (jogador.pontos ?? 0), 0) /
            jogadores.length
        )
      : 0;

  // A pergunta com menor aproveitamento ganha destaque — so faz sentido
  // apontar uma vila quando existe mais de uma pergunta respondida.
  const respondidasNaSala = perguntas.filter((item) => item.respondidas > 0);

  const pior =
    respondidasNaSala.length > 1
      ? [...respondidasNaSala].sort(
          (a, b) => (a.aproveitamento ?? 0) - (b.aproveitamento ?? 0)
        )[0]
      : null;

  const encerrada = sala.estado === "encerrada";
  // ADR 0006: quem recebeu a sala so le. `eh_dono` ausente (banco antigo)
  // vale como dono, que era o unico que chegava aqui.
  const ehDono = sala.eh_dono !== false;

  const tentativasPorAluno = new Map(
    (tentativas?.alunos ?? []).map((aluno) => [aluno.player_id, aluno])
  );
  const maxTentativas = tentativas?.max_tentativas ?? 1;

  const chancePorPergunta = new Map();
  for (const linha of chance ?? []) {
    const lista = chancePorPergunta.get(linha.pergunta_id) ?? [];
    lista.push(linha);
    chancePorPergunta.set(linha.pergunta_id, lista);
  }
  const origemChance = chance?.[0]?.origem ?? "v1";
  // Perguntas que ninguem respondeu ainda: so a previa fala delas.
  const perguntasSemResposta = perguntasSoNaPrevia(previas, perguntas);

  return (
    <div className="container-fluid">
      {erro && <div className="alert alert-danger">{erro}</div>}

      <Link
        to="/dashboard/resultados"
        className="btn btn-sm btn-outline-light mb-4"
      >
        ← Voltar aos resultados
      </Link>

      {/* Cabecalho da sala */}
      <div className="mb-4">
        <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
          <h1 className="display-6 fw-bold text-white mb-0">
            {sala.quiz_titulo}
          </h1>

          <span
            className="badge"
            style={{
              background: encerrada
                ? "rgba(255,255,255,.12)"
                : "rgba(16,185,129,.25)",
              color: "#fff",
            }}
          >
            {encerrada ? "encerrada" : "aberto"}
          </span>
        </div>

        <p className="text-light mb-0">
          {rotuloTema(sala.categoria, sala.subcategoria)} · {sala.dificuldade} ·
          sala <strong>{sala.codigo}</strong> · {formatarData(sala.criada_em)}
        </p>
      </div>

      {!ehDono && (
        <div className="alert alert-info">
          🤝 Sala compartilhada com você: dá para acompanhar os resultados, mas
          prazo e configuração ficam com quem abriu.
        </div>
      )}

      {ehDono && (
        <div className="mb-4">
          <button
            type="button"
            className="btn btn-sm btn-outline-light"
            onClick={() => setCompartilhando((atual) => !atual)}
          >
            {compartilhando ? "Fechar" : "🤝 Compartilhar sala com professor"}
          </button>

          {compartilhando && <CompartilharSala salaId={sala.id} />}
        </div>
      )}

      {!encerrada && (
        <div
          className="alert"
          style={{
            background: "rgba(245,158,11,.12)",
            border: "1px solid rgba(245,158,11,.4)",
            color: "#fff",
            borderRadius: "16px",
          }}
        >
          Esse quiz ainda está aberto — os números mudam até o prazo acabar
          ou {ehDono ? "você encerrar" : "quem abriu encerrar"}.
        </div>
      )}

      {/* Resumo da sala */}
      <div className="row g-3 mb-4">
        <div className="col-6 col-lg-3">
          <CartaoKpi
            icone="👥"
            valor={jogadores.length}
            rotulo="Participantes"
            cor={CORES.lilas}
          />
        </div>

        <div className="col-6 col-lg-3">
          <CartaoKpi
            icone="🎯"
            valor={`${aproveitamento}%`}
            rotulo="Aproveitamento da turma"
            detalhe={`${acertos} de ${respondidas} respostas`}
            cor={corAproveitamento(aproveitamento)}
          />
        </div>

        <div className="col-6 col-lg-3">
          <CartaoKpi
            icone="⭐"
            valor={mediaPontos}
            rotulo="Média de pontos"
            cor={CORES.azul}
          />
        </div>

        <div className="col-6 col-lg-3">
          <CartaoKpi
            icone="❓"
            valor={sala.total_perguntas}
            rotulo="Perguntas"
            cor={CORES.ambar}
          />
        </div>
      </div>

      {/* Placar final */}
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <h5 className="text-white mb-0">Placar</h5>

        {/* Cada aluno joga ate `max_tentativas` vezes, mas aqui aparece
            uma nota so (docs/TENTATIVAS-QUIZ-ABERTO.md). */}
        {tentativas && (
          <div className="d-flex flex-wrap align-items-center gap-3">
            {/* ADR 005: cada aluno ve as perguntas do mais facil ao mais
                dificil PARA ELE. Quem esta no meio de uma tentativa segue
                na ordem que ja tinha. */}
            <label
              className="d-flex align-items-center gap-2 text-light small mb-0"
              title="Cada aluno recebe as perguntas do mais fácil ao mais difícil, considerando o desempenho dele em cada tópico."
            >
              <input
                type="checkbox"
                className="form-check-input mt-0"
                checked={Boolean(tentativas.ordem_adaptativa)}
                disabled={salvandoConfig || !ehDono}
                onChange={(evento) => trocarOrdemAdaptativa(evento.target.checked)}
              />
              Ordem adaptativa
              <span style={{ color: CORES.apagado }}>(vale na próxima tentativa)</span>
            </label>

            <label className="d-flex align-items-center gap-2 text-light small mb-0">
              Nota de cada aluno:
              <select
                className="form-select form-select-sm w-auto"
                value={tentativas.criterio_nota}
                disabled={salvandoConfig || !ehDono}
                onChange={(evento) => trocarCriterio(evento.target.value)}
              >
                {Object.entries(CRITERIOS_NOTA).map(([valor, rotulo]) => (
                  <option key={valor} value={valor}>
                    {rotulo}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>

      <div className="card border-0 mb-4" style={PAINEL}>
        <div className="card-body p-0 table-responsive">
          <table className="table table-dark table-borderless align-middle tabela-relatorio">
            <thead>
              <tr>
                <th style={{ width: "70px" }}>#</th>
                <th>Aluno</th>
                <th className="text-end">Pontos</th>
                <th style={{ minWidth: "150px" }}>Aproveitamento</th>
                <th className="text-end">Sequência</th>
                {tentativas && <th>Tentativas</th>}
              </tr>
            </thead>

            <tbody>
              {jogadores.length === 0 ? (
                <tr>
                  <td colSpan={tentativas ? 6 : 5} className="text-center text-light py-4">
                    Ninguém entrou nessa sala.
                  </td>
                </tr>
              ) : (
                jogadores.map((jogador) => (
                  <tr key={jogador.player_id}>
                    <td className="text-light fw-bold">
                      {MEDALHAS[jogador.posicao - 1] ?? `${jogador.posicao}º`}
                    </td>

                    <td>
                      <div className="d-flex align-items-center gap-2">
                        <AvatarInicial nome={jogador.nome} tamanho={32} />

                        <span className="text-white">{jogador.nome}</span>
                      </div>
                    </td>

                    <td className="text-end fw-bold text-white">
                      {jogador.pontos}
                    </td>

                    <td>
                      <div className="d-flex align-items-center gap-2">
                        <div className="flex-grow-1">
                          <BarraAproveitamento
                            valor={jogador.aproveitamento}
                            altura={8}
                            legenda={`Aproveitamento de ${jogador.nome}`}
                          />
                        </div>

                        <span
                          className="small fw-bold"
                          style={{
                            color: corAproveitamento(jogador.aproveitamento),
                            minWidth: "38px",
                            textAlign: "right",
                          }}
                        >
                          {jogador.aproveitamento}%
                        </span>
                      </div>

                      <span className="small" style={{ color: CORES.apagado }}>
                        {jogador.acertos} de {jogador.respondidas} perguntas
                      </span>
                    </td>

                    <td className="text-end text-light">
                      🔥 {jogador.melhor_streak}
                    </td>

                    {tentativas && (
                      <td className="small text-light">
                        <ColunaTentativas
                          aluno={tentativasPorAluno.get(jogador.player_id)}
                          maximo={maxTentativas}
                        />
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pergunta a pergunta */}
      <h5 className="text-white mb-1">Pergunta a pergunta</h5>

      <p className="text-light small mb-2">
        A barra de cada alternativa mostra para onde a turma foi; a verde é a
        resposta correta.
      </p>

      <div id="chance" className="card border-0 mb-3" style={PAINEL}>
        <div className="card-body py-3">
          <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
            <span className="text-white fw-bold">Chance de acerto por aluno</span>
            <SeloOrigem origem={origemChance} />
          </div>
          <p className="text-light mb-2" style={{ fontSize: ".9rem" }}>
            <strong className="text-white">Antes:</strong> a chance (em %) de cada aluno acertar,
            calculada antes de ele responder: parte da dificuldade da pergunta e sobe ou desce
            conforme o acerto do aluno no tópico (quem acerta mais tem chance maior).{" "}
            <strong className="text-white">Depois:</strong> o que ele realmente fez. Em cada
            pergunta, a chance prevista da turma aparece ao lado do acerto real. {AVISO_CHANCE}
          </p>
        {ehDono && (
          <SeletorFonteChance
            origem={origemChance}
            onTrocar={trocarFonteChance}
            desabilitado={salvandoConfig}
          />
        )}
          <ComparativoAlunos estado={estadoChance} linhas={chance ?? []} />
        </div>
      </div>

      {perguntas.length === 0 && perguntasSemResposta.length === 0 ? (
        <div className="card border-0" style={PAINEL}>
          <div className="card-body text-center py-4">
            <p className="text-light mb-0">
              Nenhuma pergunta foi respondida nessa sala.
            </p>
          </div>
        </div>
      ) : (
        <div className="d-flex flex-column gap-3">
          {perguntas.map((pergunta) => (
            <CartaoPergunta
              key={pergunta.pergunta_id}
              pergunta={pergunta}
              total={sala.total_perguntas}
              destaque={pior?.pergunta_id === pergunta.pergunta_id}
            >
              <PainelChanceAcerto
                estado={estadoChance}
                linhas={chancePorPergunta.get(pergunta.pergunta_id) ?? []}
              />
            </CartaoPergunta>
          ))}

          {perguntasSemResposta.map((pergunta) => (
            <div key={pergunta.pergunta_id} className="card border-0" style={PAINEL}>
              <div className="card-body">
                <span className="badge mb-1" style={{ background: "rgba(148,163,184,.25)", color: "#fff" }}>
                  ainda sem respostas
                </span>
                <p className="text-white fw-semibold mb-0">{pergunta.enunciado}</p>
                <PainelChanceAcerto
                  estado={estadoChance}
                  linhas={chancePorPergunta.get(pergunta.pergunta_id) ?? []}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default DetalheSalaProfessorPage;
