// src/pages/SalasPage.jsx
//
// Lado do professor: os dois jeitos de colocar um quiz no ar.
// Sala ao vivo (todo mundo junto, o professor conduz) e quiz aberto
// (cada aluno joga quando quiser, dentro de uma janela de tempo).

import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { usePerfil } from "../hooks/usePerfil";
import { criarSala } from "../lib/partida";
import { minhasTurmas } from "../lib/turmas";
import {
  atualizarJanelaSala,
  criarSalaAberta,
  encerrarSalaAberta,
  minhasSalasAbertas,
} from "../lib/salaAberta";
import { corAproveitamento, rotuloTema } from "../components/ui/formato";
import {
  daquiADias,
  descreverJanela,
  descreverPrazo,
  doInputParaIso,
  paraInputLocal,
} from "../components/ui/prazo";

import "../styles/partida.css";
import "../styles/quizAberto.css";

const ESTADOS = {
  lobby: { texto: "No lobby", cor: "rgba(37,99,235,.3)" },
  pergunta: { texto: "Em andamento", cor: "rgba(16,185,129,.3)" },
  revelacao: { texto: "Em andamento", cor: "rgba(16,185,129,.3)" },
};

function SalasPage() {
  const navigate = useNavigate();
  const { perfil } = usePerfil();

  const [quizzes, setQuizzes] = useState([]);
  const [salasAoVivo, setSalasAoVivo] = useState([]);
  const [abertos, setAbertos] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [abrindo, setAbrindo] = useState(null);
  const [erro, setErro] = useState("");

  // A secao de quizzes abertos tem erro proprio: se a listagem dela
  // falhar, o professor ainda consegue abrir a sala ao vivo. E carrega no
  // proprio ritmo (minhas_salas_abertas so sai depois do resto), entao
  // tambem precisa do proprio "carregando" — senao o painel afirma
  // "nenhum quiz aberto" enquanto a lista ainda esta a caminho.
  const [erroAbertos, setErroAbertos] = useState("");
  const [carregandoAbertos, setCarregandoAbertos] = useState(true);

  // Turma em que a proxima sala vai nascer. "" = sem turma. Vale para os
  // dois modos de jogo. Criar e renomear turma e na tela de Turmas: aqui
  // so se escolhe.
  const [turmas, setTurmas] = useState([]);
  const [turma, setTurma] = useState("");

  const [formQuiz, setFormQuiz] = useState(null); // quiz sendo publicado
  const [formSala, setFormSala] = useState(null); // sala com o prazo em edicao
  const [encerrando, setEncerrando] = useState(null);
  const [publicado, setPublicado] = useState(null);
  const [copiado, setCopiado] = useState("");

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
      // So desliga: as recargas depois de publicar/encerrar nao devem
      // piscar "Carregando" por cima da lista que ja esta na tela.
      if (ativoRef.current) setCarregandoAbertos(false);
    }
  }, []);

  useEffect(() => {
    if (!perfilId) return;

    let ativo = true;

    async function carregar() {
      try {
        const [meusQuizzes, minhasSalas] = await Promise.all([
          supabase
            .from("quizzes")
            .select(
              "id, title, category, subcategoria, difficulty, qtd_perguntas, time_per_question"
            )
            .eq("creator_id", perfilId)
            .order("created_at", { ascending: false }),

          supabase
            .from("salas")
            .select("id, codigo, estado, total_perguntas, created_at, quizzes(title)")
            .eq("host_id", perfilId)
            .eq("modo", "ao_vivo")
            .neq("estado", "encerrada")
            .order("created_at", { ascending: false }),
        ]);

        if (meusQuizzes.error) throw meusQuizzes.error;
        if (minhasSalas.error) throw minhasSalas.error;
        if (!ativo) return;

        setQuizzes(meusQuizzes.data ?? []);
        setSalasAoVivo(minhasSalas.data ?? []);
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

  // As turmas do professor. Falha aqui nao derruba a tela: sem a lista o
  // professor perde o seletor e as salas nascem sem turma, que e
  // exatamente como era antes desta funcionalidade existir - e agora da
  // para arrumar depois, pelo painel de resultados.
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

  async function abrirSala(quiz) {
    try {
      setErro("");
      setAbrindo(quiz.id);

      const sala = await criarSala(quiz.id, turma);

      navigate(`/dashboard/sala/${sala.codigo}`);
    } catch (err) {
      setErro(err.message);
      setAbrindo(null);
    }
  }


  // As duas rejeicoes sobem para o FormularioJanela de proposito: quem
  // submeteu esta olhando para o formulario, e o topo da pagina fica
  // fora da tela ("Esse quiz ainda nao tem perguntas." aparecia onde
  // ninguem estava olhando).
  async function publicar(quiz, janela) {
    setErro("");

    const sala = await criarSalaAberta(quiz.id, { ...janela, turmaId: turma });

    if (!ativoRef.current) return;

    setPublicado({ codigo: sala.codigo, titulo: quiz.title });
    setFormQuiz(null);

    await carregarAbertos();
  }

  async function salvarJanela(sala, janela) {
    setErroAbertos("");

    await atualizarJanelaSala(sala.sala_id, janela);

    if (!ativoRef.current) return;

    setFormSala(null);

    await carregarAbertos();
  }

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
      // Navegador sem permissao de area de transferencia: o codigo esta
      // na tela, o professor copia na mao.
      if (ativoRef.current) setErro("Não foi possível copiar. Copie o código na mão.");
    }
  }

  const linkDoCodigo = (codigo) =>
    `${window.location.origin}/dashboard/entrar-sala?codigo=${codigo}`;

  return (
    <div className="container-fluid aberto-secao">
      <div className="mb-4">
        <h1 className="display-6 fw-bold text-white mb-1">Salas 🎮</h1>

        <p className="text-light mb-0">
          <strong>Sala ao vivo</strong>: a turma joga junto e você conduz as
          perguntas. <strong>Quiz aberto</strong>: cada aluno joga quando
          quiser, dentro do prazo que você definir.
        </p>
      </div>

      {erro && <div className="alert alert-danger">{erro}</div>}

      {/* Código recém-publicado, para projetar ou mandar no grupo da turma */}
      {publicado && (
        <div className="partida-painel-forte p-4 mb-4">
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div>
              <p className="text-light small mb-1">
                Quiz aberto publicado: <strong>{publicado.titulo}</strong>
              </p>

              <span className="aberto-codigo">{publicado.codigo}</span>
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
                onClick={() => copiar(linkDoCodigo(publicado.codigo), "link")}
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

          <p className="aberto-link mb-0 mt-2">{linkDoCodigo(publicado.codigo)}</p>
        </div>
      )}

      {/* ---------------- SALAS AO VIVO ---------------- */}
      {salasAoVivo.length > 0 && (
        <div className="partida-painel p-4 mb-4">
          <h2 className="h4 mb-3">Salas ao vivo</h2>

          <div className="d-flex flex-column gap-2">
            {salasAoVivo.map((sala) => (
              <div
                key={sala.id}
                className="d-flex flex-wrap align-items-center gap-3 p-3"
                style={{ background: "rgba(255,255,255,.04)", borderRadius: "14px" }}
              >
                <span
                  className="fw-bold"
                  style={{ fontSize: "1.3rem", letterSpacing: ".15em", color: "#A78BFA" }}
                >
                  {sala.codigo}
                </span>

                <span className="text-white flex-grow-1">
                  {sala.quizzes?.title ?? "Quiz"}
                </span>

                <span
                  className="badge"
                  style={{
                    background: ESTADOS[sala.estado]?.cor ?? "rgba(255,255,255,.12)",
                    color: "#fff",
                  }}
                >
                  {ESTADOS[sala.estado]?.texto ?? sala.estado}
                </span>

                <Link
                  to={`/dashboard/sala/${sala.codigo}`}
                  className="partida-botao"
                  style={{ padding: "8px 18px" }}
                >
                  Voltar ao controle
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---------------- QUIZZES ABERTOS ---------------- */}
      <div className="partida-painel p-4 mb-4">
        <h2 className="h4 mb-1">Quizzes abertos</h2>

        <p className="text-light small mb-3">
          Publicados para os alunos jogarem no próprio ritmo até o prazo acabar.
        </p>

        {erroAbertos && <div className="alert alert-warning">{erroAbertos}</div>}

        {carregandoAbertos ? (
          <p className="text-light mb-0">Carregando seus quizzes abertos...</p>
        ) : abertos.length === 0 ? (
          <p className="text-light mb-0">
            Nenhum quiz aberto ainda. Publique um abaixo e mande o código para a
            turma.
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
                  style={{ background: "rgba(255,255,255,.04)", borderRadius: "14px" }}
                >
                  <div className="d-flex flex-wrap align-items-center gap-3">
                    <span className="aberto-codigo">{sala.codigo}</span>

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

                    {/* Sala recem-publicada nao tem aproveitamento ruim:
                        tem aproveitamento nenhum. Pintar 0% de vermelho
                        acusaria a turma de algo que ela nao fez ainda. */}
                    {sala.participantes > 0 ? (
                      <span
                        className="fw-bold"
                        style={{ color: corAproveitamento(sala.media_aproveitamento) }}
                      >
                        {sala.media_aproveitamento ?? 0}% de aproveitamento médio
                      </span>
                    ) : (
                      <span className="aberto-meta fw-bold">
                        — de aproveitamento médio (ninguém entrou ainda)
                      </span>
                    )}

                    <div className="d-flex flex-wrap gap-2 ms-auto">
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
                                formSala === sala.sala_id ? null : sala.sala_id
                              )
                            }
                          >
                            {formSala === sala.sala_id ? "Cancelar" : "Editar prazo"}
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

                  {formSala === sala.sala_id && (
                    <FormularioJanela
                      idPrefixo={`janela-${sala.sala_id}`}
                      abreEm={sala.abre_em}
                      fechaEm={sala.fecha_em}
                      textoAcao="Salvar prazo"
                      aoCancelar={() => setFormSala(null)}
                      aoConfirmar={(janela) => salvarJanela(sala, janela)}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ---------------- MEUS QUIZZES ---------------- */}
      <h2 className="h4 mb-1">Meus quizzes</h2>

      <p className="text-light small mb-3">
        Toda sala fica dentro de uma turma — é o que mantém os resultados
        separados e dá ao aluno um lugar com todos os seus quizzes.
      </p>

      <div className="partida-painel p-3 mb-4">
        <div className="d-flex flex-wrap align-items-center gap-2">
          <label
            htmlFor="turma-nova-sala"
            className="text-light small mb-0 text-nowrap"
          >
            🎓 Abrir para:
          </label>

          <select
            id="turma-nova-sala"
            className="form-select form-select-sm bg-dark text-white border-secondary"
            style={{ maxWidth: "240px" }}
            value={turma}
            disabled={turmas.length === 0}
            onChange={(evento) => setTurma(evento.target.value)}
          >
            {/* Placeholder, não opção válida: sem turma não há sala, e
                deixar "Sem turma" selecionável só levaria ao erro que o
                banco devolve. */}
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

          <Link to="/dashboard/turmas" className="btn btn-sm btn-outline-light">
            {turmas.length === 0 ? "+ Criar uma turma" : "Gerenciar turmas"}
          </Link>
        </div>

        {!turma && (
          <p className="small mb-0 mt-2 text-warning">
            {turmas.length === 0
              ? "Crie uma turma antes de abrir a sala — é onde os alunos vão encontrar o quiz."
              : "Escolha a turma acima para liberar os botões de abrir e publicar."}
          </p>
        )}
      </div>

      {carregando ? (
        <p className="text-light">Carregando...</p>
      ) : quizzes.length === 0 ? (
        <div className="partida-painel p-5 text-center">
          <i className="fas fa-ghost fa-3x mb-3" style={{ color: "#7C3AED" }}></i>

          <h3 className="h4">Você ainda não criou nenhum quiz</h3>

          <p className="text-light">
            Crie um quiz primeiro e depois volte aqui para abrir a sala.
          </p>

          <Link to="/dashboard/criar-quiz" className="partida-botao">
            Criar Quiz
          </Link>
        </div>
      ) : (
        <div className="row g-4">
          {quizzes.map((quiz) => (
            <div key={quiz.id} className="col-lg-4 col-md-6">
              <div className="partida-painel h-100 p-4 d-flex flex-column">
                <h3 className="h5 text-white mb-2">{quiz.title}</h3>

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
                  {/* Sem turma escolhida os dois caminhos estão fechados:
                      o banco recusaria de qualquer jeito, e um botão que
                      só serve para produzir erro é pior do que um botão
                      desligado com o motivo escrito acima. */}
                  <button
                    type="button"
                    className="partida-botao"
                    disabled={abrindo === quiz.id || !turma}
                    title={!turma ? "Escolha uma turma primeiro" : undefined}
                    onClick={() => abrirSala(quiz)}
                  >
                    {abrindo === quiz.id ? "Abrindo..." : "🚀 Abrir sala ao vivo"}
                  </button>

                  <button
                    type="button"
                    className="partida-botao partida-botao-claro"
                    disabled={!turma}
                    title={!turma ? "Escolha uma turma primeiro" : undefined}
                    onClick={() =>
                      setFormQuiz(formQuiz === quiz.id ? null : quiz.id)
                    }
                  >
                    {formQuiz === quiz.id ? "Cancelar" : "🚪 Publicar quiz aberto"}
                  </button>
                </div>

                {formQuiz === quiz.id && (
                  <FormularioJanela
                    idPrefixo={`publicar-${quiz.id}`}
                    /* Publicar agora e o caso comum: a abertura ja vem
                       preenchida e o professor so mexe para agendar. */
                    abreEm={new Date()}
                    fechaEm={null}
                    textoAcao="Publicar"
                    aoCancelar={() => setFormQuiz(null)}
                    aoConfirmar={(janela) => publicar(quiz, janela)}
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

// Formulario da janela do quiz aberto, usado tanto para publicar quanto
// para editar o prazo de uma sala que ja esta no ar.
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

  // "Salvando" e de cada formulario, nao da pagina: com dois abertos o
  // estado compartilhado fazia os dois anunciarem que estavam salvando.
  const [salvando, setSalvando] = useState(false);

  // O sucesso desmonta o formulario (fecha o painel), entao o setState do
  // finally precisa saber se ainda existe alguem para ouvir.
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

    // Abertura invalida vira `null`, que no contrato significa "ja esta
    // aberto" — o oposto exato de agendar. Recusa antes de mandar.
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
        setAviso("A data de fechamento precisa ser depois da abertura.");
        return;
      }
    }

    setAviso("");
    setSalvando(true);

    try {
      // A recusa do banco ("Esse quiz ainda nao tem perguntas.") vale o
      // mesmo que a validacao local e aparece no mesmo lugar: aqui,
      // junto do botao que o professor acabou de apertar.
      await aoConfirmar({ abreEm: abertura, fechaEm: fechamento });
    } catch (err) {
      if (montadoRef.current) setAviso(err.message);
    } finally {
      if (montadoRef.current) setSalvando(false);
    }
  }

  return (
    <form className="mt-3 pt-3" style={{ borderTop: "1px solid rgba(255,255,255,.1)" }} onSubmit={enviar}>
      {aviso && (
        <div className="alert alert-danger py-2" role="alert">
          {aviso}
        </div>
      )}

      <div className="row g-2">
        <div className="col-sm-6">
          <label className="form-label text-light small mb-1" htmlFor={`${idPrefixo}-abre`}>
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
          <label className="form-label text-light small mb-1" htmlFor={`${idPrefixo}-fecha`}>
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
        <button type="submit" className="partida-botao flex-grow-1" disabled={salvando}>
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

export default SalasPage;
