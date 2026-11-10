import { useState } from "react";
import {
  DEFAULT_AVATAR,
  applyPreset,
  changeGender,
  equipItem,
  sameAvatar,
} from "./avatar.js";
import { loadAvatar, saveAvatar } from "./storage.js";

// Estado do avatar na tela de personalização.
//   avatar  = o que está sendo editado agora
//   saved   = o que está salvo
//   status  = "idle" | "saved" | "error" (resultado do último clique em Salvar)
export function useAvatar() {
  const [initial] = useState(() => loadAvatar() ?? DEFAULT_AVATAR);
  const [avatar, setAvatar] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [status, setStatus] = useState("idle");

  const update = (change) => {
    setAvatar((current) => change(current));
    setStatus("idle");
  };

  return {
    avatar,
    dirty: !sameAvatar(avatar, saved),
    status,
    equip: (slot, itemId) => update((a) => equipItem(a, slot, itemId)),
    selectPreset: (preset) => update((a) => applyPreset(a, preset)),
    setGender: (gender) => update((a) => changeGender(a, gender)),
    // Redefinir volta ao avatar padrão (não apaga o que já foi salvo).
    reset: () => update(() => DEFAULT_AVATAR),
    save: () => {
      const ok = saveAvatar(avatar);
      if (ok) setSaved(avatar);
      setStatus(ok ? "saved" : "error");
    },
  };
}
