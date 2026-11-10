// Lógica pura do avatar (sem React): estado padrão, validação, camadas.
//
// Forma do avatar:
//   { gender: "male" | "female", outfit: id, helmet: id, hair: id | null, accessory: id | null }

import {
  GENDERS,
  ITEMS,
  PRESETS,
  REQUIRED_SLOTS,
  OPTIONAL_SLOTS,
  SLOT_Z,
  isAvailableFor,
  itemsFor,
  srcFor,
} from "./catalog.js";

const SLOTS = [...REQUIRED_SLOTS, ...OPTIONAL_SLOTS];

// Avatar inicial: o kit "Explorador" (igual ao modelo-base).
export const DEFAULT_AVATAR = {
  gender: "male",
  ...PRESETS[0].equipped,
};

// Garante que um avatar (ex.: lido do localStorage) só use itens que existem,
// pertencem ao slot certo e estão disponíveis para o gênero. O que estiver
// inválido volta ao padrão (obrigatórios) ou fica vazio (opcionais).
export function sanitizeAvatar(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const gender = GENDERS.some((g) => g.id === source.gender)
    ? source.gender
    : DEFAULT_AVATAR.gender;

  const avatar = { gender };
  for (const slot of SLOTS) {
    const item = ITEMS[source[slot]];
    const valid = item && item.slot === slot && isAvailableFor(item, gender);

    if (valid) {
      avatar[slot] = item.id;
    } else if (REQUIRED_SLOTS.includes(slot)) {
      // Padrão se estiver disponível; senão o primeiro item disponível.
      const fallback = ITEMS[DEFAULT_AVATAR[slot]];
      avatar[slot] =
        fallback && isAvailableFor(fallback, gender)
          ? fallback.id
          : itemsFor(slot, gender)[0].id;
    } else {
      avatar[slot] = null;
    }
  }
  return avatar;
}

export const equipItem = (avatar, slot, itemId) =>
  sanitizeAvatar({ ...avatar, [slot]: itemId });

export const applyPreset = (avatar, preset) =>
  sanitizeAvatar({ ...preset.equipped, gender: avatar.gender });

export const changeGender = (avatar, gender) =>
  sanitizeAvatar({ ...avatar, gender });

export const sameAvatar = (a, b) =>
  a.gender === b.gender && SLOTS.every((slot) => a[slot] === b[slot]);

// Lista de camadas a desenhar, da mais ao fundo para a mais à frente.
export function getLayers(avatar) {
  return SLOTS.map((slot) => ITEMS[avatar[slot]])
    .filter(Boolean)
    .map((item) => ({
      slot: item.slot,
      src: srcFor(item, avatar.gender),
      z: item.z ?? SLOT_Z[item.slot],
    }))
    .sort((a, b) => a.z - b.z);
}

// Pré-carrega todas as imagens para a troca de item ser instantânea (sem piscar).
export function preloadAvatarAssets() {
  const urls = new Set();
  for (const item of Object.values(ITEMS)) {
    for (const { id } of GENDERS) urls.add(srcFor(item, id));
  }
  urls.forEach((url) => {
    const img = new Image();
    img.src = url;
  });
}
