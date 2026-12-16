export const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const segmenterCache = new Map();

function getWordSegmenter(locale) {
  if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return null;
  const key = locale || "zh";
  if (!segmenterCache.has(key)) {
    try {
      segmenterCache.set(key, new Intl.Segmenter(key, { granularity: "word" }));
    } catch {
      segmenterCache.set(key, null);
    }
  }
  return segmenterCache.get(key);
}

export function countSyllables(word) {
  const w = String(word || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  if (!w) return 1;
  if (w.length <= 3) return 1;
  const cleaned = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  const m = cleaned.match(/[aeiouy]{1,2}/g);
  return Math.max(1, m ? m.length : 1);
}

function inferSegmenterLocale(text, langHint = "") {
  const h = String(langHint || "").toLowerCase();
  if (h.startsWith("ja")) return "ja";
  if (h.startsWith("zh")) return "zh-CN";
  if (h.startsWith("ko")) return "ko";
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return "ja";
  if (/[\p{Script=Hangul}]/u.test(text)) return "ko";
  return "zh-CN";
}

export function tokenizeSubtitleText(text, langHint = "", options = {}) {
  const raw = String(text || "");
  if (!raw) return [];
  const splitCjkChars = !!options.splitCjkChars;

  if (!splitCjkChars && CJK_CHAR_RE.test(raw)) {
    const seg = getWordSegmenter(inferSegmenterLocale(raw, langHint));
    if (seg) {
      const out = [];
      for (const item of seg.segment(raw)) {
        const part = item.segment;
        if (!part) continue;
        const isSpace = /^\s+$/.test(part);
        const isCjk = !isSpace && CJK_CHAR_RE.test(part);
        out.push({ text: part, isSpace, isCjk });
      }
      return out;
    }
  }

  const out = [];
  const re = /(\s+|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+)/gu;
  let m;
  while ((m = re.exec(raw)) !== null) {
    const part = m[0];
    const isSpace = /^\s+$/.test(part);
    const isCjk = !isSpace && CJK_CHAR_RE.test(part);
    out.push({ text: part, isSpace, isCjk });
  }
  return out;
}
