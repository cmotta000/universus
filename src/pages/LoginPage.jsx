
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import {
  CHAVE_RETORNO_LOGIN,
  caminhoDaLocalizacao,
  obterDestinoSeguro,
} from "../lib/retornoLogin";
import { descartarTipoCadastro } from "../lib/papelCadastro";
import LogoUniversus from "../components/LogoUniversus";
import "../styles/auth.css";

function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();

  const destino = obterDestinoSeguro(
    caminhoDaLocalizacao(location.state?.from) ??
      sessionStorage.getItem(CHAVE_RETORNO_LOGIN)
  );

  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleLogin(e) {
    e.preventDefault();

    setErro("");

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

      sessionStorage.removeItem(CHAVE_RETORNO_LOGIN);
      navigate(destino, { replace: true });
    } catch (err) {
      switch (err.message) {
        case "Invalid login credentials":
          setErro("E-mail ou senha inválidos.");
          break;

        case "Email not confirmed":
          setErro("Confirme seu e-mail antes de fazer login.");
          break;

        default:
          setErro(err.message);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    try {
      setErro("");

      sessionStorage.setItem(CHAVE_RETORNO_LOGIN, destino);
      descartarTipoCadastro();

      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });

      if (error) throw error;
    } catch (err) {
      sessionStorage.removeItem(CHAVE_RETORNO_LOGIN);
      setErro(err.message);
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
            state={{ from: location.state?.from }}
            className="auth-link auth-link-purple"
          >
            <i className="fas fa-user-graduate" />
            Sou Aluno
          </Link>

          <Link
            to="/criar-conta?tipo=professor"
            state={{ from: location.state?.from }}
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
