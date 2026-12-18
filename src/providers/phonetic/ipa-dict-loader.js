import { fetchWithTimeout } from "../http.js";

const OOV_CACHE_MAX = 500;
const DEFAULT_RETRY_COOLDOWN_MS = 60000;
const DEFAULT_OOV_CIRCUIT_MS = 30000;
const OOV_TIMEOUT_MS = 900;

export function createIpaDictLoader(api, options = {}) {
  const dictCache = new Map(); // lang -> Promise<Map<string, string>>
  const failedLoadAt = new Map(); // lang -> timestamp of last failed load
  const oovCache = new Map(); // `${lang}::${word}` -> string
  const customLoadFn = typeof options.loadDictText === "function" ? options.loadDictText : null;
  const allowOnlineOov = options.allowOnlineOov !== false;
  const retryCooldownMs = typeof options.retryCooldownMs === "number" ? options.retryCooldownMs : DEFAULT_RETRY_COOLDOWN_MS;
  const oovCircuitMs = typeof options.oovCircuitMs === "number" ? options.oovCircuitMs : DEFAULT_OOV_CIRCUIT_MS;
  let oovDisabledUntil = 0;

  function setOovCache(key, val) {
    if (oovCache.has(key)) oovCache.delete(key);
    oovCache.set(key, val);
    if (oovCache.size > OOV_CACHE_MAX) {
      const oldest = oovCache.keys().next().value;
      if (oldest !== undefined) oovCache.delete(oldest);
    }
  }

  function getOovCached(langCode, word) {
    const key = `${String(langCode || "en").toLowerCase()}::${String(word || "").toLowerCase()}`;
    return oovCache.get(key) || "";
  }

  function parseTsvIntoMap(tsvText) {
    const map = new Map();
    if (!tsvText || typeof tsvText !== "string") return map;
    const lines = tsvText.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const tab = line.indexOf("\t");
      if (tab <= 0) continue;
      const word = line.slice(0, tab);
      const ipa = line.slice(tab + 1);
      if (word && ipa) map.set(word, ipa);
    }
    return map;
  }

  async function decompressGzipResponse(res) {
    if (typeof DecompressionStream === "function" && res.body && typeof res.body.pipeThrough === "function") {
      const ds = new DecompressionStream("gzip");
      const decompressedStream = res.body.pipeThrough(ds);
      return await new Response(decompressedStream).text();
    }
    if (typeof DecompressionStream === "function" && typeof res.arrayBuffer === "function") {
      const buf = await res.arrayBuffer();
      const ds = new DecompressionStream("gzip");
      return await new Response(new Blob([buf]).stream().pipeThrough(ds)).text();
    }
    return "";
  }

  async function loadLanguageDict(langCode) {
    const lang = String(langCode || "en").toLowerCase();
    if (dictCache.has(lang)) return await dictCache.get(lang);

    // Prevent retry storms when an asset is missing or corrupt
    const lastFail = failedLoadAt.get(lang) || 0;
    if (lastFail > 0 && Date.now() - lastFail < retryCooldownMs) {
      return new Map();
    }

    const promise = (async () => {
      if (customLoadFn) {
        try {
          const text = await customLoadFn(lang);
          return parseTsvIntoMap(text);
        } catch {
          return new Map();
        }
      }

      if (!api?.runtime?.getURL || typeof fetch !== "function") {
        return new Map();
      }

      try {
        const assetUrl = api.runtime.getURL(`data/ipa-${lang}.tsv.gz`);
        const res = await fetch(assetUrl);
        if (!res || !res.ok) return new Map();
        const tsv = await decompressGzipResponse(res);
        return parseTsvIntoMap(tsv);
      } catch {
        return new Map();
      }
    })();

    dictCache.set(lang, promise);
    const loaded = await promise;
    if (loaded.size === 0 && !customLoadFn) {
      dictCache.delete(lang);
      failedLoadAt.set(lang, Date.now());
    } else {
      failedLoadAt.delete(lang);
    }
    return loaded;
  }

  async function lookupOnlineOovEn(word, signal) {
    if (!allowOnlineOov || typeof fetch !== "function") return "";
    if (Date.now() < oovDisabledUntil) return "";
    const clean = String(word || "").toLowerCase().trim();
    if (!clean || !/^[a-z]{3,28}$/.test(clean)) return "";
    const key = `en::${clean}`;
    if (oovCache.has(key)) return oovCache.get(key);

    try {
      const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`;
      const { res, data } = await fetchWithTimeout(url, { credentials: "omit", signal }, OOV_TIMEOUT_MS,
        async res => ({ res, data: res?.ok ? await res.json() : null }));
      if (!res || !res.ok) {
        if (res && (res.status === 429 || res.status >= 500)) {
          oovDisabledUntil = Date.now() + oovCircuitMs;
        } else {
          setOovCache(key, "");
        }
        return "";
      }
      let found = "";
      if (Array.isArray(data)) {
        for (const entry of data) {
          if (typeof entry?.phonetic === "string" && entry.phonetic.trim()) {
            found = entry.phonetic.trim();
            break;
          }
          if (Array.isArray(entry?.phonetics)) {
            const p = entry.phonetics.find((x) => typeof x?.text === "string" && x.text.trim());
            if (p) {
              found = p.text.trim();
              break;
            }
          }
        }
      }
      const normalized = found
        .replace(/^\/|\/$/g, "")
        .replace(/ɹ/g, "r")
        .replace(/ɫ/g, "l")
        .replace(/ɝ/g, "ɜr")
        .replace(/ɚ/g, "ər")
        .trim();
      if (signal?.aborted) return "";
      setOovCache(key, normalized);
      return normalized;
    } catch {
      if (signal?.aborted) return "";
      // Network offline or timed out: trip circuit breaker so subsequent batches incur 0ms delay
      oovDisabledUntil = Date.now() + oovCircuitMs;
      return "";
    }
  }

  function isDictLoaded(langCode) {
    return dictCache.has(String(langCode || "en").toLowerCase());
  }

  function clearCache() {
    dictCache.clear();
    failedLoadAt.clear();
    oovCache.clear();
    oovDisabledUntil = 0;
  }

  return {
    loadLanguageDict,
    lookupOnlineOovEn,
    getOovCached,
    isDictLoaded,
    clearCache
  };
}
