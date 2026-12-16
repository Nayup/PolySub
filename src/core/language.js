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

const NON_LATIN_SCRIPT_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Thai}\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Greek}\p{Script=Hebrew}\p{Script=Bengali}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Gujarati}\p{Script=Gurmukhi}\p{Script=Khmer}\p{Script=Lao}\p{Script=Myanmar}\p{Script=Georgian}\p{Script=Armenian}\p{Script=Ethiopic}]/u;

const NON_LATIN_LANG_CODES = new Set([
  "zh-cn",
  "zh-tw",
  "ja",
  "ko",
  "ru",
  "uk",
  "bg",
  "sr",
  "be",
  "mk",
  "kk",
  "mn",
  "th",
  "lo",
  "km",
  "my",
  "ar",
  "fa",
  "ur",
  "he",
  "iw",
  "hi",
  "bn",
  "ta",
  "te",
  "kn",
  "ml",
  "mr",
  "gu",
  "pa",
  "ne",
  "si",
  "el",
  "ka",
  "hy",
  "am"
]);

export function isCjkLanguageOrText(lang, text = "") {
  const n = normalizeLangCode(lang);
  if (n === "zh-cn" || n === "zh-tw" || n === "ja" || n === "ko") return true;
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text);
}

export function needsPhoneticRomanization(text = "", lang = "auto") {
  const t = String(text || "").trim();
  if (!t) return false;
  if (NON_LATIN_SCRIPT_RE.test(t)) return true;
  // Pure Latin text does not need non-Latin romanization even if track language is non-Latin
  if (/\p{Script=Latin}/u.test(t)) return false;
  return NON_LATIN_LANG_CODES.has(normalizeLangCode(lang));
}

// Non-English Latin diacritics (Vietnamese, French, German, Spanish, Portuguese, Polish, Turkish, etc.)
const NON_ENGLISH_LATIN_DIACRITICS_RE =
  /[ăâđêôơưĂÂĐÊÔƠƯàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵéèêëàâçùûüÿœæäößñáíóú¿¡ãõłżźąęśńćşğİı]/u;

// Common English loanwords that legitimately carry accents inside English sentences
const ENGLISH_ACCENTED_LOANWORDS = new Set([
  "café", "cafés", "résumé", "résumés", "naïve", "fiancé", "fiancée", "cliché", "clichés",
  "déjà", "entree", "entrée", "façade", "jalapeño", "piñata", "pokémon", "beyoncé",
  "touché", "protégé", "soiree", "soirée", "uber", "über", "doppelgänger", "attaché", "sauté",
  "sautéed", "crème", "brûlée", "soufflé", "matinée", "exposé", "rosé", "d'état", "état", "savoir-faire"
]);

// High-confidence non-English Latin words that do NOT exist as normal English words
const FOREIGN_LATIN_STOPWORDS = new Set([
  // Spanish / Portuguese
  "que", "los", "las", "una", "unas", "unos", "por", "para", "con", "pero", "como", "muy",
  "todo", "toda", "todos", "todas", "esta", "esto", "estos", "estas", "nada", "algo",
  "siempre", "nunca", "porque", "cuando", "donde", "quien", "digas", "eres", "estoy",
  "tienes", "quiero", "tengo", "buenas", "buenos", "gracias", "hola", "amigo", "amigos",
  "mundo", "noche", "vida", "amor", "ahora", "aqui", "tambien", "nao", "sao", "voce",
  "voces", "com", "isso", "isto", "obrigado", "obrigada", "ola", "fazer",
  // French
  "les", "des", "est", "sont", "dans", "pour", "avec", "mais", "pas", "vous", "nous",
  "elle", "elles", "ils", "tout", "tous", "cette", "cet", "suis", "fait", "faire",
  "bien", "tres", "rien", "jamais", "toujours", "bonjour", "merci", "soir", "danser",
  "monde", "chez", "sans", "sous", "vers", "entre", "comme", "quand", "alors", "va", "ce",
  "un", "du", "au", "aux", "qui", "moi", "toi", "lui", "leur", "leurs", "notre", "votre",
  // Italian (omit "per" because "per" is standard everyday English: "per month", "per hour")
  "che", "gli", "delle", "della", "dello", "sono", "siamo", "sei", "non", "tutto",
  "tutti", "questo", "questa", "senza", "mondo", "sempre", "mai", "ciao", "grazie",
  "amore", "notte", "giorno", "cosa", "dove", "quando", "perche", "voglio", "posso", "bene", "te",
  // German
  "der", "das", "den", "dem", "ein", "eine", "einen", "einem", "einer", "und", "oder",
  "aber", "nicht", "ist", "sind", "waren", "ich", "wir", "sie", "ihr", "euch", "mich",
  "mir", "dir", "dich", "mit", "von", "auf", "aus", "nach", "bei", "seit", "durch",
  "gegen", "ohne", "komm", "hause", "heute", "immer", "hier", "dort", "bitte", "danke", "hallo", "sehr",
  // Polish
  "jest", "nie", "tak", "jak", "czy", "ale", "lub", "oraz", "dla", "przez", "przed",
  "pod", "nad", "bez", "bardzo", "dobrze", "dobre", "tutaj", "teraz", "zawsze", "nigdy",
  "tylko", "jeszcze", "kiedy", "gdzie", "kto", "wszystko", "czesc", "dzien", "dobry",
  // Indonesian / Malay
  "yang", "dan", "di", "ke", "dari", "ini", "itu", "untuk", "dengan", "tidak", "bisa",
  "ada", "saya", "kamu", "aku", "dia", "kita", "kami", "mereka", "mau", "makan", "rumah",
  "banyak", "orang", "sangat", "sudah", "belum", "akan", "karena", "kalau", "juga", "saja", "terima", "kasih", "selamat",
  // Unaccented Vietnamese common words
  "khong", "nguoi", "duoc", "nhung", "chung", "thanh", "trong", "cung", "chao", "ban"
]);

