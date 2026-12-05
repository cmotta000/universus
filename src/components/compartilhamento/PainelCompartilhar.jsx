// src/components/compartilhamento/PainelCompartilhar.jsx
//
// Painel de "com quem isto esta compartilhado": campo de e-mail para
// adicionar um professor e a lista de quem ja tem acesso, com "Remover".
// Serve para quiz e para sala (ADR 0006); quem usa passa as tres funcoes.

import { useCallback, useEffect, useState } from "react";

function PainelCompartilhar({ descricao, listar, compartilhar, revogar }) {
  const [lista, setLista] = useState([]);
  const [email, setEmail] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [removendo, setRemovendo] = useState(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");

  const recarregar = useCallback(async () => {
    try {
      setLista(await listar());
      setErro("");
    } catch (err) {
      setErro(err.message);
    } finally {
      setCarregando(false);
    }
  }, [listar]);

  // Carga inicial: o setState so acontece depois do await (padrao das
  // outras telas), e `ativo` evita gravar em painel ja fechado.
  useEffect(() => {
    let ativo = true;

    listar()
      .then((dados) => {
        if (ativo) setLista(dados);
      })
      .catch((err) => {
        if (ativo) setErro(err.message);
      })
      .finally(() => {
        if (ativo) setCarregando(false);
      });

    return () => {
      ativo = false;
    };
  }, [listar]);

  async function enviar(evento) {
    evento.preventDefault();

    if (!email.trim()) return;

    try {
      setEnviando(true);
      setErro("");
      setAviso("");

      const retorno = await compartilhar(email.trim());

      setAviso(
        retorno?.ja_tinha
          ? `${retorno.nome} já tinha acesso.`
          : `Compartilhado com ${retorno?.nome ?? email.trim()}.`
      );
      setEmail("");

      await recarregar();
    } catch (err) {
      setErro(err.message);
    } finally {
      setEnviando(false);
    }
  }

  async function remover(item) {
    if (!window.confirm(`Tirar o acesso de ${item.nome}?`)) return;

    try {
      setRemovendo(item.professor_id);
      setErro("");
      setAviso("");

      await revogar(item.professor_id);

      await recarregar();
    } catch (err) {
      setErro(err.message);
    } finally {
      setRemovendo(null);
    }
  }

  return (
    <div
      className="mt-3 p-3"
      style={{
        background: "rgba(124,58,237,.10)",
        border: "1px solid rgba(124,58,237,.35)",
        borderRadius: "14px",
      }}
    >
      {descricao && <p className="text-light small mb-2">{descricao}</p>}

      <form className="d-flex flex-wrap gap-2 mb-2" onSubmit={enviar}>
        <input
          type="email"
          className="form-control form-control-sm"
          style={{ flex: "1 1 180px", minWidth: 0 }}
          placeholder="E-mail do professor"
          aria-label="E-mail do professor"
          value={email}
          disabled={enviando}
          onChange={(evento) => setEmail(evento.target.value)}
        />

        <button
          type="submit"
          className="btn-universus btn-universus-primary btn-universus-sm text-nowrap"
          disabled={enviando || !email.trim()}
        >
          <i className="fas fa-paper-plane" />
          {enviando ? "..." : "Compartilhar"}
        </button>
      </form>

      {erro && <div className="alert alert-danger py-1 px-2 small mb-2">{erro}</div>}
      {aviso && <div className="alert alert-success py-1 px-2 small mb-2">{aviso}</div>}

      {carregando ? (
        <p className="text-light small mb-0">Carregando...</p>
      ) : lista.length === 0 ? (
        <p className="small mb-0" style={{ color: "rgba(255,255,255,.6)" }}>
          Ainda não compartilhado com ninguém.
        </p>
      ) : (
        <ul className="list-unstyled mb-0 d-flex flex-column gap-1">
          {lista.map((item) => (
            <li
              key={item.professor_id}
              className="d-flex align-items-center justify-content-between gap-2 small"
            >
              <span className="text-white text-truncate">
                {item.nome}{" "}
                <span style={{ color: "rgba(255,255,255,.6)" }}>
                  ({item.email})
                </span>
              </span>

              <button
                type="button"
                className="btn-universus btn-universus-danger btn-universus-sm"
                style={{ padding: "4px 10px", fontSize: "0.78rem" }}
                disabled={removendo === item.professor_id}
                onClick={() => remover(item)}
              >
                {removendo === item.professor_id ? "..." : "Remover"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default PainelCompartilhar;
