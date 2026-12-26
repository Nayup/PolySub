import { dubbingPatch, mergeDubbing } from "./dubbing.js";
import {
  DEFAULT_APPEARANCE,
  DEFAULT_SETTINGS,
  DEFAULT_SHORTCUTS,
  SECRET_SETTING_KEYS,
  validatedFields,
  validateProviderSettings,
  mergeAppearance,
  mergeSettings
} from "./constants.js";

export function stripSecretSettings(settings) {
  const out = { ...(settings || {}) };
  SECRET_SETTING_KEYS.forEach((k) => {
    delete out[k];
  });
  return out;
}

export function sanitizeSavedWordEntry(entry) {
  if (!entry || typeof entry !== "object" || typeof entry.word !== "string" || !entry.word.trim()) {
    throw new Error("Invalid saved word entry");
  }
  return {
    word: String(entry.word).trim().slice(0, 200),
    meaning: String(entry.meaning || "").trim().slice(0, 500),
    phonetic: String(entry.phonetic || "").trim().slice(0, 200),
    sentence: String(entry.sentence || "").trim().slice(0, 1000),
    lang: typeof entry.lang === "string" ? entry.lang.trim().slice(0, 20) : "",
    videoUrl: typeof entry.videoUrl === "string" && /^https?:\/\//i.test(entry.videoUrl) ? entry.videoUrl.slice(0, 500) : "",
    timeSec: typeof entry.timeSec === "number" && Number.isFinite(entry.timeSec) ? Math.max(0, Math.floor(entry.timeSec)) : null,
    savedAt: typeof entry.savedAt === "number" && Number.isFinite(entry.savedAt) ? entry.savedAt : Date.now()
  };
}

function requireRecord(val) {
  if (!val || typeof val !== "object" || Array.isArray(val)) throw new Error("Expected a backup object");
}

function matchesFieldType(value, sample) {
  if (sample === null) return value === null || Number.isFinite(value);
  if (typeof sample === "number") return Number.isFinite(value);
  return typeof value === typeof sample;
}

function readPatch(value, defaults) {
  requireRecord(value);
  const patch = {};
  for (const [key, sample] of Object.entries(defaults)) {
    if (!Object.hasOwn(value, key)) continue;
    const val = value[key];
    if (key === "shortcuts") {
      const shortcuts = readPatch(val, DEFAULT_SHORTCUTS);
      for (const k of Object.keys(shortcuts)) {
        if (shortcuts[k].trim().length !== 1) throw new Error("Invalid shortcut");
        shortcuts[k] = shortcuts[k].trim().toLowerCase();
      }
      if (Object.keys(shortcuts).length) patch.shortcuts = shortcuts;
    } else if (matchesFieldType(val, sample)) {
      patch[key] = val;
    } else {
      throw new Error(`Invalid backup field: ${key}`);
    }
  }
  return patch;
}

// Keep patches sparse. Missing fields (including keys) must survive an import.
export function sanitizeImportedBackup(raw) {
  requireRecord(raw);
  const clean = {};
  for (const [group, defaults] of [["ltSettings", DEFAULT_SETTINGS], ["ltAppearance", DEFAULT_APPEARANCE]]) {
    if (!Object.hasOwn(raw, group)) continue;
    const patch = validatedFields(readPatch(raw[group], defaults), defaults);
    // Restoring an old file must not grant new permission to send data off-device.
    if (patch.allowCloudForLocal) delete patch.allowCloudForLocal;
    if (group === "ltSettings") validateProviderSettings(patch);
    if (Object.keys(patch).length) clean[group] = patch;
  }
  if (Object.hasOwn(raw, "ltDubbing")) {
    const patch = dubbingPatch(raw.ltDubbing);
    if (Object.keys(patch).length) clean.ltDubbing = patch;
  }
  if (Object.hasOwn(raw, "ltSavedWords")) {
    const rows = raw.ltSavedWords;
    if (!Array.isArray(rows) || rows.length > 5000) throw new Error("Invalid word list");
    clean.ltSavedWords = rows.filter((row) => typeof row?.word === "string" && row.word.trim())
      .map(sanitizeSavedWordEntry);
    if (rows.length && !clean.ltSavedWords.length) throw new Error("No valid words");
  }
  if (Object.hasOwn(raw, "ltLyricsOffsets")) {
    requireRecord(raw.ltLyricsOffsets);
    const entries = Object.entries(raw.ltLyricsOffsets);
    if (entries.length > 300 || entries.some(([id, ms]) => !id.trim() || id.length > 200 || !Number.isFinite(ms))) {
      throw new Error("Invalid offsets");
    }
    clean.ltLyricsOffsets = Object.fromEntries(entries.map(([id, ms]) => [id, Math.round(ms)]));
  }
  if (!Object.keys(clean).length) throw new Error("No valid PolySub backup keys found");
  return clean;
}

export function planBackupImport(clean, current) {
  const next = { ...clean };
  const recovery = {};
  if (clean.ltSettings) {
    const before = mergeSettings(current.ltSettings);
    const shortcuts = { ...before.shortcuts, ...clean.ltSettings.shortcuts };
    next.ltSettings = mergeSettings({ ...before, ...clean.ltSettings, shortcuts });
    recovery.ltSettings = Object.fromEntries(Object.keys(clean.ltSettings).map((k) => [k, before[k]]));
    if (clean.ltSettings.shortcuts) {
      recovery.ltSettings.shortcuts = Object.fromEntries(
        Object.keys(clean.ltSettings.shortcuts).map((k) => [k, before.shortcuts[k]])
      );
    }
  }
  if (clean.ltDubbing) {
    const before = mergeDubbing(current.ltDubbing);
    next.ltDubbing = mergeDubbing({ ...before, ...clean.ltDubbing });
    recovery.ltDubbing = Object.fromEntries(Object.keys(clean.ltDubbing).map(k => [k, before[k]]));
  }
  if (clean.ltAppearance) {
    const before = mergeAppearance(current.ltAppearance);
    const patch = { ...clean.ltAppearance };
    if (patch.displayMode !== undefined) {
      const legacy = mergeAppearance(patch);
      patch.showOrig = legacy.showOrig;
      patch.showTrans = legacy.showTrans;
    }
    next.ltAppearance = mergeAppearance({ ...before, ...patch });
    recovery.ltAppearance = Object.fromEntries(Object.keys(patch).map((k) => [k, before[k]]));
  }
  if (clean.ltSavedWords) recovery.ltSavedWords = current.ltSavedWords || [];
  if (clean.ltLyricsOffsets) recovery.ltLyricsOffsets = current.ltLyricsOffsets || {};
  return { next, recovery };
}
