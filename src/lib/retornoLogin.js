// src/lib/retornoLogin.js
//
// URL publica oficial do app (usada para QR Codes e links de convite)
// e controle do destino de retorno apos login ou cadastro.

export const URL_SITE_OFICIAL = (
  import.meta.env.VITE_SITE_URL || "https://universusapp.com.br"
).replace(/\/+$/, "");

export const CHAVE_RETORNO_LOGIN = "universus_retorno_login";

export function obterDestinoSeguro(destino) {
  if (
    typeof destino === "string" &&
    (destino === "/dashboard" || destino.startsWith("/dashboard/")) &&
    !destino.startsWith("//")
  ) {
    return destino;
  }

  return "/dashboard";
}

export function caminhoDaLocalizacao(location) {
  if (!location?.pathname) return null;

  return `${location.pathname}${location.search ?? ""}${location.hash ?? ""}`;
}

export function linkEntradaSala(codigo) {
  const limpo = (codigo ?? "").trim().toUpperCase();
  return `${URL_SITE_OFICIAL}/dashboard/entrar-sala?codigo=${encodeURIComponent(limpo)}`;
}
