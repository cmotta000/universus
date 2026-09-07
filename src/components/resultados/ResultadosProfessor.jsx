// src/components/resultados/ResultadosProfessor.jsx
//
// Painel da turma. Antes o professor caia na tela do aluno e via as partidas
// que ele mesmo jogou (sempre vazio); aqui ele ve o que a turma produziu.

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  SEM_TURMA,
  TODAS,
  alunosDoProfessor,
  desempenhoProfessorPorTema,
  dificuldadeObservada,
  partidasDoProfessor,
  resumoProfessor,
} from "../../lib/professor";
import { minhasTurmas, moverSalaParaTurma } from "../../lib/turmas";
import { formatarData } from "../../lib/relatorios";
import CartaoKpi from "../ui/CartaoKpi";
import BarraAproveitamento from "../ui/BarraAproveitamento";
import AvatarInicial from "../ui/AvatarInicial";
import EstadoVazio from "../ui/EstadoVazio";
import DesempenhoTemas from "./DesempenhoTemas";
import DificuldadeReal from "./DificuldadeReal";
import {
  PAINEL,
  CORES,
  MEDALHAS,
  corAproveitamento,
  faixaAproveitamento,
  rotuloTema,
} from "../ui/formato";

const LIMITE_PARTIDAS = 50;
const LIMITE_ALUNOS = 100;

// Quantas respostas uma pergunta precisa ter antes de o painel arriscar
// dizer que ela é fácil ou difícil. Uma turma tem ~30 alunos, então 10 é
// cerca de um terço dela: pouco o bastante para o painel servir na
// primeira semana, alto o bastante para não rotular no ruído.
const MINIMO_RESPOSTAS = 10;

// A tabela mistura os dois modos de jogo, então o selo precisa dizer de
// qual se trata: uma sala assíncrona no ar não está "ao vivo".
function SeloEstado({ estado, modo }) {
  const encerrada = estado === "encerrada";
  const aberto = !encerrada && modo === "assincrono";

  const texto = encerrada ? "encerrada" : aberto ? "aberto" : "ao vivo";

  return (
    <span
      className="badge"
      style={{
        background: encerrada
          ? "rgba(255,255,255,.12)"
          : aberto
            ? "rgba(59,130,246,.25)"
            : "rgba(16,185,129,.25)",
        color: "#fff",
      }}
    >
      {texto}
    </span>
  );
}

