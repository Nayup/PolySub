import { getApi } from "./api.js";
import { mergeAppearance, mergeSettings } from "../core/constants.js";
import { MSG, STORAGE_KEYS, STORAGE_OPS } from "../core/messages.js";
import { sendRuntimeMessage } from "./messaging.js";

export function getStorageKeys(keys, api = getApi(), { strict = false } = {}) {
  return new Promise((resolve, reject) => {
    const fail = (err) => strict ? reject(err) : resolve({});
    try {
      if (!api?.storage?.local?.get) {
        fail(new Error("Storage unavailable"));
        return;
      }
      if (api.storage.local.get.length <= 1) {
        Promise.resolve(api.storage.local.get(keys))
          .then((res) => resolve(res || {}))
          .catch(fail);
        return;
      }
      api.storage.local.get(keys, (res) => {
        if (api.runtime?.lastError) {
          fail(new Error(api.runtime.lastError.message));
          return;
        }
        resolve(res || {});
      });
    } catch (err) {
      fail(err);
    }
  });
}

export async function getSettings(api = getApi()) {
  const res = await getStorageKeys([STORAGE_KEYS.SETTINGS], api);
  return mergeSettings(res?.ltSettings);
}

export async function getAppearance(api = getApi()) {
  const res = await getStorageKeys([STORAGE_KEYS.APPEARANCE], api);
  return mergeAppearance(res?.ltAppearance);
}

export async function getSavedWords(api = getApi()) {
  const res = await getStorageKeys([STORAGE_KEYS.SAVED_WORDS], api);
  return Array.isArray(res?.ltSavedWords) ? res.ltSavedWords : [];
}

export async function getLyricsOffsets(api = getApi()) {
  const res = await getStorageKeys([STORAGE_KEYS.LYRICS_OFFSETS], api);
  return res?.ltLyricsOffsets && typeof res.ltLyricsOffsets === "object" ? res.ltLyricsOffsets : {};
}

export async function mutateStorage(key, op, payload, api = getApi()) {
  const res = await sendRuntimeMessage({ type: MSG.STORAGE_MUTATE, key, op, payload }, api);
  if (res?.success !== true || res.value == null) {
    throw new Error(res?.error || `NO_ACK (${key}.${op})`);
  }
  return res.value;
}

export function patchDubbing(fields, api = getApi(), secret) {
  return mutateStorage(STORAGE_KEYS.DUBBING, STORAGE_OPS.PATCH, { fields, secret }, api);
}

export function patchSettings(patch, api = getApi()) {
  return mutateStorage(STORAGE_KEYS.SETTINGS, STORAGE_OPS.PATCH, patch, api);
}

export function patchAppearance(patch, api = getApi()) {
  return mutateStorage(STORAGE_KEYS.APPEARANCE, STORAGE_OPS.PATCH, patch, api);
}

export function resetAppearance(api = getApi()) {
  return mutateStorage(STORAGE_KEYS.APPEARANCE, STORAGE_OPS.RESET, null, api);
}

export function migrateGlowV2(api = getApi()) {
  return mutateStorage(STORAGE_KEYS.APPEARANCE, STORAGE_OPS.MIGRATE_GLOW_V2, null, api);
}

export function appendSavedWord(entry, api = getApi()) {
  return mutateStorage(STORAGE_KEYS.SAVED_WORDS, STORAGE_OPS.APPEND, entry, api);
}

export function deleteSavedWord(word, savedAt, api = getApi()) {
  return mutateStorage(STORAGE_KEYS.SAVED_WORDS, STORAGE_OPS.DELETE, { word, savedAt }, api);
}

export function clearSavedWords(api = getApi()) {
  return mutateStorage(STORAGE_KEYS.SAVED_WORDS, STORAGE_OPS.CLEAR, null, api);
}

export function setLyricsOffset(videoId, offsetMs, api = getApi()) {
  return mutateStorage(STORAGE_KEYS.LYRICS_OFFSETS, STORAGE_OPS.SET_OFFSET, { videoId, offsetMs }, api);
}

export function importBackup(backup, expected, api = getApi()) {
  return mutateStorage(STORAGE_KEYS.BACKUP_IMPORT, STORAGE_OPS.IMPORT_BACKUP, { backup, expected }, api);
}

export function onStorageChanged(handler, api = getApi()) {
  if (!api?.storage?.onChanged?.addListener) return () => {};
  const wrapped = (changes, areaName) => {
    if (areaName !== "local") return;
    handler(changes);
  };
  api.storage.onChanged.addListener(wrapped);
  return () => {
    try {
      api.storage.onChanged.removeListener(wrapped);
    } catch {}
  };
}
