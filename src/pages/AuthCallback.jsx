import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { CHAVE_RETORNO_LOGIN, obterDestinoSeguro } from "../lib/retornoLogin";
import { aplicarTipoCadastroPendente } from "../lib/papelCadastro";
import { usePerfil } from "../hooks/usePerfil";
import LogoUniversus from "../components/LogoUniversus";
import "../styles/auth.css";

function AuthCallback() {
  const navigate = useNavigate();
  const { carregarPerfilDe } = usePerfil();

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
          sessionStorage.removeItem(CHAVE_RETORNO_LOGIN);

          if (ativo) {
            navigate("/", { replace: true });
          }

          return;
        }

        // Cadastro pelo Google: aplica o tipo escolhido (professor/aluno)
        // e recarrega o perfil, que o login ja tinha lido como aluno.
        if (await aplicarTipoCadastroPendente()) {
          await carregarPerfilDe(session.user);
        }

        const destino = obterDestinoSeguro(
          sessionStorage.getItem(CHAVE_RETORNO_LOGIN)
        );

        sessionStorage.removeItem(CHAVE_RETORNO_LOGIN);

        if (ativo) {
          navigate(destino, { replace: true });
        }
      } catch (err) {
        console.error("Erro ao finalizar autenticação:", err);

        sessionStorage.removeItem(CHAVE_RETORNO_LOGIN);

        if (ativo) {
          navigate("/", { replace: true });
        }
      }
    }

    finalizarLogin();

    return () => {
      ativo = false;
    };
  }, [navigate, carregarPerfilDe]);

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