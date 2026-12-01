import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { erroAuthDaUrl, mensagemErroAuth } from "../lib/errosAuth";
import LogoUniversus from "../components/LogoUniversus";
import "../styles/auth.css";

const CHAVE_RETORNO = "universus_retorno_login";

function obterDestinoSeguro(destino) {
  if (
    typeof destino === "string" &&
    destino.startsWith("/dashboard/") &&
    !destino.startsWith("//")
  ) {
    return destino;
  }

  return "/dashboard";
}

function AuthCallback() {
  const navigate = useNavigate();
  // Link expirado/já usado ou login cancelado: o Auth devolve o erro na URL.
  // Lido no primeiro render, antes de o supabase-js limpar o hash.
  const [erroUrl] = useState(() => erroAuthDaUrl());

  useEffect(() => {
    if (erroUrl) {
      sessionStorage.removeItem(CHAVE_RETORNO);
      return undefined;
    }

    let ativo = true;

    async function finalizarLogin() {
      try {
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession();

        if (error) throw error;

        if (!session) {
          sessionStorage.removeItem(CHAVE_RETORNO);

          if (ativo) {
            navigate("/", { replace: true });
          }

          return;
        }

        const destino = obterDestinoSeguro(
          sessionStorage.getItem(CHAVE_RETORNO)
        );

        sessionStorage.removeItem(CHAVE_RETORNO);

        if (ativo) {
          navigate(destino, { replace: true });
        }
      } catch (err) {
        console.error("Erro ao finalizar autenticação:", err);

        sessionStorage.removeItem(CHAVE_RETORNO);

        if (ativo) {
          navigate("/", { replace: true });
        }
      }
    }

    finalizarLogin();

    return () => {
      ativo = false;
    };
  }, [navigate, erroUrl]);

  if (erroUrl) {
    return (
      <div className="auth-page">
        <div className="auth-glow auth-glow-purple" />
        <div className="auth-glow auth-glow-gold" />

        <div className="auth-box">
          <LogoUniversus variante="hero" />
          <h2 className="auth-title">Não foi possível entrar</h2>

          <div className="auth-error">
            <i className="fas fa-exclamation-circle" />
            {mensagemErroAuth(erroUrl, "O link não é mais válido.")}
          </div>

          <Link to="/verifique-email" className="auth-btn-primary">
            <i className="fas fa-paper-plane" />
            Reenviar e-mail de confirmação
          </Link>

          <div className="auth-back-wrap">
            <Link to="/" className="auth-back-link">
              <i className="fas fa-arrow-left" />
              Voltar para o login
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <div className="auth-glow auth-glow-purple" />
      <div className="auth-glow auth-glow-gold" />

      <div className="auth-box text-center">
        <LogoUniversus variante="hero" />
        <div className="d-flex flex-column align-items-center gap-3 mt-3">
          <div className="spinner" />
          <p className="mb-0" style={{ color: "var(--text-secondary)" }}>
            Entrando na sua conta...
          </p>
        </div>
      </div>
    </div>
  );
}

export default AuthCallback;