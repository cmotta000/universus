
import { Navigate } from "react-router-dom";
import { usePerfil } from "../hooks/usePerfil";

function RotaProtegida({ papel, children }) {
  const { usuario, perfil, carregando } = usePerfil();

  if (carregando) {
    return <p className="text-light">Carregando...</p>;
  }

  if (!usuario) {
    return <Navigate to="/" replace />;
  }

  if (!perfil || perfil.role !== papel) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}

export default RotaProtegida;
