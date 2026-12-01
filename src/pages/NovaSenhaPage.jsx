
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";

function NovaSenhaPage() {
  const navigate = useNavigate();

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
        err.message || "Não foi possível atualizar sua senha."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="container vh-100 d-flex justify-content-center align-items-center">
      <div
        className="card shadow-lg p-4"
        style={{
          width: "430px",
          borderRadius: "20px",
          zIndex: 10,
          position: "relative",
        }}
      >
        <h2 className="text-center mb-2">Nova senha</h2>

        <p className="text-center text-secondary mb-4">
          Cadastre uma nova senha para sua conta do Universus.
        </p>

        {verificando && (
          <div className="alert alert-info text-center">
            Verificando link de recuperação...
          </div>
        )}

        {erro && (
          <div className="alert alert-danger">
            {erro}
          </div>
        )}

        {concluido && (
          <>
            <div className="alert alert-success">
              Sua senha foi alterada com sucesso!
              <br />
              <br />
              Agora você pode entrar no Universus utilizando sua nova senha.
            </div>

            <Link to="/" className="btn btn-primary w-100">
              Voltar para o login
            </Link>
          </>
        )}

        {!verificando && !concluido && !sessaoValida && (
          <>
            <div className="alert alert-warning">
              Este link de recuperação é inválido ou expirou.
              Solicite um novo link para continuar.
            </div>

            <Link
              to="/recuperar-senha"
              className="btn btn-primary w-100"
            >
              Solicitar novo link
            </Link>
          </>
        )}

        {!verificando && !concluido && sessaoValida && (
          <form onSubmit={handleAlterarSenha}>
            <div className="mb-3">
              <label className="form-label">Nova senha</label>

              <input
                type="password"
                className="form-control"
                placeholder="Digite sua nova senha"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                minLength={6}
                required
              />

              <small className="text-secondary">
                A senha deve ter pelo menos 6 caracteres.
              </small>
            </div>

            <div className="mb-4">
              <label className="form-label">
                Confirmar nova senha
              </label>

              <input
                type="password"
                className="form-control"
                placeholder="Digite novamente sua senha"
                value={confirmarSenha}
                onChange={(e) => setConfirmarSenha(e.target.value)}
                minLength={6}
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary w-100"
              disabled={loading}
            >
              {loading ? "Salvando..." : "Alterar senha"}
            </button>
          </form>
        )}

        {!concluido && (
          <div className="text-center mt-4">
            <Link to="/" className="text-decoration-none">
              <i className="fas fa-arrow-left me-2"></i>
              Voltar para o login
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

export default NovaSenhaPage;
