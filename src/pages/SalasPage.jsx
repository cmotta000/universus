// src/pages/SalasPage.jsx
//
// Lado do professor: publicar um quiz. Ele escolhe a turma e a janela de
// tempo, o banco devolve um código de 6 caracteres e cada aluno joga
// quando quiser, no próprio ritmo, até o prazo acabar.

import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { usePerfil } from "../hooks/usePerfil";
import { minhasTurmas } from "../lib/turmas";
import {
  atualizarJanelaSala,
  criarSalaAberta,
  encerrarSalaAberta,
  minhasSalasAbertas,
} from "../lib/salaAberta";
import {
  quizzesCompartilhadosComigo,
  salasCompartilhadasComigo,
} from "../lib/compartilhamento";
import { corAproveitamento, rotuloTema } from "../components/ui/formato";
import { probabilidadeAcertoPrevia } from "../lib/professor";
import { formatarChance, mediaChance } from "../lib/chanceAcerto";
import { linkEntradaSala } from "../lib/retornoLogin";
import {
  daquiADias,
  descreverJanela,
  descreverPrazo,
  doInputParaIso,
  paraInputLocal,
} from "../components/ui/prazo";

import "../styles/partida.css";
import "../styles/quizAberto.css";

function SalasPage() {
  const { perfil } = usePerfil();

  const [qrVisivel, setQrVisivel] = useState(null);
  const [quizzes, setQuizzes] = useState([]);
  const [abertos, setAbertos] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  // A secao de quizzes publicados tem erro proprio.
  const [erroAbertos, setErroAbertos] = useState("");
  const [carregandoAbertos, setCarregandoAbertos] = useState(true);

  // Turma em que a proxima sala vai nascer.
  const [turmas, setTurmas] = useState([]);
  const [turma, setTurma] = useState("");

  const [formQuiz, setFormQuiz] = useState(null);
  const [formSala, setFormSala] = useState(null);
  const [encerrando, setEncerrando] = useState(null);
  const [publicado, setPublicado] = useState(null);
  const [copiado, setCopiado] = useState("");
  // ADR 0006: salas de outros professores que este acompanha (leitura).
  const [salasRecebidas, setSalasRecebidas] = useState([]);
  // ADR 0007: chance prevista da turma em cada quiz no ar, desde a criacao
  // (sala_id -> { media, alunos } | null). Complemento: falha nao derruba.
  const [chancePrevista, setChancePrevista] = useState({});

  const ativoRef = useRef(true);
  const timerCopia = useRef(null);

  useEffect(() => {
    ativoRef.current = true;

    return () => {
      ativoRef.current = false;
      clearTimeout(timerCopia.current);
    };
  }, []);

  const perfilId = perfil?.id;

  const carregarAbertos = useCallback(async () => {
    try {
      const linhas = await minhasSalasAbertas();

      if (!ativoRef.current) return;

      setAbertos(linhas ?? []);
      setErroAbertos("");
    } catch (err) {
      if (ativoRef.current) setErroAbertos(err.message);
    } finally {
      if (ativoRef.current) setCarregandoAbertos(false);
    }
  }, []);

  useEffect(() => {
    if (!perfilId) return;

    let ativo = true;

    async function carregar() {
      try {
        const meusQuizzes = await supabase
          .from("quizzes")
          .select(
            "id, title, category, subcategoria, difficulty, qtd_perguntas, time_per_question"
          )
          .eq("creator_id", perfilId)
          .order("created_at", { ascending: false });

        if (meusQuizzes.error) throw meusQuizzes.error;

        // ADR 0006: quizzes compartilhados comigo tambem podem ser
        // publicados nas minhas turmas. Falha aqui nao derruba a lista.
        const [recebidos, salas] = await Promise.all([
          quizzesCompartilhadosComigo().catch(() => []),
          salasCompartilhadasComigo().catch(() => []),
        ]);

        if (!ativo) return;

        setQuizzes([...(meusQuizzes.data ?? []), ...recebidos]);
        setSalasRecebidas(salas);
        setErro("");
      } catch (err) {
        if (ativo) setErro(err.message);
      } finally {
        if (ativo) setCarregando(false);
      }

      await carregarAbertos();
    }

    carregar();

    return () => {
      ativo = false;
    };
  }, [perfilId, carregarAbertos]);

  // Chance prevista de cada quiz no ar (previa calculada agora).
  useEffect(() => {
    if (abertos.length === 0) return undefined;

    let ativo = true;

    Promise.all(
      abertos.map((sala) =>
        probabilidadeAcertoPrevia(sala.sala_id)
          .then((linhas) => [sala.sala_id, {
            media: mediaChance(linhas),
            alunos: new Set(linhas.map((l) => l.aluno_id)).size,
          }])
          .catch(() => [sala.sala_id, null])
      )
    ).then((pares) => {
      if (ativo) setChancePrevista(Object.fromEntries(pares));
    });

    return () => {
      ativo = false;
    };
  }, [abertos]);

  // Carrega as turmas do professor.
  useEffect(() => {
    if (!perfilId) return undefined;

    let ativo = true;

    minhasTurmas()
      .then((lista) => {
        if (ativo) setTurmas(lista ?? []);
      })
      .catch(() => {
        if (ativo) setTurmas([]);
      });

    return () => {
      ativo = false;
    };
  }, [perfilId]);

  // Publica o quiz.
  async function publicar(quiz, janela) {
    setErro("");

    const sala = await criarSalaAberta(quiz.id, {
      ...janela,
      turmaId: turma,
    });

    if (!ativoRef.current) return;

    setPublicado({
      codigo: sala.codigo,
      titulo: quiz.title,
      salaId: sala.id,
    });

    setFormQuiz(null);

    await carregarAbertos();
  }

  // Atualiza o prazo de uma sala.
  async function salvarJanela(sala, janela) {
    setErroAbertos("");

    await atualizarJanelaSala(sala.sala_id, janela);

    if (!ativoRef.current) return;

    setFormSala(null);

    await carregarAbertos();
  }

  // Encerra uma sala.
  async function encerrar(sala) {
    const confirmado = window.confirm(
      `Encerrar agora "${sala.quiz_titulo}"? Quem ainda estava jogando é finalizado com o que já respondeu.`
    );

    if (!confirmado) return;

    try {
      setErroAbertos("");
      setEncerrando(sala.sala_id);

      await encerrarSalaAberta(sala.sala_id);

      await carregarAbertos();
    } catch (err) {
      if (ativoRef.current) setErroAbertos(err.message);
    } finally {
      if (ativoRef.current) setEncerrando(null);
    }
  }

  // Copia código ou link.
  async function copiar(texto, chave) {
    try {
      await navigator.clipboard.writeText(texto);

      if (!ativoRef.current) return;

      setCopiado(chave);

      clearTimeout(timerCopia.current);

      timerCopia.current = setTimeout(() => {
        if (ativoRef.current) setCopiado("");
      }, 2500);
    } catch {
      if (ativoRef.current) {
        setErro("Não foi possível copiar. Copie o código na mão.");
      }
    }
  }

  // Link oficial do site (https://universusapp.com.br) para copiar e gerar o QR Code.
  const linkDoCodigo = linkEntradaSala;

  return (
    <div className="container-fluid aberto-secao">
      <div className="mb-4">
        <h1 className="display-6 fw-bold text-white mb-1">
          Salas 🎮
        </h1>

        <p className="text-light mb-0">
          Publique um quiz para uma turma e defina o prazo. Cada aluno joga
          quando quiser, no próprio ritmo, e retoma de onde parou.
        </p>
      </div>

      {erro && <div className="alert alert-danger">{erro}</div>}

      {/* Código e QR Code do quiz recém-publicado */}
      {publicado && (
        <div className="partida-painel-forte p-4 mb-4">
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div>
              <p className="text-light small mb-1">
                Quiz aberto publicado: <strong>{publicado.titulo}</strong>
              </p>

              <span className="aberto-codigo">
                {publicado.codigo}
              </span>

              {publicado.salaId && (
                <div className="mt-2">
                  <Link
                    to={`/dashboard/resultados/turma/${publicado.salaId}#chance`}
                    className="btn btn-sm btn-warning fw-semibold"
                  >
                    🎯 Ver a chance de acerto de cada aluno
                  </Link>
                </div>
              )}
            </div>

            <div className="d-flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-light"
                onClick={() => copiar(publicado.codigo, "codigo")}
              >
                {copiado === "codigo" ? "Copiado!" : "Copiar código"}
              </button>

              <button
                type="button"
                className="btn btn-sm btn-outline-light"
                onClick={() =>
                  copiar(linkDoCodigo(publicado.codigo), "link")
                }
              >
                {copiado === "link" ? "Copiado!" : "Copiar link"}
              </button>

              <button
                type="button"
                className="btn btn-sm btn-outline-light"
                onClick={() => setPublicado(null)}
                aria-label="Fechar aviso de publicação"
              >
                ✕
              </button>
            </div>
          </div>

          {/* QR Code do quiz recém-publicado */}
          <CartaoQrCode
            codigo={publicado.codigo}
            link={linkDoCodigo(publicado.codigo)}
            copiado={copiado}
            aoCopiar={copiar}
            chavePrefixo="pub"
          />
        </div>
      )}

      {/* ---------------- QUIZZES ABERTOS ---------------- */}
      <div className="partida-painel p-4 mb-4">
        <h2 className="h4 mb-1">Quizzes no ar</h2>

        <p className="text-light small mb-3">
          Quizzes publicados para os alunos acessarem e responderem no próprio ritmo, respeitando o período de disponibilidade.
        </p>

        {erroAbertos && (
          <div className="alert alert-warning">
            {erroAbertos}
          </div>
        )}

        {carregandoAbertos ? (
          <p className="text-light mb-0">
            Carregando seus quizzes abertos...
          </p>
        ) : abertos.length === 0 ? (
          <p className="text-light mb-0">
            Nenhum quiz publicado ainda. Publique um abaixo e mande o código
            para a turma.
          </p>
        ) : (
          <div className="d-flex flex-column gap-3">
            {abertos.map((sala) => {
              const prazo = descreverPrazo(sala.fecha_em);
              const encerrada = sala.estado === "encerrada";

              return (
                <div
                  key={sala.sala_id}
                  className="p-3"
                  style={{
                    background: "rgba(255,255,255,.04)",
                    borderRadius: "14px",
                  }}
                >
                  <div className="d-flex flex-wrap align-items-center gap-3">
                    <span className="aberto-codigo">
                      {sala.codigo}
                    </span>

                    <div className="flex-grow-1">
                      <p className="text-white mb-0 fw-semibold">
                        {sala.quiz_titulo}
                      </p>

                      <p className="aberto-meta mb-0">
                        {rotuloTema(sala.categoria, sala.subcategoria)} ·{" "}
                        {descreverJanela(sala.abre_em, sala.fecha_em)}
                      </p>
                    </div>

                    <span
                      className={`aberto-selo aberto-selo-${
                        encerrada ? "neutro" : prazo.urgencia
                      }`}
                    >
                      {encerrada ? "🔒 Encerrado" : `⏳ ${prazo.texto}`}
                    </span>
                  </div>

                  <div className="d-flex flex-wrap align-items-center gap-3 mt-3">
                    <span className="aberto-selo aberto-selo-lilas">
                      👥 {sala.participantes ?? 0} entraram
                    </span>

                    <span className="aberto-selo aberto-selo-info">
                      🏁 {sala.finalizados ?? 0} terminaram
                    </span>

                    {/* Aproveitamento médio */}
                    {sala.participantes > 0 ? (
                      <span
                        className="fw-bold"
                        style={{
                          color: corAproveitamento(
                            sala.media_aproveitamento
                          ),
                        }}
                      >
                        {sala.media_aproveitamento ?? 0}% de aproveitamento médio
                      </span>
                    ) : (
                      <span className="aberto-meta fw-bold">
                        — de aproveitamento médio (ninguém entrou ainda)
                      </span>
                    )}

                    {/* ADR 0007: chance prevista da turma, desde a criacao */}
                    <ChancePrevistaSala
                      salaId={sala.sala_id}
                      chance={chancePrevista[sala.sala_id]}
                    />

                    <div className="d-flex flex-wrap gap-2 ms-auto">

                      {/* Mostrar ou ocultar QR Code */}
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-light"
                        onClick={() =>
                          setQrVisivel(
                            qrVisivel === sala.sala_id
                              ? null
                              : sala.sala_id
                          )
                        }
                      >
                        {qrVisivel === sala.sala_id
                          ? "Ocultar QR Code"
                          : "Mostrar QR Code"}
                      </button>

                      <Link
                        to={`/dashboard/resultados/turma/${sala.sala_id}`}
                        className="btn btn-sm btn-outline-light"
                      >
                        Ver resultados
                      </Link>

                      {!encerrada && (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-light"
                            onClick={() =>
                              setFormSala(
                                formSala === sala.sala_id
                                  ? null
                                  : sala.sala_id
                              )
                            }
                          >
                            {formSala === sala.sala_id
                              ? "Cancelar"
                              : "Editar prazo"}
                          </button>

                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger"
                            disabled={encerrando === sala.sala_id}
                            onClick={() => encerrar(sala)}
                          >
                            {encerrando === sala.sala_id
                              ? "Encerrando..."
                              : "Encerrar agora"}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* QR Code das salas existentes */}
                  {qrVisivel === sala.sala_id && (
                    <CartaoQrCode
                      codigo={sala.codigo}
                      link={linkDoCodigo(sala.codigo)}
                      copiado={copiado}
                      aoCopiar={copiar}
                      chavePrefixo={`sala-${sala.sala_id}`}
                    />
                  )}

                  {formSala === sala.sala_id && (
                    <FormularioJanela
                      idPrefixo={`janela-${sala.sala_id}`}
                      abreEm={sala.abre_em}
                      fechaEm={sala.fecha_em}
                      textoAcao="Salvar prazo"
                      aoCancelar={() => setFormSala(null)}
                      aoConfirmar={(janela) =>
                        salvarJanela(sala, janela)
                      }
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ---------- SALAS COMPARTILHADAS COMIGO (ADR 0006) ---------- */}
      {salasRecebidas.length > 0 && (
        <div className="partida-painel p-4 mb-5">
          <h2 className="h4 mb-1">Salas compartilhadas comigo</h2>

          <p className="text-light small mb-3">
            Você acompanha os resultados; quem abriu a sala continua cuidando
            do prazo e da configuração.
          </p>

          <div className="d-flex flex-column gap-2">
            {salasRecebidas.map((sala) => (
              <div
                key={sala.sala_id}
                className="d-flex flex-wrap align-items-center justify-content-between gap-2"
              >
                <div>
                  <span className="text-white fw-semibold">{sala.quiz_titulo}</span>{" "}
                  <span className="small text-light">
                    · {sala.turma_nome ?? "sem turma"} · de {sala.dono_nome} ·{" "}
                    {sala.estado === "encerrada" ? "encerrada" : "aberta"}
                  </span>
                </div>

                <Link
                  to={`/dashboard/resultados/turma/${sala.sala_id}`}
                  className="btn btn-sm btn-outline-light"
                >
                  Ver resultados
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---------------- MEUS QUIZZES ---------------- */}
      <h2 className="h4 mb-1">Quizzes disponíveis para publicação</h2>

      <p className="text-light small mb-3">
        Selecione um quiz criado por você ou compartilhado com você e publique-o para uma das suas turmas.
      </p>

      <div className="partida-painel p-3 mb-4">
        <div className="d-flex flex-wrap align-items-center gap-2">
          <label
            htmlFor="turma-nova-sala"
            className="text-light small mb-0 text-nowrap"
          >
            🎓 Publicar para:
          </label>

          <select
            id="turma-nova-sala"
            className="form-select form-select-sm"
            style={{ maxWidth: "240px" }}
            value={turma}
            disabled={turmas.length === 0}
            onChange={(evento) => setTurma(evento.target.value)}
          >
            <option value="">
              {turmas.length === 0
                ? "Você ainda não tem turmas"
                : "Escolha uma turma..."}
            </option>

            {turmas.map((item) => (
              <option key={item.turma_id} value={item.turma_id}>
                {item.nome}
              </option>
            ))}
          </select>

          <Link
            to="/dashboard/turmas"
            className="btn btn-sm btn-outline-light"
          >
            {turmas.length === 0
              ? "+ Criar uma turma"
              : "Gerenciar turmas"}
          </Link>
        </div>

        {!turma && (
          <p className="small mb-0 mt-2 text-warning">
            {turmas.length === 0
              ? "Crie uma turma antes de publicar — é onde os alunos vão encontrar o quiz."
              : "Escolha a turma acima para liberar o botão de publicar."}
          </p>
        )}
      </div>

      {carregando ? (
        <p className="text-light">Carregando...</p>
      ) : quizzes.length === 0 ? (
        <div className="partida-painel p-5 text-center">
          <i
            className="fas fa-ghost fa-3x mb-3"
            style={{ color: "#7C3AED" }}
          ></i>

          <h3 className="h4">Você ainda não criou nenhum quiz</h3>

          <p className="text-light">
            Crie um quiz primeiro e depois volte aqui para publicá-lo.
          </p>

          <Link
            to="/dashboard/criar-quiz"
            className="partida-botao"
          >
            Criar Quiz
          </Link>
        </div>
      ) : (
        <div className="row g-4">
          {quizzes.map((quiz) => (
            <div key={quiz.id} className="col-lg-4 col-md-6">
              <div className="partida-painel h-100 p-4 d-flex flex-column">
                <h3 className="h5 text-white mb-2">
                  {quiz.title}
                </h3>

                {quiz.dono_nome && (
                  <p className="small mb-2" style={{ color: "#A78BFA" }}>
                    🤝 compartilhado por {quiz.dono_nome}
                  </p>
                )}

                <p className="text-light mb-1">
                  📚 {rotuloTema(quiz.category, quiz.subcategoria)} ·{" "}
                  {quiz.difficulty}
                </p>

                <p className="text-light mb-1">
                  ❓ {quiz.qtd_perguntas ?? 0} perguntas
                </p>

                <p className="text-light mb-4">
                  ⏱️ {quiz.time_per_question ?? 30}s por pergunta
                </p>

                <div className="mt-auto d-flex flex-column gap-2">
                  <button
                    type="button"
                    className="partida-botao"
                    disabled={!turma}
                    title={
                      !turma
                        ? "Escolha uma turma primeiro"
                        : undefined
                    }
                    onClick={() =>
                      setFormQuiz(
                        formQuiz === quiz.id ? null : quiz.id
                      )
                    }
                  >
                    {formQuiz === quiz.id
                      ? "Cancelar"
                      : "🚪 Publicar quiz"}
                  </button>
                </div>

                {formQuiz === quiz.id && (
                  <FormularioJanela
                    idPrefixo={`publicar-${quiz.id}`}
                    abreEm={new Date()}
                    fechaEm={null}
                    textoAcao="Publicar"
                    aoCancelar={() => setFormQuiz(null)}
                    aoConfirmar={(janela) =>
                      publicar(quiz, janela)
                    }
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Formulario da janela do quiz aberto.
// Selo "chance prevista" de um quiz no ar, com link para o detalhe.
function ChancePrevistaSala({ salaId, chance }) {
  if (chance === undefined) {
    return <span className="aberto-meta">🎯 calculando a chance…</span>;
  }

  if (!chance || chance.media == null) {
    return (
      <span className="aberto-meta">
        🎯 Chance prevista: aparece quando a turma tiver alunos
      </span>
    );
  }

  return (
    <Link
      to={`/dashboard/resultados/turma/${salaId}#chance`}
      className="fw-bold text-decoration-none"
      style={{ color: "#fbbf24" }}
      title="Chance média de a turma acertar, calculada pelo modelo com o histórico de cada aluno. Clique para ver por aluno e comparar com o resultado."
    >
      🎯 Chance prevista da turma: {formatarChance(chance.media)} ({chance.alunos}{" "}
      {chance.alunos === 1 ? "aluno" : "alunos"}) →
    </Link>
  );
}

function FormularioJanela({
  idPrefixo,
  abreEm = null,
  fechaEm = null,
  textoAcao,
  aoCancelar,
  aoConfirmar,
}) {
  const [inicio, setInicio] = useState(() => paraInputLocal(abreEm));
  const [fim, setFim] = useState(() => paraInputLocal(fechaEm));
  const [aviso, setAviso] = useState("");
  const [salvando, setSalvando] = useState(false);

  const montadoRef = useRef(true);

  useEffect(() => {
    montadoRef.current = true;

    return () => {
      montadoRef.current = false;
    };
  }, []);

  async function enviar(evento) {
    evento.preventDefault();

    const abertura = doInputParaIso(inicio);
    const fechamento = doInputParaIso(fim);

    if (inicio && !abertura) {
      setAviso("Data de abertura inválida.");
      return;
    }

    if (fim && !fechamento) {
      setAviso("Data de fechamento inválida.");
      return;
    }

    if (fechamento) {
      if (new Date(fechamento) <= new Date()) {
        setAviso("A data de fechamento precisa ser no futuro.");
        return;
      }

      if (abertura && new Date(fechamento) <= new Date(abertura)) {
        setAviso(
          "A data de fechamento precisa ser depois da abertura."
        );
        return;
      }
    }

    setAviso("");
    setSalvando(true);

    try {
      await aoConfirmar({
        abreEm: abertura,
        fechaEm: fechamento,
      });
    } catch (err) {
      if (montadoRef.current) setAviso(err.message);
    } finally {
      if (montadoRef.current) setSalvando(false);
    }
  }

  return (
    <form
      className="mt-3 pt-3"
      style={{
        borderTop: "1px solid rgba(255,255,255,.1)",
      }}
      onSubmit={enviar}
    >
      {aviso && (
        <div className="alert alert-danger py-2" role="alert">
          {aviso}
        </div>
      )}

      <div className="row g-2">
        <div className="col-sm-6">
          <label
            className="form-label text-light small mb-1"
            htmlFor={`${idPrefixo}-abre`}
          >
            Abre em
          </label>

          <input
            id={`${idPrefixo}-abre`}
            type="datetime-local"
            className="form-control form-control-sm"
            value={inicio}
            onChange={(e) => setInicio(e.target.value)}
          />
        </div>

        <div className="col-sm-6">
          <label
            className="form-label text-light small mb-1"
            htmlFor={`${idPrefixo}-fecha`}
          >
            Fecha em
          </label>

          <input
            id={`${idPrefixo}-fecha`}
            type="datetime-local"
            className="form-control form-control-sm"
            value={fim}
            onChange={(e) => setFim(e.target.value)}
          />
        </div>
      </div>

      <div className="d-flex flex-wrap gap-2 mt-2">
        <button
          type="button"
          className="btn btn-sm btn-outline-light"
          onClick={() => setFim(daquiADias(1))}
        >
          1 dia
        </button>

        <button
          type="button"
          className="btn btn-sm btn-outline-light"
          onClick={() => setFim(daquiADias(7))}
        >
          1 semana
        </button>

        <button
          type="button"
          className="btn btn-sm btn-outline-light"
          onClick={() => setFim("")}
        >
          Sem prazo
        </button>
      </div>

      <div className="d-flex gap-2 mt-3">
        <button
          type="submit"
          className="partida-botao flex-grow-1"
          disabled={salvando}
        >
          {salvando ? "Salvando..." : textoAcao}
        </button>

        <button
          type="button"
          className="btn btn-sm btn-outline-light"
          disabled={salvando}
          onClick={aoCancelar}
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}

function CartaoQrCode({ codigo, link, copiado, aoCopiar, chavePrefixo }) {
  const containerRef = useRef(null);

  function baixarPng() {
    const svg = containerRef.current?.querySelector("svg");
    if (!svg) return;

    const xml = new XMLSerializer().serializeToString(svg);
    const svgBlob = new Blob([xml], {
      type: "image/svg+xml;charset=utf-8",
    });
    const urlObjeto = URL.createObjectURL(svgBlob);

    const imagem = new Image();

    imagem.onload = () => {
      const tamanho = 600;
      const canvas = document.createElement("canvas");
      canvas.width = tamanho;
      canvas.height = tamanho;

      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, tamanho, tamanho);
      ctx.drawImage(imagem, 0, 0, tamanho, tamanho);

      URL.revokeObjectURL(urlObjeto);

      const linkDownload = document.createElement("a");
      linkDownload.download = `universus-qrcode-${codigo}.png`;
      linkDownload.href = canvas.toDataURL("image/png");
      linkDownload.click();
    };

    imagem.src = urlObjeto;
  }

  const chaveLink = `${chavePrefixo}-link`;
  const chaveCodigo = `${chavePrefixo}-codigo`;

  return (
    <div
      className="mt-3 p-4 d-flex flex-column align-items-center text-center gap-4 w-100"
      style={{
        background: "rgba(255, 255, 255, 0.04)",
        border: "1px solid rgba(255, 255, 255, 0.10)",
        borderRadius: "16px",
      }}
    >
      {/* QR Code centralizado */}
      <div
        ref={containerRef}
        className="p-3 text-center"
        style={{
          background: "#fff",
          borderRadius: "14px",
          width: "fit-content",
          maxWidth: "100%",
          marginLeft: "auto",
          marginRight: "auto",
        }}
      >
        <QRCodeSVG
          value={link}
          size={320}
          level="H"
          includeMargin
          style={{
            display: "block",
            maxWidth: "100%",
            height: "auto",
          }}
        />

        <p className="text-dark fw-bold mb-0 mt-3">
          Escaneie para entrar no quiz
        </p>

        <p className="text-dark mb-0">
          Código: <strong>{codigo}</strong>
        </p>
      </div>

      {/* Informações e botões centralizados */}
      <div
        className="d-flex flex-column align-items-center text-center gap-2 w-100"
        style={{ minWidth: 0 }}
      >
        <p className="text-light small mb-1">
          Os alunos entram direto em{" "}
          <strong>universusapp.com.br</strong> ao apontar a câmera para o QR
          Code:
        </p>

        <p
          className="aberto-link mb-2"
          style={{ overflowWrap: "anywhere" }}
        >
          {link}
        </p>

        <div className="d-flex flex-wrap justify-content-center gap-2">
          <button
            type="button"
            className="btn-universus btn-universus-primary btn-universus-sm"
            onClick={baixarPng}
          >
            <i className="fas fa-download" />
            Baixar QR Code (PNG)
          </button>

          <button
            type="button"
            className="btn-universus btn-universus-glass btn-universus-sm"
            onClick={() => aoCopiar(link, chaveLink)}
          >
            <i className="fas fa-link" />
            {copiado === chaveLink ? "Link copiado!" : "Copiar link"}
          </button>

          <button
            type="button"
            className="btn-universus btn-universus-glass btn-universus-sm"
            onClick={() => aoCopiar(codigo, chaveCodigo)}
          >
            <i className="fas fa-copy" />
            {copiado === chaveCodigo ? "Código copiado!" : "Copiar código"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default SalasPage;