// Avatar composition and validation, independent from React.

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

export const DEFAULT_AVATAR = {
  gender: "male",
  ...PRESETS[0].equipped,
};

export function sanitizeAvatar(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const gender = GENDERS.some((item) => item.id === source.gender)
    ? source.gender
    : DEFAULT_AVATAR.gender;

  const avatar = { gender };

  for (const slot of SLOTS) {
    const item = ITEMS[source[slot]];
    const valid = item && item.slot === slot && isAvailableFor(item, gender);

    if (valid) {
      avatar[slot] = item.id;
    } else if (REQUIRED_SLOTS.includes(slot)) {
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

export function preloadAvatarAssets() {
  const urls = new Set();

  for (const item of Object.values(ITEMS)) {
    for (const { id } of GENDERS) urls.add(srcFor(item, id));
  }

  urls.forEach((url) => {
    const image = new Image();
    image.src = url;
  });
}
