import { sleep } from "../../platform/api.js";
import { needsPhoneticRomanization } from "../../core/language.js";
import { parseRetryAfterMs, splitMarkedTranslation, translationText } from "../../core/translator-utils.js";
import { fetchWithTimeout, safeFetchJson, withRetry } from "../http.js";

export async function translateGoogleSingle(text, sl = "auto", tl = "vi", withDict = false, withRomaji = false, signal) {
  let dt = "&dt=t";
  if (withDict) dt += "&dt=bd&dt=rm&dt=ex&dt=md";
  else if (withRomaji) dt += "&dt=rm";
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl || "auto")}&tl=${encodeURIComponent(tl || "vi")}${dt}&q=${encodeURIComponent(text)}`;
  return await withRetry(() => safeFetchJson(url, { signal }, 12000, "Google"));
}

export async function translateGooglePost(texts, sl, tl, signal) {
  const params = new URLSearchParams();
  texts.forEach((t) => params.append("q", t.replace(/\n+/g, " ").trim()));
  const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(sl || "auto")}&tl=${encodeURIComponent(tl || "vi")}`;
  const data = await withRetry(() =>
    safeFetchJson(
      url,
      {
        method: "POST", signal,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString()
      },
      12000,
      "Google POST"
    )
  );
  if (Array.isArray(data) && data.length === texts.length) {
    return data.map((item) => translationText(Array.isArray(item) ? item[0] : item));
  }
  throw new Error("Google POST mismatch");
}

function readGoogleSegments(data) {
  const rows = data?.[0];
  if (!Array.isArray(rows) || rows.some((row) => !Array.isArray(row) || (row[0] != null && typeof row[0] !== "string"))) return "";
  return rows.map((row) => row[0] || "").join("").trim();
}

export async function translateGoogleBatch(texts, sl, tl, signal) {
  if (texts.length === 1) {
    const d = await translateGoogleSingle(texts[0], sl, tl, false, false, signal);
    return [readGoogleSegments(d)];
  }

  try {
    return await translateGooglePost(texts, sl, tl, signal);
  } catch (err) {
    if (signal?.aborted || err.isTimeout || err.status === 429 || err.status >= 500 || err instanceof TypeError) throw err;
  }

  const joined = texts.map((t, idx) => (idx === 0 ? t : `\n[[${idx}]]\n${t}`).replace(/\r/g, "")).join("");
  const data = await translateGoogleSingle(joined, sl, tl, false, false, signal);
  const translatedFull = readGoogleSegments(data);
  const marked = splitMarkedTranslation(translatedFull, texts.length, texts);
  if (marked) return marked;

  const fbJoined = texts.map((t) => t.replace(/\n+/g, " ")).join("\n");
  const fbData = await translateGoogleSingle(fbJoined, sl, tl, false, false, signal);
  const fbFull = readGoogleSegments(fbData);
  const lines = fbFull.split("\n").map((s) => s.trim());
  if (lines.length === texts.length && lines.every((p, i) => p || !texts[i].trim())) return lines;

  const singleResults = [];
  for (const t of texts) {
    const d = await translateGoogleSingle(t, sl, tl, false, false, signal);
    singleResults.push(readGoogleSegments(d));
    await sleep(120);
  }
  return singleResults;
}

function extractRomanizationText(data) {
  if (!Array.isArray(data?.[0])) return "";
  const rmRow = data[0].find((item) => Array.isArray(item) && typeof item[3] === "string" && item[3].trim());
  return rmRow && rmRow[3] ? rmRow[3].trim() : "";
}

function splitMarkedRomanization(raw, expectedLen) {
  if (!raw || expectedLen <= 0) return null;
  if (expectedLen === 1) return [raw.trim()];

  // Match [[1]], [ [1 ] ], [ [ 1 ] ] variants produced by Google dt=rm across CJK/JA/Thai/etc.
  const markerParts = raw.split(/\s*\[\s*\[\s*\d+\s*\]\s*\]\s*/).map((s) => s.trim());
  if (markerParts.length === expectedLen && markerParts.every((p) => p.length > 0)) {
    return markerParts;
  }

  const lineParts = raw
    .split("\n")
    .map((s) => s.replace(/^\[\s*\[\s*\d+\s*\]\s*\]\s*/, "").trim())
    .filter(Boolean);
  if (lineParts.length === expectedLen) {
    return lineParts;
  }
  return null;
}

