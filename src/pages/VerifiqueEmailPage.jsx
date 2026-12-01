import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { mensagemErroAuth, segundosParaReenviar } from "../lib/errosAuth";
import LogoUniversus from "../components/LogoUniversus";
import "../styles/auth.css";

const ESPERA_PADRAO = 60;

// Tela após o cadastro (ou quando o login acusa e-mail não confirmado).
// Aceita o código de 6 dígitos do e-mail, útil quando o link abre em outro
// aparelho, e reenvia a confirmação respeitando o intervalo do servidor.
function VerifiqueEmailPage() {
  const navigate = useNavigate();
  const location = useLocation();

  const emailInicial =
    location.state?.email ?? new URLSearchParams(location.search).get("email") ?? "";
  const acabouDeEnviar = Boolean(location.state?.enviado);

  const [email, setEmail] = useState(emailInicial);
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState("");
  const [sucesso, setSucesso] = useState("");
  const [verificando, setVerificando] = useState(false);
  const [reenviando, setReenviando] = useState(false);
  const [espera, setEspera] = useState(acabouDeEnviar ? ESPERA_PADRAO : 0);

  useEffect(() => {
    if (espera <= 0) return undefined;
    const id = setTimeout(() => setEspera((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [espera]);

  async function verificarCodigo(e) {
    e.preventDefault();
    setErro("");
    setSucesso("");

    const token = codigo.replace(/\D/g, "");
    if (!email.trim()) {
      setErro("Informe o e-mail usado no cadastro.");
      return;
    }
    if (token.length < 6) {
      setErro("Digite o código completo que chegou no e-mail.");
      return;
    }

    try {
      setVerificando(true);
      const { error } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token,
        type: "email",
      });
      if (error) throw error;
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setErro(mensagemErroAuth(err, "Código inválido. Confira e tente de novo."));
    } finally {
      setVerificando(false);
    }
  }

  async function reenviar() {
    setErro("");
    setSucesso("");

    if (!email.trim()) {
      setErro("Informe o e-mail usado no cadastro.");
      return;
    }

    try {
      setReenviando(true);
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.trim(),
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
      setSucesso("Enviamos um novo e-mail. Ele pode levar alguns minutos para chegar.");
      setEspera(ESPERA_PADRAO);
    } catch (err) {
      setErro(mensagemErroAuth(err, "Não foi possível reenviar o e-mail."));
      const segundos = segundosParaReenviar(err);
      if (segundos) setEspera(segundos);
    } finally {
      setReenviando(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-glow auth-glow-purple" />
      <div className="auth-glow auth-glow-gold" />

      <div className="auth-box">
        <LogoUniversus variante="hero" />

        <h2 className="auth-title">Verifique seu e-mail</h2>
        <p className="auth-subtitle">
          {acabouDeEnviar && emailInicial ? (
            <>
              Enviamos um link de confirmação para <strong>{emailInicial}</strong>.
              Abra o e-mail e clique em “Confirmar meu e-mail”.
            </>
          ) : (
            "Confirme seu e-mail para ativar a conta."
          )}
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
            <div>{sucesso}</div>
          </div>
        )}

        <form onSubmit={verificarCodigo} className="auth-form">
          {!emailInicial && (
            <div className="auth-field">
              <label className="auth-label" htmlFor="verifique-email">E-mail</label>
              <div className="auth-input-wrapper">
                <i className="fas fa-envelope auth-input-icon" />
                <input
                  id="verifique-email"
                  type="email"
                  className="auth-input"
                  placeholder="E-mail usado no cadastro"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
              </div>
            </div>
          )}

          <div className="auth-field">
            <label className="auth-label" htmlFor="verifique-codigo">
              Ou digite o código do e-mail
            </label>
            <div className="auth-input-wrapper">
              <i className="fas fa-hashtag auth-input-icon" />
              <input
                id="verifique-codigo"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                className="auth-input"
                placeholder="000000"
                maxLength={10}
                value={codigo}
                onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))}
              />
            </div>
            <span className="auth-helper">
              Útil se você abriu o e-mail no celular e quer entrar neste computador.
            </span>
          </div>

          <button type="submit" className="auth-btn-primary" disabled={verificando}>
            {verificando ? (
              <>
                <span className="auth-btn-spinner" />
                Verificando...
              </>
            ) : (
              <>
                <i className="fas fa-check" />
                Confirmar código
              </>
            )}
          </button>
        </form>

        <div className="auth-alert auth-alert-info" style={{ marginTop: 20 }}>
          <i className="fas fa-info-circle mt-1" />
          <div>
            Não chegou? Confira a caixa de spam e a aba Promoções. O e-mail vem
            com o assunto “Confirme seu e-mail no Universus”.
          </div>
        </div>

        <button
          type="button"
          className="auth-btn-primary auth-btn-gold"
          onClick={reenviar}
          disabled={reenviando || espera > 0}
        >
          {reenviando ? (
            <>
              <span className="auth-btn-spinner" />
              Reenviando...
            </>
          ) : (
            <>
              <i className="fas fa-paper-plane" />
              {espera > 0 ? `Reenviar em ${espera}s` : "Reenviar e-mail"}
            </>
          )}
        </button>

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

export default VerifiqueEmailPage;
