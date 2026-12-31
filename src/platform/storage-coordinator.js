import { getApi } from "./api.js";
import {
  DEFAULT_APPEARANCE,
  DEFAULT_SETTINGS,
  DEFAULT_SHORTCUTS,
  SHARED_STORAGE_KEYS,
  validateProviderSettings,
  validatedFields,
  mergeAppearance,
  mergeSettings
} from "../core/constants.js";
import {
  CONTENT_APPEARANCE_ALLOWLIST,
  CONTENT_SETTINGS_ALLOWLIST,
  STORAGE_KEYS,
  STORAGE_OPS
} from "../core/messages.js";
import { planBackupImport, sanitizeImportedBackup, sanitizeSavedWordEntry } from "../core/backup.js";
import {
  isAllowedExtensionSender,
  isExtensionPageSender,
  isSupportedContentSender
} from "./sender-auth.js";

import { dubbingPatch, mergeDubbing, CLOUD_VOICES } from "../core/dubbing.js";

export { sanitizeSavedWordEntry };

export function pickValidatedSettingsPatch(patch, isExtPage) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    throw new Error("Invalid settings patch");
  }
  const out = {};
  for (const k of Object.keys(patch)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, k)) {
      throw new Error(`Disallowed settings field: ${k}`);
    }
    if (!isExtPage && !CONTENT_SETTINGS_ALLOWLIST.has(k)) {
      throw new Error(`Unauthorized settings field for content script: ${k}`);
    }
    const val = patch[k];
    if (k === "shortcuts") {
      if (!val || typeof val !== "object" || Array.isArray(val)) throw new Error("Invalid shortcuts");
      const sc = { ...DEFAULT_SHORTCUTS };
      for (const sk of Object.keys(DEFAULT_SHORTCUTS)) {
        if (typeof val[sk] === "string" && val[sk].trim().length === 1) {
          sc[sk] = val[sk].trim().toLowerCase();
        }
      }
      out.shortcuts = sc;
    } else if (typeof DEFAULT_SETTINGS[k] === "boolean") {
      if (typeof val !== "boolean") throw new Error(`Invalid boolean for ${k}`);
      out[k] = val;
    } else if (typeof DEFAULT_SETTINGS[k] === "number") {
      if (typeof val !== "number" || !Number.isFinite(val)) throw new Error(`Invalid number for ${k}`);
      out[k] = val;
    } else if (typeof val === "string") {
      out[k] = val;
    } else {
      throw new Error(`Invalid value for ${k}`);
    }
  }
  validatedFields(out, DEFAULT_SETTINGS);
  validateProviderSettings(out);
  return out;
}

export function pickValidatedAppearancePatch(patch, isExtPage) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    throw new Error("Invalid appearance patch");
  }
  const out = {};
  for (const k of Object.keys(patch)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_APPEARANCE, k)) {
      throw new Error(`Disallowed appearance field: ${k}`);
    }
    if (!isExtPage && !CONTENT_APPEARANCE_ALLOWLIST.has(k)) {
      throw new Error(`Unauthorized appearance field for content script: ${k}`);
    }
    const val = patch[k];
    if (k === "posX" || k === "posY") {
      if (val !== null && (typeof val !== "number" || !Number.isFinite(val))) {
        throw new Error(`Invalid coordinate for ${k}`);
      }
      out[k] = val;
    } else if (typeof DEFAULT_APPEARANCE[k] === "boolean") {
      if (typeof val !== "boolean") throw new Error(`Invalid boolean for ${k}`);
      out[k] = val;
    } else if (typeof DEFAULT_APPEARANCE[k] === "number") {
      if (typeof val !== "number" || !Number.isFinite(val)) throw new Error(`Invalid number for ${k}`);
      out[k] = val;
    } else if (typeof val === "string") {
      out[k] = val;
    } else {
      throw new Error(`Invalid value for ${k}`);
    }
  }
  return out;
}


