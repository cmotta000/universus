// src/components/turmas/TurmasAluno.jsx
//
// A tela que faltava do lado do aluno. Antes ele so tinha o campo de
// codigo de SALA: entrava num quiz por vez, sem nenhuma nocao de que
// aquilo pertencia a uma turma com outros quizzes dentro.
//
// Agora ele entra uma vez na turma e ve todos os quizzes dela reunidos.
//
// As duas secoes desta tela sao os dois jeitos de entrar: o convite
// (turma privada, o professor te chamou) e a vitrine (turma publica,
// voce se serve). Ficam na mesma pagina porque, para quem esta
// procurando onde jogar, sao a mesma pergunta.

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  entrarTurma,
  entrarTurmaPublica,
  minhasTurmasAluno,
  sairTurma,
  turmasPublicas,
} from "../../lib/turmas";
import { PAINEL, CORES } from "../ui/formato";
import EstadoVazio from "../ui/EstadoVazio";

// O codigo de convite tem 8 caracteres; o de sala tem 6. A diferenca e
// proposital (eles vivem em tabelas diferentes e poderiam colidir), e
// serve para avisar o aluno que digitou o codigo errado no campo errado
// em vez de devolver "Convite nao encontrado".
const TAMANHO_CONVITE = 8;
const TAMANHO_SALA = 6;

