// Persistência do avatar. Por enquanto usa o localStorage do navegador.
//
// Ao conectar ao backend do Universus, só este arquivo precisa mudar
// (trocar por chamadas à API). O resto do módulo continua igual.

import { sanitizeAvatar } from "./avatar.js";

const STORAGE_KEY = "universus:avatar:v1";

// Retorna o avatar salvo (já validado) ou null se não houver nada salvo.
export function loadAvatar() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? sanitizeAvatar(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

// Retorna true se salvou, false se o navegador bloqueou o armazenamento.
export function saveAvatar(avatar) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(avatar));
    return true;
  } catch {
    return false;
  }
}
