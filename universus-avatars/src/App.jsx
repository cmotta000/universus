import { useEffect, useState } from "react";
import "./App.css";
import AvatarRenderer from "./components/AvatarRenderer.jsx";
import ItemsPanel from "./components/ItemsPanel.jsx";
import { CATEGORIES, GENDERS } from "./avatar/catalog.js";
import { preloadAvatarAssets } from "./avatar/avatar.js";
import { useAvatar } from "./avatar/useAvatar.js";

function App() {
  const [categoriaId, setCategoriaId] = useState(CATEGORIES[0].id);
  const { avatar, dirty, status, equip, selectPreset, setGender, reset, save } =
    useAvatar();

  // Carrega todas as imagens uma vez, para a troca de item não piscar.
  useEffect(() => {
    preloadAvatarAssets();
  }, []);

  const categoria = CATEGORIES.find((c) => c.id === categoriaId);

  let mensagem = "Pronto para a próxima aventura!";
  if (status === "error") mensagem = "Não foi possível salvar neste navegador.";
  else if (dirty) mensagem = "Você tem alterações não salvas.";
  else if (status === "saved") mensagem = "Personagem salvo!";

  return (
    <main className="editor">

      <header className="header">
        <h1>UNIVERSUS</h1>
        <span>SPACE EXPLORER</span>
      </header>

      <section className="editor-content">

        <aside className="sidebar">
          <h2>Personalização</h2>

          <p>Monte seu explorador espacial!</p>

          <nav className="categories">
            {CATEGORIES.map((item) => (
              <button
                key={item.id}
                className={categoriaId === item.id ? "active" : ""}
                onClick={() => setCategoriaId(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </aside>

        <section className="avatar-area">

          <div className="gender-toggle" role="group" aria-label="Gênero do personagem">
            {GENDERS.map((g) => (
              <button
                key={g.id}
                type="button"
                className={avatar.gender === g.id ? "active" : ""}
                aria-pressed={avatar.gender === g.id}
                onClick={() => setGender(g.id)}
              >
                {g.label}
              </button>
            ))}
          </div>

          <div className="avatar-preview">
            <div className="avatar-stage">
              <AvatarRenderer avatar={avatar} />
            </div>

            <h2>Seu explorador</h2>
            <p
              className={dirty || status === "error" ? "status-warn" : ""}
              role="status"
            >
              {mensagem}
            </p>
          </div>

          <div className="avatar-actions">
            <button className="reset-button" onClick={reset}>
              Redefinir
            </button>

            <button className="save-button" onClick={save}>
              Salvar personagem
            </button>
          </div>

        </section>

        <aside className="items-panel">
          <h2>{categoria.label}</h2>

          <p>
            {categoria.kind === "presets"
              ? "Escolha seu explorador:"
              : "Escolha uma opção:"}
          </p>

          <ItemsPanel
            category={categoria}
            avatar={avatar}
            onEquip={equip}
            onPreset={selectPreset}
          />

        </aside>

      </section>

    </main>
  );
}

export default App;
