import { sleep } from "../../platform/api.js";
import { isSameLanguage } from "../../core/language.js";
import { splitMarkedTranslation, translationText } from "../../core/translator-utils.js";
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
  return translationText(data.responseData?.translatedText);
}

export async function translateMyMemoryBatch(texts, sl, tl, email, signal) {
  if (!sl || sl === "auto") throw new Error("MyMemory requires a source language (auto unsupported)");
  const src = sl;
  const target = tl || "vi";
  if (isSameLanguage(src, target)) return texts.map(() => "");

  const results = [];
  let chunk = [];
  const encoder = new TextEncoder();
  const byteLength = (value) => encoder.encode(value).length;
  const join = (items) => items.map((t, idx) => idx === 0 ? t : `[[${idx}]] ${t}`).join(" ");

  async function translateLine(line) {
    if (byteLength(line) <= 450) return translateMyMemoryRequest(line, src, target, email, signal);
    // Prefer word boundaries. A single long token can still be split between
    // Unicode code points, never inside a UTF-16 surrogate pair.
    const parts = [];
    let piece = "", bytes = 0;
    for (const token of line.match(/\s+|\S+/gu) || []) {
      const size = byteLength(token);
      if (piece && bytes + size > 450) {
        parts.push(piece);
        bytes = 0;
        piece = "";
      }
      if (size <= 450) {
        bytes += size;
        piece += token;
        continue;
      }
      for (const char of token) {
        const charBytes = byteLength(char);
        if (bytes + charBytes > 450) {
          parts.push(piece);
          bytes = 0;
          piece = "";
        }
        bytes += charBytes;
        piece += char;
      }
    }
    if (piece) parts.push(piece);
    let value = "";
    for (const part of parts) {
      const input = part.trim();
      if (!input) {
        value += part;
        continue;
      }
      const result = await translateMyMemoryRequest(input, src, target, email, signal);
      if (!result) return "";
      value += part.replace(input, () => result);
    }
    return value;
  }

  async function processChunk(items) {
    if (items.length === 1) {
      return [await translateLine(items[0])];
    }
    const joined = join(items);
    const translatedFull = await translateMyMemoryRequest(joined, src, target, email, signal);
    const marked = splitMarkedTranslation(translatedFull, items.length, items);
    if (marked) return marked;

    const singleResults = [];
    for (const item of items) {
      singleResults.push(await translateLine(item));
      await sleep(350);
    }
    return singleResults;
  }

  for (const t of texts) {
    const clean = t.replace(/\n+/g, " ").trim();
    if (chunk.length > 0 && (chunk.length >= 7 || byteLength(join([...chunk, clean])) > 450)) {
      results.push(...(await processChunk(chunk)));
      await sleep(200);
      chunk = [];
    }
    chunk.push(clean);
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
