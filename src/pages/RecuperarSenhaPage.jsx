
import { useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";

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
        err.message || "Não foi possível enviar o e-mail de recuperação."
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
        <h2 className="text-center mb-2">Recuperar senha</h2>

        <p className="text-center text-secondary mb-4">
          Informe seu e-mail para receber as instruções de recuperação.
        </p>

        {erro && (
          <div className="alert alert-danger">
            {erro}
          </div>
        )}

        {sucesso && (
          <div className="alert alert-success">
            Se o e-mail estiver cadastrado, você receberá uma mensagem
            com as instruções para redefinir sua senha.
            <br />
            <br />
            Verifique também a caixa de spam.
          </div>
        )}

        {!sucesso && (
          <form onSubmit={handleRecuperarSenha}>
            <div className="mb-4">
              <label className="form-label">E-mail</label>

              <input
                type="email"
                className="form-control"
                placeholder="Digite seu e-mail cadastrado"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary w-100"
              disabled={loading}
            >
              {loading ? "Enviando..." : "Enviar link de recuperação"}
            </button>
          </form>
        )}

        {sucesso && (
          <button
            type="button"
            className="btn btn-primary w-100"
            onClick={() => {
              setSucesso(false);
              setEmail("");
            }}
          >
            Enviar para outro e-mail
          </button>
        )}

        <div className="text-center mt-4">
          <Link to="/" className="text-decoration-none">
            <i className="fas fa-arrow-left me-2"></i>
            Voltar para o login
          </Link>
        </div>
      </div>
    </div>
  );
}

export default RecuperarSenhaPage;
