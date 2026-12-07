// src/hooks/useAudioSettings.jsx
//
// Provider global de audio e musica ambiente do Universus.
// Mantem a trilha espacial de estudos tocando de forma continua entre
// paginas, sincroniza volume/preferencias com user_settings + localStorage
// e respeita a politica de autoplay dos navegadores.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { supabase } from "../lib/supabaseClient";
import { usePerfil } from "./usePerfil";
import {
  COSMIC_TRACKS,
  createCosmicAudioEngine,
  normalizarVolume,
  obterTrilhaValida,
} from "../lib/audioEngine";
import {
  carregarUserSettings,
  DEFAULT_AUDIO_CONFIG,
  lerAudioLocal,
  normalizarAudioConfig,
  salvarAudioLocal,
} from "../lib/audioSettingsStorage";

const AudioSettingsContext = createContext(null);

export function AudioProvider({ children }) {
  const { usuario } = usePerfil();
  const userId = usuario?.id ?? null;

  const [audioSettings, setAudioSettings] = useState(() => lerAudioLocal(null));
  const [isPlaying, setIsPlaying] = useState(false);

  const audioSettingsRef = useRef(audioSettings);

  useEffect(() => {
    audioSettingsRef.current = audioSettings;
  }, [audioSettings]);

  const engineRef = useRef(null);
  const getEngine = useCallback(() => {
    if (!engineRef.current) {
      engineRef.current = createCosmicAudioEngine();
    }
    return engineRef.current;
  }, []);

  const aplicarNoMotor = useCallback(
    async (settings, ativoNaSessao) => {
      const engine = getEngine();
      if (!engine) return false;

      engine.setEnabled(settings.sound_enabled);
      engine.setVolume(settings.sound_volume);
      await engine.setTrack(settings.music_track);
      const tocando = await engine.setMusicWanted(
        Boolean(ativoNaSessao && settings.music_enabled)
      );

      setIsPlaying(Boolean(tocando));
      return Boolean(tocando);
    },
    [getEngine]
  );

  // Carrega configuracoes salvas quando o usuario autentica ou muda
  useEffect(() => {
    let ativo = true;

    async function sincronizarUsuario() {
      const local = lerAudioLocal(userId);

      if (!userId) {
        if (ativo) {
          setAudioSettings(local);
          await aplicarNoMotor(local, false);
        }
        return;
      }

      if (ativo) {
        setAudioSettings(local);
        await aplicarNoMotor(local, true);
      }

      try {
        const { data, error } = await carregarUserSettings(supabase, userId);
        if (!ativo || error || !data) return;

        const combinado = normalizarAudioConfig({
          ...local,
          ...data,
        });

        salvarAudioLocal(userId, combinado);
        setAudioSettings(combinado);
        await aplicarNoMotor(combinado, true);
      } catch {
        // Mantem configuracao local em caso de erro de rede
      }
    }

    sincronizarUsuario();

    return () => {
      ativo = false;
    };
  }, [userId, aplicarNoMotor]);

  // Desbloqueia Web Audio API na primeira interacao do usuario no navegador
  useEffect(() => {
    const deveDesbloquear =
      Boolean(userId) &&
      audioSettings.sound_enabled &&
      audioSettings.music_enabled &&
      audioSettings.sound_volume > 0 &&
      !isPlaying;

    if (!deveDesbloquear) return undefined;

    const tentarDesbloquear = async () => {
      const engine = getEngine();
      if (!engine) return;
      const tocando = await engine.unlockAndSync();
      setIsPlaying(Boolean(tocando));
    };

    window.addEventListener("pointerdown", tentarDesbloquear, { passive: true });
    window.addEventListener("keydown", tentarDesbloquear, { passive: true });

    return () => {
      window.removeEventListener("pointerdown", tentarDesbloquear);
      window.removeEventListener("keydown", tentarDesbloquear);
    };
  }, [userId, audioSettings, isPlaying, getEngine]);

  // Limpa motor ao desmontar a aplicacao
  useEffect(() => {
    return () => {
      engineRef.current?.dispose();
    };
  }, []);

  const updateAudioSettings = useCallback(
    async (parcial) => {
      const atual = audioSettingsRef.current;
      const proximoEstado = normalizarAudioConfig({
        ...atual,
        ...parcial,
        sound_volume:
          parcial.sound_volume !== undefined
            ? normalizarVolume(parcial.sound_volume, atual.sound_volume)
            : atual.sound_volume,
        music_track:
          parcial.music_track !== undefined
            ? obterTrilhaValida(parcial.music_track)
            : atual.music_track,
      });

      audioSettingsRef.current = proximoEstado;
      setAudioSettings(proximoEstado);
      salvarAudioLocal(userId, proximoEstado);
      await aplicarNoMotor(proximoEstado, Boolean(userId));
    },
    [userId, aplicarNoMotor]
  );

  const toggleMusicPreview = useCallback(async () => {
    const engine = getEngine();
    if (!engine) return false;

    if (isPlaying) {
      await updateAudioSettings({ music_enabled: false });
      return false;
    }

    const atual = audioSettingsRef.current;
    const volumeAlvo = atual.sound_volume > 0 ? atual.sound_volume : 50;

    const proximo = normalizarAudioConfig({
      ...atual,
      sound_enabled: true,
      music_enabled: true,
      sound_volume: volumeAlvo,
    });

    audioSettingsRef.current = proximo;
    setAudioSettings(proximo);
    salvarAudioLocal(userId, proximo);
    engine.setEnabled(true);
    engine.setVolume(proximo.sound_volume);
    await engine.setTrack(proximo.music_track);
    await engine.setMusicWanted(true);
    const tocando = await engine.unlockAndSync();
    setIsPlaying(Boolean(tocando));
    return Boolean(tocando);
  }, [getEngine, isPlaying, updateAudioSettings, userId]);

  const playSfx = useCallback((tipo) => {
    getEngine().playSfx(tipo);
  }, [getEngine]);

  const valor = useMemo(
    () => ({
      audioSettings,
      isPlaying,
      isFallback: false,
      tracks: COSMIC_TRACKS,
      updateAudioSettings,
      toggleMusicPreview,
      playSfx,
    }),
    [
      audioSettings,
      isPlaying,
      updateAudioSettings,
      toggleMusicPreview,
      playSfx,
    ]
  );

  return (
    <AudioSettingsContext.Provider value={valor}>
      {children}
    </AudioSettingsContext.Provider>
  );
}

const FALLBACK_CONTEXT = {
  audioSettings: { ...DEFAULT_AUDIO_CONFIG },
  isPlaying: false,
  isFallback: true,
  tracks: COSMIC_TRACKS,
  updateAudioSettings: async () => {},
  toggleMusicPreview: async () => false,
  playSfx: () => {},
};

// eslint-disable-next-line react-refresh/only-export-components
export function useAudioSettings() {
  const contexto = useContext(AudioSettingsContext);
  return contexto ?? FALLBACK_CONTEXT;
}
