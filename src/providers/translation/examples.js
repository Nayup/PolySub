import { detectScriptSpeechLang, normalizeLangCode } from "../../core/language.js";
import { safeFetchJson } from "../http.js";

const EXAMPLE_CACHE_MAX = 60;
const exampleCache = new Map();

const TATOEBA_LANG_MAP = {
  "zh-cn": "cmn",
  "zh-tw": "cmn",
  zh: "cmn",
  ja: "jpn",
  ko: "kor",
  en: "eng",
  fr: "fra",
  de: "deu",
  es: "spa",
  it: "ita",
  pt: "por",
  ru: "rus",
  th: "tha",
  vi: "vie",
  id: "ind",
  ar: "ara",
  hi: "hin",
  nl: "nld",
  pl: "pol",
  tr: "tur",
  uk: "ukr",
  sv: "swe",
  ms: "msa",
  tl: "tgl",
  fil: "tgl"
};

const YOUDAO_LE_MAP = {
  ja: "ja",
  ko: "ko",
  fr: "fr",
  "zh-cn": "en",
  "zh-tw": "en"
};

function setExampleCache(key, value) {
  if (exampleCache.has(key)) exampleCache.delete(key);
  exampleCache.set(key, value);
  if (exampleCache.size > EXAMPLE_CACHE_MAX) {
    const oldest = exampleCache.keys().next().value;
    if (oldest !== undefined) exampleCache.delete(oldest);
  }
}

