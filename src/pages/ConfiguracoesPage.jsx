import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import { useAudioSettings } from "../hooks/useAudioSettings";
import { COSMIC_TRACKS, DEFAULT_TRACK_ID, normalizarVolume, obterTrilhaValida } from "../lib/audioEngine";
import {
  carregarUserSettings,
  lerAudioLocal,
  normalizarAudioConfig,
  salvarUserSettings,
} from "../lib/audioSettingsStorage";
import { excluirMinhaConta } from "../lib/conta";
import "../styles/configuracoes.css";

function ConfiguracoesPage() {
  const {
    audioSettings,
    isPlaying,
    isFallback: audioSemProvider,
    updateAudioSettings,
    toggleMusicPreview,
    playSfx,
  } = useAudioSettings();

  const [perfil, setPerfil] = useState(null);
  const volumeAnteriorRef = useRef(50);

  const [config, setConfig] = useState(() => {
    const audioLocal = lerAudioLocal(null);
    return {
      sound_enabled: audioLocal.sound_enabled,
      sound_volume: audioLocal.sound_volume,
      music_enabled: audioLocal.music_enabled,
      music_track: audioLocal.music_track,
      animations_enabled: true,
      confirm_exit: true,
      theme: "dark",
      notifications_enabled: true,
      public_profile: true,
      public_ranking: true,
    };
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  // Exclusao da conta: painel de confirmacao, texto digitado e andamento.
  const [excluirAberto, setExcluirAberto] = useState(false);
  const [confirmacao, setConfirmacao] = useState("");
  const [excluindo, setExcluindo] = useState(false);
  const [erroExclusao, setErroExclusao] = useState("");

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

        const audioLocal = lerAudioLocal(user.id);
        const { data: settingsData, error: settingsError } =
          await carregarUserSettings(supabase, user.id);

        if (settingsError) {
          console.error(
            "Erro ao carregar configurações:",
            settingsError
          );
        }

        // Se já existir configuração salva, usa os valores do banco
        if (settingsData) {
          const audioCombinado = normalizarAudioConfig({
            ...audioLocal,
            ...settingsData,
          });

          if (audioCombinado.sound_volume > 0) {
            volumeAnteriorRef.current = audioCombinado.sound_volume;
          }

          setConfig({
            sound_enabled: audioCombinado.sound_enabled,
            sound_volume: audioCombinado.sound_volume,
            music_enabled: audioCombinado.music_enabled,
            music_track: audioCombinado.music_track,
            animations_enabled: settingsData.animations_enabled ?? true,
            confirm_exit: settingsData.confirm_exit ?? true,
            theme: settingsData.theme ?? "dark",
            notifications_enabled:
              settingsData.notifications_enabled ?? true,
            public_profile: settingsData.public_profile ?? true,
            public_ranking: settingsData.public_ranking ?? true,
          });

          updateAudioSettings(audioCombinado);
        } else {
          setConfig((anterior) => ({
            ...anterior,
            ...audioLocal,
          }));
          updateAudioSettings(audioLocal);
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
  }, [updateAudioSettings]);

  // =========================================================
  // ALTERAR CONFIGURAÇÃO
  // =========================================================

  function alterarConfiguracao(campo, valor) {
    let valorNormalizado = valor;

    if (campo === "sound_volume") {
      valorNormalizado = normalizarVolume(valor, 50);
      if (valorNormalizado > 0) {
        volumeAnteriorRef.current = valorNormalizado;
      }
    } else if (campo === "music_track") {
      valorNormalizado = obterTrilhaValida(valor);
    }

    setConfig((configAnterior) => ({
      ...configAnterior,
      [campo]: valorNormalizado,
    }));

    if (
      campo === "sound_enabled" ||
      campo === "sound_volume" ||
      campo === "music_enabled" ||
      campo === "music_track"
    ) {
      updateAudioSettings({ [campo]: valorNormalizado });
    }

    // Remove mensagem anterior quando o usuário altera algo
    setMessage("");
  }

  const audioAtivo = audioSemProvider ? config : audioSettings;

  function alternarMudoVolume() {
    if (!audioAtivo.sound_enabled) {
      const volumeRestaurado =
        audioAtivo.sound_volume > 0
          ? audioAtivo.sound_volume
          : volumeAnteriorRef.current || 50;

      setConfig((anterior) => ({
        ...anterior,
        sound_enabled: true,
        sound_volume: volumeRestaurado,
      }));
      updateAudioSettings({
        sound_enabled: true,
        sound_volume: volumeRestaurado,
      });
      setMessage("");
      return;
    }

    if (audioAtivo.sound_volume > 0) {
      volumeAnteriorRef.current = audioAtivo.sound_volume;
      alterarConfiguracao("sound_volume", 0);
    } else {
      alterarConfiguracao(
        "sound_volume",
        volumeAnteriorRef.current || 50
      );
    }
  }

  async function alternarReproducaoMusica() {
    const querTocar = !(
      isPlaying &&
      audioAtivo.sound_enabled &&
      audioAtivo.music_enabled
    );

    if (querTocar) {
      const volumeAlvo =
        audioAtivo.sound_volume > 0
          ? audioAtivo.sound_volume
          : volumeAnteriorRef.current || 50;

      setConfig((anterior) => ({
        ...anterior,
        sound_enabled: true,
        music_enabled: true,
        sound_volume: volumeAlvo,
      }));
      await toggleMusicPreview();
    } else {
      alterarConfiguracao("music_enabled", false);
    }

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

      const configParaSalvar = audioSemProvider
        ? config
        : {
            ...config,
            sound_enabled: audioSettings.sound_enabled,
            sound_volume: audioSettings.sound_volume,
            music_enabled: audioSettings.music_enabled,
            music_track: audioSettings.music_track,
          };

      const { error } = await salvarUserSettings(
        supabase,
        user.id,
        configParaSalvar
      );

      if (error) {
        throw error;
      }

      updateAudioSettings({
        sound_enabled: config.sound_enabled,
        sound_volume: config.sound_volume,
        music_enabled: config.music_enabled,
        music_track: config.music_track,
      });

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
  // EXCLUIR CONTA
  // =========================================================

  const PALAVRA_CONFIRMACAO = "EXCLUIR";

  async function confirmarExclusao(e) {
    e.preventDefault();

    if (confirmacao.trim().toUpperCase() !== PALAVRA_CONFIRMACAO) return;

    setExcluindo(true);
    setErroExclusao("");

    try {
      await excluirMinhaConta();
      window.location.href = "/";
    } catch (error) {
      console.error("Erro ao excluir conta:", error);
      setErroExclusao(error.message);
      setExcluindo(false);
    }
  }

  function fecharExclusao() {
    setExcluirAberto(false);
    setConfirmacao("");
    setErroExclusao("");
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
    <div className="configuracoes-page">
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
                  Ativar efeitos sonoros e áudio durante os estudos e quizzes.
                </span>
              </div>

              <label className="config-switch">
                <input
                  type="checkbox"
                  checked={audioAtivo.sound_enabled}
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

            {/* VOLUME */}

            <div
              className={`config-option ${
                !audioAtivo.sound_enabled ? "config-option-muted" : ""
              }`}
            >
              <div>
                <strong>🎚️ Volume</strong>

                <span>
                  Ajuste o volume dos efeitos sonoros e da música ambiente.
                </span>
              </div>

              <div className="config-volume-control">
                <button
                  type="button"
                  className="config-icon-btn"
                  onClick={alternarMudoVolume}
                  aria-label={
                    !audioAtivo.sound_enabled || audioAtivo.sound_volume === 0
                      ? "Ativar volume"
                      : "Silenciar volume"
                  }
                  title={
                    !audioAtivo.sound_enabled || audioAtivo.sound_volume === 0
                      ? "Ativar som"
                      : "Silenciar"
                  }
                >
                  {!audioAtivo.sound_enabled || audioAtivo.sound_volume === 0
                    ? "🔇"
                    : audioAtivo.sound_volume < 35
                      ? "🔈"
                      : audioAtivo.sound_volume < 70
                        ? "🔉"
                        : "🔊"}
                </button>

                <input
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  aria-label="Volume"
                  className="config-range"
                  value={audioAtivo.sound_volume}
                  style={{
                    "--volume-pct": `${
                      audioAtivo.sound_enabled ? audioAtivo.sound_volume : 0
                    }%`,
                  }}
                  onChange={(e) =>
                    alterarConfiguracao(
                      "sound_volume",
                      Number(e.target.value)
                    )
                  }
                />

                <span className="config-volume-value">
                  {audioAtivo.sound_enabled
                    ? `${audioAtivo.sound_volume}%`
                    : "Mudo"}
                </span>

                <button
                  type="button"
                  className="config-mini-btn"
                  disabled={
                    !audioAtivo.sound_enabled || audioAtivo.sound_volume === 0
                  }
                  onClick={() => playSfx("test")}
                  title="Testar volume"
                >
                  Testar
                </button>
              </div>
            </div>

            {/* MÚSICA AMBIENTE (UNIVERSO E ESTUDOS) */}

            <div
              className={`config-option config-option-music ${
                !audioAtivo.sound_enabled ? "config-option-muted" : ""
              }`}
            >
              <div className="config-music-header">
                <div>
                  <strong>🎧 Música ambiente (Universo & Estudos)</strong>

                  <span>
                    Trilha instrumental cósmica original para foco e concentração
                    — 100% livre de direitos autorais (sem copyright).
                  </span>
                </div>

                <label className="config-switch">
                  <input
                    type="checkbox"
                    aria-label="Ativar música ambiente"
                    checked={audioAtivo.music_enabled}
                    onChange={(e) =>
                      alterarConfiguracao(
                        "music_enabled",
                        e.target.checked
                      )
                    }
                  />

                  <span className="config-slider"></span>
                </label>
              </div>

              <div className="config-music-controls">
                <select
                  className="config-select config-music-select"
                  aria-label="Trilha musical"
                  value={audioAtivo.music_track || DEFAULT_TRACK_ID}
                  onChange={(e) =>
                    alterarConfiguracao("music_track", e.target.value)
                  }
                >
                  {COSMIC_TRACKS.map((trilha) => (
                    <option key={trilha.id} value={trilha.id}>
                      🎵 {trilha.nome}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  className={`config-music-btn ${
                    isPlaying &&
                    audioAtivo.sound_enabled &&
                    audioAtivo.music_enabled
                      ? "playing"
                      : ""
                  }`}
                  onClick={alternarReproducaoMusica}
                >
                  {isPlaying &&
                  audioAtivo.sound_enabled &&
                  audioAtivo.music_enabled
                    ? "⏸ Pausar música"
                    : "▶ Ouvir música"}
                </button>
              </div>

              <div className="config-music-meta">
                <span>
                  {
                    (
                      COSMIC_TRACKS.find(
                        (t) => t.id === audioAtivo.music_track
                      ) || COSMIC_TRACKS[0]
                    ).descricao
                  }
                </span>

                <span className="config-copyright-badge">
                  ✨ Sem copyright • Áudio procedural
                </span>
              </div>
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
              <strong>{config.theme === "light" ? "☀️" : "🌙"} Tema</strong>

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
                Ações relacionadas à sua sessão e à sua conta.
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

          <div className="config-danger-content config-danger-content--grave">

            <div>
              <strong>
                Excluir conta
              </strong>

              <span>
                Apaga sua conta e todos os seus dados para sempre.
                Não dá para desfazer.
              </span>
            </div>

            {!excluirAberto && (
              <button
                type="button"
                className="config-logout-button config-delete-button"
                onClick={() => setExcluirAberto(true)}
              >
                🗑️ Excluir conta
              </button>
            )}

          </div>

          {excluirAberto && (
            <form
              className="config-delete-panel"
              onSubmit={confirmarExclusao}
              aria-labelledby="titulo-excluir-conta"
            >
              <h3 id="titulo-excluir-conta">
                Tem certeza? Isto apaga para sempre:
              </h3>

              <ul>
                {perfil?.role === "professor" ? (
                  <>
                    <li>seus quizzes, perguntas e o banco de questões;</li>
                    <li>suas turmas e as salas que você abriu, com os resultados dos alunos;</li>
                    <li>os compartilhamentos que você fez e recebeu.</li>
                  </>
                ) : (
                  <>
                    <li>seu XP, nível, conquistas e posição no ranking;</li>
                    <li>seu histórico de partidas e respostas;</li>
                    <li>seu personagem e sua participação nas turmas.</li>
                  </>
                )}
                <li>seu login e suas configurações.</li>
              </ul>

              <label htmlFor="confirmar-exclusao">
                Para confirmar, digite <strong>{PALAVRA_CONFIRMACAO}</strong>:
              </label>

              <input
                id="confirmar-exclusao"
                className="config-delete-input"
                value={confirmacao}
                onChange={(e) => setConfirmacao(e.target.value)}
                autoComplete="off"
                autoFocus
                disabled={excluindo}
              />

              {erroExclusao && (
                <div className="config-message error" role="alert">
                  {erroExclusao}
                </div>
              )}

              <div className="config-delete-actions">
                <button
                  type="button"
                  className="config-delete-cancel"
                  onClick={fecharExclusao}
                  disabled={excluindo}
                >
                  Cancelar
                </button>

                <button
                  type="submit"
                  className="config-delete-confirm"
                  disabled={
                    excluindo ||
                    confirmacao.trim().toUpperCase() !== PALAVRA_CONFIRMACAO
                  }
                >
                  {excluindo ? "Excluindo..." : "Excluir minha conta"}
                </button>
              </div>
            </form>
          )}

        </section>

      </div>
    </div>
  );
}

export default ConfiguracoesPage;