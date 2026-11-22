import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";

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
    <div className="vh-100 d-flex justify-content-center align-items-center">
      <h3>Entrando...</h3>
    </div>
  );
}

export default AuthCallback;