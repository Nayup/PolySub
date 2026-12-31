export const TARGET_LANGS = [
  { code: "vi", label: "Tiếng Việt", nameVi: "Tiếng Việt" },
  { code: "en", label: "English", nameVi: "Tiếng Anh" },
  { code: "ja", label: "日本語", nameVi: "Tiếng Nhật" },
  { code: "ko", label: "한국어", nameVi: "Tiếng Hàn" },
  { code: "zh-CN", label: "简体中文", nameVi: "Tiếng Trung" },
  { code: "fr", label: "Français", nameVi: "Tiếng Pháp" },
  { code: "de", label: "Deutsch", nameVi: "Tiếng Đức" }
];

export const LANG_NAMES = {};
export const LANG_LABELS = {};
TARGET_LANGS.forEach((l) => {
  LANG_NAMES[l.code] = l.nameVi;
  LANG_LABELS[l.code] = l.label;
});

export const DEFAULT_SHORTCUTS = {
  prev: "a",
  replay: "s",
  next: "d",
  loop: "r",
  loopStart: "q",
  loopEnd: "e"
};

export const DEFAULT_SETTINGS = {
  enabled: true,
  uiLang: "vi",
  provider: "google",
  fallbackProvider: "auto",
  allowCloudForLocal: false,
  targetLang: "vi",
  theme: "starlight",
  autoHideYtSubs: true,
  mergeShortSubs: true,
  slidingWindowTranslate: true,
  showPhonetic: false,
  enableSponsorBlock: false,
  enableShortcuts: true,
  shortcuts: { ...DEFAULT_SHORTCUTS },
  defaultAutoPause: false,
  loopDelayMs: 1000,
  loopCount: 0,
  translationStyle: "natural",
  customPrompt: "",
  mymemoryEmail: "",
  geminiKey: "",
  geminiModel: "gemini-2.5-flash",
  groqKey: "",
  groqModel: "llama-3.3-70b-versatile",
  ollamaUrl: "http://localhost:11434",
  ollamaModel: "qwen2.5:7b",
  customUrl: "https://openrouter.ai/api/v1/chat/completions",
  customKey: "",
  customModel: "google/gemini-2.0-flash-exp:free",
  whisperMode: "groq",
  whisperLang: "auto",
  whisperLocalUrl: "http://localhost:8000/v1/audio/transcriptions",
  whisperLocalModel: "whisper-1"
};

export const DEFAULT_APPEARANCE = {
  displayMode: "both",
  showOrig: true,
  showPhonetic: false,
  showTrans: true,
  ipaAccent: "auto",
  origSize: 22,
  phoneticSize: 15,
  transSize: 16,
  origColor: "#eef3fb",
  phoneticColor: "#9de8d4",
  transColor: "#ecd08b",
  bgOpacity: 82,
  bottomOffset: 58,
  maxWidth: 92,
  glowMode: "none",
  glowSpeed: 1.0,
  glowColor: "#7ef7d6",
  boxStyle: "solid",
  lineTransition: "none",
  posX: null,
  posY: null,
  appearanceVersion: 3,
  glowV2Migrated: true
};

export const SECRET_SETTING_KEYS = ["geminiKey", "groqKey", "customKey"];
export const ALLOWED_BACKUP_KEYS = ["ltSettings", "ltAppearance", "ltSavedWords", "ltLyricsOffsets", "ltDubbing"];
export const SHARED_STORAGE_KEYS = ["ltSettings", "ltAppearance", "ltSavedWords", "ltLyricsOffsets", "ltDubbing"];

export const OPTIONAL_PROVIDER_ORIGINS = {
  microsoft: ["https://www.bing.com/*"],
  mymemory: ["https://api.mymemory.translated.net/*"],
  gemini: ["https://generativelanguage.googleapis.com/*"],
  groq: ["https://api.groq.com/*"],
  ollama: ["http://localhost/*", "http://127.0.0.1/*"],
  sponsorblock: ["https://sponsor.ajay.app/*"],
  lyrics: [
    "https://lrclib.net/*",
    "https://api-lyrics.simpmusic.org/*",
    "https://lyricsplus.prjktla.workers.dev/*",
    "https://lyricsplus.atomix.one/*",
    "https://lyricsplus-seven.vercel.app/*",
    "https://lyrics.kugou.com/*"
  ]
};

