export function normalizeLangCode(code) {
  if (!code || typeof code !== "string") return "auto";
  const c = code.trim().toLowerCase().replace(/_/g, "-");
  if (!c || c === "auto" || c === "auto-detect") return "auto";
  if (c === "zh" || c.startsWith("zh-cn") || c.startsWith("zh-hans") || c.startsWith("ai-zh") || c === "zh-sg") return "zh-cn";
  if (c.startsWith("zh-tw") || c.startsWith("zh-hk") || c.startsWith("zh-hant")) return "zh-tw";
  const base = c.replace(/^ai-/, "").split("-")[0];
  return base || "auto";
}

export function isSameLanguage(sl, tl) {
  const a = normalizeLangCode(sl);
  const b = normalizeLangCode(tl);
  if (a === "auto" || b === "auto") return false;
  if (a === b) return true;
  if ((a === "zh-cn" || a === "zh-tw") && (b === "zh-cn" || b === "zh-tw")) return true;
  return false;
}

export function detectTextMatchesTarget(text, targetLang) {
  if (!text || typeof text !== "string") return false;
  const t = text.trim();
  if (!t) return true;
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

export function isCjkLanguageOrText(lang, text = "") {
  const n = normalizeLangCode(lang);
  if (n === "zh-cn" || n === "zh-tw" || n === "ja" || n === "ko") return true;
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text);
}

const SPEECH_BCP47_MAP = {
  en: "en-US",
  vi: "vi-VN",
  ja: "ja-JP",
  ko: "ko-KR",
  "zh-cn": "zh-CN",
  "zh-tw": "zh-TW",
  zh: "zh-CN",
  fr: "fr-FR",
  de: "de-DE",
  es: "es-ES",
  it: "it-IT",
  pt: "pt-BR",
  ru: "ru-RU",
  th: "th-TH",
  id: "id-ID",
  ar: "ar-SA",
  hi: "hi-IN",
  nl: "nl-NL",
  pl: "pl-PL",
  tr: "tr-TR"
};

export function toSpeechBcp47(code) {
  if (!code || typeof code !== "string") return "";
  const clean = code.trim().replace(/^ai-/i, "").replace(/_/g, "-");
  if (!clean || clean.toLowerCase() === "auto") return "";
  const lower = clean.toLowerCase();
  if (SPEECH_BCP47_MAP[lower]) return SPEECH_BCP47_MAP[lower];
  const norm = normalizeLangCode(clean);
  if (SPEECH_BCP47_MAP[norm]) return SPEECH_BCP47_MAP[norm];
  if (/^[a-z]{2,3}-[A-Za-z]{2,4}$/.test(clean)) {
    const [lang, region] = clean.split("-");
    return `${lang.toLowerCase()}-${region.toUpperCase()}`;
  }
  return clean;
}

export function detectScriptSpeechLang(text) {
  const t = String(text || "").trim();
  if (!t) return "";
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(t)) return "ja-JP";
  if (/\p{Script=Hangul}/u.test(t)) return "ko-KR";
  if (/\p{Script=Han}/u.test(t)) return "zh-CN";
  if (/\p{Script=Cyrillic}/u.test(t)) return "ru-RU";
  if (/\p{Script=Thai}/u.test(t)) return "th-TH";
  if (/\p{Script=Arabic}/u.test(t)) return "ar-SA";
  if (/\p{Script=Devanagari}/u.test(t)) return "hi-IN";
  if (/[ăđơưĂĐƠƯảãạằẳẵắặầẩẫấậẻẽẹềểễếệỉĩịỏõọồổỗốộờởỡớợủũụừửữứựỳỷỹýỵ]/u.test(t)) return "vi-VN";
  return "";
}

export function inferSpeechLang(text, detectedLang = "", trackLang = "", fallbackLang = "en-US") {
  const fromDetected = toSpeechBcp47(detectedLang);
  const fromTrack = toSpeechBcp47(trackLang);
  const fromScript = detectScriptSpeechLang(text);

  // If text has distinctive script (Japanese Kana, Korean Hangul, Thai, Arabic, Cyrillic, Vietnamese),
  // prevent wrong en-US fallback on Lyrics/SRT while preserving ja-JP / zh-TW distinctions for Han characters.
  if (fromScript) {
    if (fromScript === "zh-CN") {
      if (fromDetected === "ja-JP" || fromDetected === "zh-TW" || fromDetected === "zh-CN") return fromDetected;
      if (fromTrack === "ja-JP" || fromTrack === "zh-TW" || fromTrack === "zh-CN") return fromTrack;
    }
    return fromScript;
  }

  if (fromDetected) return fromDetected;
  if (fromTrack) return fromTrack;
  return toSpeechBcp47(fallbackLang) || "en-US";
}