export function createStorageCoordinator(api = getApi()) {
  const storageKeyQueues = new Map();

  function enqueueStorageKey(key, task) {
    const prev = storageKeyQueues.get(key) || Promise.resolve();
    const next = prev.catch(() => {}).then(task);
    storageKeyQueues.set(key, next);
    return next;
  }

  function enqueueAllStorageKeys(task) {
    const pending = SHARED_STORAGE_KEYS.map((k) => (storageKeyQueues.get(k) || Promise.resolve()).catch(() => {}));
    const next = Promise.all(pending).then(task);
    SHARED_STORAGE_KEYS.forEach((k) => storageKeyQueues.set(k, next));
    return next;
  }

  async function handleStorageMutate(request, sender) {
    if (!isAllowedExtensionSender(sender, api)) {
      throw new Error("Unauthorized storage mutation");
    }
    const isExtPage = isExtensionPageSender(sender, api);
    const isContent = !isExtPage && isSupportedContentSender(sender, api);
    if (!isExtPage && !isContent) {
      throw new Error("Unauthorized storage mutation sender");
    }

    const { key, op, payload } = request || {};

    if (key === STORAGE_KEYS.DUBBING) {
      if (!isExtPage || op !== STORAGE_OPS.PATCH) throw new Error("Unauthorized dubbing settings");
      const fields = dubbingPatch(payload?.fields);
      return enqueueStorageKey(key, async () => {
        const current = await api.storage.local.get(key);
        const next = mergeDubbing({ ...mergeDubbing(current[key]), ...fields });
        if (payload.secret !== undefined) {
          if (!CLOUD_VOICES.includes(fields.provider) || typeof payload.secret !== "string" ||
              payload.secret.length > 512 || /[\r\n]/.test(payload.secret)) throw new Error("dub_invalid");
          const id = "ttsKey:" + fields.provider;
          if (payload.secret.trim()) await api.storage.session.set({ [id]: payload.secret.trim() });
          else await api.storage.session.remove(id);
        }
        await api.storage.local.set({ [key]: next });
        return next;
      });
    }

    if (key === STORAGE_KEYS.SETTINGS) {
      if (op !== STORAGE_OPS.PATCH) throw new Error("Unsupported ltSettings op");
      const validated = pickValidatedSettingsPatch(payload, isExtPage);
      return enqueueStorageKey(STORAGE_KEYS.SETTINGS, async () => {
        const res = await api.storage.local.get(STORAGE_KEYS.SETTINGS);
        const current = mergeSettings(res?.ltSettings);
        const next = mergeSettings({ ...current, ...validated });
        await api.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
        return next;
      });
    }

    if (key === STORAGE_KEYS.APPEARANCE) {
      if (op === STORAGE_OPS.RESET) {
        if (!isExtPage) throw new Error("Unauthorized appearance reset");
        return enqueueStorageKey(STORAGE_KEYS.APPEARANCE, async () => {
          const next = mergeAppearance(null);
          await api.storage.local.set({ [STORAGE_KEYS.APPEARANCE]: next });
          return next;
        });
      }
      if (op === STORAGE_OPS.MIGRATE_GLOW_V2) {
        return enqueueStorageKey(STORAGE_KEYS.APPEARANCE, async () => {
          const { ltAppearance: stored, ltSettings } = await api.storage.local.get([STORAGE_KEYS.APPEARANCE, STORAGE_KEYS.SETTINGS]);
          const next = mergeAppearance(stored);
          if (typeof stored?.showPhonetic !== "boolean" && typeof ltSettings?.showPhonetic === "boolean") {
            next.showPhonetic = ltSettings.showPhonetic;
          }
          if (stored?.appearanceVersion !== next.appearanceVersion || !stored.glowV2Migrated) {
            await api.storage.local.set({ [STORAGE_KEYS.APPEARANCE]: next });
          }
          return next;
        });
      }
      if (op === STORAGE_OPS.PATCH) {
        const validated = validatedFields(pickValidatedAppearancePatch(payload, isExtPage), DEFAULT_APPEARANCE);
        return enqueueStorageKey(STORAGE_KEYS.APPEARANCE, async () => {
          const res = await api.storage.local.get([STORAGE_KEYS.APPEARANCE, STORAGE_KEYS.SETTINGS]);
          const current = mergeAppearance(res?.ltAppearance);
          if (typeof res?.ltAppearance?.showPhonetic !== "boolean" && typeof res?.ltSettings?.showPhonetic === "boolean") {
            current.showPhonetic = res.ltSettings.showPhonetic;
          }
          const next = mergeAppearance({ ...current, ...validated });
          await api.storage.local.set({ [STORAGE_KEYS.APPEARANCE]: next });
          return next;
        });
      }
      throw new Error("Unsupported ltAppearance op");
    }

    if (key === STORAGE_KEYS.SAVED_WORDS) {
      if (op === STORAGE_OPS.APPEND) {
        const clean = sanitizeSavedWordEntry(payload);
        return enqueueStorageKey(STORAGE_KEYS.SAVED_WORDS, async () => {
          const res = await api.storage.local.get(STORAGE_KEYS.SAVED_WORDS);
          const list = Array.isArray(res?.ltSavedWords) ? [...res.ltSavedWords] : [];
          if (!list.some((item) => String(item?.word || "").toLowerCase() === clean.word.toLowerCase())) {
            if (list.length >= 5000) throw new Error("VOCAB_FULL");
            const local = api.storage.local;
            if (local.QUOTA_BYTES && local.getBytesInUse) {
              const used = await local.getBytesInUse(null);
              const overhead = !res.ltSavedWords ? STORAGE_KEYS.SAVED_WORDS.length + 2 : Number(list.length > 0);
              const bytes = new TextEncoder().encode(JSON.stringify(clean)).byteLength;
              if (used + bytes + overhead > local.QUOTA_BYTES) throw new Error("STORAGE_QUOTA");
            }
            list.unshift(clean);
            await api.storage.local.set({ [STORAGE_KEYS.SAVED_WORDS]: list });
          }
          return { saved: true };
        });
      }
      if (op === STORAGE_OPS.DELETE) {
        const targetWord = String(payload?.word || "").trim().toLowerCase();
        if (!targetWord) throw new Error("Invalid vocab delete payload");
        const targetSavedAt = payload?.savedAt;
        return enqueueStorageKey(STORAGE_KEYS.SAVED_WORDS, async () => {
          const res = await api.storage.local.get(STORAGE_KEYS.SAVED_WORDS);
          const list = Array.isArray(res?.ltSavedWords) ? [...res.ltSavedWords] : [];
          const idx = list.findIndex(
            (item) =>
              String(item?.word || "").toLowerCase() === targetWord &&
              (targetSavedAt === undefined || item?.savedAt === targetSavedAt)
          );
          if (idx !== -1) {
            list.splice(idx, 1);
            await api.storage.local.set({ [STORAGE_KEYS.SAVED_WORDS]: list });
          }
          return list;
        });
      }
      if (op === STORAGE_OPS.CLEAR) {
        if (!isExtPage) throw new Error("Unauthorized vocab clear");
        return enqueueStorageKey(STORAGE_KEYS.SAVED_WORDS, async () => {
          await api.storage.local.set({ [STORAGE_KEYS.SAVED_WORDS]: [] });
          return [];
        });
      }
      throw new Error("Unsupported ltSavedWords op");
    }

    if (key === STORAGE_KEYS.LYRICS_OFFSETS) {
      if (op !== STORAGE_OPS.SET_OFFSET) throw new Error("Unsupported ltLyricsOffsets op");
      const videoId = typeof payload?.videoId === "string" ? payload.videoId.trim().slice(0, 200) : "";
      const offsetMs = Number(payload?.offsetMs);
      if (!videoId || !Number.isFinite(offsetMs)) throw new Error("Invalid lyrics offset payload");
      const rounded = Math.round(offsetMs);
      return enqueueStorageKey(STORAGE_KEYS.LYRICS_OFFSETS, async () => {
        const res = await api.storage.local.get(STORAGE_KEYS.LYRICS_OFFSETS);
        const map = res?.ltLyricsOffsets && typeof res.ltLyricsOffsets === "object" ? { ...res.ltLyricsOffsets } : {};
        // An explicit zero disables intro compensation for this video on reload.
        delete map[videoId];
        if (payload.offsetMs !== null) map[videoId] = rounded;
        const keys = Object.keys(map);
        if (keys.length > 250) delete map[keys[0]];
        await api.storage.local.set({ [STORAGE_KEYS.LYRICS_OFFSETS]: map });
        return map;
      });
    }

    if (key === STORAGE_KEYS.BACKUP_IMPORT) {
      if (!isExtPage || op !== STORAGE_OPS.IMPORT_BACKUP) throw new Error("Unauthorized backup import");
      const clean = sanitizeImportedBackup(payload?.backup);
      return enqueueAllStorageKeys(async () => {
        const keys = Object.keys(clean);
        const current = await api.storage.local.get(keys);
        if (!payload.expected || keys.some((key) => JSON.stringify(current[key]) !== JSON.stringify(payload.expected[key]))) {
          throw new Error("BACKUP_CHANGED");
        }
        const { next, recovery } = planBackupImport(clean, current);
        // One storage write, so quota failure cannot leave a partial restore.
        await api.storage.local.set({ ...next, [STORAGE_KEYS.BACKUP_RECOVERY]: recovery });
        return true;
      });
    }

    throw new Error(`Disallowed storage key: ${String(key)}`);
  }

  return {
    publishCacheClear: () => enqueueStorageKey("ltCacheRevision", () => api.storage.local.set({ ltCacheRevision: Date.now() })),
    handleStorageMutate,
    enqueueStorageKey,
    enqueueAllStorageKeys
  };
}
