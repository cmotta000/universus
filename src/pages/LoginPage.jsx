
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { ehEmailNaoConfirmado, mensagemErroAuth } from "../lib/errosAuth";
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

function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();

  const destino = obterDestinoSeguro(
    location.state?.from
      ? `${location.state.from.pathname}${location.state.from.search ?? ""}${location.state.from.hash ?? ""}`
      : null
  );

  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [naoConfirmado, setNaoConfirmado] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleLogin(e) {
    e.preventDefault();

    setErro("");
    setNaoConfirmado(false);

    if (!email || !senha) {
      setErro("Preencha e-mail e senha.");
      return;
    }

    try {
      setLoading(true);

      const { error } = await supabase.auth.signInWithPassword({
        email,
        password: senha,
      });

      if (error) throw error;

      navigate(destino, { replace: true });
    } catch (err) {
      setNaoConfirmado(ehEmailNaoConfirmado(err));
      setErro(mensagemErroAuth(err, "Não foi possível entrar."));
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    try {
      setErro("");

      sessionStorage.setItem(CHAVE_RETORNO, destino);

      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });

      if (error) throw error;
    } catch (err) {
      sessionStorage.removeItem(CHAVE_RETORNO);
      setErro(mensagemErroAuth(err, "Não foi possível entrar com o Google."));
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-glow auth-glow-purple" />
      <div className="auth-glow auth-glow-gold" />

      <div className="auth-box">
        <LogoUniversus variante="hero" />

        <h2 className="auth-title">Bem-vindo de volta!</h2>
        <p className="auth-subtitle">
          Entre na sua conta para continuar
        </p>

        {erro && (
          <div className="auth-error">
            <i className="fas fa-exclamation-circle" />
            {erro}
          </div>
        )}

        {naoConfirmado && (
          <div className="auth-alert auth-alert-info">
            <i className="fas fa-envelope mt-1" />
            <div>
              Não recebeu o e-mail?{" "}
              <Link
                to="/verifique-email"
                state={{ email }}
                className="auth-link auth-link-purple"
              >
                Reenviar confirmação ou digitar o código
              </Link>
            </div>
          </div>
        )}

        <form onSubmit={handleLogin} className="auth-form">
          <div className="auth-field">
            <label className="auth-label">E-mail</label>

            <div className="auth-input-wrapper">
              <i className="fas fa-envelope auth-input-icon" />
              <input
                type="email"
                className="auth-input"
                placeholder="seu@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="auth-field">
            <label className="auth-label">Senha</label>

            <div className="auth-input-wrapper">
              <i className="fas fa-lock auth-input-icon" />
              <input
                type="password"
                className="auth-input"
                placeholder="Digite sua senha"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="auth-forgot-wrap">
            <Link
              to="/recuperar-senha"
              className="auth-forgot-link"
            >
              Esqueceu sua senha?
            </Link>
          </div>

          <button
            className="auth-btn-primary"
            type="submit"
            disabled={loading}
          >
            {loading ? (
              <>
                <span className="auth-btn-spinner" />
                Entrando...
              </>
            ) : (
              <>
                <i className="fas fa-sign-in-alt" />
                Entrar
              </>
            )}
          </button>
        </form>

        <div className="auth-divider">
          <span>ou</span>
        </div>

        <button
          type="button"
          className="auth-btn-google"
          onClick={handleGoogleLogin}
        >
          <i className="fab fa-google" />
          Continuar com Google
        </button>

        <div className="auth-separator" />

        <p className="auth-footer-text">
          Ainda não tem conta?
        </p>

        <div className="auth-links">
          <Link
            to="/criar-conta?tipo=aluno"
            className="auth-link auth-link-purple"
          >
            <i className="fas fa-user-graduate" />
            Sou Aluno
          </Link>

          <Link
            to="/criar-conta?tipo=professor"
            className="auth-link auth-link-gold"
          >
            <i className="fas fa-chalkboard-teacher" />
            Sou Professor
          </Link>
        </div>
      </div>
    </div>
  );
}

export default LoginPage;
