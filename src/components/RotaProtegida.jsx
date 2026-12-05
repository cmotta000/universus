import { Navigate, useLocation } from "react-router-dom";
import { usePerfil } from "../hooks/usePerfil";

function RotaProtegida({ papel, children }) {
  const { usuario, perfil, carregando } = usePerfil();
  const location = useLocation();

  if (carregando) {
    return <p className="text-light">Carregando...</p>;
  }

  if (!usuario) {
    return (
      <Navigate
        to="/"
        state={{ from: location }}
        replace
      />
    );
  }

  if (!perfil || perfil.role !== papel) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}

export default RotaProtegida;