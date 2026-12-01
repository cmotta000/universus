import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { erroAuthDaUrl, mensagemErroAuth } from "../lib/errosAuth";
import LogoUniversus from "../components/LogoUniversus";
import "../styles/auth.css";

// Destino dos links dos e-mails (supabase/templates). O token só é usado
// quando a pessoa clica: filtros de spam e antivírus que "visitam" o link
// antes dela não conseguem consumir o token.
const TIPOS = {
  email: {
    titulo: "Confirme seu e-mail",
    texto: "Clique no botão para ativar sua conta no Universus.",
    botao: "Confirmar meu e-mail",
    icone: "fa-envelope-open-text",
  },
  signup: null,
  magiclink: {
    titulo: "Entrar no Universus",
    texto: "Clique no botão para entrar na sua conta.",
    botao: "Entrar",
    icone: "fa-sign-in-alt",
  },
  recovery: {
    titulo: "Redefinir senha",
    texto: "Clique no botão para escolher uma nova senha.",
    botao: "Continuar",
    icone: "fa-key",
  },
  invite: {
    titulo: "Aceitar convite",
    texto: "Clique no botão para aceitar o convite e criar sua senha.",
    botao: "Aceitar convite",
    icone: "fa-user-plus",
  },
  email_change: {
    titulo: "Confirmar troca de e-mail",
    texto: "Clique no botão para confirmar o novo e-mail da sua conta.",
    botao: "Confirmar troca",
    icone: "fa-at",
  },
};
TIPOS.signup = TIPOS.email;

function ConfirmarEmailPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const tokenHash = params.get("token_hash");
  const tipo = params.get("type");
  const config = TIPOS[tipo];

  const [erro, setErro] = useState(() => {
    const erroUrl = erroAuthDaUrl();
    if (erroUrl) return mensagemErroAuth(erroUrl);
    if (!tokenHash || !config) {
      return "Link incompleto. Abra o link do e-mail novamente ou peça um novo.";
    }
    return "";
  });
  // Link expirado, já usado ou incompleto: não adianta tentar de novo.
  const [linkInvalido, setLinkInvalido] = useState(() => Boolean(erro));
  const [loading, setLoading] = useState(false);
  const [aviso, setAviso] = useState("");

  async function confirmar() {
    setErro("");
    setLoading(true);

    try {
      const { data, error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: tipo,
      });

      if (error) throw error;

      if (tipo === "recovery" || tipo === "invite") {
        navigate("/nova-senha", { replace: true, state: { origem: tipo } });
        return;
      }

      // Troca com confirmação dupla: o primeiro clique não abre sessão.
      if (tipo === "email_change" && !data?.session) {
        setAviso(
          "Confirmação registrada. Abra também o link enviado ao outro endereço para concluir a troca."
        );
        return;
      }

      navigate("/dashboard", { replace: true });
    } catch (err) {
      setErro(mensagemErroAuth(err, "Não foi possível confirmar. Tente de novo."));
      if (err?.status === 403 || err?.code === "otp_expired") setLinkInvalido(true);
    } finally {
      setLoading(false);
    }
  }

  const podeConfirmar = !linkInvalido && !aviso;

  return (
    <div className="auth-page">
      <div className="auth-glow auth-glow-purple" />
      <div className="auth-glow auth-glow-gold" />

      <div className="auth-box">
        <LogoUniversus variante="hero" />

        <h2 className="auth-title">{config?.titulo ?? "Confirmação"}</h2>
        {podeConfirmar && <p className="auth-subtitle">{config.texto}</p>}

        {erro && (
          <div className="auth-error">
            <i className="fas fa-exclamation-circle" />
            {erro}
          </div>
        )}

        {aviso && (
          <div className="auth-alert auth-alert-success">
            <i className="fas fa-check-circle mt-1" />
            <div>{aviso}</div>
          </div>
        )}

        {podeConfirmar && (
          <button
            type="button"
            className="auth-btn-primary"
            onClick={confirmar}
            disabled={loading}
          >
            {loading ? (
              <>
                <span className="auth-btn-spinner" />
                Confirmando...
              </>
            ) : (
              <>
                <i className={`fas ${config.icone}`} />
                {config.botao}
              </>
            )}
          </button>
        )}

        {linkInvalido && tipo === "recovery" && (
          <Link to="/recuperar-senha" className="auth-btn-primary">
            <i className="fas fa-envelope" />
            Pedir novo link de recuperação
          </Link>
        )}

        {linkInvalido && tipo !== "recovery" && (
          <Link to="/verifique-email" className="auth-btn-primary">
            <i className="fas fa-paper-plane" />
            Reenviar e-mail de confirmação
          </Link>
        )}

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

export default ConfirmarEmailPage;
