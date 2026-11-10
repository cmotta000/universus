import { DEFAULT_AVATAR, sanitizeAvatar } from "../avatar/avatar.js";

const LEGACY_FIELDS = ["modelo", "cabelo", "olhos", "nariz", "boca"];
const AVATAR_SLOTS = ["outfit", "helmet", "hair", "accessory"];

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isNewAvatarConfig(config) {
  if (!isObject(config)) return false;
  if (config.schemaVersion === 2) return true;

  return AVATAR_SLOTS.some((slot) => Object.hasOwn(config, slot));
}

export function isLegacyAvatarConfig(config) {
  if (!isObject(config) || isNewAvatarConfig(config)) return false;

  return (
    LEGACY_FIELDS.some((field) => Object.hasOwn(config, field)) ||
    (Object.hasOwn(config, "gender") && !AVATAR_SLOTS.some((slot) => Object.hasOwn(config, slot)))
  );
}

function legacyConfig(config) {
  return isObject(config?.legacy) ? config.legacy : config;
}

export function avatarConfigForEditor(config) {
  if (isNewAvatarConfig(config)) return sanitizeAvatar(config);

  const legacy = legacyConfig(config);
  const feminine = legacy?.modelo === "feminino" || legacy?.gender === "female";

  return sanitizeAvatar({
    ...DEFAULT_AVATAR,
    gender: feminine ? "female" : "male",
  });
}

export function avatarConfigForSave(avatar, previousConfig) {
  const previous = isObject(previousConfig) ? previousConfig : {};
  const preservedLegacy = Object.hasOwn(previous, "legacy")
    ? previous.legacy
    : isLegacyAvatarConfig(previous)
      ? previous
      : undefined;

  return {
    schemaVersion: 2,
    ...sanitizeAvatar(avatar),
    ...(preservedLegacy === undefined ? {} : { legacy: preservedLegacy }),
  };
}