// Words shared by English and Romance/Germanic/Slavic languages that provide weak evidence alone
const AMBIGUOUS_SHORT_WORDS = new Set([
  "no", "me", "in", "on", "to", "a", "an", "so", "be", "is", "as", "at", "or", "if",
  "do", "go", "oh", "ah", "ha", "la", "el", "de", "se", "si", "le", "il", "en", "et", "mi", "tu", "ya"
]);

// Unambiguous high-frequency English words & contractions for fast sync checks without full dict
const STRONG_ENGLISH_WORDS = new Set([
  "the", "and", "for", "that", "with", "you", "this", "have", "from", "they", "will", "would",
  "there", "their", "what", "about", "which", "when", "make", "can", "like", "time", "just",
  "know", "take", "into", "year", "your", "some", "could", "them", "other", "than", "then",
  "look", "only", "come", "over", "think", "also", "back", "after", "work", "first", "well",
  "even", "want", "because", "these", "give", "most", "was", "were", "been", "being", "does",
  "did", "has", "had", "not", "but", "our", "his", "her", "she", "we", "they", "should", "must",
  "might", "could", "really", "very", "hello", "goodbye", "okay", "ok", "great", "right",
  "exactly", "welcome", "home", "friend", "friends", "baby", "love", "yeah", "yes", "please",
  "thank", "thanks", "sorry", "good", "morning", "night", "today", "tomorrow", "yesterday",
  "never", "always", "every", "here", "where", "why", "how", "who", "all", "more", "out", "up",
  "down", "now", "way", "day", "world", "life", "people", "man", "woman", "time", "new", "old",
  "i'm", "i've", "i'll", "i'd", "you're", "you've", "you'll", "you'd", "he's", "she's", "it's",
  "we're", "we've", "we'll", "they're", "they've", "they'll", "that's", "there's", "what's",
  "don't", "doesn't", "didn't", "can't", "couldn't", "won't", "wouldn't", "shouldn't", "isn't",
  "aren't", "wasn't", "weren't", "haven't", "hasn't", "hadn't", "let's", "gonna", "wanna", "gotta"
]);

const EXPLICIT_OTHER_LATIN_LANGS = new Set([
  "vi", "fr", "de", "es", "it", "pt", "nl", "pl", "tr", "id", "ms", "sv", "no", "nb", "nn",
  "da", "fi", "cs", "sk", "ro", "hu", "hr", "sl", "tl", "fil", "ca", "gl", "eu", "sw", "af"
]);

