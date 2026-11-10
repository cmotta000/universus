import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import AvatarRenderer from "../components/AvatarRenderer";
import ItemsPanel from "../components/ItemsPanel";
import {
  CATEGORIES,
  GENDERS,
} from "../avatar/catalog.js";
import {
  DEFAULT_AVATAR,
  applyPreset,
  changeGender,
  equipItem,
  preloadAvatarAssets,
  sanitizeAvatar,
} from "../avatar/avatar.js";
import {
  avatarConfigForEditor,
  avatarConfigForSave,
} from "../lib/avatarConfig.js";
import "../styles/avatar-editor.css";

function PersonagemPage() {
  const { perfil, setPerfil } = useOutletContext();

  if (!perfil) {
    return (
      <p className="text-light" role="alert">
        Não foi possível carregar seu perfil.
      </p>
    );
  }

  return <EditorPersonagem perfil={perfil} setPerfil={setPerfil} />;
}

function EditorPersonagem({ perfil, setPerfil }) {
  const [categoriaId, setCategoriaId] = useState(CATEGORIES[0].id);
  const [avatar, setAvatar] = useState(() =>
    avatarConfigForEditor(perfil.avatar_config),
  );
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [sucesso, setSucesso] = useState("");

  useEffect(() => {
    preloadAvatarAssets();
  }, []);

  const categoria =
    CATEGORIES.find((item) => item.id === categoriaId) ?? CATEGORIES[0];
  const genero = GENDERS.find((item) => item.id === avatar.gender);

  function atualizar(novoAvatar) {
    setAvatar(novoAvatar);
    setErro("");
    setSucesso("");
  }

  async function salvarPersonagem() {
    if (!perfil) {
      setErro("Não foi possível identificar seu perfil.");
      return;
    }

    const avatarConfig = avatarConfigForSave(avatar, perfil.avatar_config);

    try {
      setErro("");
      setSucesso("");
      setSalvando(true);

      const { data, error } = await supabase
        .from("profiles")
        .update({ avatar_config: avatarConfig })
        .eq("id", perfil.id)
        .select("id, avatar_config")
        .single();

      if (error) throw error;
      if (!data) throw new Error("Não foi possível confirmar o salvamento.");
      if (data.id !== perfil.id) {
        throw new Error("O perfil retornado não corresponde ao usuário atual.");
      }

      setPerfil((atual) =>
        atual ? { ...atual, avatar_config: data.avatar_config } : atual,
      );
      setSucesso("Personagem salvo com sucesso!");
    } catch (err) {
      console.error("Erro ao salvar personagem:", err);
      setErro(err.message || "Não foi possível salvar o personagem.");
    } finally {
      setSalvando(false);
    }
  }

  function restaurarPadrao() {
    atualizar(sanitizeAvatar(DEFAULT_AVATAR));
  }

  return (
    <main className="avatar-editor">
      <header className="avatar-editor__header">
        <div>
          <span className="avatar-editor__eyebrow">
            UNIVERSUS · PERSONALIZAÇÃO
          </span>
          <h1>Meu Personagem</h1>
          <p>Monte seu explorador espacial e escolha seu estilo.</p>
        </div>
      </header>

      {erro && (
        <div className="avatar-editor__alert is-error" role="alert">
          {erro}
        </div>
      )}
      {sucesso && (
        <div className="avatar-editor__alert is-success" role="status">
          {sucesso}
        </div>
      )}

      <section className="avatar-editor__content">
        <aside className="avatar-editor__categories">
          <h2>Personalização</h2>
          <p>Monte seu explorador!</p>
          <nav aria-label="Categorias do personagem">
            {CATEGORIES.map((item) => (
              <button
                type="button"
                key={item.id}
                className={categoriaId === item.id ? "is-active" : ""}
                aria-pressed={categoriaId === item.id}
                onClick={() => setCategoriaId(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </aside>

        <section className="avatar-editor__preview">
          <div
            className="avatar-editor__gender"
            role="group"
            aria-label="Gênero do personagem"
          >
            {GENDERS.map((item) => (
              <button
                type="button"
                key={item.id}
                className={avatar.gender === item.id ? "is-active" : ""}
                aria-pressed={avatar.gender === item.id}
                onClick={() => atualizar(changeGender(avatar, item.id))}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="avatar-editor__stage">
            <AvatarRenderer
              avatar={avatar}
              label={`Avatar ${genero?.label ?? "personalizado"}`}
            />
          </div>
          <h2>Seu explorador</h2>
          <p className="avatar-editor__status" role="status">
            {salvando
              ? "Salvando personagem..."
              : sucesso || "Pronto para a próxima aventura!"}
          </p>

          <div className="avatar-editor__actions">
            <button
              type="button"
              className="avatar-editor__reset"
              onClick={restaurarPadrao}
              disabled={salvando}
            >
              Redefinir
            </button>
            <button
              type="button"
              className="avatar-editor__save"
              onClick={salvarPersonagem}
              disabled={salvando || !perfil}
            >
              {salvando ? "Salvando..." : "Salvar personagem"}
            </button>
          </div>
        </section>

        <aside className="avatar-editor__items">
          <h2>{categoria.label}</h2>
          <p>
            {categoria.kind === "presets"
              ? "Escolha um explorador:"
              : "Escolha uma opção:"}
          </p>
          <ItemsPanel
            category={categoria}
            avatar={avatar}
            onEquip={(slot, itemId) =>
              atualizar(equipItem(avatar, slot, itemId))
            }
            onPreset={(preset) => atualizar(applyPreset(avatar, preset))}
          />
        </aside>
      </section>
    </main>
  );
}

export default PersonagemPage;
