// src/pages/EntrarSalaPage.jsx
//
// Lado do aluno: digita o código que o professor passou (ou chega direto
// via QR Code em ?codigo=...) e cai na primeira pergunta.

import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { entrarSala } from "../lib/salaAberta";

import "../styles/partida.css";

function EntrarSalaPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const codigoUrl = (searchParams.get("codigo") ?? "").trim().toUpperCase();

  const [codigo, setCodigo] = useState(codigoUrl);
  const [entrando, setEntrando] = useState(() => codigoUrl.length >= 4);
  const [erro, setErro] = useState("");
  const codigoTentadoRef = useRef("");

  // Se o código veio pela URL (ex.: leitura de QR Code), entra direto.
  useEffect(() => {
    if (codigoUrl.length < 4 || codigoTentadoRef.current === codigoUrl) {
      return undefined;
    }

    codigoTentadoRef.current = codigoUrl;
    let ativo = true;

    async function entrarPelaUrl() {
      try {
        await entrarSala(codigoUrl);

        if (ativo) {
          navigate(`/dashboard/quiz-aberto/${codigoUrl}`, { replace: true });
        }
      } catch (err) {
        if (ativo) {
          setCodigo(codigoUrl);
          setErro(err.message);
          setEntrando(false);
        }
      }
    }

    entrarPelaUrl();

    return () => {
      ativo = false;
    };
  }, [codigoUrl, navigate]);

  async function entrar(valor) {
    const limpo = (valor ?? "").trim().toUpperCase();

    if (limpo.length < 4) {
      setErro("Digite o código completo da sala.");
      return;
    }

    try {
      setErro("");
      setEntrando(true);

      // Entrar é idempotente: quem já estava na sala volta para ela, com
      // o progresso onde parou. Por isso dá para chamar antes de navegar,
      // e o erro do banco ("Esse quiz já foi encerrado.") aparece aqui,
      // em vez de já dentro da partida.
      await entrarSala(limpo);

      navigate(`/dashboard/quiz-aberto/${limpo}`);
    } catch (err) {
      setErro(err.message);
      setEntrando(false);
    }
  }

  function enviar(e) {
    e.preventDefault();
    entrar(codigo);
  }

  return (
    <div className="container-fluid">
      <div className="row justify-content-center">
        <div className="col-lg-7">
          <div className="partida-painel-forte p-5 text-center">
            <div style={{ fontSize: "3.5rem", lineHeight: 1 }}>🎮</div>

            <h1 className="display-6 fw-bold text-white mt-3 mb-2">
              Entrar com Código
            </h1>

            <p className="text-light mb-5">
              Digite o código de 6 caracteres que o professor passou.
            </p>

            {erro && <div className="alert alert-danger">{erro}</div>}

            <form onSubmit={enviar} className="d-flex flex-column align-items-center gap-4">
              <input
                className="partida-campo-codigo"
                placeholder="CÓDIGO"
                value={codigo}
                maxLength={6}
                autoFocus
                autoComplete="off"
                onChange={(e) =>
                  setCodigo(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))
                }
              />

              <button className="partida-botao px-5" disabled={entrando}>
                {entrando ? "Entrando..." : "🚀 Começar a jogar"}
              </button>
            </form>

            <p className="text-light small mt-5 mb-0">
              Ainda não tem código? Veja o que dá para jogar agora em{" "}
              <Link to="/dashboard/quizzes-abertos" className="text-white">
                Quizzes Abertos
              </Link>
              .
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default EntrarSalaPage;