function TurmasAluno() {
  const [turmas, setTurmas] = useState([]);
  const [publicas, setPublicas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  const [codigo, setCodigo] = useState("");
  const [entrando, setEntrando] = useState(false);
  const [aviso, setAviso] = useState("");

  const [recarga, setRecarga] = useState(0);

  const ativoRef = useRef(true);

  useEffect(() => {
    ativoRef.current = true;

    return () => {
      ativoRef.current = false;
    };
  }, []);

  useEffect(() => {
    let ativo = true;

    async function carregar() {
      try {
        const [minhas, vitrine] = await Promise.all([
          minhasTurmasAluno(),
          turmasPublicas(),
        ]);

        if (!ativo) return;

        setErro("");
        setTurmas(minhas ?? []);
        setPublicas(vitrine ?? []);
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

  async function usarConvite() {
    const limpo = codigo.trim().toUpperCase();

    if (!limpo) return;

    // Antes de ir ao banco: um código de 6 caracteres é de SALA, e o
    // aluno provavelmente errou o campo. Dizer isso é mais útil do que
    // "Convite não encontrado", que o faria conferir letra por letra um
    // código que está certo.
    if (limpo.length === TAMANHO_SALA) {
      setErro(
        `"${limpo}" tem ${TAMANHO_SALA} caracteres — isso é um código de sala, não de turma. Use a tela "Entrar em sala" para jogar direto, ou peça ao professor o convite da turma (${TAMANHO_CONVITE} caracteres).`
      );
      return;
    }

    try {
      setErro("");
      setAviso("");
      setEntrando(true);

      const entrou = await entrarTurma(limpo);

      if (!ativoRef.current) return;

      setCodigo("");
      setAviso(
        entrou.ja_era_membro
          ? `Você já estava em "${entrou.nome}".`
          : `Pronto! Você entrou em "${entrou.nome}".`
      );
      setRecarga((n) => n + 1);
    } catch (err) {
      if (ativoRef.current) setErro(err.message);
    } finally {
      if (ativoRef.current) setEntrando(false);
    }
  }

  async function entrarNaPublica(turma) {
    try {
      setErro("");
      setAviso("");

      await entrarTurmaPublica(turma.turma_id);

      if (!ativoRef.current) return;

      setAviso(`Pronto! Você entrou em "${turma.nome}".`);
      setRecarga((n) => n + 1);
    } catch (err) {
      if (ativoRef.current) setErro(err.message);
    }
  }

  async function sair(turma) {
    if (
      !window.confirm(
        `Sair de "${turma.nome}"?\n\nVocê perde o acesso à lista de quizzes dela. O que você já jogou continua no seu histórico e no seu XP.`
      )
    ) {
      return;
    }

    try {
      setErro("");
      setAviso("");

      await sairTurma(turma.turma_id);

      if (!ativoRef.current) return;

      setRecarga((n) => n + 1);
    } catch (err) {
      if (ativoRef.current) setErro(err.message);
    }
  }

  return (
    <>
      <div className="mb-4">
        <h1 className="display-6 fw-bold text-white mb-1">Minhas turmas 🎓</h1>

        <p className="text-light mb-0">
          Entre com o convite do professor e todos os quizzes da turma
          aparecem aqui — você joga cada um quando quiser.
        </p>
      </div>

      {erro && <div className="alert alert-danger">{erro}</div>}

      {aviso && <div className="alert alert-success">{aviso}</div>}

      <div className="card border-0 mb-4" style={PAINEL}>
        <div className="card-body d-flex flex-wrap align-items-center gap-2">
          <label htmlFor="convite" className="text-light small mb-0">
            Tenho um convite:
          </label>

          <input
            id="convite"
            type="text"
            className="form-control form-control-sm bg-dark text-white border-secondary text-uppercase"
            style={{ maxWidth: "180px", letterSpacing: ".08em" }}
            placeholder="ABCD2345"
            maxLength={TAMANHO_CONVITE}
            value={codigo}
            onChange={(evento) => setCodigo(evento.target.value.toUpperCase())}
            onKeyDown={(evento) => {
              if (evento.key === "Enter") {
                evento.preventDefault();
                usarConvite();
              }
            }}
          />

          <button
            type="button"
            className="btn btn-sm"
            style={{ background: CORES.roxo, color: "#fff" }}
            disabled={entrando || !codigo.trim()}
            onClick={usarConvite}
          >
            {entrando ? "Entrando..." : "Entrar na turma"}
          </button>

          <span className="small ms-auto" style={{ color: CORES.apagado }}>
            Código de turma tem {TAMANHO_CONVITE} caracteres. Para entrar
            direto num quiz, use{" "}
            <Link to="/dashboard/entrar-sala" className="text-info">
              Entrar em sala
            </Link>
            .
          </span>
        </div>
      </div>

      {carregando ? (
        <p className="text-light">Carregando...</p>
      ) : (
        <>
          {turmas.length === 0 ? (
            <EstadoVazio
              icone="🎓"
              titulo="Você ainda não está em nenhuma turma"
              texto="Use o convite que o professor passou, ou entre numa turma pública da lista abaixo."
            />
          ) : (
            <div className="row g-3 mb-5">
              {turmas.map((turma) => (
                <div key={turma.turma_id} className="col-lg-4 col-md-6">
                  <div className="card border-0 h-100" style={PAINEL}>
                    <div className="card-body d-flex flex-column">
                      <div className="d-flex align-items-start justify-content-between gap-2 mb-1">
                        <h2 className="h5 text-white mb-0">🎓 {turma.nome}</h2>

                        <button
                          type="button"
                          className="btn btn-sm btn-outline-light py-0 px-2"
                          title="Sair da turma"
                          onClick={() => sair(turma)}
                        >
                          ✕
                        </button>
                      </div>

                      <p className="small mb-2" style={{ color: CORES.apagado }}>
                        {turma.professor}
                      </p>

                      {turma.descricao && (
                        <p className="text-light small mb-3">
                          {turma.descricao}
                        </p>
                      )}

                      <p className="text-light mb-3">
                        {turma.quizzes === 0
                          ? "Nenhum quiz aberto agora"
                          : `${turma.quizzes} quiz${
                              turma.quizzes > 1 ? "zes" : ""
                            } disponível${turma.quizzes > 1 ? "eis" : ""}`}

                        {turma.finalizados > 0 && (
                          <span
                            className="d-block small"
                            style={{ color: CORES.apagado }}
                          >
                            você terminou {turma.finalizados} de{" "}
                            {turma.quizzes}
                          </span>
                        )}
                      </p>

                      <Link
                        to={`/dashboard/turmas/${turma.turma_id}`}
                        className="btn btn-sm mt-auto"
                        style={{ background: CORES.roxo, color: "#fff" }}
                      >
                        Ver os quizzes →
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* A vitrine só aparece quando há alguma turma pública para
              mostrar: um cabeçalho seguido de nada é pior do que nada. */}
          {publicas.length > 0 && (
            <>
              <h2 className="h4 text-white mb-1">Turmas públicas 🌐</h2>

              <p className="text-light small mb-3">
                Abertas para qualquer aluno entrar, sem convite.
              </p>

              <div className="row g-3">
                {publicas.map((turma) => (
                  <div key={turma.turma_id} className="col-lg-4 col-md-6">
                    <div className="card border-0 h-100" style={PAINEL}>
                      <div className="card-body d-flex flex-column">
                        <h3 className="h5 text-white mb-1">{turma.nome}</h3>

                        <p
                          className="small mb-2"
                          style={{ color: CORES.apagado }}
                        >
                          {turma.professor} · {turma.membros} aluno
                          {turma.membros === 1 ? "" : "s"} · {turma.quizzes}{" "}
                          quiz{turma.quizzes === 1 ? "" : "zes"}
                        </p>

                        {turma.descricao && (
                          <p className="text-light small mb-3">
                            {turma.descricao}
                          </p>
                        )}

                        {turma.sou_membro ? (
                          <Link
                            to={`/dashboard/turmas/${turma.turma_id}`}
                            className="btn btn-sm btn-outline-light mt-auto"
                          >
                            Você já está nela →
                          </Link>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-sm mt-auto"
                            style={{ background: CORES.roxo, color: "#fff" }}
                            onClick={() => entrarNaPublica(turma)}
                          >
                            Entrar
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}

export default TurmasAluno;
