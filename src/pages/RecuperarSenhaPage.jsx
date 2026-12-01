import { useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { mensagemErroAuth } from "../lib/errosAuth";
import LogoUniversus from "../components/LogoUniversus";
import "../styles/auth.css";

function RecuperarSenhaPage() {
  const [email, setEmail] = useState("");
  const [erro, setErro] = useState("");
  const [sucesso, setSucesso] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleRecuperarSenha(e) {
    e.preventDefault();

    setErro("");
    setSucesso(false);

    if (!email.trim()) {
      setErro("Informe seu e-mail.");
      return;
    }

    try {
      setLoading(true);

      const { error } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        {
          redirectTo: `${window.location.origin}/nova-senha`,
        }
      );

      if (error) throw error;

      setSucesso(true);
    } catch (err) {
      setErro(
        mensagemErroAuth(err, "Não foi possível enviar o e-mail de recuperação.")
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-glow auth-glow-purple" />
      <div className="auth-glow auth-glow-gold" />

      <div className="auth-box">
        <LogoUniversus variante="hero" />

        <h2 className="auth-title">Recuperar senha</h2>
        <p className="auth-subtitle">
          Informe seu e-mail para receber as instruções de recuperação.
        </p>

        {erro && (
          <div className="auth-error">
            <i className="fas fa-exclamation-circle" />
            {erro}
          </div>
        )}

        {sucesso && (
          <div className="auth-alert auth-alert-success">
            <i className="fas fa-check-circle mt-1" />
            <div>
              Se o e-mail estiver cadastrado, você receberá uma mensagem
              com as instruções para redefinir sua senha.
              <br />
              <br />
              Verifique também a caixa de spam.
            </div>
          </div>
        )}

        {!sucesso && (
          <form onSubmit={handleRecuperarSenha} className="auth-form">
            <div className="auth-field">
              <label className="auth-label">E-mail</label>
              <div className="auth-input-wrapper">
                <i className="fas fa-envelope auth-input-icon" />
                <input
                  type="email"
                  className="auth-input"
                  placeholder="Digite seu e-mail cadastrado"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              className="auth-btn-primary"
              disabled={loading}
            >
              {loading ? (
                <>
                  <span className="auth-btn-spinner" />
                  Enviando...
                </>
              ) : (
                <>
                  <i className="fas fa-paper-plane" />
                  Enviar link de recuperação
                </>
              )}
            </button>
          </form>
        )}

        {sucesso && (
          <button
            type="button"
            className="auth-btn-primary"
            onClick={() => {
              setSucesso(false);
              setEmail("");
            }}
          >
            <i className="fas fa-redo" />
            Enviar para outro e-mail
          </button>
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

export default RecuperarSenhaPage;
