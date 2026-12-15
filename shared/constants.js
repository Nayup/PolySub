(function (root) {
  const TARGET_LANGS = [
    { code: "vi", label: "Tiếng Việt", nameVi: "Tiếng Việt" },
    { code: "en", label: "English", nameVi: "Tiếng Anh" },
    { code: "ja", label: "日本語", nameVi: "Tiếng Nhật" },
    { code: "ko", label: "한국어", nameVi: "Tiếng Hàn" },
    { code: "zh-CN", label: "简体中文", nameVi: "Tiếng Trung" },
    { code: "fr", label: "Français", nameVi: "Tiếng Pháp" },
    { code: "de", label: "Deutsch", nameVi: "Tiếng Đức" }
  ];

  const LANG_NAMES = {};
  const LANG_LABELS = {};
  TARGET_LANGS.forEach((l) => {
    LANG_NAMES[l.code] = l.nameVi;
    LANG_LABELS[l.code] = l.label;
  });

  const PROVIDER_LABELS = {
    google: "Google Translate",
    microsoft: "Bing / Microsoft",
    mymemory: "MyMemory",
    gemini: "AI Gemini",
    groq: "AI Groq Llama",
    ollama: "AI Ollama (Local)",
    custom: "AI Custom"
  };

  const DEFAULT_SHORTCUTS = {
    prev: "a",
    replay: "s",
    next: "d",
    loop: "r"
  };

  const DEFAULT_SETTINGS = {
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

  const DEFAULT_APPEARANCE = {
    displayMode: "both",
    origSize: 22,
    transSize: 16,
    origColor: "#eef3fb",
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

  const SECRET_SETTING_KEYS = ["geminiKey", "groqKey", "customKey"];
  const ALLOWED_BACKUP_KEYS = ["ltSettings", "ltAppearance", "ltSavedWords", "ltLyricsOffsets"];

  const OPTIONAL_PROVIDER_ORIGINS = {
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

  function urlToOriginPattern(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return null;
    try {
      const u = new URL(rawUrl.trim());
      if (u.protocol !== "http:" && u.protocol !== "https:") return null;
      return `${u.protocol}//${u.hostname}/*`;
    } catch {
      return null;
    }
  }

  function getRequiredOriginsForProvider(provider, settings = {}) {
    if (!provider || provider === "google") return [];
    if (provider === "custom") {
      const p = urlToOriginPattern(settings.customUrl);
      return p ? [p] : [];
    }
    if (provider === "ollama") {
      const p = urlToOriginPattern(settings.ollamaUrl || DEFAULT_SETTINGS.ollamaUrl);
      return p ? Array.from(new Set([p, ...OPTIONAL_PROVIDER_ORIGINS.ollama])) : OPTIONAL_PROVIDER_ORIGINS.ollama;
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

  function mergeSettings(stored) {
    const merged = { ...DEFAULT_SETTINGS, ...(stored && typeof stored === "object" ? stored : {}) };
    merged.shortcuts = {
      ...DEFAULT_SHORTCUTS,
      ...(stored && stored.shortcuts && typeof stored.shortcuts === "object" ? stored.shortcuts : {})
    };
    if (merged.theme === "frieren") merged.theme = "starlight";
    return merged;
  }

  function mergeAppearance(stored) {
    const app = { ...DEFAULT_APPEARANCE, ...(stored && typeof stored === "object" ? stored : {}) };
    if (stored && !stored.glowV2Migrated && app.glowMode === "spotify") {
      app.glowMode = "none";
    }
    app.glowV2Migrated = true;
    return app;
  }

  function stripSecretSettings(settings) {
    const out = { ...(settings || {}) };
    SECRET_SETTING_KEYS.forEach((k) => {
      delete out[k];
    });
    return out;
  }

  function sanitizeImportedBackup(rawData) {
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
      throw new Error("No valid DuazTube backup keys found");
    }
    return clean;
  }

  function normalizeLangCode(code) {
    if (!code || typeof code !== "string") return "auto";
    const c = code.trim().toLowerCase().replace(/_/g, "-");
    if (!c || c === "auto" || c === "auto-detect") return "auto";
    if (c === "zh" || c.startsWith("zh-cn") || c.startsWith("zh-hans") || c.startsWith("ai-zh") || c === "zh-sg") return "zh-cn";
    if (c.startsWith("zh-tw") || c.startsWith("zh-hk") || c.startsWith("zh-hant")) return "zh-tw";
    const base = c.replace(/^ai-/, "").split("-")[0];
    return base || "auto";
  }

  function isSameLanguage(sl, tl) {
    const a = normalizeLangCode(sl);
    const b = normalizeLangCode(tl);
    if (a === "auto" || b === "auto") return false;
    if (a === b) return true;
    if ((a === "zh-cn" || a === "zh-tw") && (b === "zh-cn" || b === "zh-tw")) return true;
    return false;
  }

  function detectTextMatchesTarget(text, targetLang) {
    if (!text || typeof text !== "string") return false;
    const t = text.trim();
    if (!t) return true;
    // Only symbols, numbers, punctuation -> no need to translate
    if (!/\p{L}/u.test(t)) return true;

    const tl = normalizeLangCode(targetLang);
    const letters = t.match(/\p{L}/gu) || [];
    const total = letters.length;
    if (total === 0) return true;

    const hanCount = (t.match(/\p{Script=Han}/gu) || []).length;
    const kanaCount = (t.match(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu) || []).length;
    const hangulCount = (t.match(/\p{Script=Hangul}/gu) || []).length;
    const viSpecific = (t.match(/[ăâđêôơưĂÂĐÊÔƠƯàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]/gu) || []).length;

    if (tl === "vi") {
      // Vietnamese has very distinctive diacritics; require multiple or strong ratio to avoid false positives on French
      const viUnique = (t.match(/[ăđơưĂĐƠƯảãạằẳẵắặầẩẫấậẻẽẹềểễếệỉĩịỏõọồổỗốộờởỡớợủũụừửữứựỳỷỹýỵ]/gu) || []).length;
      return viUnique >= 1 && hanCount === 0 && kanaCount === 0 && hangulCount === 0 && viSpecific / total >= 0.08;
    }
    if (tl === "zh-cn" || tl === "zh-tw") {
      return hanCount > 0 && kanaCount === 0 && hangulCount === 0 && hanCount / total >= 0.65;
    }
    if (tl === "ja") {
      return kanaCount >= 2 && (kanaCount + hanCount) / total >= 0.7;
    }
    if (tl === "ko") {
      return hangulCount >= 2 && hangulCount / total >= 0.65;
    }
    return false;
  }

  function isCjkLanguageOrText(lang, text = "") {
    const n = normalizeLangCode(lang);
    if (n === "zh-cn" || n === "zh-tw" || n === "ja" || n === "ko") return true;
    return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text);
  }

  const TELEX_TONE_TO_KEY = {
    "\u0301": "s",
    "\u0309": "r",
    "\u0300": "f",
    "\u0303": "x",
    "\u0323": "j"
  };

  const TELEX_CHAR_TO_KEY = {
    "â": "a",
    "ă": "a",
    "đ": "d",
    "ê": "e",
    "ô": "o",
    "ơ": "o",
    "ư": "u"
  };

  function isSyntheticImeEvent(e) {
    const code = String(e?.code || "");
    return !code || code === "Unidentified";
  }

  function matchShortcutKey(e, configuredKey) {
    const target = String(configuredKey || "").trim().toLowerCase();
    if (!target || !e) return false;

    const code = String(e.code || "");
    if (/^[a-z]$/.test(target) && code === `Key${target.toUpperCase()}`) return true;
    if (/^[0-9]$/.test(target) && (code === `Digit${target}` || code === `Numpad${target}`)) return true;

    const key = String(e.key || "").toLowerCase();
    if (key === target) return true;

    // Handle synthetic Unicode events injected by Vietnamese Telex IMEs (UniKey / EVKey) where e.code is "" or "Unidentified"
    if (isSyntheticImeEvent(e) && key.length === 1) {
      const nfd = key.normalize("NFD");
      for (const [mark, toneKey] of Object.entries(TELEX_TONE_TO_KEY)) {
        if (nfd.includes(mark)) {
          return toneKey === target;
        }
      }
      if (TELEX_CHAR_TO_KEY[key] === target) return true;
    }

    return false;
  }

  const exported = {
    TARGET_LANGS,
    LANG_NAMES,
    LANG_LABELS,
    PROVIDER_LABELS,
    DEFAULT_SHORTCUTS,
    DEFAULT_SETTINGS,
    DEFAULT_APPEARANCE,
    SECRET_SETTING_KEYS,
    ALLOWED_BACKUP_KEYS,
    OPTIONAL_PROVIDER_ORIGINS,
    urlToOriginPattern,
    getRequiredOriginsForProvider,
    mergeSettings,
    mergeAppearance,
    stripSecretSettings,
    sanitizeImportedBackup,
    normalizeLangCode,
    isSameLanguage,
    detectTextMatchesTarget,
    isCjkLanguageOrText,
    isSyntheticImeEvent,
    matchShortcutKey
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  root.DuazShared = Object.assign(root.DuazShared || {}, exported);
})(typeof globalThis !== "undefined" ? globalThis : self);
