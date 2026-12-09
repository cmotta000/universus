// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import EscolherApelido from "./EscolherApelido";

afterEach(cleanup);

describe("EscolherApelido", () => {
  it("vem com o ultimo apelido e envia ja sem espacos sobrando", async () => {
    const aoConfirmar = vi.fn().mockResolvedValue();
    render(<EscolherApelido sugerido="Fênix" aoConfirmar={aoConfirmar} />);

    const campo = screen.getByLabelText("Apelido");
    expect(campo.value).toBe("Fênix");

    fireEvent.change(campo, { target: { value: "  Fênix   Azul " } });
    fireEvent.click(screen.getByRole("button", { name: "Começar o quiz" }));

    await waitFor(() => expect(aoConfirmar).toHaveBeenCalledWith("Fênix Azul"));
  });

  it("nao deixa enviar curto demais e mostra o erro do banco", async () => {
    const aoConfirmar = vi.fn().mockRejectedValue(new Error("Alguem nesse quiz ja usa esse apelido."));
    render(<EscolherApelido aoConfirmar={aoConfirmar} />);

    const botao = screen.getByRole("button", { name: "Começar o quiz" });
    fireEvent.change(screen.getByLabelText("Apelido"), { target: { value: "x" } });
    expect(botao.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("Apelido"), { target: { value: "Coruja" } });
    fireEvent.click(botao);

    expect(await screen.findByText(/ja usa esse apelido/)).toBeTruthy();
  });
});
