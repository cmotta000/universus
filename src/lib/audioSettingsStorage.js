// src/lib/audioSettingsStorage.js
//
// Persistencia local e integracao resiliente com public.user_settings
// para preferencias de som, volume e musica ambiente.

import {
  DEFAULT_TRACK_ID,
  normalizarVolume,
  obterTrilhaValida,
} from "./audioEngine";

const STORAGE_PREFIX = "universus_audio_settings";

export const DEFAULT_AUDIO_CONFIG = {
  sound_enabled: true,
  sound_volume: 50,
  music_enabled: true,
  music_track: DEFAULT_TRACK_ID,
};

export const BASE_USER_SETTINGS_COLUMNS = [
  "sound_enabled",
  "animations_enabled",
  "confirm_exit",
  "theme",
  "notifications_enabled",
  "public_profile",
  "public_ranking",
];

export const AUDIO_USER_SETTINGS_COLUMNS = [
  "sound_volume",
  "music_enabled",
  "music_track",
];

function chaveStorage(userId) {
  return userId ? `${STORAGE_PREFIX}:${userId}` : STORAGE_PREFIX;
}

export function normalizarAudioConfig(dados = {}) {
  return {
    sound_enabled:
      typeof dados.sound_enabled === "boolean"
        ? dados.sound_enabled
        : DEFAULT_AUDIO_CONFIG.sound_enabled,
    sound_volume: normalizarVolume(
      dados.sound_volume,
      DEFAULT_AUDIO_CONFIG.sound_volume
    ),
    music_enabled:
      typeof dados.music_enabled === "boolean"
        ? dados.music_enabled
        : DEFAULT_AUDIO_CONFIG.music_enabled,
    music_track: obterTrilhaValida(dados.music_track),
  };
}

export function lerAudioLocal(userId) {
  if (typeof window === "undefined" || !window.localStorage) {
    return { ...DEFAULT_AUDIO_CONFIG };
  }

  try {
    const bruto =
      window.localStorage.getItem(chaveStorage(userId)) ??
      window.localStorage.getItem(STORAGE_PREFIX);

    if (!bruto) return { ...DEFAULT_AUDIO_CONFIG };

    const parsed = JSON.parse(bruto);
    return normalizarAudioConfig(parsed);
  } catch {
    return { ...DEFAULT_AUDIO_CONFIG };
  }
}

export function salvarAudioLocal(userId, audioConfig) {
  if (typeof window === "undefined" || !window.localStorage) return;

  const limpo = normalizarAudioConfig(audioConfig);

  try {
    const json = JSON.stringify(limpo);
    window.localStorage.setItem(STORAGE_PREFIX, json);
    if (userId) {
      window.localStorage.setItem(chaveStorage(userId), json);
    }
  } catch {
    // Ignora falha de cota ou modo privado
  }
}

export function ehErroColunaAusente(error) {
  if (!error) return false;
  const codigo = String(error.code ?? "");
  const mensagem = `${error.message ?? ""} ${error.details ?? ""} ${error.hint ?? ""}`;
  return (
    codigo === "42703" ||
    codigo === "PGRST204" ||
    /sound_volume|music_enabled|music_track/i.test(mensagem)
  );
}

export async function carregarUserSettings(supabase, userId) {
  const todasColunas = [
    ...BASE_USER_SETTINGS_COLUMNS,
    ...AUDIO_USER_SETTINGS_COLUMNS,
  ].join(", ");

  const { data, error } = await supabase
    .from("user_settings")
    .select(todasColunas)
    .eq("user_id", userId)
    .maybeSingle();

  if (!error) {
    return { data, error: null, schemaEstendido: true };
  }

  if (!ehErroColunaAusente(error)) {
    return { data: null, error, schemaEstendido: true };
  }

  const fallback = await supabase
    .from("user_settings")
    .select(BASE_USER_SETTINGS_COLUMNS.join(", "))
    .eq("user_id", userId)
    .maybeSingle();

  return {
    data: fallback.data,
    error: fallback.error,
    schemaEstendido: false,
  };
}

export async function salvarUserSettings(supabase, userId, config) {
  const audioLimpo = normalizarAudioConfig(config);
  const basePayload = {
    user_id: userId,
    sound_enabled: audioLimpo.sound_enabled,
    animations_enabled: config.animations_enabled,
    confirm_exit: config.confirm_exit,
    theme: config.theme,
    notifications_enabled: config.notifications_enabled,
    public_profile: config.public_profile,
    public_ranking: config.public_ranking,
    updated_at: new Date().toISOString(),
  };

  const payloadCompleto = {
    ...basePayload,
    sound_volume: audioLimpo.sound_volume,
    music_enabled: audioLimpo.music_enabled,
    music_track: audioLimpo.music_track,
  };

  salvarAudioLocal(userId, audioLimpo);

  const { error } = await supabase
    .from("user_settings")
    .upsert(payloadCompleto, { onConflict: "user_id" });

  if (!error) {
    return { error: null, schemaEstendido: true };
  }

  if (!ehErroColunaAusente(error)) {
    return { error, schemaEstendido: true };
  }

  const fallback = await supabase
    .from("user_settings")
    .upsert(basePayload, { onConflict: "user_id" });

  return { error: fallback.error, schemaEstendido: false };
}
