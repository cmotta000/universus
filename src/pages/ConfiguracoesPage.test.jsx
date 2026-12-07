import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => ({
  user: { id: "user-1", email: "astro@universus.test" },
  profileData: {
    name: "Astronauta",
    email: "astro@universus.test",
    role: "aluno",
    xp: 350,
    nivel: 3,
  },
  settingsData: {
    sound_enabled: true,
    sound_volume: 70,
    music_enabled: true,
    music_track: "nebula-focus",
    animations_enabled: true,
    confirm_exit: true,
    theme: "dark",
    notifications_enabled: true,
    public_profile: true,
    public_ranking: true,
  },
  upsertCalls: [],
  simularColunasFaltando: false,
}));

vi.mock("../lib/supabaseClient", () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: dbMock.user }, error: null }),
      onAuthStateChange: (cb) => {
        cb("INITIAL_SESSION", { user: dbMock.user });
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
      signOut: async () => ({ error: null }),
    },
    from: (table) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: dbMock.profileData, error: null }),
              single: async () => ({ data: dbMock.profileData, error: null }),
            }),
          }),
        };
      }

      if (table === "user_settings") {
        return {
          select: (cols) => ({
            eq: () => ({
              maybeSingle: async () => {
                if (dbMock.simularColunasFaltando && /sound_volume/.test(cols)) {
                  return {
                    data: null,
                    error: {
                      code: "42703",
                      message: "column user_settings.sound_volume does not exist",
                    },
                  };
                }
                return { data: dbMock.settingsData, error: null };
              },
            }),
          }),
          upsert: async (payload) => {
            dbMock.upsertCalls.push(payload);
            if (
              dbMock.simularColunasFaltando &&
              Object.hasOwn(payload, "sound_volume")
            ) {
              return {
                error: {
                  code: "PGRST204",
                  message: "Could not find the 'sound_volume' column of 'user_settings'",
                },
              };
            }
            return { error: null };
          },
        };
      }

      return {};
    },
  },
}));

import { PerfilProvider } from "../hooks/usePerfil";
import { AudioProvider } from "../hooks/useAudioSettings";
import ConfiguracoesPage from "./ConfiguracoesPage";

function renderConfiguracoes() {
  return render(
    <PerfilProvider>
      <AudioProvider>
        <ConfiguracoesPage />
      </AudioProvider>
    </PerfilProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
  dbMock.upsertCalls = [];
  dbMock.simularColunasFaltando = false;
});

afterEach(cleanup);

describe("ConfiguracoesPage - som, volume e musica ambiente", () => {
  it("exibe controle de volume e selecao de musica ambiente sem copyright", async () => {
    renderConfiguracoes();

    const sliderVolume = await screen.findByLabelText("Volume");
    expect(sliderVolume.value).toBe("70");
    expect(screen.getByText("70%")).toBeTruthy();

    const selectMusica = screen.getByLabelText("Trilha musical");
    expect(selectMusica.value).toBe("nebula-focus");
    expect(
      screen.getByText(/Sem copyright • Áudio procedural/i)
    ).toBeTruthy();
  });

  it("permite alterar volume, trilha e salvar configuracoes", async () => {
    renderConfiguracoes();

    const sliderVolume = await screen.findByLabelText("Volume");
    fireEvent.change(sliderVolume, { target: { value: "35" } });
    expect(screen.getByText("35%")).toBeTruthy();

    const selectMusica = screen.getByLabelText("Trilha musical");
    fireEvent.change(selectMusica, { target: { value: "orbital-lofi" } });
    expect(selectMusica.value).toBe("orbital-lofi");

    fireEvent.click(screen.getByRole("button", { name: /Salvar configurações/i }));

    await waitFor(() => {
      expect(screen.getByText("Configurações salvas com sucesso!")).toBeTruthy();
    });

    expect(dbMock.upsertCalls.at(-1)).toMatchObject({
      sound_enabled: true,
      sound_volume: 35,
      music_enabled: true,
      music_track: "orbital-lofi",
    });
  });

  it("mantem salvamento funcionando mesmo se banco ainda nao tiver novas colunas", async () => {
    dbMock.simularColunasFaltando = true;
    renderConfiguracoes();

    const sliderVolume = await screen.findByLabelText("Volume");
    fireEvent.change(sliderVolume, { target: { value: "80" } });

    fireEvent.click(screen.getByRole("button", { name: /Salvar configurações/i }));

    await waitFor(() => {
      expect(screen.getByText("Configurações salvas com sucesso!")).toBeTruthy();
    });

    expect(dbMock.upsertCalls).toHaveLength(2);
    expect(dbMock.upsertCalls[1]).not.toHaveProperty("sound_volume");
    expect(localStorage.getItem("universus_audio_settings:user-1")).toContain('"sound_volume":80');
  });
});