async function fetchPhoneticChunk(chunkTexts, sl, tl, signal) {
  if (chunkTexts.length === 0) return [];
  if (chunkTexts.length === 1) {
    try {
      const d = await translateGoogleSingle(chunkTexts[0], sl || "auto", tl || "en", false, true, signal);
      return [extractRomanizationText(d)];
    } catch {
      return [""];
    }
  }

  try {
    const joined = chunkTexts.map((t, idx) => (idx === 0 ? t : `\n[[${idx}]]\n${t}`)).join("");
    const data = await translateGoogleSingle(joined, sl || "auto", tl || "en", false, true, signal);
    const rawRm = extractRomanizationText(data);
    if (!rawRm) return chunkTexts.map(() => "");
    const split = splitMarkedRomanization(rawRm, chunkTexts.length);
    if (split) return split;
  } catch { return chunkTexts.map(() => ""); }

  // Fallback: split in half recursively down to single-line requests so large batches (e.g. Japanese) never return empty
  if (chunkTexts.length > 2) {
    const mid = Math.ceil(chunkTexts.length / 2);
    const [left, right] = await Promise.all([
      fetchPhoneticChunk(chunkTexts.slice(0, mid), sl, tl, signal),
      fetchPhoneticChunk(chunkTexts.slice(mid), sl, tl, signal)
    ]);
    return [...left, ...right];
  }

  return await Promise.all(
    chunkTexts.map(async (text) => {
      try {
        const d = await translateGoogleSingle(text, sl || "auto", tl || "en", false, true, signal);
        return extractRomanizationText(d);
      } catch {
        return "";
      }
    })
  );
}

export async function fetchPhoneticsBatch(texts, sl, tl, signal) {
  const out = new Array(texts.length).fill("");
  const targetIdx = [];
  const targetTexts = [];
  texts.forEach((t, i) => {
    const clean = String(t || "").replace(/\n+/g, " ").trim();
    if (clean && needsPhoneticRomanization(clean, sl)) {
      targetIdx.push(i);
      targetTexts.push(clean);
    }
  });
  if (targetTexts.length === 0) return out;

  const phs = await fetchPhoneticChunk(targetTexts, sl, tl, signal);
  targetIdx.forEach((origI, k) => {
    out[origI] = phs[k] || "";
  });
  return out;
}

const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function uint8ToBase64(bytes) {
  let out = "";
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < len;
    const has2 = i + 2 < len;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_CHARS[(triplet >> 18) & 63];
    out += BASE64_CHARS[(triplet >> 12) & 63];
    out += has1 ? BASE64_CHARS[(triplet >> 6) & 63] : "=";
    out += has2 ? BASE64_CHARS[triplet & 63] : "=";
  }
  return out;
}

export function normalizeGoogleTtsLang(lang) {
  const raw = String(lang || "").trim().replace(/^ai-/i, "").replace(/_/g, "-");
  if (!raw || raw.toLowerCase() === "auto") return "en";
  const lower = raw.toLowerCase();
  if (lower === "zh" || lower === "zh-cn" || lower.startsWith("zh-hans") || lower === "zh-sg") return "zh-CN";
  if (lower === "zh-tw" || lower.startsWith("zh-hant")) return "zh-TW";
  if (lower === "zh-hk") return "zh-HK";
  if (/^[a-z]{2,3}(?:-[a-z0-9]{2,4})?$/i.test(raw)) {
    const parts = raw.split("-");
    return parts.length === 2 ? `${parts[0].toLowerCase()}-${parts[1].toUpperCase()}` : parts[0].toLowerCase();
  }
  return "en";
}

async function requestGoogleTts(cleanText, tl, signal) {
  const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(cleanText)}`;
  return await withRetry(async () => {
    return fetchWithTimeout(url, { credentials: "omit", signal }, 8000, async res => {
      if (!res.ok) {
        const err = new Error(`Google TTS HTTP ${res.status}`);
        err.status = res.status;
        err.retryAfterMs = parseRetryAfterMs(res.headers?.get?.("retry-after"), Infinity);
        throw err;
      }
      const contentType = String(res.headers?.get?.("content-type") || "audio/mpeg");
      if (!contentType.toLowerCase().includes("audio/")) {
        const err = new Error("Google TTS returned non-audio response");
        err.status = 400;
        throw err;
      }
      const buf = await res.arrayBuffer();
      if (!buf || buf.byteLength === 0 || buf.byteLength > 1500000) {
        throw new Error("Invalid TTS audio payload");
      }
      return {
        audioBase64: uint8ToBase64(new Uint8Array(buf)),
        mimeType: contentType.split(";")[0].trim() || "audio/mpeg",
        lang: tl
      };
    });
  }, { maxRetries: 1, baseDelayMs: 400 });
}

export async function fetchGoogleTtsAudio(text, lang = "en-US", signal) {
  const cleanText = String(text || "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!cleanText) throw new Error("Empty TTS text");
  const tl = normalizeGoogleTtsLang(lang);
  try {
    return await requestGoogleTts(cleanText, tl, signal);
  } catch (err) {
    // If a regional subtag (e.g. xx-YY) is rejected with 400, retry with base language code
    if (err?.status === 400 && tl.includes("-") && !tl.toLowerCase().startsWith("zh-")) {
      return await requestGoogleTts(cleanText, tl.split("-")[0], signal);
    }
    throw err;
  }
}

export const googleProvider = {
  id: "google",
  isAI: false,
  translateBatch: (texts, sl, tl, settings) => translateGoogleBatch(texts, sl, tl, settings?.signal)
};
