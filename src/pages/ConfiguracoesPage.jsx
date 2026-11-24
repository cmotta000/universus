import { useEffect, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import "../styles/configuracoes.css";

function ConfiguracoesPage() {
  const [perfil, setPerfil] = useState(null);

  const [config, setConfig] = useState({
    sound_enabled: true,
    animations_enabled: true,
    confirm_exit: true,
    theme: "dark",
    notifications_enabled: true,
    public_profile: true,
    public_ranking: true,
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  // =========================================================
  // CARREGAR DADOS DO USUÁRIO
  // =========================================================

  useEffect(() => {
    // So roda na montagem: loading ja comeca true e message vazia, entao
    // nenhum estado e alterado antes do primeiro await.
    async function carregarDados() {
      try {
        // Verifica usuário logado
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError) {
          throw userError;
        }

        if (!user) {
          setMessage("Nenhum usuário está logado.");
          setLoading(false);
          return;
        }

        // =====================================================
        // BUSCAR PERFIL
        // =====================================================

        const { data: profileData, error: profileError } = await supabase
          .from("profiles")
          .select("name, email, role, xp, nivel")
          .eq("id", user.id)
          .maybeSingle();

        if (profileError) {
          console.error("Erro ao carregar perfil:", profileError);
        }

        setPerfil({
          name: profileData?.name || "Usuário",
          email: profileData?.email || user.email || "Não informado",
          role: profileData?.role || "Não informado",
          xp: profileData?.xp ?? 0,
          nivel: profileData?.nivel ?? 1,
        });

        // =====================================================
        // BUSCAR CONFIGURAÇÕES
        // =====================================================

        const { data: settingsData, error: settingsError } = await supabase
          .from("user_settings")
          .select(
            `
            sound_enabled,
            animations_enabled,
            confirm_exit,
            theme,
            notifications_enabled,
            public_profile,
            public_ranking
            `
          )
          .eq("user_id", user.id)
          .maybeSingle();

        if (settingsError) {
          console.error(
            "Erro ao carregar configurações:",
            settingsError
          );
        }

        // Se já existir configuração salva, usa os valores do banco
        if (settingsData) {
          setConfig({
            sound_enabled: settingsData.sound_enabled,
            animations_enabled: settingsData.animations_enabled,
            confirm_exit: settingsData.confirm_exit,
            theme: settingsData.theme,
            notifications_enabled:
              settingsData.notifications_enabled,
            public_profile: settingsData.public_profile,
            public_ranking: settingsData.public_ranking,
          });
        }
      } catch (error) {
        console.error("Erro ao carregar dados:", error);

        setMessage(
          "Não foi possível carregar os dados da sua conta."
        );
      } finally {
        setLoading(false);
      }
    }

    carregarDados();
  }, []);

  // =========================================================
  // ALTERAR CONFIGURAÇÃO
  // =========================================================

  function alterarConfiguracao(campo, valor) {
    setConfig((configAnterior) => ({
      ...configAnterior,
      [campo]: valor,
    }));

    // Remove mensagem anterior quando o usuário altera algo
    setMessage("");
  }

  // =========================================================
  // SALVAR CONFIGURAÇÕES
  // =========================================================

  async function salvarConfiguracoes() {
    setSaving(true);
    setMessage("");

    try {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError) {
        throw userError;
      }

      if (!user) {
        setMessage("Você precisa estar logado para salvar.");
        setSaving(false);
        return;
      }

      const { error } = await supabase
        .from("user_settings")
        .upsert(
          {
            user_id: user.id,

            sound_enabled: config.sound_enabled,
            animations_enabled: config.animations_enabled,
            confirm_exit: config.confirm_exit,
            theme: config.theme,
            notifications_enabled:
              config.notifications_enabled,
            public_profile: config.public_profile,
            public_ranking: config.public_ranking,

            updated_at: new Date().toISOString(),
          },
          {
            onConflict: "user_id",
          }
        );

      if (error) {
        throw error;
      }

      setMessage("Configurações salvas com sucesso!");
    } catch (error) {
      console.error(
        "Erro ao salvar configurações:",
        error
      );

      setMessage(
        "Não foi possível salvar as configurações."
      );
    } finally {
      setSaving(false);
    }
  }

  // =========================================================
  // SAIR DA CONTA
  // =========================================================

  async function sairDaConta() {
    const confirmar = window.confirm(
      "Tem certeza que deseja sair da sua conta?"
    );

    if (!confirmar) {
      return;
    }

    const { error } = await supabase.auth.signOut();

    if (error) {
      console.error("Erro ao sair:", error);

      setMessage(
        "Não foi possível sair da conta."
      );

      return;
    }

    window.location.href = "/";
  }

  // =========================================================
  // CARREGAMENTO
  // =========================================================

  if (loading) {
    return (
      <main className="configuracoes-page">
        <div className="configuracoes-container">
          <div className="config-loading">
            <div className="config-loading-spinner"></div>

            <p>Carregando suas configurações...</p>
          </div>
        </div>
      </main>
    );
  }

  // =========================================================
  // TELA
  // =========================================================

  return (
    <main className="configuracoes-page">
      <div className="configuracoes-container">

        {/* ===================================================
            CABEÇALHO
        =================================================== */}

        <header className="configuracoes-header">
          <div>
            <h1>⚙️ Configurações</h1>

            <p>
              Personalize sua experiência no Universus.
            </p>
          </div>
        </header>

        {/* ===================================================
            CONTA
        =================================================== */}

        <section className="config-card">
          <div className="config-card-header">
            <div>
              <h2>👤 Conta</h2>

              <p>
                Informações da sua conta no Universus.
              </p>
            </div>
          </div>

          {perfil ? (
            <div className="config-account-info">

              <div className="config-info">
                <span className="config-label">
                  Nome
                </span>

                <span className="config-value">
                  {perfil.name}
                </span>
              </div>

              <div className="config-info">
                <span className="config-label">
                  E-mail
                </span>

                <span className="config-value">
                  {perfil.email}
                </span>
              </div>

              <div className="config-info">
                <span className="config-label">
                  Tipo de conta
                </span>

                <span className="config-value">
                  {perfil.role}
                </span>
              </div>

              <div className="config-info">
                <span className="config-label">
                  Nível
                </span>

                <span className="config-value">
                  {perfil.nivel}
                </span>
              </div>

              <div className="config-info">
                <span className="config-label">
                  XP
                </span>

                <span className="config-value">
                  {perfil.xp}
                </span>
              </div>

            </div>
          ) : (
            <p className="config-empty">
              Não foi possível carregar os dados da conta.
            </p>
          )}
        </section>

        {/* ===================================================
            PREFERÊNCIAS DO JOGO
        =================================================== */}

        <section className="config-card">

          <div className="config-card-header">
            <div>
              <h2>🎮 Preferências do jogo</h2>

              <p>
                Escolha como você prefere jogar.
              </p>
            </div>
          </div>

          <div className="config-options">

            {/* SOM */}

            <div className="config-option">
              <div>
                <strong>🔊 Sons</strong>

                <span>
                  Ativar efeitos sonoros durante os quizzes.
                </span>
              </div>

              <label className="config-switch">
                <input
                  type="checkbox"
                  checked={config.sound_enabled}
                  onChange={(e) =>
                    alterarConfiguracao(
                      "sound_enabled",
                      e.target.checked
                    )
                  }
                />

                <span className="config-slider"></span>
              </label>
            </div>

            {/* ANIMAÇÕES */}

            <div className="config-option">
              <div>
                <strong>✨ Animações</strong>

                <span>
                  Exibir animações e efeitos visuais.
                </span>
              </div>

              <label className="config-switch">
                <input
                  type="checkbox"
                  checked={config.animations_enabled}
                  onChange={(e) =>
                    alterarConfiguracao(
                      "animations_enabled",
                      e.target.checked
                    )
                  }
                />

                <span className="config-slider"></span>
              </label>
            </div>

            {/* CONFIRMAÇÃO */}

            <div className="config-option">
              <div>
                <strong>⚠️ Confirmar saída</strong>

                <span>
                  Pedir confirmação antes de sair de um quiz.
                </span>
              </div>

              <label className="config-switch">
                <input
                  type="checkbox"
                  checked={config.confirm_exit}
                  onChange={(e) =>
                    alterarConfiguracao(
                      "confirm_exit",
                      e.target.checked
                    )
                  }
                />

                <span className="config-slider"></span>
              </label>
            </div>

          </div>
        </section>

        {/* ===================================================
            APARÊNCIA
        =================================================== */}

        <section className="config-card">

          <div className="config-card-header">
            <div>
              <h2>🎨 Aparência</h2>

              <p>
                Personalize a aparência do Universus.
              </p>
            </div>
          </div>

          <div className="config-option">

            <div>
              <strong>🌌 Tema</strong>

              <span>
                Escolha o tema visual da aplicação.
              </span>
            </div>

            <select
              className="config-select"
              value={config.theme}
              onChange={(e) =>
                alterarConfiguracao(
                  "theme",
                  e.target.value
                )
              }
            >
              <option value="dark">
                Escuro
              </option>

              <option value="light">
                Claro
              </option>
            </select>

          </div>

        </section>

        {/* ===================================================
            NOTIFICAÇÕES
        =================================================== */}

        <section className="config-card">

          <div className="config-card-header">
            <div>
              <h2>🔔 Notificações</h2>

              <p>
                Controle as notificações recebidas.
              </p>
            </div>
          </div>

          <div className="config-option">

            <div>
              <strong>
                📢 Receber notificações
              </strong>

              <span>
                Receber avisos sobre quizzes,
                partidas e atividades.
              </span>
            </div>

            <label className="config-switch">
              <input
                type="checkbox"
                checked={
                  config.notifications_enabled
                }
                onChange={(e) =>
                  alterarConfiguracao(
                    "notifications_enabled",
                    e.target.checked
                  )
                }
              />

              <span className="config-slider"></span>
            </label>

          </div>

        </section>

        {/* ===================================================
            PRIVACIDADE
        =================================================== */}

        <section className="config-card">

          <div className="config-card-header">
            <div>
              <h2>🔒 Privacidade</h2>

              <p>
                Controle a visibilidade das suas informações.
              </p>
            </div>
          </div>

          <div className="config-options">

            {/* PERFIL PÚBLICO */}

            <div className="config-option">

              <div>
                <strong>
                  👤 Perfil público
                </strong>

                <span>
                  Permitir que outros usuários
                  visualizem seu perfil.
                </span>
              </div>

              <label className="config-switch">
                <input
                  type="checkbox"
                  checked={config.public_profile}
                  onChange={(e) =>
                    alterarConfiguracao(
                      "public_profile",
                      e.target.checked
                    )
                  }
                />

                <span className="config-slider"></span>
              </label>

            </div>

            {/* RANKING PÚBLICO */}

            <div className="config-option">

              <div>
                <strong>
                  🏆 Aparecer no ranking
                </strong>

                <span>
                  Permitir que seu perfil apareça
                  nos rankings públicos.
                </span>
              </div>

              <label className="config-switch">
                <input
                  type="checkbox"
                  checked={config.public_ranking}
                  onChange={(e) =>
                    alterarConfiguracao(
                      "public_ranking",
                      e.target.checked
                    )
                  }
                />

                <span className="config-slider"></span>
              </label>

            </div>

          </div>

        </section>

        {/* ===================================================
            MENSAGEM
        =================================================== */}

        {message && (
          <div
            className={`config-message ${
              message.includes("sucesso")
                ? "success"
                : "error"
            }`}
          >
            {message}
          </div>
        )}

        {/* ===================================================
            BOTÃO SALVAR
        =================================================== */}

        <div className="config-actions">

          <button
            type="button"
            className="config-save-button"
            onClick={salvarConfiguracoes}
            disabled={saving}
          >
            {saving
              ? "Salvando..."
              : "💾 Salvar configurações"}
          </button>

        </div>

        {/* ===================================================
            ZONA DE PERIGO
        =================================================== */}

        <section className="config-card config-danger">

          <div className="config-card-header">

            <div>
              <h2>🚨 Zona de perigo</h2>

              <p>
                Ações relacionadas à sua sessão.
              </p>
            </div>

          </div>

          <div className="config-danger-content">

            <div>
              <strong>
                Sair da conta
              </strong>

              <span>
                Encerrar sua sessão atual no Universus.
              </span>
            </div>

            <button
              type="button"
              className="config-logout-button"
              onClick={sairDaConta}
            >
              🚪 Sair da conta
            </button>

          </div>

        </section>

      </div>
    </main>
  );
}

export default ConfiguracoesPage;