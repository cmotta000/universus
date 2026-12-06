import { Navigate, useLocation } from "react-router-dom";
import { usePerfil } from "../hooks/usePerfil";

function RotaProtegida({ papel, children }) {
  const { usuario, perfil, carregando } = usePerfil();
  const location = useLocation();

  // So bloqueia a tela enquanto ainda nao ha perfil. Com o perfil ja
  // carregado, uma recarga nao pode desmontar a pagina (perderia o que o
  // professor estava digitando).
  if (carregando && !perfil) {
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