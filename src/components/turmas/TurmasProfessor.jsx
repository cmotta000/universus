// src/components/turmas/TurmasProfessor.jsx
//
// O indice das turmas do professor. Cada turma se apresenta com os
// proprios numeros, o convite para distribuir e leva para a propria
// pagina, onde o painel de resultados aparece inteiro, so que recortado.
//
// "Sem turma" ganha um card igual aos outros de proposito: as salas
// soltas sao a maior fonte de bagunca (toda sala aberta antes das turmas
// existirem esta la, e a tela de Pesquisa continua produzindo mais).
// Escondidas, ninguem as arrumaria.

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { SEM_TURMA, resumoProfessor } from "../../lib/professor";
import {
  atualizarTurma,
  criarTurma,
  excluirTurma,
  minhasTurmas,
  regerarCodigoTurma,
} from "../../lib/turmas";
import { formatarData } from "../../lib/relatorios";
import { PAINEL, CORES, corAproveitamento } from "../ui/formato";
import EstadoVazio from "../ui/EstadoVazio";

function Numero({ valor, rotulo, cor }) {
  return (
    <div className="text-center">
      <div
        className="fw-bold"
        style={{ color: cor ?? "#fff", fontSize: "1.3rem" }}
      >
        {valor}
      </div>

      <div className="small" style={{ color: CORES.apagado }}>
        {rotulo}
      </div>
    </div>
  );
}

function SeloVisibilidade({ visibilidade }) {
  const publica = visibilidade === "publica";

  return (
    <span
      className="badge"
      style={{
        background: publica ? "rgba(16,185,129,.25)" : "rgba(255,255,255,.12)",
        color: "#fff",
        fontWeight: 400,
      }}
    >
      {publica ? "🌐 pública" : "🔒 privada"}
    </span>
  );
}

