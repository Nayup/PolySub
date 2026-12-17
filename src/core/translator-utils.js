import { DEFAULT_SETTINGS, providerConfig } from "./constants.js";

export function isAllowedBiliSubUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
  try {
    const normalized = rawUrl.startsWith("//") ? "https:" + rawUrl : rawUrl.trim();
    const u = new URL(normalized);
    if (u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    return (
      host === "hdslb.com" ||
      host.endsWith(".hdslb.com") ||
      host === "bilibili.com" ||
      host.endsWith(".bilibili.com")
    );
  } catch {
    return false;
  }
}

export function hashString(str) {
  const s = String(str || "");
  if (!s) return "0";
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function getProviderModel(provider, settings = {}) {
  const def = providerConfig(provider);
  const field = def?.modelKey;
  return field ? settings[field]?.trim() || def.emptyModel || DEFAULT_SETTINGS[field] || "" : "";
}

function endpointKey(provider, settings) {
  const def = providerConfig(provider);
  if (!def?.urlKey) return "";
  let raw = settings[def.urlKey]?.trim() || DEFAULT_SETTINGS[def.urlKey] || "";
  if (def.baseUrl) raw = raw.replace(/\/+$/, "");
  try {
    const url = new URL(raw);
    url.hash = "";
    // Endpoint paths and query parameters may contain credentials.
    return hashString(url.href);
  } catch {
    return hashString(raw);
  }
}

export function translationConfigKey(provider, settings = {}, sl, tl, needPhonetic = false, ipaAccent = "auto") {
  const isAI = providerConfig(provider)?.isAI;
  return JSON.stringify([
    needPhonetic ? 4 : 3, provider, endpointKey(provider, settings), getProviderModel(provider, settings),
    settings.allowCloudForLocal === true, isAI ? hashString(settings.customPrompt) : "", settings.fallbackProvider || "auto",
    sl || "auto", tl || "vi", needPhonetic ? ipaAccent : ""
  ]);
}

export function buildTranslationCacheKey(provider, settings, sl, tl, text, needPhonetic = false, ipaAccent = "auto") {
  return translationConfigKey(provider, settings, sl, tl, needPhonetic, ipaAccent) + "|" + text;
}

export function dedupeBatchTexts(texts) {
  const uniqueTexts = [];
  const seen = new Map();
  const indexMap = [];
  for (let i = 0; i < texts.length; i++) {
    const t = String(texts[i] ?? "");
    if (seen.has(t)) {
      indexMap.push(seen.get(t));
    } else {
      const idx = uniqueTexts.length;
      seen.set(t, idx);
      uniqueTexts.push(t);
      indexMap.push(idx);
    }
  }
  return { uniqueTexts, indexMap };
}

export function buildBatchPrompt(texts, targetLangCode = "vi", customPrompt = "", langNames = {}) {
  const targetLangName = langNames[targetLangCode] || targetLangCode;
  const instruction = customPrompt?.trim()
    ? customPrompt.replace(/\{\{targetLang\}\}/gi, targetLangName)
    : `Bạn là chuyên gia dịch thuật phụ đề và lời bài hát. Hãy dịch danh sách các dòng thoại/lời bài hát sau sang ${targetLangName}. Lưu ý: một số dòng có thể là phụ đề tự động (ASR) bị nghe nhầm từ đồng âm (ví dụ "son" thay vì "sun") hoặc cắt câu lửng; hãy đọc ngữ cảnh liền mạch của cả đoạn trước và sau để hiểu đúng nghĩa thật rồi dịch thật tự nhiên, mượt mà và đúng sắc thái.`;

  return `${instruction}

Quy tắc định dạng BẮT BUỘC: Trả về DUY NHẤT một JSON array chứa đúng ${texts.length} chuỗi bản dịch tương ứng theo đúng thứ tự. Không gộp dòng, không bỏ dòng, không thêm giải thích hay markdown.

Danh sách đầu vào (${texts.length} dòng):
${JSON.stringify(texts)}`;
}

export function translationText(value) {
  return typeof value === "string" && value.trim() !== "[object Object]" ? value.trim() : "";
}

export function extractJsonArray(rawText, expectedLength) {
  if (typeof rawText !== "string") throw new Error("Invalid AI response");
  let cleaned = String(rawText || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start !== -1 && end !== -1 && end > start) cleaned = cleaned.slice(start, end + 1);
  const arr = JSON.parse(cleaned);
  if (!Array.isArray(arr)) throw new Error("AI không trả về mảng JSON");
  if (arr.length !== expectedLength) {
    const err = new Error(`AI trả sai số dòng (${arr.length}/${expectedLength})`);
    err.code = "LENGTH_MISMATCH";
    throw err;
  }
  const values = arr.map(translationText);
  if (values.some((value) => !value)) {
    throw Object.assign(new Error("Invalid translation row"), { code: "INVALID_ROW", values });
  }
  return values;
}

export function parseRetryAfterMs(headerVal, capMs = 8000) {
  if (!headerVal) return 0;
  const sec = Number(headerVal);
  if (Number.isFinite(sec) && sec > 0) return Math.min(capMs, Math.round(sec * 1000));
  const dt = Date.parse(headerVal);
  if (!Number.isNaN(dt)) {
    const diff = dt - Date.now();
    if (diff > 0) return Math.min(capMs, diff);
  }
  return 0;
}

export function splitMarkedTranslation(translatedFull, expectedCount, originalTexts) {
  const parts = [];
  let cursor = 0;
  let valid = true;
  for (let i = 1; i < expectedCount; i++) {
    const regex = new RegExp(`\\[\\[\\s*${i}\\s*\\]\\]`);
    const match = regex.exec(translatedFull.slice(cursor));
    if (!match) {
      valid = false;
      break;
    }
    parts.push(translatedFull.slice(cursor, cursor + match.index).trim());
    cursor += match.index + match[0].length;
  }
  if (valid) {
    parts.push(translatedFull.slice(cursor).trim());
    if (parts.length === expectedCount && parts.every((p, i) => p || !originalTexts[i].trim())) {
      return parts;
    }
  }
  return null;
}

export function getFallbackChain(primaryProvider, fallbackSetting = "auto") {
  if (fallbackSetting === "none") return [];
  if (fallbackSetting === "google") return primaryProvider === "google" ? [] : ["google"];
  if (fallbackSetting === "microsoft") return primaryProvider === "microsoft" ? [] : ["microsoft"];
  if (primaryProvider === "google") return ["microsoft", "mymemory"];
  return ["google"];
}
