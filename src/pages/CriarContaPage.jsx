// src/pages/CriarContaPage.jsx

import { useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import {
  CHAVE_RETORNO_LOGIN,
  caminhoDaLocalizacao,
  obterDestinoSeguro,
} from "../lib/retornoLogin";
import { guardarTipoCadastro } from "../lib/papelCadastro";
import LogoUniversus from "../components/LogoUniversus";
import "../styles/auth.css";


function CriarContaPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const tipo = searchParams.get("tipo") || "aluno";
  const destino = obterDestinoSeguro(
    caminhoDaLocalizacao(location.state?.from) ??
      sessionStorage.getItem(CHAVE_RETORNO_LOGIN)
  );

  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [confirmarSenha, setConfirmarSenha] = useState("");
  const [erro, setErro] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleCadastro(e) {
    e.preventDefault();

    setErro("");

    if (!nome || !email || !senha || !confirmarSenha) {
      setErro("Preencha todos os campos.");
      return;
    }

    if (senha !== confirmarSenha) {
      setErro("As senhas não coincidem.");
      return;
    }

    if (senha.length < 6) {
      setErro("A senha deve possuir pelo menos 6 caracteres.");
      return;
    }

    try {
      setLoading(true);

      const { data, error } = await supabase.auth.signUp({
        email,
        password: senha,
        options: {
          data: {
            nome,
            tipo,
          },
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });

      if (error) throw error;

      if (!data.session) {
        alert("Conta criada! Verifique seu e-mail para confirmar a conta.");
        navigate("/", { state: { from: location.state?.from } });
        return;
      }

      sessionStorage.removeItem(CHAVE_RETORNO_LOGIN);
      navigate(destino, { replace: true });
    } catch (err) {
      setErro(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    try {
      setErro("");

      sessionStorage.setItem(CHAVE_RETORNO_LOGIN, destino);
      // O Google nao leva o tipo escolhido: o callback aplica na volta.
      guardarTipoCadastro(tipo);

      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          queryParams: {
            access_type: "offline",
            prompt: "consent",
          },
        },
      });

      if (error) throw error;
    } catch (err) {
      sessionStorage.removeItem(CHAVE_RETORNO_LOGIN);
      setErro(err.message);
    }
  }

  const ehProfessor = tipo === "professor";

  return (
    <div className="auth-page">
      <div className="auth-glow auth-glow-purple" />
      <div className="auth-glow auth-glow-gold" />

      <div className="auth-box">
        {/* Badge de tipo */}
        <div className={`auth-tipo-badge ${ehProfessor ? "auth-tipo-gold" : "auth-tipo-purple"}`}>
          <i className={`fas ${ehProfessor ? "fa-chalkboard-teacher" : "fa-user-graduate"}`} />
          {ehProfessor ? "Professor" : "Aluno"}
        </div>

        {/* Logo oficial */}
        <LogoUniversus variante="hero" />

        <h2 className="auth-title">
          {ehProfessor ? "Cadastro de Professor" : "Cadastro de Aluno"}
        </h2>
        <p className="auth-subtitle">Crie sua conta e comece a jornada</p>

        {erro && (
          <div className="auth-error">
            <i className="fas fa-exclamation-circle" />
            {erro}
          </div>
        )}

        <form onSubmit={handleCadastro} className="auth-form">
          <div className="auth-field">
            <label className="auth-label">Nome</label>
            <div className="auth-input-wrapper">
              <i className="fas fa-user auth-input-icon" />
              <input
                className="auth-input"
                type="text"
                placeholder="Seu nome completo"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="auth-field">
            <label className="auth-label">E-mail</label>
            <div className="auth-input-wrapper">
              <i className="fas fa-envelope auth-input-icon" />
              <input
                className="auth-input"
                type="email"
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
                className="auth-input"
                type="password"
                placeholder="Mínimo 6 caracteres"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="auth-field">
            <label className="auth-label">Confirmar senha</label>
            <div className="auth-input-wrapper">
              <i className="fas fa-lock auth-input-icon" />
              <input
                className="auth-input"
                type="password"
                placeholder="Repita sua senha"
                value={confirmarSenha}
                onChange={(e) => setConfirmarSenha(e.target.value)}
                required
              />
            </div>
          </div>

          <button
            className={`auth-btn-primary ${ehProfessor ? "auth-btn-gold" : ""}`}
            type="submit"
            disabled={loading}
          >
            {loading ? (
              <>
                <span className="auth-btn-spinner" />
                Criando conta...
              </>
            ) : (
              <>
                <i className="fas fa-rocket" />
                Criar conta como {ehProfessor ? "Professor" : "Aluno"}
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

        <p className="auth-footer-text">Já possui uma conta?</p>

        <Link
          to="/"
          state={{ from: location.state?.from }}
          className="auth-link auth-link-purple"
          style={{ justifyContent: "center" }}
        >
          <i className="fas fa-sign-in-alt" />
          Fazer login
        </Link>
      </div>
    </div>
  );
}

export default CriarContaPage;