const providers = new Map();
export const PROVIDER_LABELS = Object.create(null);

export function defineProvider(id, config) {
  if (!id || !config?.label || providers.has(id)) throw new Error("Invalid or duplicate provider: " + id);
  const defaults = config.isAI ? { batchSize: 14, delayMs: 450, parallel: 1 } :
    { batchSize: 15, delayMs: 140, parallel: 2 };
  providers.set(id, Object.freeze({
    ...defaults, supportsAuto: true, origins: OPTIONAL_PROVIDER_ORIGINS[id] || [], ...config, id
  }));
  PROVIDER_LABELS[id] = config.label;
}

defineProvider("google", { label: "Google Translate" });
defineProvider("microsoft", { label: "Bing / Microsoft" });
defineProvider("mymemory", { label: "MyMemory", batchSize: 7, delayMs: 320, parallel: 1, supportsAuto: false });
defineProvider("gemini", { label: "AI Gemini", isAI: true, modelKey: "geminiModel", keyField: "geminiKey" });
defineProvider("groq", { label: "AI Groq Llama", isAI: true, modelKey: "groqModel", keyField: "groqKey" });
defineProvider("ollama", { label: "AI Ollama (Local)", isAI: true, modelKey: "ollamaModel", urlKey: "ollamaUrl", baseUrl: true });
defineProvider("custom", { label: "AI Custom", isAI: true, modelKey: "customModel", emptyModel: "gpt-4o-mini", urlKey: "customUrl" });

export function providerConfig(id) {
  return providers.get(id) || null;
}

export function providerChoices() {
  return Array.from(providers.values());
}

export function validateProviderSettings(patch) {
  if (Object.hasOwn(patch, "provider") && !providers.has(patch.provider)) throw new Error("Unknown translation provider");
  if (Object.hasOwn(patch, "fallbackProvider") && !["auto", "none", "google", "microsoft"].includes(patch.fallbackProvider)) {
    throw new Error("Unknown fallback provider");
  }
}

export function urlToOriginPattern(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return `${u.protocol}//${u.hostname}/*`;
  } catch {
    return null;
  }
}

export function getRequiredOriginsForProvider(provider, settings = {}) {
  if (!provider || provider === "google") return [];
  if (provider === "lyrics") {
    if (settings.customQuery) {
      return OPTIONAL_PROVIDER_ORIGINS.lyrics.filter((origin) => origin !== "https://api-lyrics.simpmusic.org/*");
    }
    return settings.enableSponsorBlock
      ? [...OPTIONAL_PROVIDER_ORIGINS.lyrics, ...OPTIONAL_PROVIDER_ORIGINS.sponsorblock]
      : OPTIONAL_PROVIDER_ORIGINS.lyrics;
  }
  const def = providerConfig(provider);
  if (def?.urlKey) {
    const p = urlToOriginPattern(settings[def.urlKey] || DEFAULT_SETTINGS[def.urlKey]);
    return p ? [p] : def.origins;
  }
  if (def) return def.origins;
  if (provider === "whisper") {
    if (settings.whisperMode === "local") {
      const p = urlToOriginPattern(settings.whisperLocalUrl || DEFAULT_SETTINGS.whisperLocalUrl);
      return p ? [p] : OPTIONAL_PROVIDER_ORIGINS.ollama;
    }
    return OPTIONAL_PROVIDER_ORIGINS.groq;
  }
  return OPTIONAL_PROVIDER_ORIGINS[provider] || [];
}

export function restrictCloud(settings) {
  if (settings.allowCloudForLocal === true) return false;
  if (settings.provider === "ollama") return true;
  if (settings.provider !== "custom") return false;
  try {
    const host = new URL(settings.customUrl).hostname;
    return host === "localhost" || host.endsWith(".localhost") || host.startsWith("127.") || host === "[::1]";
  } catch { return true; }
}

