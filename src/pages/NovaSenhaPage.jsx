import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { erroAuthDaUrl, mensagemErroAuth } from "../lib/errosAuth";
import LogoUniversus from "../components/LogoUniversus";
import "../styles/auth.css";

function NovaSenhaPage() {
  const location = useLocation();
  const convite = location.state?.origem === "invite";
  // Links antigos (template padrão) devolvem o erro na URL.
  const [erroLink] = useState(() => erroAuthDaUrl());
  const [senha, setSenha] = useState("");
  const [confirmarSenha, setConfirmarSenha] = useState("");
  const [erro, setErro] = useState("");
  const [loading, setLoading] = useState(false);
  const [verificando, setVerificando] = useState(true);
  const [sessaoValida, setSessaoValida] = useState(false);
  const [concluido, setConcluido] = useState(false);

  useEffect(() => {
    let ativo = true;

    // Observa a sessão criada pelo link de recuperação.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!ativo) return;

      if (event === "PASSWORD_RECOVERY" && session) {
        setSessaoValida(true);
        setVerificando(false);
      }
    });

    // Também verifica se a sessão já foi carregada.
    async function verificarSessao() {
      const { data, error } = await supabase.auth.getSession();

      if (!ativo) return;

      if (error) {
        setErro("Não foi possível verificar o link de recuperação.");
        setSessaoValida(false);
      } else {
        setSessaoValida(!!data.session);
      }

      setVerificando(false);
    }

    verificarSessao();

    return () => {
      ativo = false;
      subscription.unsubscribe();
    };
  }, []);

  async function handleAlterarSenha(e) {
    e.preventDefault();

    setErro("");

    if (senha.length < 6) {
      setErro("A senha deve ter pelo menos 6 caracteres.");
      return;
    }

    if (senha !== confirmarSenha) {
      setErro("As senhas não coincidem.");
      return;
    }

    try {
      setLoading(true);

      const { error } = await supabase.auth.updateUser({
        password: senha,
      });

      if (error) throw error;

      // Encerra a sessão de recuperação após a alteração.
      await supabase.auth.signOut();

      setConcluido(true);
      setSessaoValida(false);
    } catch (err) {
      setErro(
        mensagemErroAuth(err, "Não foi possível atualizar sua senha.")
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

        <h2 className="auth-title">{convite ? "Crie sua senha" : "Nova senha"}</h2>
        <p className="auth-subtitle">
          {convite
            ? "Escolha a senha que você vai usar para entrar no Universus."
            : "Cadastre uma nova senha para sua conta do Universus."}
        </p>

        {verificando && (
          <div className="auth-alert auth-alert-info">
            <span className="auth-btn-spinner" />
            <span>Verificando link de recuperação...</span>
          </div>
        )}

        {erro && (
          <div className="auth-error">
            <i className="fas fa-exclamation-circle" />
            {erro}
          </div>
        )}

        {concluido && (
          <>
            <div className="auth-alert auth-alert-success">
              <i className="fas fa-check-circle mt-1" />
              <div>
                Sua senha foi alterada com sucesso!
                <br />
                <br />
                Agora você pode entrar no Universus utilizando sua nova senha.
              </div>
            </div>

            <Link to="/" className="auth-btn-primary">
              <i className="fas fa-sign-in-alt" />
              Voltar para o login
            </Link>
          </>
        )}

        {!verificando && !concluido && !sessaoValida && (
          <>
            <div className="auth-alert auth-alert-warning">
              <i className="fas fa-exclamation-triangle mt-1" />
              <div>
                {erroLink
                  ? mensagemErroAuth(erroLink)
                  : "Este link de recuperação é inválido ou expirou. Solicite um novo link para continuar."}
              </div>
            </div>

            <Link to="/recuperar-senha" className="auth-btn-primary">
              <i className="fas fa-envelope" />
              Solicitar novo link
            </Link>
          </>
        )}

        {!verificando && !concluido && sessaoValida && (
          <form onSubmit={handleAlterarSenha} className="auth-form">
            <div className="auth-field">
              <label className="auth-label">Nova senha</label>
              <div className="auth-input-wrapper">
                <i className="fas fa-lock auth-input-icon" />
                <input
                  type="password"
                  className="auth-input"
                  placeholder="Digite sua nova senha"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  minLength={6}
                  required
                />
              </div>
              <span className="auth-helper">
                A senha deve ter pelo menos 6 caracteres.
              </span>
            </div>

            <div className="auth-field">
              <label className="auth-label">Confirmar nova senha</label>
              <div className="auth-input-wrapper">
                <i className="fas fa-lock auth-input-icon" />
                <input
                  type="password"
                  className="auth-input"
                  placeholder="Digite novamente sua senha"
                  value={confirmarSenha}
                  onChange={(e) => setConfirmarSenha(e.target.value)}
                  minLength={6}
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
                  Salvando...
                </>
              ) : (
                <>
                  <i className="fas fa-check" />
                  Alterar senha
                </>
              )}
            </button>
          </form>
        )}

        {!concluido && (
          <div className="auth-back-wrap">
            <Link to="/" className="auth-back-link">
              <i className="fas fa-arrow-left" />
              Voltar para o login
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

export default NovaSenhaPage;
