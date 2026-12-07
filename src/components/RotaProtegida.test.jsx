// Regressao: trocar de aba (SIGNED_IN repetido pelo supabase-js) ou a
// renovacao do token (TOKEN_REFRESHED) desmontava a pagina protegida e o
// professor perdia o que estava digitando em Criar Quiz.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ ouvinte: null }));

vi.mock("../lib/supabaseClient", () => ({
  supabase: {
    auth: {
      onAuthStateChange: (cb) => {
        auth.ouvinte = cb;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: { id: "u1", role: "professor", name: "Prof" }, error: null }),
        }),
      }),
    }),
  },
}));

import { PerfilProvider } from "../hooks/usePerfil";
import RotaProtegida from "./RotaProtegida";

function Formulario() {
  return <input aria-label="titulo" defaultValue="" />;
}

function montar() {
  return render(
    <MemoryRouter>
      <PerfilProvider>
        <RotaProtegida papel="professor">
          <Formulario />
        </RotaProtegida>
      </PerfilProvider>
    </MemoryRouter>
  );
}

const sessao = (id) => ({ user: { id } });

beforeEach(() => {
  auth.ouvinte = null;
});

afterEach(cleanup);

describe("RotaProtegida + PerfilProvider", () => {
  it("nao desmonta a pagina quando a sessao e renovada ou a aba volta ao foco", async () => {
    montar();

    act(() => auth.ouvinte("INITIAL_SESSION", sessao("u1")));
    const campo = await screen.findByLabelText("titulo");
    fireEvent.change(campo, { target: { value: "Frações" } });

    for (const evento of ["TOKEN_REFRESHED", "SIGNED_IN", "TOKEN_REFRESHED"]) {
      act(() => auth.ouvinte(evento, sessao("u1")));
      expect(screen.queryByText("Carregando...")).toBeNull();
    }

    // Mesmo elemento, mesmo valor: nada foi desmontado.
    expect(screen.getByLabelText("titulo")).toBe(campo);
    expect(campo.value).toBe("Frações");
  });

  it("abre a pagina na volta do login Google (INITIAL_SESSION + SIGNED_IN juntos)", async () => {
    montar();

    // O supabase-js le a sessao da URL e emite os dois eventos no mesmo
    // instante. O segundo cancelava o carregamento agendado pelo primeiro
    // e a tela ficava em "Carregando..." ate recarregar.
    act(() => {
      auth.ouvinte("INITIAL_SESSION", sessao("u1"));
      auth.ouvinte("SIGNED_IN", sessao("u1"));
    });

    expect(await screen.findByLabelText("titulo")).toBeTruthy();
    expect(screen.queryByText("Carregando...")).toBeNull();
  });

  it("carrega de novo quando o usuario muda", async () => {
    montar();

    act(() => auth.ouvinte("INITIAL_SESSION", sessao("u1")));
    await screen.findByLabelText("titulo");

    act(() => auth.ouvinte("SIGNED_IN", sessao("u2")));
    expect(screen.getByText("Carregando...")).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText("titulo")).toBeTruthy());
  });
});