function TurmasProfessor() {
  const [turmas, setTurmas] = useState([]);
  const [soltas, setSoltas] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  const [nome, setNome] = useState("");
  const [visibilidade, setVisibilidade] = useState("privada");
  const [criando, setCriando] = useState(false);

  // Turma em edicao. Guarda o id e os campos sendo digitados, para nao
  // precisar de um trio de states por card.
  const [editando, setEditando] = useState(null);
  const [formulario, setFormulario] = useState({});
  const [salvando, setSalvando] = useState(false);

  const [copiado, setCopiado] = useState("");

  // Criar, editar e excluir mudam a lista inteira. Em vez de cada acao
  // saber recarregar, elas so empurram o contador e quem sabe carregar
  // continua sendo o efeito.
  const [recarga, setRecarga] = useState(0);

  const ativoRef = useRef(true);
  const timerCopia = useRef(null);

  useEffect(() => {
    ativoRef.current = true;

    return () => {
      ativoRef.current = false;
      clearTimeout(timerCopia.current);
    };
  }, []);

  useEffect(() => {
    let ativo = true;

    async function carregar() {
      try {
        // O card "Sem turma" nao sai de minhas_turmas: ele nao e uma
        // linha de public.turmas, e um recorte. Por isso as duas
        // chamadas.
        const [lista, resumoSoltas] = await Promise.all([
          minhasTurmas(),
          resumoProfessor(SEM_TURMA),
        ]);

        if (!ativo) return;

        setErro("");
        setTurmas(lista ?? []);
        setSoltas(resumoSoltas ?? null);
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
  }, [recarga]);

  async function nova() {
    const limpo = nome.trim();

    if (!limpo) return;

    try {
      setErro("");
      setCriando(true);

      await criarTurma(limpo, visibilidade);

      if (!ativoRef.current) return;

      setNome("");
      setRecarga((n) => n + 1);
    } catch (err) {
      if (ativoRef.current) setErro(err.message);
    } finally {
      if (ativoRef.current) setCriando(false);
    }
  }

  async function salvar(turmaId) {
    const limpo = (formulario.nome ?? "").trim();

    if (!limpo) return;

    try {
      setErro("");
      setSalvando(true);

      await atualizarTurma(turmaId, {
        nome: limpo,
        visibilidade: formulario.visibilidade,
        descricao: formulario.descricao,
      });

      if (!ativoRef.current) return;

      setEditando(null);
      setRecarga((n) => n + 1);
    } catch (err) {
      if (ativoRef.current) setErro(err.message);
    } finally {
      if (ativoRef.current) setSalvando(false);
    }
  }

  async function trocarConvite(turma) {
    // O convite antigo para de funcionar na hora. Quem já entrou
    // continua dentro: o código é a porta de entrada, não a permissão
    // de ficar — e é por isso que o aviso fala em "novos alunos".
    if (
      !window.confirm(
        `Gerar um novo convite para "${turma.nome}"?\n\nO código atual (${turma.codigo}) para de funcionar imediatamente. Quem já entrou continua na turma; apenas novos alunos precisarão do código novo.`
      )
    ) {
      return;
    }

    try {
      setErro("");

      await regerarCodigoTurma(turma.turma_id);

      if (!ativoRef.current) return;

      setRecarga((n) => n + 1);
    } catch (err) {
      if (ativoRef.current) setErro(err.message);
    }
  }

  async function excluir(turma) {
    // O aviso diz para onde vao as partidas. Sem isso, "excluir turma"
    // com 8 salas dentro parece que apaga as 8 - e o professor ou nao
    // exclui nunca, ou exclui achando que perdeu tudo.
    const partes = [`Excluir a turma "${turma.nome}"?`];

    if (turma.salas > 0) {
      partes.push(
        `As ${turma.salas} sala(s) dela NÃO são apagadas: voltam para "Sem turma", com placar e histórico intactos.`
      );
    }

    if (turma.membros > 0) {
      partes.push(`Os ${turma.membros} aluno(s) perdem o acesso à lista.`);
    }

    if (!window.confirm(partes.join("\n\n"))) return;

    try {
      setErro("");

      await excluirTurma(turma.turma_id);

      if (!ativoRef.current) return;

      setRecarga((n) => n + 1);
    } catch (err) {
      if (ativoRef.current) setErro(err.message);
    }
  }

  async function copiar(codigo) {
    try {
      await navigator.clipboard.writeText(codigo);

      if (!ativoRef.current) return;

      setCopiado(codigo);

      clearTimeout(timerCopia.current);
      timerCopia.current = setTimeout(() => {
        if (ativoRef.current) setCopiado("");
      }, 2000);
    } catch {
      // Clipboard bloqueado (http, permissão negada): o código está na
      // tela em texto selecionável, então dá para copiar na mão.
      if (ativoRef.current) setErro("Não consegui copiar. Selecione o código na tela.");
    }
  }

  return (
    <>
      <div className="mb-4">
        <h1 className="display-6 fw-bold text-white mb-1">Minhas turmas 🎓</h1>

        <p className="text-light mb-0">
          Cada turma guarda os quizzes que você abriu para ela. Passe o
          convite para os alunos entrarem e verem todos de uma vez.
        </p>
      </div>

      {erro && <div className="alert alert-danger">{erro}</div>}

      <div className="card border-0 mb-4" style={PAINEL}>
        <div className="card-body d-flex flex-wrap align-items-center gap-2">
          <label htmlFor="nova-turma" className="text-light small mb-0">
            Nova turma:
          </label>

          <input
            id="nova-turma"
            type="text"
            className="form-control form-control-sm bg-dark text-white border-secondary"
            style={{ maxWidth: "240px" }}
            placeholder="3º ano B, Reforço, Simulado ENEM..."
            maxLength={60}
            value={nome}
            onChange={(evento) => setNome(evento.target.value)}
            // Um input solto fora de <form> não envia nada no Enter; sem
            // isto o professor digita, aperta Enter e não acontece nada.
            onKeyDown={(evento) => {
              if (evento.key === "Enter") {
                evento.preventDefault();
                nova();
              }
            }}
          />

          <select
            className="form-select form-select-sm bg-dark text-white border-secondary"
            style={{ maxWidth: "170px" }}
            value={visibilidade}
            onChange={(evento) => setVisibilidade(evento.target.value)}
            aria-label="Visibilidade da nova turma"
          >
            <option value="privada">🔒 Privada (convite)</option>
            <option value="publica">🌐 Pública (vitrine)</option>
          </select>

          <button
            type="button"
            className="btn btn-sm"
            style={{ background: CORES.roxo, color: "#fff" }}
            disabled={criando || !nome.trim()}
            onClick={nova}
          >
            {criando ? "Criando..." : "+ Criar turma"}
          </button>
        </div>

        <div className="card-body pt-0">
          <p className="small mb-0" style={{ color: CORES.apagado }}>
            <strong>Privada:</strong> só entra quem receber o código do
            convite. <strong>Pública:</strong> aparece na vitrine para
            qualquer aluno entrar sozinho.
          </p>
        </div>
      </div>

      {carregando ? (
        <p className="text-light">Carregando suas turmas...</p>
      ) : turmas.length === 0 && !soltas?.salas ? (
        <EstadoVazio
          icone="🎓"
          titulo="Você ainda não tem turmas"
          texto="Crie uma turma acima e escolha ela na hora de abrir a sala. Depois passe o convite: o aluno entra uma vez e vê todos os quizzes da turma."
          acao={{ para: "/dashboard/salas", texto: "🚪 Ir para Salas" }}
        />
      ) : (
        <div className="row g-3">
          {turmas.map((turma) => (
            <div key={turma.turma_id} className="col-lg-4 col-md-6">
              <div className="card border-0 h-100" style={PAINEL}>
                <div className="card-body d-flex flex-column">
                  {editando === turma.turma_id ? (
                    <div className="mb-3">
                      <input
                        type="text"
                        className="form-control form-control-sm bg-dark text-white border-secondary mb-2"
                        maxLength={60}
                        value={formulario.nome ?? ""}
                        autoFocus
                        onChange={(evento) =>
                          setFormulario((f) => ({
                            ...f,
                            nome: evento.target.value,
                          }))
                        }
                        onKeyDown={(evento) => {
                          if (evento.key === "Escape") setEditando(null);
                        }}
                      />

                      <select
                        className="form-select form-select-sm bg-dark text-white border-secondary mb-2"
                        value={formulario.visibilidade ?? "privada"}
                        onChange={(evento) =>
                          setFormulario((f) => ({
                            ...f,
                            visibilidade: evento.target.value,
                          }))
                        }
                        aria-label="Visibilidade da turma"
                      >
                        <option value="privada">🔒 Privada (convite)</option>
                        <option value="publica">🌐 Pública (vitrine)</option>
                      </select>

                      <input
                        type="text"
                        className="form-control form-control-sm bg-dark text-white border-secondary mb-2"
                        placeholder="Descrição (opcional)"
                        value={formulario.descricao ?? ""}
                        onChange={(evento) =>
                          setFormulario((f) => ({
                            ...f,
                            descricao: evento.target.value,
                          }))
                        }
                      />

                      <div className="d-flex gap-2">
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ background: CORES.roxo, color: "#fff" }}
                          disabled={salvando || !(formulario.nome ?? "").trim()}
                          onClick={() => salvar(turma.turma_id)}
                        >
                          {salvando ? "Salvando..." : "Salvar"}
                        </button>

                        <button
                          type="button"
                          className="btn btn-sm btn-outline-light"
                          onClick={() => setEditando(null)}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="d-flex align-items-start justify-content-between gap-2 mb-1">
                        <h2 className="h5 text-white mb-0">🎓 {turma.nome}</h2>

                        <div className="d-flex gap-1">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-light py-0 px-2"
                            title="Editar turma"
                            onClick={() => {
                              setEditando(turma.turma_id);
                              setFormulario({
                                nome: turma.nome,
                                visibilidade: turma.visibilidade,
                                descricao: turma.descricao ?? "",
                              });
                            }}
                          >
                            ✏️
                          </button>

                          <button
                            type="button"
                            className="btn btn-sm btn-outline-light py-0 px-2"
                            title="Excluir turma"
                            onClick={() => excluir(turma)}
                          >
                            🗑️
                          </button>
                        </div>
                      </div>

                      <div className="mb-2">
                        <SeloVisibilidade visibilidade={turma.visibilidade} />
                      </div>

                      {turma.descricao && (
                        <p
                          className="small mb-2"
                          style={{ color: CORES.apagado }}
                        >
                          {turma.descricao}
                        </p>
                      )}
                    </>
                  )}

                  {/* O convite. Fica em destaque porque é a única coisa
                      desta tela que o professor precisa levar para fora
                      dela — para o quadro, o grupo da turma, o e-mail. */}
                  <div
                    className="d-flex align-items-center gap-2 mb-3 p-2 rounded"
                    style={{ background: "rgba(255,255,255,.06)" }}
                  >
                    <span className="small" style={{ color: CORES.apagado }}>
                      Convite
                    </span>

                    <code
                      className="text-white"
                      style={{ letterSpacing: ".08em", fontSize: ".95rem" }}
                    >
                      {turma.codigo}
                    </code>

                    <button
                      type="button"
                      className="btn btn-sm btn-outline-light py-0 px-2 ms-auto"
                      title="Copiar convite"
                      onClick={() => copiar(turma.codigo)}
                    >
                      {copiado === turma.codigo ? "✓" : "📋"}
                    </button>

                    <button
                      type="button"
                      className="btn btn-sm btn-outline-light py-0 px-2"
                      title="Gerar novo convite"
                      onClick={() => trocarConvite(turma)}
                    >
                      ↻
                    </button>
                  </div>

                  <div className="d-flex justify-content-between mb-3">
                    <Numero valor={turma.membros} rotulo="entraram" />
                    <Numero valor={turma.salas} rotulo="quizzes" />
                    <Numero valor={turma.alunos} rotulo="jogaram" />
                    <Numero
                      valor={`${turma.aproveitamento}%`}
                      rotulo="acerto"
                      cor={corAproveitamento(turma.aproveitamento)}
                    />
                  </div>

                  <p className="small mb-3" style={{ color: CORES.apagado }}>
                    {turma.ultima_em
                      ? `Última atividade em ${formatarData(turma.ultima_em)}`
                      : "Nenhuma sala aberta ainda"}
                  </p>

                  <Link
                    to={`/dashboard/turmas/${turma.turma_id}`}
                    className="btn btn-sm mt-auto"
                    style={{ background: CORES.roxo, color: "#fff" }}
                  >
                    Abrir turma →
                  </Link>
                </div>
              </div>
            </div>
          ))}

          {/* As salas soltas. Só aparece quando existe alguma: um card
              permanente de "0 salas sem turma" seria ruído em uma tela
              que já está organizada. */}
          {soltas?.salas > 0 && (
            <div className="col-lg-4 col-md-6">
              <div
                className="card border-0 h-100"
                style={{ ...PAINEL, borderStyle: "dashed" }}
              >
                <div className="card-body d-flex flex-column">
                  <h2 className="h5 text-white mb-1">📥 Sem turma</h2>

                  <p className="small mb-3" style={{ color: CORES.apagado }}>
                    Salas abertas sem escolher turma. Dá para arquivar cada
                    uma pelo seletor na tabela de partidas.
                  </p>

                  <div className="d-flex justify-content-between mb-3">
                    <Numero valor={soltas.salas} rotulo="salas" />
                    <Numero valor={soltas.alunos_unicos} rotulo="jogaram" />
                    <Numero
                      valor={`${soltas.aproveitamento}%`}
                      rotulo="acerto"
                      cor={corAproveitamento(soltas.aproveitamento)}
                    />
                  </div>

                  <Link
                    to={`/dashboard/turmas/${SEM_TURMA}`}
                    className="btn btn-sm btn-outline-light mt-auto"
                  >
                    Ver as salas soltas →
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

export default TurmasProfessor;
