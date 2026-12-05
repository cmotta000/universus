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
  // Guarda a rota em que o menu mobile foi aberto: ao trocar de rota, fecha automaticamente sem setState em useEffect.
  const [rotaMenu, setRotaMenu] = useState(null);
  const sidebarAberta = rotaMenu === location.pathname;

  // Sem sessão não existe dado nenhum para mostrar: volta para o login.
  useEffect(() => {
    if (!carregando && !usuario) {
      navigate("/", { replace: true });
    }
  }, [carregando, usuario, navigate]);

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
        <Sidebar aberta={sidebarAberta} aoFechar={() => setRotaMenu(null)} />

        {sidebarAberta && (
          <div
            className="sidebar-backdrop"
            onClick={() => setRotaMenu(null)}
            aria-hidden="true"
          />
        )}

        <div id="content-wrapper">
          <Topbar
            onLogout={handleLogout}
            perfil={perfil}
            onToggleSidebar={() =>
              setRotaMenu((atual) =>
                atual === location.pathname ? null : location.pathname
              )
            }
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
