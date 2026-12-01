// src/components/Layout.jsx

import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import { supabase } from "../lib/supabaseClient";
import { usePerfil } from "../hooks/usePerfil";

import "../styles/layout.css";
import "../styles/forms.css";
import "../styles/buttons.css";
import "../styles/cards.css";

function Layout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { usuario, perfil, carregando, setPerfil } = usePerfil();
  const [sidebarAberta, setSidebarAberta] = useState(false);

  // Sem sessão não existe dado nenhum para mostrar: volta para o login.
  useEffect(() => {
    if (!carregando && !usuario) {
      navigate("/", { replace: true });
    }
  }, [carregando, usuario, navigate]);

  // Fecha o menu lateral em telas menores ao trocar de página.
  // Ajusta o estado durante o render (sem efeito) quando a rota muda.
  const [rotaAnterior, setRotaAnterior] = useState(location.pathname);
  if (rotaAnterior !== location.pathname) {
    setRotaAnterior(location.pathname);
    setSidebarAberta(false);
  }

  async function handleLogout() {
    try {
      const { error } = await supabase.auth.signOut();

      if (error) throw error;

      navigate("/", { replace: true });
    } catch (error) {
      console.error(error);
    }
  }

  return (
    <>
      <div id="wrapper">
        <Sidebar aberta={sidebarAberta} aoFechar={() => setSidebarAberta(false)} />

        {sidebarAberta && (
          <div
            className="sidebar-backdrop"
            onClick={() => setSidebarAberta(false)}
            aria-hidden="true"
          />
        )}

        <div id="content-wrapper">
          <Topbar
            onLogout={handleLogout}
            perfil={perfil}
            onToggleSidebar={() => setSidebarAberta((atual) => !atual)}
          />

          <main className="page-content" id="content">
            {carregando ? (
              <div className="loading-screen">
                <div className="spinner" />
                <p style={{ color: "var(--text-muted)" }}>Carregando...</p>
              </div>
            ) : (
              <Outlet context={{ perfil, setPerfil }} />
            )}
          </main>
        </div>
      </div>
    </>
  );
}

export default Layout;
