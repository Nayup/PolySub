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

export const PROVIDER_LABELS = {
  google: "Google Translate",
  microsoft: "Bing / Microsoft",
  mymemory: "MyMemory",
  gemini: "AI Gemini",
  groq: "AI Groq Llama",
  ollama: "AI Ollama (Local)",
  custom: "AI Custom"
};

export const DEFAULT_SHORTCUTS = {
  prev: "a",
  replay: "s",
  next: "d",
  loop: "r"
};

export const DEFAULT_SETTINGS = {
  enabled: true,
  uiLang: "vi",
  provider: "google",
  fallbackProvider: "auto",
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
  glowV2Migrated: true
};

export const SECRET_SETTING_KEYS = ["geminiKey", "groqKey", "customKey"];
export const ALLOWED_BACKUP_KEYS = ["ltSettings", "ltAppearance", "ltSavedWords", "ltLyricsOffsets"];
export const SHARED_STORAGE_KEYS = ["ltSettings", "ltAppearance", "ltSavedWords", "ltLyricsOffsets"];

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
  if (provider === "custom") {
    const p = urlToOriginPattern(settings.customUrl);
    return p ? [p] : [];
  }
  if (provider === "ollama") {
    const p = urlToOriginPattern(settings.ollamaUrl || DEFAULT_SETTINGS.ollamaUrl);
    return p ? [p] : OPTIONAL_PROVIDER_ORIGINS.ollama;
  }
  if (provider === "whisper") {
    if (settings.whisperMode === "local") {
      const p = urlToOriginPattern(settings.whisperLocalUrl || DEFAULT_SETTINGS.whisperLocalUrl);
      return p ? [p] : OPTIONAL_PROVIDER_ORIGINS.ollama;
    }
    return OPTIONAL_PROVIDER_ORIGINS.groq;
  }
  return OPTIONAL_PROVIDER_ORIGINS[provider] || [];
}

export function mergeSettings(stored) {
  const merged = { ...DEFAULT_SETTINGS, ...(stored && typeof stored === "object" ? stored : {}) };
  merged.shortcuts = {
    ...DEFAULT_SHORTCUTS,
    ...(stored && stored.shortcuts && typeof stored.shortcuts === "object" ? stored.shortcuts : {})
  };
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
  const raw = stored && typeof stored === "object" ? stored : {};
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
  return app;
}

export function hexToRgbStr(hex) {
  const h = String(hex || "#7ef7d6").replace("#", "").trim();
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return "126, 247, 214";
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}