export function assessEnglishConfidence(text = "", lang = "auto", lexiconMap = null) {
  const t = String(text || "").trim();
  if (!t || NON_LATIN_SCRIPT_RE.test(t)) {
    return { isEnglish: false, confidence: 0, reason: "non-latin" };
  }
  if (!/[A-Za-z]/.test(t)) {
    return { isEnglish: false, confidence: 0, reason: "no-letters" };
  }

  const norm = normalizeLangCode(lang);
  if (norm === "en") {
    return { isEnglish: true, confidence: 1, reason: "explicit-en" };
  }
  if (EXPLICIT_OTHER_LATIN_LANGS.has(norm)) {
    return { isEnglish: false, confidence: 0, reason: "explicit-other-latin" };
  }

  // Extract Unicode Latin words (excluding URLs, emails, alphanumeric unit/tech codes, and key shortcuts)
  const stripped = t
    .replace(/https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/gi, " ")
    .replace(/\b[A-Za-z]+\+[A-Za-z0-9+]+\b/g, " ")
    .replace(/\b\d+(?:\.\d+)?[A-Za-z]+\b|\b[A-Za-z]+\d+[A-Za-z\d]*\b/g, " ")
    .replace(/’/g, "'");
  const rawWords = stripped.match(/\p{Script=Latin}+(?:['-]\p{Script=Latin}+)*/gu) || [];
  const words = rawWords.map((w) => w.toLowerCase());
  if (words.length === 0) {
    return { isEnglish: false, confidence: 0, reason: "no-words" };
  }

  // For non-Latin track metadata (e.g. Bilibili default "zh-CN" or Japanese track with "OK"),
  // require >= 2 words so a standalone "OK" on a Japanese track stays skipped while English lines pass.
  const isNonLatinMeta = NON_LATIN_LANG_CODES.has(norm);
  if (isNonLatinMeta && words.length < 2) {
    return { isEnglish: false, confidence: 0, reason: "single-token-on-nonlatin-track" };
  }

  const viUniqueRe = /[ăđơưĂĐƠƯảãạằẳẵắặầẩẫấậẻẽẹềểễếệỉĩịỏõọồổỗốộờởỡớợủũụừửữứựỳỷỹýỵ]/u;
  let hasViUniqueDiacritic = false;
  let foreignDiacriticWords = 0;
  let foreignStopHits = 0;
  let strongEnHits = 0;
  let dictHits = 0;
  let evalWordCount = 0;
  let nonAmbiguousHits = 0;

  for (let idx = 0; idx < words.length; idx++) {
    const raw = rawWords[idx];
    const w = words[idx];
    const wNoPoss = w.endsWith("'s") ? w.slice(0, -2) : w;
    if (viUniqueRe.test(w)) hasViUniqueDiacritic = true;
    if (NON_ENGLISH_LATIN_DIACRITICS_RE.test(w) && !ENGLISH_ACCENTED_LOANWORDS.has(w) && !ENGLISH_ACCENTED_LOANWORDS.has(wNoPoss)) {
      foreignDiacriticWords++;
    }
    const baseParts = w.includes("-") ? w.split("-").filter(Boolean) : [w];
    const isHyphenNonPrefix = w.startsWith("non-") && baseParts.length >= 2;
    const isLoanwordCompound = ENGLISH_ACCENTED_LOANWORDS.has(w) || ENGLISH_ACCENTED_LOANWORDS.has(wNoPoss);
    let wordInDict = isLoanwordCompound;
    let wordIsStrongEn = false;
    let wordIsForeign = false;

    for (let pi = 0; pi < baseParts.length; pi++) {
      const part = baseParts[pi];
      if (!isLoanwordCompound && !(isHyphenNonPrefix && pi === 0) && FOREIGN_LATIN_STOPWORDS.has(part)) {
        wordIsForeign = true;
      }
      if (STRONG_ENGLISH_WORDS.has(part)) {
        wordIsStrongEn = true;
        wordInDict = true;
      } else if (lexiconMap && typeof lexiconMap.has === "function") {
        const cleanPart = part.normalize("NFD").replace(/\p{Diacritic}/gu, "");
        const stemBase = cleanPart.endsWith("'s") ? cleanPart.slice(0, -2) : cleanPart;
        if (lexiconMap.has(cleanPart) || lexiconMap.has(stemBase)) {
          wordInDict = true;
        } else if (cleanPart.length >= 5) {
          const morphStem = cleanPart.replace(/(?:s|es|ed|ing|ly)$/, "");
          if (morphStem.length >= 3 && (lexiconMap.has(morphStem) || lexiconMap.has(morphStem + "e"))) {
            wordInDict = true;
          }
        }
      }
    }

    // Mid-sentence proper nouns, camelCase tech brands, and ALL-CAPS acronyms (e.g. NVIDIA, OpenAI, GPU, PostgreSQL)
    // should not penalize an otherwise clear English sentence when missing from the base dictionary.
    const isProperOrTech =
      !wordInDict &&
      !wordIsForeign &&
      (/^[A-Z]{2,6}s?$/.test(raw) || /[a-z][A-Z]/.test(raw) || (idx > 0 && /^[A-Z]/.test(raw)));

    if (!isProperOrTech) evalWordCount++;
    if (wordIsForeign) foreignStopHits++;
    if (wordIsStrongEn) strongEnHits++;
    if (wordInDict) {
      dictHits++;
      if (!AMBIGUOUS_SHORT_WORDS.has(w)) nonAmbiguousHits++;
    }
  }

  // Vietnamese-unique diacritics are never English
  if (hasViUniqueDiacritic) {
    return { isEnglish: false, confidence: 0, reason: "vietnamese-diacritics" };
  }

  // Reject if foreign diacritics dominate or lack strong English context
  if (foreignDiacriticWords >= 2 || (foreignDiacriticWords === 1 && strongEnHits === 0)) {
    return { isEnglish: false, confidence: 0, reason: "foreign-diacritics" };
  }

  // Strong negative evidence from non-English stopwords
  const foreignRatio = foreignStopHits / words.length;
  if (foreignStopHits >= 2 || (foreignStopHits >= 1 && strongEnHits === 0) || foreignRatio >= 0.25) {
    return { isEnglish: false, confidence: 0, reason: "foreign-stopwords" };
  }

  // When full English dictionary is available, compute dictionary-backed confidence
  if (lexiconMap && typeof lexiconMap.has === "function" && lexiconMap.size > 0) {
    const denom = Math.max(1, evalWordCount);
    const dictRatio = Math.min(1, dictHits / denom);
    const hasContraction = words.some((w) => w.includes("'") && dictHits > 0);
    // Require at least one unambiguous English word (not just "no"/"me"/"in"/"to")
    if (nonAmbiguousHits === 0) {
      return { isEnglish: false, confidence: 0.3, reason: "only-ambiguous-tokens" };
    }
    if (foreignDiacriticWords === 1 && (dictRatio < 0.7 || nonAmbiguousHits < 3)) {
      return { isEnglish: false, confidence: 0.35, reason: "foreign-diacritic-low-en" };
    }
    const confidence = Math.min(
      1,
      dictRatio * 0.82 + (strongEnHits > 0 ? 0.15 : nonAmbiguousHits >= 3 ? 0.12 : 0) + (hasContraction ? 0.1 : 0)
    );
    const minRatio = denom <= 2 ? 0.99 : 0.65;
    const isEnglish = dictRatio >= minRatio && confidence >= 0.7 && foreignStopHits === 0;
    return { isEnglish, confidence: Number(confidence.toFixed(2)), reason: isEnglish ? "dict-confirmed" : "low-dict-confidence" };
  }

  // Fast sync gate (before full dictionary is loaded):
  // Pass if strong English evidence exists, OR no foreign evidence and reasonable ASCII English structure
  if (strongEnHits > 0 && nonAmbiguousHits > 0) {
    return { isEnglish: true, confidence: 0.85, reason: "strong-en-words" };
  }
  // Allow clean ASCII + known English accented loanword candidates to proceed to dictionary-backed verification in fetchBatch
  // (only when lang === "auto" or multi-word pure-Latin on non-Latin track)
  if (
    !isNonLatinMeta &&
    words.every(
      (w) =>
        /^[a-z']+(?:-[a-z']+)*$/.test(w) ||
        ENGLISH_ACCENTED_LOANWORDS.has(w) ||
        ENGLISH_ACCENTED_LOANWORDS.has(w.replace(/'s$/, ""))
    ) &&
    words.some((w) => !AMBIGUOUS_SHORT_WORDS.has(w))
  ) {
    return { isEnglish: true, confidence: 0.6, reason: "pending-dict-verify" };
  }
  if (isNonLatinMeta && strongEnHits >= 1 && words.length >= 2) {
    return { isEnglish: true, confidence: 0.8, reason: "latin-line-on-nonlatin-track" };
  }
  return { isEnglish: false, confidence: 0.2, reason: "insufficient-evidence" };
}

export function isLikelyEnglishText(text = "", lang = "auto", lexiconMap = null) {
  return assessEnglishConfidence(text, lang, lexiconMap).isEnglish;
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