function stripTagsAndClean(str) {
  return String(str || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveExampleLang(word, lang) {
  const norm = normalizeLangCode(lang);
  const scriptBcp = detectScriptSpeechLang(word);
  if (scriptBcp) {
    const scriptNorm = normalizeLangCode(scriptBcp);
    if (scriptNorm === "zh-cn") {
      if (norm === "ja" || norm === "zh-tw" || norm === "zh-cn") return norm;
    }
    return scriptNorm;
  }
  return norm;
}

function matchesTargetScript(sentence, lang) {
  if (!sentence) return false;
  if (lang === "ja") {
    return /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(sentence);
  }
  if (lang === "ko") {
    return /\p{Script=Hangul}/u.test(sentence);
  }
  if (lang === "zh-cn" || lang === "zh-tw") {
    return /\p{Script=Han}/u.test(sentence) && !/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(sentence);
  }
  if (lang === "ru" || lang === "uk") {
    return /\p{Script=Cyrillic}/u.test(sentence);
  }
  if (lang === "th") {
    return /\p{Script=Thai}/u.test(sentence);
  }
  if (lang === "ar") {
    return /\p{Script=Arabic}/u.test(sentence);
  }
  if (lang === "hi") {
    return /\p{Script=Devanagari}/u.test(sentence);
  }
  // Latin-script languages should not match CJK translation strings
  return !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(sentence);
}

function isNaturalSentence(sentence, lang) {
  const isNoSpace = lang === "zh-cn" || lang === "zh-tw" || lang === "ja" || lang === "th";
  if (isNoSpace) return sentence.length >= 6 && sentence.length <= 75;
  const words = sentence.split(/\s+/).length;
  return (words >= 4 || sentence.length >= 18) && sentence.length <= 140;
}

function rankAndPickExamples(rawCandidates, word, lang, requireWordMatch = false) {
  const cleanWord = String(word || "").trim();
  const wordLower = cleanWord.toLowerCase();
  const seen = new Set();
  const scored = [];

  for (const raw of rawCandidates) {
    const hasBold = /<b>/i.test(String(raw || ""));
    const clean = stripTagsAndClean(raw);
    if (!clean || clean.length > 160) continue;
    const strippedPunct = clean.replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();
    const wordCore = cleanWord.replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();
    if (!strippedPunct || strippedPunct === wordCore) continue;
    if (!matchesTargetScript(clean, lang)) continue;

    const containsWord = wordLower.length > 0 && clean.toLowerCase().includes(wordLower);
    if (requireWordMatch && !containsWord) continue;

    const dedupeKey = clean.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    let score = 0;
    if (containsWord) score += 40;
    if (hasBold) score += 20;
    if (isNaturalSentence(clean, lang)) score += 30;
    if (clean.length <= 90) score += 10;
    scored.push({ orig: clean, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 2).map((item) => ({ orig: item.orig, trans: "" }));
}

function collectNestedSentences(node, out, depth = 0) {
  if (!node || typeof node !== "object" || depth > 8 || out.length >= 24) return;
  if (Array.isArray(node)) {
    for (const item of node) collectNestedSentences(item, out, depth + 1);
    return;
  }
  if (typeof node.sent === "string") out.push(node.sent);
  if (typeof node.jp === "string") out.push(node.jp);
  if (typeof node.orig === "string") out.push(node.orig);
  if (typeof node.sentence === "string") out.push(node.sentence);
  for (const val of Object.values(node)) {
    if (val && typeof val === "object") collectNestedSentences(val, out, depth + 1);
  }
}

async function fetchYoudaoExamples(word, lang, signal) {
  const le = YOUDAO_LE_MAP[lang];
  if (!le) return [];
  const url = `https://dict.youdao.com/jsonapi_s?doctype=json&jsonversion=4&q=${encodeURIComponent(word)}&le=${encodeURIComponent(le)}`;
  try {
    const data = await safeFetchJson(url, { credentials: "omit", signal }, 3500, "Youdao Examples");
    if (!data || typeof data !== "object" || Array.isArray(data)) return [];

    const candidates = [];
    if (lang === "ja") {
      collectNestedSentences(data.newjc, candidates);
      collectNestedSentences(data.jc, candidates);
    } else if (lang === "ko") {
      collectNestedSentences(data.kc, candidates);
      collectNestedSentences(data["longchao-kc"], candidates);
    }

    const pairs = Array.isArray(data?.blng_sents_part?.["sentence-pair"])
      ? data.blng_sents_part["sentence-pair"]
      : [];
    for (const pair of pairs) {
      if (typeof pair?.sentence === "string") candidates.push(pair.sentence);
      if ((lang === "zh-cn" || lang === "zh-tw") && typeof pair?.["sentence-translation"] === "string") {
        candidates.push(pair["sentence-translation"]);
      }
    }

    // Require exact word presence for Chinese and French so unrelated fallback sentences are rejected
    const requireWordMatch = lang === "zh-cn" || lang === "zh-tw" || lang === "fr";
    return rankAndPickExamples(candidates, word, lang, requireWordMatch);
  } catch {
    return [];
  }
}

async function fetchTatoebaExamples(word, lang, signal) {
  const iso3 = TATOEBA_LANG_MAP[lang];
  if (!iso3) return [];
  const url = `https://api.tatoeba.org/unstable/sentences?lang=${encodeURIComponent(iso3)}&q=${encodeURIComponent(word)}&sort=relevance&limit=10`;
  try {
    const data = await safeFetchJson(url, { credentials: "omit", signal }, 3500, "Tatoeba Examples");
    const rows = Array.isArray(data?.data) ? data.data : [];
    const candidates = rows.map((r) => r?.text).filter((t) => typeof t === "string" && t.trim());
    return rankAndPickExamples(candidates, word, lang, false);
  } catch {
    return [];
  }
}

export async function fetchMultilingualExamples(word, lang = "auto", signal) {
  const cleanWord = String(word || "").replace(/\s+/g, " ").trim();
  if (!cleanWord || cleanWord.length > 60) return [];
  const resolvedLang = resolveExampleLang(cleanWord, lang);
  if (!resolvedLang || resolvedLang === "auto") return [];

  const cacheKey = `${resolvedLang}::${cleanWord.toLowerCase()}`;
  if (exampleCache.has(cacheKey)) {
    const cached = exampleCache.get(cacheKey);
    setExampleCache(cacheKey, cached);
    return cached.map((x) => ({ ...x }));
  }

  let results = [];
  if (YOUDAO_LE_MAP[resolvedLang]) {
    results = await fetchYoudaoExamples(cleanWord, resolvedLang, signal);
  }
  if (results.length === 0 && TATOEBA_LANG_MAP[resolvedLang]) {
    results = await fetchTatoebaExamples(cleanWord, resolvedLang, signal);
  }

  if (results.length > 0) {
    if (!signal?.aborted) setExampleCache(cacheKey, results);
  }
  return results.map((x) => ({ ...x }));
}

export function clearExampleCache() {
  exampleCache.clear();
}
