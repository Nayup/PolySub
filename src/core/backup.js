import {
  DEFAULT_APPEARANCE,
  DEFAULT_SETTINGS,
  DEFAULT_SHORTCUTS,
  SECRET_SETTING_KEYS,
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

export function sanitizeImportedBackup(rawData) {
  if (!rawData || typeof rawData !== "object" || Array.isArray(rawData)) {
    throw new Error("Backup must be a JSON object");
  }
  const clean = {};

  if (rawData.ltSettings && typeof rawData.ltSettings === "object" && !Array.isArray(rawData.ltSettings)) {
    const next = {};
    Object.keys(DEFAULT_SETTINGS).forEach((k) => {
      if (Object.prototype.hasOwnProperty.call(rawData.ltSettings, k)) {
        const val = rawData.ltSettings[k];
        if (k === "shortcuts") {
          if (val && typeof val === "object" && !Array.isArray(val)) {
            const sc = { ...DEFAULT_SHORTCUTS };
            Object.keys(DEFAULT_SHORTCUTS).forEach((sk) => {
              if (typeof val[sk] === "string" && val[sk].trim().length === 1) {
                sc[sk] = val[sk].trim().toLowerCase();
              }
            });
            next.shortcuts = sc;
          }
        } else if (typeof DEFAULT_SETTINGS[k] === "boolean") {
          if (typeof val === "boolean") next[k] = val;
        } else if (typeof DEFAULT_SETTINGS[k] === "number") {
          if (typeof val === "number" && Number.isFinite(val)) next[k] = val;
        } else if (typeof val === "string") {
          next[k] = val;
        }
      }
    });
    clean.ltSettings = mergeSettings(next);
  }

  if (rawData.ltAppearance && typeof rawData.ltAppearance === "object" && !Array.isArray(rawData.ltAppearance)) {
    const nextApp = {};
    Object.keys(DEFAULT_APPEARANCE).forEach((k) => {
      if (Object.prototype.hasOwnProperty.call(rawData.ltAppearance, k)) {
        const val = rawData.ltAppearance[k];
        if (k === "posX" || k === "posY") {
          if (val === null || (typeof val === "number" && Number.isFinite(val))) nextApp[k] = val;
        } else if (typeof DEFAULT_APPEARANCE[k] === "boolean") {
          if (typeof val === "boolean") nextApp[k] = val;
        } else if (typeof DEFAULT_APPEARANCE[k] === "number") {
          if (typeof val === "number" && Number.isFinite(val)) nextApp[k] = val;
        } else if (typeof val === "string") {
          nextApp[k] = val;
        }
      }
    });
    clean.ltAppearance = mergeAppearance(nextApp);
  }

  if (Array.isArray(rawData.ltSavedWords)) {
    clean.ltSavedWords = rawData.ltSavedWords
      .filter((x) => x && typeof x === "object" && typeof x.word === "string" && x.word.trim())
      .slice(0, 5000)
      .map((x) => ({
        word: String(x.word).trim().slice(0, 200),
        meaning: String(x.meaning || "").trim().slice(0, 500),
        phonetic: String(x.phonetic || "").trim().slice(0, 200),
        sentence: String(x.sentence || "").trim().slice(0, 1000),
        lang: typeof x.lang === "string" ? x.lang.trim().slice(0, 20) : "",
        videoUrl: typeof x.videoUrl === "string" && /^https?:\/\//i.test(x.videoUrl) ? x.videoUrl.slice(0, 500) : "",
        timeSec: typeof x.timeSec === "number" && Number.isFinite(x.timeSec) ? Math.max(0, Math.floor(x.timeSec)) : null,
        savedAt: typeof x.savedAt === "number" && Number.isFinite(x.savedAt) ? x.savedAt : Date.now()
      }));
  }

  if (rawData.ltLyricsOffsets && typeof rawData.ltLyricsOffsets === "object" && !Array.isArray(rawData.ltLyricsOffsets)) {
    const offs = {};
    Object.entries(rawData.ltLyricsOffsets).slice(0, 300).forEach(([k, v]) => {
      if (typeof k === "string" && k.length <= 200 && typeof v === "number" && Number.isFinite(v)) {
        offs[k] = Math.round(v);
      }
    });
    clean.ltLyricsOffsets = offs;
  }

  if (Object.keys(clean).length === 0) {
    throw new Error("No valid PolySub backup keys found");
  }
  return clean;
}
