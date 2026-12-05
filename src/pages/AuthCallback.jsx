import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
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

  useEffect(() => {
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
  }, [navigate]);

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