// `turmaFixa` trava o painel numa turma e some com o seletor: é assim
// que a página de uma turma reaproveita este componente inteiro, em vez
// de existir um segundo painel quase igual que sai de sincronia com este
// no primeiro ajuste.
//
// Sem ela, o painel é o global de sempre, com o seletor no topo.
function ResultadosProfessor({ turmaFixa = null }) {
  const [resumo, setResumo] = useState(null);
  const [partidas, setPartidas] = useState([]);
  const [temas, setTemas] = useState([]);
  const [perguntas, setPerguntas] = useState([]);
  const [alunos, setAlunos] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  const [turmas, setTurmas] = useState([]);
  const [turmaEscolhida, setTurmaEscolhida] = useState(TODAS);

  // Arquivar uma sala muda a lista embaixo dela, então o painel precisa
  // recarregar depois. O contador é a única coisa que a função de mover
  // toca — quem sabe como recarregar continua sendo o efeito.
  const [recarga, setRecarga] = useState(0);
  const [movendo, setMovendo] = useState(null);

  // Derivada, não copiada para dentro de um state: se `turmaFixa` fosse
  // só o valor inicial de um useState, navegar de uma turma para outra
  // mantinha o painel na primeira, porque o estado já estava
  // inicializado e o novo parâmetro de rota era ignorado.
  const turma = turmaFixa ?? turmaEscolhida;
  const fixa = turmaFixa !== null;

  // A lista de turmas não depende do recorte escolhido, mas depende do
  // `recarga`: mover uma sala muda a contagem de salas de duas turmas.
  useEffect(() => {
    let ativo = true;

    minhasTurmas()
      .then((lista) => {
        if (ativo) setTurmas(lista ?? []);
      })
      // A falha aqui não derruba o painel: sem a lista o professor perde
      // o seletor, mas continua vendo os resultados das salas.
      .catch(() => {
        if (ativo) setTurmas([]);
      });

    return () => {
      ativo = false;
    };
  }, [recarga]);

  useEffect(() => {
    let ativo = true;

    async function carregar() {
      try {
        setErro("");
        setCarregando(true);

        // Consultas independentes: em paralelo a tela abre de uma vez.
        const [geral, lista, porTema, porPergunta, participantes] =
          await Promise.all([
            resumoProfessor(turma),
            partidasDoProfessor(LIMITE_PARTIDAS, turma),
            desempenhoProfessorPorTema(turma),
            dificuldadeObservada(MINIMO_RESPOSTAS, turma),
            alunosDoProfessor(LIMITE_ALUNOS, turma),
          ]);

        if (!ativo) return;

        setResumo(geral ?? null);
        setPartidas(lista ?? []);
        setTemas(porTema ?? []);
        setPerguntas(porPergunta ?? []);
        setAlunos(participantes ?? []);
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
  }, [turma, recarga]);

  async function mover(salaId, destino) {
    try {
      setErro("");
      setMovendo(salaId);

      await moverSalaParaTurma(salaId, destino || null);

      setRecarga((n) => n + 1);
    } catch (err) {
      setErro(err.message);
    } finally {
      setMovendo(null);
    }
  }

  // O seletor fica FORA de todos os retornos antecipados. Se ele sumisse
  // junto com o painel, escolher uma turma vazia prenderia o professor
  // nela: não sobraria nada na tela para voltar a "Todas".
  //
  // Na página de uma turma ele não existe: quem manda ali é a rota, e
  // trocar de turma é navegar, não filtrar.
  const seletor = fixa ? null : (
    <div className="d-flex flex-wrap align-items-center gap-2 mb-4">
      <label
        htmlFor="filtro-turma"
        className="text-light small mb-0 text-nowrap"
      >
        🎓 Turma:
      </label>

      <select
        id="filtro-turma"
        className="form-select form-select-sm bg-dark text-white border-secondary"
        style={{ maxWidth: "260px" }}
        value={turmaEscolhida}
        onChange={(evento) => setTurmaEscolhida(evento.target.value)}
      >
        <option value={TODAS}>Todas as salas</option>

        {turmas.map((item) => (
          <option key={item.turma_id} value={item.turma_id}>
            {item.nome} ({item.salas})
          </option>
        ))}

        <option value={SEM_TURMA}>Sem turma</option>
      </select>

      {turmaEscolhida !== TODAS && (
        <>
          <button
            type="button"
            className="btn btn-sm btn-outline-light"
            onClick={() => setTurmaEscolhida(TODAS)}
          >
            Limpar filtro
          </button>

          {turmaEscolhida !== SEM_TURMA && (
            <Link
              to={`/dashboard/turmas/${turmaEscolhida}`}
              className="btn btn-sm btn-outline-light"
            >
              Abrir a turma →
            </Link>
          )}
        </>
      )}
    </div>
  );

  if (carregando) {
    return (
      <>
        {seletor}
        <p className="text-light">Carregando os dados da turma...</p>
      </>
    );
  }

  if (erro) {
    return (
      <>
        {seletor}
        <div className="alert alert-danger">{erro}</div>
      </>
    );
  }

  // Com uma turma escolhida, "quizzes criados" não entra na conta: o
  // quiz é do professor e pode ter sido usado em várias turmas, então o
  // vazio de uma turma é medido só pelas salas dela.
  const recortado = turma !== TODAS;

  const semNada = !resumo || (recortado
    ? resumo.salas === 0
    : resumo.quizzes === 0 && resumo.salas === 0);

  if (semNada) {
    return (
      <>
        {seletor}

        {recortado ? (
          <EstadoVazio
            icone="🎓"
            titulo={
              turma === SEM_TURMA
                ? "Nenhuma sala solta"
                : "Essa turma ainda está vazia"
            }
            texto="Abra uma sala escolhendo esta turma, ou mova para cá uma sala que já existe pelo painel de resultados."
            acao={{ para: "/dashboard/salas", texto: "🚪 Abrir uma sala" }}
          />
        ) : (
          <EstadoVazio
            icone="🧑‍🏫"
            titulo="Sua turma ainda não jogou"
            texto="O caminho é: criar um quiz, abrir uma sala com ele e passar o código para os alunos. Os resultados aparecem aqui assim que a primeira partida rodar."
            acao={{ para: "/dashboard/criar-quiz", texto: "➕ Criar Quiz" }}
          >
            <div className="mt-3">
              <Link
                to="/dashboard/jogos"
                className="btn btn-outline-light btn-sm"
              >
                Ver meus quizzes
              </Link>
            </div>
          </EstadoVazio>
        )}
      </>
    );
  }

  const piorTema = temas.length > 0 ? [...temas].sort(
    (a, b) => (a.aproveitamento ?? 0) - (b.aproveitamento ?? 0)
  )[0] : null;

  return (
    <>
      {seletor}

      {/* KPIs da turma */}
      <div className="row g-3 mb-4">
        {/* Um quiz não pertence a turma nenhuma: o mesmo quiz pode ter
            sido usado em várias. Com o recorte ligado, este KPI seria o
            único número da linha que ignora a turma escolhida, então ele
            sai em vez de mentir. */}
        {!recortado && (
          <div className="col-6 col-lg-2">
            <CartaoKpi
              icone="📝"
              valor={resumo.quizzes}
              rotulo="Quizzes criados"
              cor={CORES.lilas}
            />
          </div>
        )}

        <div className="col-6 col-lg-2">
          <CartaoKpi
            icone="🚪"
            valor={resumo.salas}
            rotulo="Salas abertas"
            detalhe={`${resumo.partidas_encerradas} encerradas`}
            cor={CORES.azul}
          />
        </div>

        <div className="col-6 col-lg-2">
          <CartaoKpi
            icone="👥"
            valor={resumo.alunos_unicos}
            rotulo="Alunos únicos"
            cor={CORES.roxo}
          />
        </div>

        <div className="col-6 col-lg-2">
          <CartaoKpi
            icone="🎯"
            valor={`${resumo.aproveitamento}%`}
            rotulo="Aproveitamento médio"
            detalhe={`${resumo.acertos} de ${resumo.respondidas} respostas`}
            cor={corAproveitamento(resumo.aproveitamento)}
          />
        </div>

        <div className="col-6 col-lg-2">
          <CartaoKpi
            icone="🙋"
            valor={resumo.media_participantes}
            rotulo="Média de participantes"
            detalhe="por partida"
            cor={CORES.ambar}
          />
        </div>

        <div className="col-6 col-lg-2">
          <CartaoKpi
            icone="🏁"
            valor={resumo.partidas_encerradas}
            rotulo="Partidas encerradas"
            cor={CORES.verde}
          />
        </div>
      </div>

      {/* Partidas conduzidas */}
      <div className="d-flex flex-wrap justify-content-between align-items-end gap-2 mb-3">
        <div>
          <h5 className="text-white mb-1">Partidas que você conduziu</h5>

          <p className="text-light small mb-0">
            Clique em uma partida para ver o placar e qual pergunta derrubou a
            turma.
          </p>
        </div>
      </div>

      <div className="card border-0 mb-4" style={PAINEL}>
        <div className="card-body p-0 table-responsive">
          <table className="table table-dark table-borderless align-middle tabela-relatorio">
            <thead>
              <tr>
                <th>Quiz</th>
                <th>Matéria</th>
                <th>Quando</th>
                <th className="text-end">Alunos</th>
                <th className="text-end">Média</th>
                <th style={{ minWidth: "150px" }}>Aproveitamento</th>
                <th>Destaque</th>
                <th></th>
              </tr>
            </thead>

            <tbody>
              {partidas.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center text-light py-4">
                    Você ainda não abriu nenhuma sala.
                  </td>
                </tr>
              ) : (
                partidas.map((partida) => (
                  <tr key={partida.sala_id}>
                    <td>
                      <span className="text-white d-block">
                        {partida.quiz_titulo}
                      </span>

                      <span className="small" style={{ color: CORES.apagado }}>
                        sala {partida.codigo} · {partida.total_perguntas}{" "}
                        perguntas
                      </span>

                      {/* É aqui que a sala é arquivada. Um seletor no
                          lugar de um selo estático: mostrar a turma da
                          sala e deixar mudá-la são a mesma informação, e
                          separar as duas em um selo mais um botão em
                          outro canto só faria o professor procurar. */}
                      <select
                        className="form-select form-select-sm bg-dark text-white border-secondary mt-1"
                        style={{ maxWidth: "180px", fontSize: ".75rem" }}
                        value={partida.turma_id ?? ""}
                        disabled={movendo === partida.sala_id}
                        aria-label={`Turma da sala ${partida.codigo}`}
                        onChange={(evento) =>
                          mover(partida.sala_id, evento.target.value)
                        }
                      >
                        {/* "Sem turma" só aparece para as salas que já
                            estão lá — abertas antes da turma virar
                            obrigatória. É `disabled` porque o caminho é
                            de mão única: elas entram numa turma, mas
                            nenhuma sala volta a ficar solta. */}
                        {!partida.turma_id && (
                          <option value="" disabled>
                            📥 Sem turma (antiga)
                          </option>
                        )}

                        {turmas.map((item) => (
                          <option key={item.turma_id} value={item.turma_id}>
                            🎓 {item.nome}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="text-light small">
                      {rotuloTema(partida.categoria, partida.subcategoria)}
                    </td>

                    <td className="text-light small">
                      <span className="d-block">
                        {formatarData(partida.criada_em)}
                      </span>

                      <SeloEstado estado={partida.estado} modo={partida.modo} />
                    </td>

                    <td className="text-end text-white">
                      {partida.participantes}
                    </td>

                    <td className="text-end text-light">
                      <span className="text-white fw-bold d-block">
                        {partida.media_pontos}
                      </span>

                      <span className="small" style={{ color: CORES.apagado }}>
                        pontos
                      </span>
                    </td>

                    <td>
                      <div className="d-flex align-items-center gap-2">
                        <div className="flex-grow-1">
                          <BarraAproveitamento
                            valor={partida.aproveitamento}
                            altura={8}
                            legenda={`Aproveitamento da sala ${partida.codigo}`}
                          />
                        </div>

                        <span
                          className="small fw-bold"
                          style={{
                            color: corAproveitamento(partida.aproveitamento),
                            minWidth: "38px",
                            textAlign: "right",
                          }}
                        >
                          {partida.aproveitamento}%
                        </span>
                      </div>
                    </td>

                    <td className="text-light small">
                      {partida.melhor_nome ? (
                        <>
                          🥇 {partida.melhor_nome}
                          <span
                            className="d-block"
                            style={{ color: CORES.apagado }}
                          >
                            {partida.melhor_pontos} pontos
                          </span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>

                    <td className="text-end">
                      <Link
                        to={`/dashboard/resultados/turma/${partida.sala_id}`}
                        className="btn btn-sm btn-outline-light text-nowrap"
                      >
                        Ver turma
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Desempenho por materia/assunto */}
      <div className="mb-3">
        <h5 className="text-white mb-1">Onde a turma tropeça</h5>

        <p className="text-light small mb-0">
          Aproveitamento por matéria e assunto, do pior para o melhor.
        </p>
      </div>

      {temas.length === 0 ? (
        <div className="card border-0 mb-4" style={PAINEL}>
          <div className="card-body text-center py-4">
            <p className="text-light mb-0">
              Ainda não há respostas suficientes para separar por assunto.
            </p>
          </div>
        </div>
      ) : (
        <>
          {piorTema && (
            <div
              className="alert d-flex flex-wrap align-items-center gap-2 mb-3"
              style={{
                background: "rgba(239,68,68,.12)",
                border: `1px solid ${faixaAproveitamento(
                  piorTema.aproveitamento
                ).cor}55`,
                color: "#fff",
                borderRadius: "16px",
              }}
            >
              <strong>Atenção:</strong>
              <span>
                {rotuloTema(piorTema.categoria, piorTema.subcategoria)} está em{" "}
                {piorTema.aproveitamento}% de acerto ({piorTema.acertos} de{" "}
                {piorTema.respondidas} respostas, {piorTema.alunos} alunos).
              </span>
            </div>
          )}

          <div className="mb-4">
            <DesempenhoTemas
              linhas={temas}
              detalhe={(item) =>
                `${item.alunos ?? 0} alunos · ${item.partidas ?? 0} partidas`
              }
            />
          </div>
        </>
      )}

      {/* Dificuldade rotulada x observada */}
      <div className="mb-3">
        <h5 className="text-white mb-1">O rótulo bateu com a realidade?</h5>

        <p className="text-light small mb-0">
          Cada pergunta recebe um nível quando é criada — um palpite, seu ou da
          IA. Aqui ele é comparado com o que a turma de fato acertou.
        </p>
      </div>

      <DificuldadeReal linhas={perguntas} minimo={MINIMO_RESPOSTAS} />

      {/* Alunos */}
      <div className="mb-3">
        <h5 className="text-white mb-1">Seus alunos</h5>

        <p className="text-light small mb-0">
          Todo mundo que já jogou uma sala sua, ordenado por pontos.
        </p>
      </div>

      <div className="card border-0" style={PAINEL}>
        <div className="card-body p-0 table-responsive">
          <table className="table table-dark table-borderless align-middle tabela-relatorio">
            <thead>
              <tr>
                <th style={{ width: "70px" }}>#</th>
                <th>Aluno</th>
                <th className="text-end">Partidas</th>
                <th className="text-end">Pontos</th>
                <th style={{ minWidth: "150px" }}>Aproveitamento</th>
                <th className="text-end">Sequência</th>
                <th className="text-end">Última partida</th>
              </tr>
            </thead>

            <tbody>
              {alunos.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center text-light py-4">
                    Nenhum aluno participou das suas salas ainda.
                  </td>
                </tr>
              ) : (
                alunos.map((aluno, indice) => (
                  <tr key={aluno.player_id}>
                    <td className="text-light fw-bold">
                      {MEDALHAS[indice] ?? `${indice + 1}º`}
                    </td>

                    <td>
                      <div className="d-flex align-items-center gap-2">
                        <AvatarInicial nome={aluno.nome} tamanho={32} />

                        <span className="text-white">{aluno.nome}</span>
                      </div>
                    </td>

                    <td className="text-end text-light">{aluno.partidas}</td>

                    <td className="text-end fw-bold text-white">
                      {aluno.pontos}
                    </td>

                    <td>
                      <div className="d-flex align-items-center gap-2">
                        <div className="flex-grow-1">
                          <BarraAproveitamento
                            valor={aluno.aproveitamento}
                            altura={8}
                            legenda={`Aproveitamento de ${aluno.nome}`}
                          />
                        </div>

                        <span
                          className="small fw-bold"
                          style={{
                            color: corAproveitamento(aluno.aproveitamento),
                            minWidth: "38px",
                            textAlign: "right",
                          }}
                        >
                          {aluno.aproveitamento}%
                        </span>
                      </div>

                      <span className="small" style={{ color: CORES.apagado }}>
                        {aluno.acertos} de {aluno.respondidas} perguntas
                      </span>
                    </td>

                    <td className="text-end text-light">
                      🔥 {aluno.melhor_streak}
                    </td>

                    <td className="text-end text-light small">
                      {formatarData(aluno.ultima_em)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export default ResultadosProfessor;
