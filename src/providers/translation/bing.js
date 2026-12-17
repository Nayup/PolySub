import { getApi, sleep } from "../../platform/api.js";
import { STORAGE_KEYS } from "../../core/messages.js";
import { splitMarkedTranslation } from "../../core/translator-utils.js";
import { fetchWithTimeout, safeFetchJson, withRetry } from "../http.js";

export function createBingProvider(api = getApi()) {
  let bingAuthMemory = { ig: "", iid: "", key: "", token: "", origin: "https://www.bing.com", expiresAt: 0 };

  async function loadBingAuthCache() {
    if (bingAuthMemory.token && Date.now() < bingAuthMemory.expiresAt) return bingAuthMemory;
    try {
      if (api?.storage?.session?.get) {
        const res = await api.storage.session.get(STORAGE_KEYS.BING_AUTH);
        if (res?.dtBingAuth?.token && Date.now() < res.dtBingAuth.expiresAt) {
          bingAuthMemory = res.dtBingAuth;
          return bingAuthMemory;
        }
      }
    } catch {}
    return null;
  }

  async function saveBingAuthCache(auth) {
    bingAuthMemory = auth;
    try {
      if (api?.storage?.session?.set) {
        await api.storage.session.set({ [STORAGE_KEYS.BING_AUTH]: auth });
      }
    } catch {}
  }

  async function invalidateBingAuthCache() {
    bingAuthMemory = { ig: "", iid: "", key: "", token: "", origin: "https://www.bing.com", expiresAt: 0 };
    try {
      if (api?.storage?.session?.remove) {
        await api.storage.session.remove(STORAGE_KEYS.BING_AUTH);
      }
    } catch {}
  }

  async function getBingAuth(signal) {
    const cached = await loadBingAuthCache();
    if (cached) return cached;
    const { res, html } = await fetchWithTimeout("https://www.bing.com/translator", { credentials: "include", signal }, 10000,
      async res => ({ res, html: res.ok ? await res.text() : "" }));
    if (!res.ok) {
      const err = new Error(`Không truy cập được Bing Translator (HTTP ${res.status})`);
      err.status = res.status;
      throw err;
    }
    const origin = new URL(res.url).origin;
    const igMatch = html.match(/IG\s*:\s*["']([A-Za-z0-9]+)["']/);
    const iidMatch = html.match(/data-iid=["']([^"']+)["']/);
    const paramsMatch = html.match(/params_AbusePreventionHelper\s*=\s*\[(\d+)\s*,\s*["']([^"']+)["']\s*,\s*(\d+)\]/);
    if (!igMatch || !paramsMatch) throw new Error("Không lấy được phiên dịch từ Bing");
    const next = {
      ig: igMatch[1],
      iid: iidMatch ? iidMatch[1] : "translator.5028",
      key: paramsMatch[1],
      token: paramsMatch[2],
      origin,
      expiresAt: Date.now() + 8 * 60 * 1000
    };
    await saveBingAuthCache(next);
    return next;
  }

  async function bingPost(auth, bodyParams, signal) {
    const url = `${auth.origin}/ttranslatev3?isVertical=1&&IG=${encodeURIComponent(auth.ig)}&IID=${encodeURIComponent(auth.iid)}.1`;
    let data;
    try {
      data = await safeFetchJson(
        url,
        {
          method: "POST", signal,
          credentials: "include",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: bodyParams.toString()
        },
        12000,
        "Bing"
      );
    } catch (err) {
      await invalidateBingAuthCache();
      throw err;
    }
    if (!Array.isArray(data) || (data.statusCode && data.statusCode !== 200)) {
      await invalidateBingAuthCache();
      const err = new Error(`Bing mã ${data?.statusCode || "?"}${data?.errorMessage ? ": " + data.errorMessage : ""}`);
      err.status = Number(data?.statusCode) || 502;
      throw err;
    }
    return (data[0]?.translations?.[0]?.text || "").trim();
  }

  async function translateBingSingle(text, tl, auth, signal) {
    const body = new URLSearchParams({
      fromLang: "auto-detect",
      text: text.replace(/\n+/g, " ").trim(),
      to: tl || "vi",
      token: auth.token,
      key: auth.key,
      tryFetchingGenderDebiasedTranslations: "true"
    });
    return await withRetry(() => bingPost(auth, body, signal), { maxRetries: 1 });
  }

  async function translateBingChunk(texts, tl, auth, signal) {
    if (texts.length === 1) {
      return [await translateBingSingle(texts[0], tl, auth, signal)];
    }

    const joined = texts.map((t, idx) => (idx === 0 ? t : `\n[[${idx}]]\n${t}`).replace(/\r/g, "")).join("");
    const body = new URLSearchParams({
      fromLang: "auto-detect",
      text: joined,
      to: tl || "vi",
      token: auth.token,
      key: auth.key,
      tryFetchingGenderDebiasedTranslations: "true"
    });
    const translatedFull = await withRetry(() => bingPost(auth, body, signal), { maxRetries: 1 });
    const marked = splitMarkedTranslation(translatedFull, texts.length, texts);
    if (marked) return marked;

    const bodyLines = new URLSearchParams({
      fromLang: "auto-detect",
      text: texts.map((t) => t.replace(/\n+/g, " ")).join("\n"),
      to: tl || "vi",
      token: auth.token,
      key: auth.key
    });
    const lineText = await withRetry(() => bingPost(auth, bodyLines, signal), { maxRetries: 1 });
    const lines = lineText.split("\n").map((s) => s.trim());
    if (lines.length === texts.length && lines.every((p, i) => p || !texts[i].trim())) return lines;

    const singleResults = [];
    for (const t of texts) {
      singleResults.push(await translateBingSingle(t, tl, auth, signal));
      await sleep(80);
    }
    return singleResults;
  }

  async function translateBatch(texts, _sl, tl, { signal } = {}) {
    const auth = await getBingAuth(signal);
    const results = [];
    let chunk = [];
    let charCount = 0;

    for (const t of texts) {
      const len = t.length + 8;
      if (chunk.length > 0 && (charCount + len > 750 || chunk.length >= 12)) {
        results.push(...(await translateBingChunk(chunk, tl, auth, signal)));
        chunk = [];
        charCount = 0;
      }
      chunk.push(t);
      charCount += len;
    }
    if (chunk.length > 0) {
      results.push(...(await translateBingChunk(chunk, tl, auth, signal)));
    }
    return results;
  }

  return {
    id: "microsoft",
    isAI: false,
    translateBatch,
    invalidateBingAuthCache
  };
}