const enums = {
  uiLang: ["vi", "en", "zh"], theme: ["classic", "starlight", "frieren"],
  translationStyle: ["natural", "dubbing", "study"],
  whisperMode: ["groq", "local"], ipaAccent: ["auto", "en-US", "en-GB"],
  displayMode: ["orig", "trans", "both", "none"], boxStyle: ["solid", "glass", "glass-mint", "cinema"],
  lineTransition: ["none", "slide", "fade", "cascade", "expand"],
  glowMode: ["none","lyric","spotify","wave","karaoke","pop","pill","underline","spotlight",
    "aurora","ripple","ribbon","equalizer","jelly","starlight","pulsewave","bass"]
};
const bounds = {
  origSize: [14,72], phoneticSize: [10,60], transSize: [12,64], bgOpacity: [0,95],
  bottomOffset: [10,200], maxWidth: [40,98], glowSpeed: [0.5,3], loopDelayMs: [0,60000], loopCount: [0,99]
};

export function validatedFields(raw, defaults, strict = true) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (!Object.hasOwn(defaults, key)) continue;
    const sample = defaults[key];
    const valid = (sample === null ? value === null || Number.isFinite(value) :
      typeof sample === "number" ? Number.isFinite(value) : typeof value === typeof sample) &&
      (!enums[key] || enums[key].includes(value)) &&
      (!bounds[key] || (value >= bounds[key][0] && value <= bounds[key][1]));
    if (valid) out[key] = value;
    else if (strict) throw new Error("Invalid field " + key);
  }
  return out;
}

export function mergeSettings(stored) {
  const merged = { ...DEFAULT_SETTINGS, ...validatedFields(stored, DEFAULT_SETTINGS, false) };
  merged.shortcuts = {
    ...DEFAULT_SHORTCUTS,
    ...validatedFields(stored?.shortcuts, DEFAULT_SHORTCUTS, false)
  };
  for (const [key, value] of Object.entries(merged.shortcuts)) {
    if (value.trim().length !== 1) merged.shortcuts[key] = DEFAULT_SHORTCUTS[key];
  }
  if (!providers.has(merged.provider)) merged.provider = DEFAULT_SETTINGS.provider;
  if (!["auto", "none", "google", "microsoft"].includes(merged.fallbackProvider)) merged.fallbackProvider = "none";
  if (merged.theme === "frieren") merged.theme = "starlight";
  return merged;
}

export function deriveDisplayMode(showOrig, showTrans) {
  if (showOrig && showTrans) return "both";
  if (showOrig) return "orig";
  if (showTrans) return "trans";
  return "none";
}

export function mergeAppearance(stored) {
  const raw = validatedFields(stored, DEFAULT_APPEARANCE, false);
  const app = { ...DEFAULT_APPEARANCE, ...raw };

  // Backwards compatibility for profiles saved with legacy displayMode only
  const hasExplicitOrig = typeof raw.showOrig === "boolean";
  const hasExplicitTrans = typeof raw.showTrans === "boolean";
  if (!hasExplicitOrig && typeof raw.displayMode === "string") {
    app.showOrig = raw.displayMode !== "trans" && raw.displayMode !== "none";
  }
  if (!hasExplicitTrans && typeof raw.displayMode === "string") {
    app.showTrans = raw.displayMode !== "orig" && raw.displayMode !== "none";
  }
  app.showOrig = app.showOrig !== false;
  app.showTrans = app.showTrans !== false;
  app.showPhonetic = !!app.showPhonetic;
  app.ipaAccent = ["auto", "en-US", "en-GB"].includes(app.ipaAccent) ? app.ipaAccent : "auto";
  app.displayMode = deriveDisplayMode(app.showOrig, app.showTrans);

  if (stored && !stored.glowV2Migrated && app.glowMode === "spotify") {
    app.glowMode = "none";
  }
  app.glowV2Migrated = true;
  app.appearanceVersion = DEFAULT_APPEARANCE.appearanceVersion;
  return app;
}

export function hexToRgbStr(hex) {
  const h = String(hex || "#7ef7d6").replace("#", "").trim();
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return "126, 247, 214";
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}
