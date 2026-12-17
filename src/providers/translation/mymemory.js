import { sleep } from "../../platform/api.js";
import { isSameLanguage } from "../../core/language.js";
import { splitMarkedTranslation } from "../../core/translator-utils.js";
import { safeFetchJson, withRetry } from "../http.js";

async function translateMyMemoryRequest(q, src, target, email, signal) {
  const emailParam = email ? `&de=${encodeURIComponent(email)}` : "";
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=${encodeURIComponent(src)}|${encodeURIComponent(target)}${emailParam}`;
  const data = await withRetry(
    async () => {
      const json = await safeFetchJson(url, { signal }, 12000, "MyMemory");
      if (json.responseStatus && Number(json.responseStatus) !== 200) {
        const err = new Error(json.responseDetails || `MyMemory lỗi mã ${json.responseStatus}`);
        err.status = Number(json.responseStatus);
        throw err;
      }
      return json;
    },
    { maxRetries: 2, baseDelayMs: 1400 }
  );
  return data.responseData?.translatedText || "";
}

export async function translateMyMemoryBatch(texts, sl, tl, email, signal) {
  const src = !sl || sl === "auto" ? "en" : sl;
  const target = tl || "vi";
  if (isSameLanguage(src, target)) return texts.map(() => "");

  const results = [];
  let chunk = [];
  let charCount = 0;

  async function processChunk(items) {
    if (items.length === 1) {
      return [await translateMyMemoryRequest(items[0].slice(0, 450), src, target, email, signal)];
    }
    const joined = items.map((t, idx) => (idx === 0 ? t : `[[${idx}]] ${t}`).replace(/\n+/g, " ")).join(" ");
    const translatedFull = await translateMyMemoryRequest(joined, src, target, email, signal);
    const marked = splitMarkedTranslation(translatedFull, items.length, items);
    if (marked) return marked;

    const singleResults = [];
    for (const item of items) {
      singleResults.push(await translateMyMemoryRequest(item.slice(0, 450), src, target, email, signal));
      await sleep(350);
    }
    return singleResults;
  }

  for (const t of texts) {
    const clean = t.replace(/\n+/g, " ").trim();
    const len = clean.length + 8;
    if (chunk.length > 0 && (charCount + len > 400 || chunk.length >= 7)) {
      results.push(...(await processChunk(chunk)));
      await sleep(200);
      chunk = [];
      charCount = 0;
    }
    chunk.push(clean);
    charCount += len;
  }
  if (chunk.length > 0) {
    results.push(...(await processChunk(chunk)));
  }
  return results;
}

export const mymemoryProvider = {
  id: "mymemory",
  isAI: false,
  translateBatch: (texts, sl, tl, settings = {}) =>
    translateMyMemoryBatch(texts, sl, tl, settings.mymemoryEmail?.trim(), settings.signal)
};
