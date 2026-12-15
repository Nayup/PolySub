if (typeof importScripts === "function") {
  importScripts("shared/constants.js", "shared/parsers.js", "shared/translator-utils.js");
}

const api = typeof browser !== "undefined" ? browser : chrome;
const Shared = globalThis.DuazShared || {};

const {
  LANG_NAMES,
  mergeSettings,
  isSameLanguage,
  detectTextMatchesTarget,
  isCjkLanguageOrText,
  convertLyricsPlusToLines,
  cleanMusicTitle,
  cleanArtistName,
  normSearchStr,
  pickBestLrclibMatch,
  isAllowedBiliSubUrl,
  buildTranslationCacheKey,
  dedupeBatchTexts,
  buildBatchPrompt,
  extractJsonArray,
  parseRetryAfterMs
} = Shared;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- L1 MEMORY + PERSISTENT INDEXEDDB CACHE (SURVIVES MV3 SW TERMINATION) ---
const L1_MAX = 2000;
const TRANS_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LYRICS_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const l1TransCache = new Map();
const l1LyricsCache = new Map();
let cacheDbPromise = null;
let writeOpsSincePrune = 0;

function openCacheDb() {
  if (cacheDbPromise) return cacheDbPromise;
  if (typeof indexedDB === "undefined") {
    cacheDbPromise = Promise.resolve(null);
    return cacheDbPromise;
  }
  cacheDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open("DuazTubeCacheV1", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("translations")) {
          const st = db.createObjectStore("translations", { keyPath: "k" });
          st.createIndex("ts", "ts", { unique: false });
        }
        if (!db.objectStoreNames.contains("lyrics")) {
          const st2 = db.createObjectStore("lyrics", { keyPath: "k" });
          st2.createIndex("ts", "ts", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return cacheDbPromise;
}

function l1Set(map, key, val) {
  if (map.size >= L1_MAX) {
    map.delete(map.keys().next().value);
  }
  map.set(key, val);
}

async function idbGetMany(storeName, keys, ttlMs) {
  const out = new Map();
  const db = await openCacheDb();
  if (!db || keys.length === 0) return out;
  const now = Date.now();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      let pending = keys.length;
      keys.forEach((k) => {
        const req = store.get(k);
        req.onsuccess = () => {
          const rec = req.result;
          if (rec && now - (rec.ts || 0) <= ttlMs) {
            out.set(k, rec);
          }
          if (--pending === 0) resolve(out);
        };
        req.onerror = () => {
          if (--pending === 0) resolve(out);
        };
      });
    } catch {
      resolve(out);
    }
  });
}

async function idbPutMany(storeName, records, maxRecords) {
  const db = await openCacheDb();
  if (!db || records.length === 0) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      records.forEach((rec) => store.put(rec));
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
  writeOpsSincePrune += records.length;
  if (writeOpsSincePrune >= 200) {
    writeOpsSincePrune = 0;
    pruneIdbStore(storeName, maxRecords).catch(() => {});
  }
}

async function pruneIdbStore(storeName, maxRecords) {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      const countReq = store.count();
      countReq.onsuccess = () => {
        const excess = (countReq.result || 0) - maxRecords;
        if (excess <= 0) {
          resolve();
          return;
        }
        let removed = 0;
        const idx = store.index("ts");
        const curReq = idx.openCursor();
        curReq.onsuccess = () => {
          const cursor = curReq.result;
          if (cursor && removed < excess) {
            cursor.delete();
            removed++;
            cursor.continue();
          }
        };
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function clearAllCaches() {
  l1TransCache.clear();
  l1LyricsCache.clear();
  const db = await openCacheDb();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(["translations", "lyrics"], "readwrite");
      tx.objectStore("translations").clear();
      tx.objectStore("lyrics").clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// --- SETTINGS & SECURITY HELPERS ---
async function getStoredSettings() {
  try {
    const res = await api.storage.local.get("ltSettings");
    return mergeSettings(res?.ltSettings);
  } catch {
    return mergeSettings(null);
  }
}

function isExtensionPageSender(sender) {
  try {
    const base = api.runtime.getURL("");
    return typeof sender?.url === "string" && sender.url.startsWith(base);
  } catch {
    return false;
  }
}

function isBilibiliSender(sender) {
  if (isExtensionPageSender(sender)) return true;
  const candidate = sender?.url || sender?.tab?.url || "";
  try {
    const u = new URL(candidate);
    return u.hostname === "bilibili.com" || u.hostname.endsWith(".bilibili.com");
  } catch {
    return false;
  }
}

// --- NETWORK HELPERS: TIMEOUT, SAFE JSON, EXPONENTIAL BACKOFF ---
async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } catch (err) {
    if (err && err.name === "AbortError") {
      const te = new Error(`Hết thời gian chờ (${Math.round(timeoutMs / 1000)}s)`);
      te.name = "AbortError";
      te.isTimeout = true;
      throw te;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function safeFetchJson(url, options = {}, timeoutMs = 12000, label = "API") {
  const res = await fetchWithTimeout(url, options, timeoutMs);
  const rawText = await res.text();
  let data = null;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const apiMsg = data?.error?.message || data?.errorMessage || data?.message || "";
    const err = new Error(apiMsg || `${label} HTTP ${res.status}`);
    err.status = res.status;
    err.retryAfterMs = parseRetryAfterMs(res.headers?.get?.("retry-after"));
    throw err;
  }
  if (data === null) {
    const err = new Error(`${label} trả về dữ liệu không phải JSON`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function isRetryableError(err) {
  if (!err) return false;
  if (err.isTimeout || err.name === "AbortError") return true;
  const st = Number(err.status || 0);
  if (st === 429 || st === 500 || st === 502 || st === 503 || st === 504) return true;
  if (err instanceof TypeError) return true;
  return false;
}

async function withRetry(fn, { maxRetries = 2, baseDelayMs = 850 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err;
      if (attempt >= maxRetries || !isRetryableError(err)) throw err;
      const jitter = Math.floor(Math.random() * 250);
      const waitMs = Math.max(err.retryAfterMs || 0, baseDelayMs * Math.pow(2, attempt) + jitter);
      await sleep(Math.min(8000, waitMs));
    }
  }
  throw lastErr;
}

// --- BING AUTH (PERSISTED IN STORAGE.SESSION) ---
let bingAuthMemory = { ig: "", iid: "", key: "", token: "", origin: "https://www.bing.com", expiresAt: 0 };

async function loadBingAuthCache() {
  if (bingAuthMemory.token && Date.now() < bingAuthMemory.expiresAt) return bingAuthMemory;
  try {
    if (api.storage?.session?.get) {
      const res = await api.storage.session.get("dtBingAuth");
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
    if (api.storage?.session?.set) {
      await api.storage.session.set({ dtBingAuth: auth });
    }
  } catch {}
}

async function invalidateBingAuthCache() {
  bingAuthMemory = { ig: "", iid: "", key: "", token: "", origin: "https://www.bing.com", expiresAt: 0 };
  try {
    if (api.storage?.session?.remove) {
      await api.storage.session.remove("dtBingAuth");
    }
  } catch {}
}

async function getBingAuth() {
  const cached = await loadBingAuthCache();
  if (cached) return cached;
  const res = await fetchWithTimeout("https://www.bing.com/translator", { credentials: "include" }, 10000);
  if (!res.ok) {
    const err = new Error(`Không truy cập được Bing Translator (HTTP ${res.status})`);
    err.status = res.status;
    throw err;
  }
  const origin = new URL(res.url).origin;
  const html = await res.text();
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

// --- GOOGLE TRANSLATE ---
async function translateGoogleSingle(text, sl = "auto", tl = "vi", withDict = false, withRomaji = false) {
  let dt = "&dt=t";
  if (withDict) dt += "&dt=bd&dt=rm";
  else if (withRomaji) dt += "&dt=rm";
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl || "auto")}&tl=${encodeURIComponent(tl || "vi")}${dt}&q=${encodeURIComponent(text)}`;
  return await withRetry(() => safeFetchJson(url, {}, 12000, "Google"));
}

async function translateGooglePost(texts, sl, tl) {
  const params = new URLSearchParams();
  texts.forEach((t) => params.append("q", t.replace(/\n+/g, " ").trim()));
  const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(sl || "auto")}&tl=${encodeURIComponent(tl || "vi")}`;
  const data = await withRetry(() =>
    safeFetchJson(
      url,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString()
      },
      12000,
      "Google POST"
    )
  );
  if (Array.isArray(data) && data.length === texts.length) {
    return data.map((item) => (Array.isArray(item) ? String(item[0] || "") : String(item || "")).trim());
  }
  throw new Error("Google POST mismatch");
}

function splitMarkedTranslation(translatedFull, expectedCount, originalTexts) {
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

async function translateGoogleBatch(texts, sl, tl) {
  if (texts.length === 1) {
    const d = await translateGoogleSingle(texts[0], sl, tl, false);
    return [d[0]?.map((item) => item?.[0] || "").join("").trim() || ""];
  }

  try {
    return await translateGooglePost(texts, sl, tl);
  } catch (err) {
    if (err.status === 429) throw err;
  }

  const joined = texts.map((t, idx) => (idx === 0 ? t : `\n[[${idx}]]\n${t}`).replace(/\r/g, "")).join("");
  const data = await translateGoogleSingle(joined, sl, tl, false);
  const translatedFull = data[0]?.map((item) => item?.[0] || "").join("") || "";
  const marked = splitMarkedTranslation(translatedFull, texts.length, texts);
  if (marked) return marked;

  const fbJoined = texts.map((t) => t.replace(/\n+/g, " ")).join("\n");
  const fbData = await translateGoogleSingle(fbJoined, sl, tl, false);
  const fbFull = fbData[0]?.map((item) => item?.[0] || "").join("") || "";
  const lines = fbFull.split("\n").map((s) => s.trim());
  if (lines.length === texts.length && lines.every((p, i) => p || !texts[i].trim())) return lines;

  const singleResults = [];
  for (const t of texts) {
    const d = await translateGoogleSingle(t, sl, tl, false);
    singleResults.push(d[0]?.map((item) => item?.[0] || "").join("").trim() || "");
    await sleep(120);
  }
  return singleResults;
}

// Fetch CJK Pinyin / Romaji / Romanization via Google dt=rm
async function fetchPhoneticsBatch(texts, sl, tl) {
  const out = new Array(texts.length).fill("");
  const cjkIdx = [];
  const cjkTexts = [];
  texts.forEach((t, i) => {
    if (t && isCjkLanguageOrText(sl, t)) {
      cjkIdx.push(i);
      cjkTexts.push(t.replace(/\n+/g, " ").trim());
    }
  });
  if (cjkTexts.length === 0) return out;

  try {
    const joined = cjkTexts.join("\n");
    const data = await translateGoogleSingle(joined, sl || "auto", tl || "en", false, true);
    const rmRow = Array.isArray(data?.[0])
      ? data[0].find((item) => Array.isArray(item) && typeof item[3] === "string" && item[3].trim())
      : null;
    if (rmRow && rmRow[3]) {
      const rmLines = rmRow[3].split("\n").map((s) => s.trim());
      if (rmLines.length === cjkTexts.length) {
        cjkIdx.forEach((origI, k) => {
          out[origI] = rmLines[k] || "";
        });
        return out;
      }
    }
    // Fallback per-line for small sets if newline count shifted
    if (cjkTexts.length <= 5) {
      for (let k = 0; k < cjkTexts.length; k++) {
        try {
          const d = await translateGoogleSingle(cjkTexts[k], sl || "auto", tl || "en", false, true);
          const item = Array.isArray(d?.[0])
            ? d[0].find((row) => Array.isArray(row) && typeof row[3] === "string" && row[3].trim())
            : null;
          if (item) out[cjkIdx[k]] = item[3].trim();
        } catch {}
      }
    }
  } catch {}
  return out;
}

// --- BING TRANSLATE ---
async function bingPost(auth, bodyParams) {
  const url = `${auth.origin}/ttranslatev3?isVertical=1&&IG=${encodeURIComponent(auth.ig)}&IID=${encodeURIComponent(auth.iid)}.1`;
  let data;
  try {
    data = await safeFetchJson(
      url,
      {
        method: "POST",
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

async function translateBingSingle(text, tl, auth) {
  const body = new URLSearchParams({
    fromLang: "auto-detect",
    text: text.replace(/\n+/g, " ").trim(),
    to: tl || "vi",
    token: auth.token,
    key: auth.key,
    tryFetchingGenderDebiasedTranslations: "true"
  });
  return await withRetry(() => bingPost(auth, body), { maxRetries: 1 });
}

async function translateBingChunk(texts, tl, auth) {
  if (texts.length === 1) {
    return [await translateBingSingle(texts[0], tl, auth)];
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
  const translatedFull = await withRetry(() => bingPost(auth, body), { maxRetries: 1 });
  const marked = splitMarkedTranslation(translatedFull, texts.length, texts);
  if (marked) return marked;

  const bodyLines = new URLSearchParams({
    fromLang: "auto-detect",
    text: texts.map((t) => t.replace(/\n+/g, " ")).join("\n"),
    to: tl || "vi",
    token: auth.token,
    key: auth.key
  });
  const lineText = await withRetry(() => bingPost(auth, bodyLines), { maxRetries: 1 });
  const lines = lineText.split("\n").map((s) => s.trim());
  if (lines.length === texts.length && lines.every((p, i) => p || !texts[i].trim())) return lines;

  const singleResults = [];
  for (const t of texts) {
    singleResults.push(await translateBingSingle(t, tl, auth));
    await sleep(80);
  }
  return singleResults;
}

async function translateBingBatch(texts, sl, tl) {
  const auth = await getBingAuth();
  const results = [];
  let chunk = [];
  let charCount = 0;

  for (const t of texts) {
    const len = t.length + 8;
    if (chunk.length > 0 && (charCount + len > 750 || chunk.length >= 12)) {
      results.push(...(await translateBingChunk(chunk, tl, auth)));
      chunk = [];
      charCount = 0;
    }
    chunk.push(t);
    charCount += len;
  }
  if (chunk.length > 0) {
    results.push(...(await translateBingChunk(chunk, tl, auth)));
  }
  return results;
}

// --- MYMEMORY ---
async function translateMyMemoryRequest(q, src, target, email) {
  const emailParam = email ? `&de=${encodeURIComponent(email)}` : "";
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=${encodeURIComponent(src)}|${encodeURIComponent(target)}${emailParam}`;
  const data = await withRetry(
    async () => {
      const json = await safeFetchJson(url, {}, 12000, "MyMemory");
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

async function translateMyMemoryBatch(texts, sl, tl, email) {
  const src = !sl || sl === "auto" ? "en" : sl;
  const target = tl || "vi";
  if (isSameLanguage(src, target)) return texts.map(() => "");

  const results = [];
  let chunk = [];
  let charCount = 0;

  async function processChunk(items) {
    if (items.length === 1) {
      return [await translateMyMemoryRequest(items[0].slice(0, 450), src, target, email)];
    }
    const joined = items.map((t, idx) => (idx === 0 ? t : `[[${idx}]] ${t}`).replace(/\n+/g, " ")).join(" ");
    const translatedFull = await translateMyMemoryRequest(joined, src, target, email);
    const marked = splitMarkedTranslation(translatedFull, items.length, items);
    if (marked) return marked;

    const singleResults = [];
    for (const item of items) {
      singleResults.push(await translateMyMemoryRequest(item.slice(0, 450), src, target, email));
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

// --- AI PROVIDERS ---
async function callGemini(prompt, settings, expectJson = false) {
  const key = settings.geminiKey?.trim();
  if (!key) throw new Error("Chưa nhập Gemini API Key");
  const model = settings.geminiModel?.trim() || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const body = { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } };
  if (expectJson) body.generationConfig.responseMimeType = "application/json";
  const data = await withRetry(
    () =>
      safeFetchJson(
        url,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": key
          },
          body: JSON.stringify(body)
        },
        25000,
        "Gemini"
      ),
    { maxRetries: 2, baseDelayMs: 1200 }
  );
  return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
}

async function callOpenAICompatible(prompt, endpoint, apiKey, model, label = "AI") {
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
  const data = await withRetry(
    () =>
      safeFetchJson(
        endpoint,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            model,
            temperature: 0.2,
            messages: [
              { role: "system", content: "Bạn là trợ lý dịch thuật phụ đề chính xác, tự nhiên." },
              { role: "user", content: prompt }
            ]
          })
        },
        25000,
        label
      ),
    { maxRetries: 2, baseDelayMs: 1200 }
  );
  return data.choices?.[0]?.message?.content || "";
}

async function callOllama(prompt, settings) {
  const baseUrl = (settings.ollamaUrl?.trim() || "http://localhost:11434").replace(/\/+$/, "");
  const model = settings.ollamaModel?.trim() || "qwen2.5:7b";
  try {
    const data = await safeFetchJson(
      `${baseUrl}/api/chat`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          options: { temperature: 0.2 },
          messages: [{ role: "user", content: prompt }]
        })
      },
      30000,
      "Ollama"
    );
    return data.message?.content || "";
  } catch (err) {
    if (err.status === 403) throw new Error("Ollama chặn CORS (hãy chạy với OLLAMA_ORIGINS=*)");
    throw err;
  }
}

async function runAIText(prompt, settings, expectJson = false) {
  const p = settings.provider;
  if (p === "gemini") return await callGemini(prompt, settings, expectJson);
  if (p === "groq") {
    const key = settings.groqKey?.trim();
    if (!key) throw new Error("Chưa nhập Groq API Key");
    return await callOpenAICompatible(
      prompt,
      "https://api.groq.com/openai/v1/chat/completions",
      key,
      settings.groqModel?.trim() || "llama-3.3-70b-versatile",
      "Groq"
    );
  }
  if (p === "ollama") return await callOllama(prompt, settings);
  if (p === "custom") {
    const url = settings.customUrl?.trim();
    if (!url) throw new Error("Chưa nhập Custom API URL");
    return await callOpenAICompatible(
      prompt,
      url,
      settings.customKey?.trim(),
      settings.customModel?.trim() || "gpt-4o-mini",
      "Custom AI"
    );
  }
  throw new Error("Trình dịch AI không hợp lệ");
}

async function translateAIBatch(texts, tl, settings, depth = 0) {
  const prompt = buildBatchPrompt(texts, tl, settings.customPrompt, LANG_NAMES);
  const raw = await runAIText(prompt, settings, true);
  try {
    return extractJsonArray(raw, texts.length);
  } catch (err) {
    // Split and recover cleanly if AI merged/dropped lines or broke JSON formatting
    if (texts.length > 1 && depth < 2) {
      const mid = Math.ceil(texts.length / 2);
      const left = await translateAIBatch(texts.slice(0, mid), tl, settings, depth + 1);
      const right = await translateAIBatch(texts.slice(mid), tl, settings, depth + 1);
      return [...left, ...right];
    }
    if (texts.length === 1) {
      const langName = LANG_NAMES[tl] || tl;
      const simpleRaw = await runAIText(
        `Dịch đúng câu phụ đề sau sang ${langName}, chỉ trả về bản dịch không giải thích:\n${texts[0]}`,
        settings,
        false
      );
      return [simpleRaw.trim().replace(/^["']|["']$/g, "")];
    }
    throw err;
  }
}

async function runProviderBatch(provider, texts, sl, tl, settings) {
  if (provider === "microsoft") return await translateBingBatch(texts, sl, tl);
  if (provider === "mymemory") return await translateMyMemoryBatch(texts, sl, tl, settings.mymemoryEmail?.trim());
  if (["gemini", "groq", "ollama", "custom"].includes(provider)) {
    return await translateAIBatch(texts, tl, { ...settings, provider });
  }
  return await translateGoogleBatch(texts, sl, tl);
}

function getFallbackChain(primaryProvider, fallbackSetting = "auto") {
  if (fallbackSetting === "none") return [];
  if (fallbackSetting === "google") return primaryProvider === "google" ? [] : ["google"];
  if (fallbackSetting === "microsoft") return primaryProvider === "microsoft" ? [] : ["microsoft"];
  if (primaryProvider === "google") return ["microsoft", "mymemory"];
  return ["google"];
}

async function runBatchTranslate(texts, sl, tl, settings, options = {}) {
  const provider = settings.provider || "google";
  const forceRefresh = !!options.forceRefresh;
  const needPhonetic = !!settings.showPhonetic;
  const results = new Array(texts.length).fill("");
  const phonetics = new Array(texts.length).fill("");
  const skipped = new Array(texts.length).fill(false);

  if (texts.length === 0) {
    return { translations: results, phonetics, skipped, fallbackUsed: null };
  }

  // 1. Check whole-track same language
  const wholeSameLang = isSameLanguage(sl, tl);
  const candidateIndices = [];
  const candidateKeys = [];

  for (let idx = 0; idx < texts.length; idx++) {
    const t = String(texts[idx] || "").trim();
    if (!t || wholeSameLang || (sl === "auto" && detectTextMatchesTarget(t, tl))) {
      skipped[idx] = true;
      continue;
    }
    candidateIndices.push(idx);
    candidateKeys.push(buildTranslationCacheKey(provider, settings, sl, tl, t, needPhonetic));
  }

  // 2. Lookup L1 + IndexedDB cache (unless forceRefresh)
  const missingIndices = [];
  const missingTexts = [];
  const missingKeys = [];

  if (!forceRefresh && candidateIndices.length > 0) {
    const idbLookupKeys = [];
    const idbLookupPos = [];
    candidateIndices.forEach((origIdx, k) => {
      const cacheKey = candidateKeys[k];
      if (l1TransCache.has(cacheKey)) {
        const cached = l1TransCache.get(cacheKey);
        results[origIdx] = cached.tr || "";
        phonetics[origIdx] = cached.ph || "";
      } else {
        idbLookupKeys.push(cacheKey);
        idbLookupPos.push(k);
      }
    });

    const idbHits = await idbGetMany("translations", idbLookupKeys, TRANS_CACHE_TTL_MS);
    idbLookupPos.forEach((k) => {
      const origIdx = candidateIndices[k];
      const cacheKey = candidateKeys[k];
      const hit = idbHits.get(cacheKey);
      if (hit && hit.tr) {
        l1Set(l1TransCache, cacheKey, { tr: hit.tr, ph: hit.ph || "" });
        results[origIdx] = hit.tr;
        phonetics[origIdx] = hit.ph || "";
      } else {
        missingIndices.push(origIdx);
        missingTexts.push(String(texts[origIdx] || "").trim());
        missingKeys.push(cacheKey);
      }
    });
  } else {
    candidateIndices.forEach((origIdx, k) => {
      missingIndices.push(origIdx);
      missingTexts.push(String(texts[origIdx] || "").trim());
      missingKeys.push(candidateKeys[k]);
    });
  }

  let fallbackUsed = null;
  if (missingTexts.length > 0) {
    // 3. Deduplicate repeated lines within the batch
    const { uniqueTexts, indexMap } = dedupeBatchTexts(missingTexts);

    let uniqueTranslated = null;
    let primaryErr = null;
    try {
      uniqueTranslated = await runProviderBatch(provider, uniqueTexts, sl, tl, settings);
    } catch (err) {
      primaryErr = err;
      const fallbacks = getFallbackChain(provider, settings.fallbackProvider);
      for (const fb of fallbacks) {
        try {
          uniqueTranslated = await runProviderBatch(fb, uniqueTexts, sl, tl, settings);
          fallbackUsed = fb;
          break;
        } catch {}
      }
      if (!uniqueTranslated) throw primaryErr;
    }

    // 4. Optional phonetic / pinyin / romaji line
    let uniquePhonetics = new Array(uniqueTexts.length).fill("");
    if (needPhonetic) {
      uniquePhonetics = await fetchPhoneticsBatch(uniqueTexts, sl, tl);
    }

    // 5. Map deduped results back and persist to L1 + IndexedDB
    const now = Date.now();
    const toPersist = [];
    missingIndices.forEach((origIdx, k) => {
      const uIdx = indexMap[k];
      const tr = uniqueTranslated[uIdx] || "";
      const ph = uniquePhonetics[uIdx] || "";
      results[origIdx] = tr;
      phonetics[origIdx] = ph;
      // Only cache under primary provider key if primary actually succeeded (avoid polluting AI cache with Google fallback)
      if (tr && !fallbackUsed) {
        const key = missingKeys[k];
        l1Set(l1TransCache, key, { tr, ph });
        toPersist.push({ k: key, tr, ph, ts: now });
      }
    });

    if (toPersist.length > 0) {
      idbPutMany("translations", toPersist, 12000).catch(() => {});
    }
  }

  // If whole track was same language but user explicitly requested phonetics for CJK
  if (needPhonetic && wholeSameLang) {
    const phs = await fetchPhoneticsBatch(texts, sl, tl);
    phs.forEach((p, i) => {
      phonetics[i] = p;
    });
  }

  return { translations: results, phonetics, skipped, fallbackUsed };
}

// --- MULTI-SOURCE SYNCED LYRICS + OPT-IN SPONSORBLOCK + PARALLEL RACE ---
function decodeBase64Utf8(b64) {
  const bin = atob(String(b64 || "").replace(/\s+/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8").decode(bytes);
}

async function fetchSponsorBlockIntroMs(videoId) {
  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return 0;
  try {
    const cats = encodeURIComponent(JSON.stringify(["music_offtopic", "intro"]));
    const segments = await safeFetchJson(
      `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${cats}`,
      { headers: { Accept: "application/json" } },
      2500,
      "SponsorBlock"
    );
    if (!Array.isArray(segments)) return 0;
    const introSeg = segments.find(
      (s) =>
        s &&
        s.category === "music_offtopic" &&
        Array.isArray(s.segment) &&
        s.segment[0] <= 2.5 &&
        s.segment[1] >= 2.0 &&
        s.segment[1] <= 90
    );
    return introSeg ? Math.round(introSeg.segment[1] * 1000) : 0;
  } catch {
    return 0;
  }
}

async function fetchSimpMusicByVideoId(videoId) {
  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;
  try {
    const json = await safeFetchJson(
      `https://api-lyrics.simpmusic.org/v1/${encodeURIComponent(videoId)}`,
      { headers: { Accept: "application/json" } },
      3500,
      "SimpMusic"
    );
    const list = Array.isArray(json?.data) ? json.data : json?.data ? [json.data] : [];
    const item = list.find((x) => x && (x.richSyncLyrics || x.syncedLyrics));
    if (!item) return null;
    const lrc = (item.richSyncLyrics || item.syncedLyrics || "").trim();
    if (lrc.length < 15) return null;
    return {
      source: "SimpMusic (VideoID)",
      trackName: item.songTitle || "",
      artistName: item.artistName || "",
      syncedLyrics: lrc,
      isVideoSynced: true
    };
  } catch {
    return null;
  }
}

async function fetchLyricsPlusWordSync(track, artist, durationSec) {
  if (!track) return null;
  const mirrors = [
    "https://lyricsplus.prjktla.workers.dev",
    "https://lyricsplus.atomix.one",
    "https://lyricsplus-seven.vercel.app"
  ];
  const params = new URLSearchParams({
    title: track,
    source: "apple,lyricsplus,spotify,musixmatch-word,musixmatch"
  });
  if (artist) params.set("artist", artist);
  if (durationSec > 0) params.set("duration", String(Math.round(durationSec)));

  // Race all mirrors in parallel so a dead mirror never stalls the user
  try {
    return await Promise.any(
      mirrors.map(async (base) => {
        const data = await safeFetchJson(
          `${base}/v2/lyrics/get?${params.toString()}`,
          { headers: { Accept: "application/json" } },
          3600,
          "LyricsPlus"
        );
        const lines = convertLyricsPlusToLines(data);
        if (!lines) throw new Error("empty");
        const hasWordSync = lines.some((l) => Array.isArray(l.words) && l.words.length > 1);
        return {
          source: hasWordSync ? "LyricsPlus (Word-Sync)" : "LyricsPlus",
          trackName: data?.metadata?.title || track,
          artistName: data?.metadata?.artist || artist,
          structuredLines: lines,
          isWordSynced: hasWordSync,
          isVideoSynced: false
        };
      })
    );
  } catch {
    return null;
  }
}

async function lrclibSearchRequest(params) {
  const qs = new URLSearchParams(params).toString();
  const data = await safeFetchJson(
    `https://lrclib.net/api/search?${qs}`,
    { headers: { "Lrclib-Client": "DuazTube v2.1.0" } },
    4500,
    "LRCLIB"
  );
  return Array.isArray(data) ? data : [];
}

async function fetchFromLrclib(track, artist, cleaned, customQuery, durationSec) {
  let candidates = [];
  if (artist && track) {
    try {
      candidates = await lrclibSearchRequest({ track_name: track, artist_name: artist });
    } catch {}
  }
  let best = pickBestLrclibMatch(candidates, track, artist, durationSec);

  if (!best) {
    const q =
      (customQuery || "").trim() ||
      (artist && !normSearchStr(cleaned).includes(normSearchStr(artist)) ? `${artist} ${track}` : cleaned);
    try {
      const res2 = await lrclibSearchRequest({ q });
      best = pickBestLrclibMatch(res2, track, artist, durationSec);
    } catch {}
  }

  if (!best && track && track !== cleaned) {
    try {
      const res3 = await lrclibSearchRequest({ q: track });
      best = pickBestLrclibMatch(res3, track, artist, durationSec);
    } catch {}
  }

  if (!best) return null;
  return {
    source: "LRCLIB",
    trackName: best.trackName || track,
    artistName: best.artistName || artist,
    albumName: best.albumName || "",
    duration: best.duration || 0,
    syncedLyrics: best.syncedLyrics,
    isVideoSynced: false
  };
}

async function fetchKugouLyrics(query, durationSec) {
  if (!query) return null;
  try {
    const durMs = durationSec > 0 ? Math.round(durationSec * 1000) : 210000;
    const searchUrl = `https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(query)}&duration=${durMs}`;
    const data = await safeFetchJson(searchUrl, {}, 4000, "KuGou");
    const cands = Array.isArray(data?.candidates) ? data.candidates : [];
    if (cands.length === 0) return null;

    let best = cands[0];
    let bestDiff = 1e9;
    for (const c of cands) {
      const diff = Math.abs((Number(c.duration) || durMs) - durMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = c;
      }
    }
    if (!best?.id || !best?.accesskey) return null;

    const dlUrl = `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(best.id)}&accesskey=${encodeURIComponent(best.accesskey)}&fmt=lrc&charset=utf8`;
    const dlData = await safeFetchJson(dlUrl, {}, 4000, "KuGou");
    if (!dlData?.content) return null;

    const lrcText = decodeBase64Utf8(dlData.content).trim();
    if (lrcText.length < 15) return null;

    return {
      source: "KuGou",
      trackName: best.song || query,
      artistName: best.singer || "",
      syncedLyrics: lrcText,
      isVideoSynced: false
    };
  } catch {
    return null;
  }
}

async function fetchLrclibLyrics({ videoId = "", title = "", channel = "", duration = 0, customQuery = "", forceRefresh = false }, settings = {}) {
  const rawInput = (customQuery || "").trim() || title;
  const cleaned = cleanMusicTitle(rawInput);
  if (!cleaned && !videoId) throw new Error("Không xác định được tên bài hát.");

  const cacheKey = `lrc|${customQuery ? normSearchStr(customQuery) : videoId || normSearchStr(cleaned)}|sb:${settings.enableSponsorBlock ? 1 : 0}`;
  if (!forceRefresh) {
    if (l1LyricsCache.has(cacheKey)) return l1LyricsCache.get(cacheKey);
    const hits = await idbGetMany("lyrics", [cacheKey], LYRICS_CACHE_TTL_MS);
    const rec = hits.get(cacheKey);
    if (rec?.data) {
      l1Set(l1LyricsCache, cacheKey, rec.data);
      return rec.data;
    }
  }

  let artist = "";
  let track = cleaned;
  const sepMatch = cleaned.match(/^(.+?)\s*(?:-|–|—|\|)\s*(.+)$/);
  if (sepMatch) {
    artist = cleanArtistName(sepMatch[1]);
    track = cleanMusicTitle(sepMatch[2]);
  } else if (!customQuery && channel) {
    artist = cleanArtistName(channel);
  }

  const introOffsetMs =
    settings.enableSponsorBlock && !customQuery && videoId
      ? await fetchSponsorBlockIntroMs(videoId)
      : 0;
  const musicDuration = duration > 0 ? Math.max(10, duration - Math.round(introOffsetMs / 1000)) : 0;

  // Query Tier 1 sources concurrently instead of slow sequential waterfalls
  const [simpRes, plusRes, lrcRes] = await Promise.all([
    !customQuery && videoId ? fetchSimpMusicByVideoId(videoId) : Promise.resolve(null),
    fetchLyricsPlusWordSync(track, artist, musicDuration),
    fetchFromLrclib(track, artist, cleaned, customQuery, musicDuration)
  ]);

  let chosen = null;
  if (plusRes && plusRes.isWordSynced) {
    chosen = { ...plusRes, autoOffsetMs: introOffsetMs };
  } else if (simpRes) {
    chosen = { ...simpRes, autoOffsetMs: 0 };
  } else if (plusRes) {
    chosen = { ...plusRes, autoOffsetMs: introOffsetMs };
  } else if (lrcRes) {
    chosen = { ...lrcRes, autoOffsetMs: introOffsetMs };
  } else {
    const kgQuery = artist && track ? `${artist} ${track}` : cleaned;
    const kgRes = await fetchKugouLyrics(kgQuery, musicDuration);
    if (kgRes) chosen = { ...kgRes, autoOffsetMs: introOffsetMs };
  }

  if (!chosen) {
    throw new Error(`Không tìm thấy lời đồng bộ trên tất cả nguồn cho "${cleaned}". Hãy thử gõ gọn "Tên bài - Ca sĩ" rồi bấm Tìm.`);
  }

  l1Set(l1LyricsCache, cacheKey, chosen);
  idbPutMany("lyrics", [{ k: cacheKey, data: chosen, ts: Date.now() }], 200).catch(() => {});
  return chosen;
}

// --- WHISPER ASR ---
function base64ToUint8Array(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function callWhisperASR(audioPayload, mimeType, settings) {
  const mode = settings.whisperMode || "groq";
  let url = "https://api.groq.com/openai/v1/audio/transcriptions";
  let headers = {};
  let model = "whisper-large-v3-turbo";

  if (mode === "groq") {
    const key = settings.groqKey?.trim();
    if (!key) throw new Error("Cần nhập Groq API Key trong ⚙️ Cấu hình trình dịch để tạo sub AI miễn phí.");
    headers["Authorization"] = `Bearer ${key}`;
  } else {
    url = settings.whisperLocalUrl?.trim() || "http://localhost:8000/v1/audio/transcriptions";
    model = settings.whisperLocalModel?.trim() || "whisper-1";
  }

  const uint8 = typeof audioPayload === "string" ? base64ToUint8Array(audioPayload) : new Uint8Array(audioPayload || []);
  const ext = (mimeType || "").includes("ogg") ? "ogg" : "webm";
  const blob = new Blob([uint8], { type: mimeType || "audio/webm" });

  const form = new FormData();
  form.append("file", blob, `audio.${ext}`);
  form.append("model", model);
  form.append("response_format", "verbose_json");
  if (settings.whisperLang && settings.whisperLang !== "auto") {
    form.append("language", settings.whisperLang);
  }

  const data = await withRetry(
    () => safeFetchJson(url, { method: "POST", headers, body: form }, 35000, "Whisper"),
    { maxRetries: 1, baseDelayMs: 1200 }
  );

  const hallu = /^(thank you\.?|thanks for watching\.?|subtitles by.*|you|\.+|\s*)$/i;
  const segments =
    Array.isArray(data.segments) && data.segments.length > 0
      ? data.segments.map((s) => ({
          startOffsetMs: Math.round((s.start || 0) * 1000),
          endOffsetMs: Math.round((s.end || 3) * 1000),
          text: (s.text || "").trim()
        }))
      : data.text
        ? [{ startOffsetMs: 0, endOffsetMs: 4800, text: data.text.trim() }]
        : [];

  return segments.filter((s) => s.text && !hallu.test(s.text));
}

// --- MESSAGE ROUTER ---
api.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || typeof request !== "object") return false;

  if (request.type === "FETCH_LRCLIB_LYRICS") {
    (async () => {
      try {
        const settings = await getStoredSettings();
        const data = await fetchLrclibLyrics(request, settings);
        sendResponse({ success: true, ...data });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.type === "TRANSLATE_WORD") {
    (async () => {
      try {
        const settings = await getStoredSettings();
        const tl = request.targetLang || settings.targetLang || "vi";
        const sl = request.sourceLang || "auto";
        let mainTranslation = "";
        let phonetic = "";
        const dictEntries = [];

        try {
          const data = await translateGoogleSingle(request.text, sl, tl, true);
          if (Array.isArray(data?.[0])) {
            mainTranslation = data[0].map((item) => (Array.isArray(item) && item[0] ? item[0] : "")).join("").trim();
            const phonItem = data[0].find((item) => Array.isArray(item) && typeof item[3] === "string" && item[3].trim());
            if (phonItem) phonetic = phonItem[3].trim();
          }
          if (Array.isArray(data?.[1])) {
            data[1].forEach((entry) => {
              if (Array.isArray(entry) && Array.isArray(entry[1]) && entry[1].length > 0) {
                dictEntries.push({ pos: entry[0] || "", terms: entry[1].slice(0, 4).join(", ") });
              }
            });
          }
        } catch {
          try {
            const simple = await translateGoogleSingle(request.text, sl, tl, false);
            if (Array.isArray(simple?.[0])) {
              mainTranslation = simple[0].map((item) => (Array.isArray(item) && item[0] ? item[0] : "")).join("").trim();
            }
          } catch {
            const bingRes = await translateBingBatch([request.text], sl, tl);
            mainTranslation = bingRes[0] || "";
          }
        }

        if (!mainTranslation) throw new Error("Không nhận được bản dịch");

        let aiContextNote = "";
        if (["gemini", "groq", "ollama", "custom"].includes(settings.provider) && request.contextSentence) {
          try {
            const langName = LANG_NAMES[tl] || tl;
            const prompt = `Giải thích ngắn gọn (1-2 câu bằng ${langName}) nghĩa của từ/cụm từ "${request.text}" trong câu sau: "${request.contextSentence}".`;
            aiContextNote = (await runAIText(prompt, settings, false)).trim();
          } catch (e) {
            aiContextNote = `(${e.message})`;
          }
        }
        sendResponse({ success: true, translation: mainTranslation, phonetic, dictEntries, aiContextNote });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.type === "TRANSLATE_BATCH") {
    (async () => {
      try {
        const settings = await getStoredSettings();
        const tl = request.targetLang || settings.targetLang || "vi";
        const out = await runBatchTranslate(
          Array.isArray(request.texts) ? request.texts : [],
          request.sourceLang || "auto",
          tl,
          settings,
          { forceRefresh: !!request.forceRefresh }
        );
        sendResponse({ success: true, ...out });
      } catch (err) {
        sendResponse({ success: false, error: err.message, status: err.status || 0 });
      }
    })();
    return true;
  }

  if (request.type === "WHISPER_TRANSCRIBE") {
    (async () => {
      try {
        const settings = await getStoredSettings();
        const payload = request.audioBase64 || request.bytes;
        const segments = await callWhisperASR(payload, request.mimeType, settings);
        sendResponse({ success: true, segments });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.type === "CHECK_ASR_READY") {
    (async () => {
      try {
        const settings = await getStoredSettings();
        if ((settings.whisperMode || "groq") === "groq" && !settings.groqKey?.trim()) {
          sendResponse({ ready: false, error: "Cần nhập Groq API Key trong ⚙️ Cấu hình trình dịch để tạo sub AI miễn phí." });
          return;
        }
        sendResponse({ ready: true });
      } catch (err) {
        sendResponse({ ready: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.type === "FETCH_BILI_SUB_URL") {
    (async () => {
      try {
        if (!isBilibiliSender(sender) || !isAllowedBiliSubUrl(request.url)) {
          throw new Error("Blocked disallowed subtitle URL");
        }
        const safeUrl = request.url.startsWith("//") ? "https:" + request.url : request.url.trim();
        const data = await safeFetchJson(safeUrl, { credentials: "omit" }, 10000, "Bilibili Subtitle");
        sendResponse({ success: true, data });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.type === "TEST_TRANSLATE") {
    (async () => {
      try {
        if (!isExtensionPageSender(sender)) {
          throw new Error("Unauthorized test request");
        }
        const s = mergeSettings(request.settings);
        const tl = s.targetLang || "vi";
        const out = await runBatchTranslate(request.texts || ["I love you so"], "en", tl, s, { forceRefresh: true });
        sendResponse({ success: true, translations: out.translations, fallbackUsed: out.fallbackUsed });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.type === "CLEAR_CACHE") {
    (async () => {
      try {
        if (!isExtensionPageSender(sender)) throw new Error("Unauthorized");
        await clearAllCaches();
        sendResponse({ success: true });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  return false;
});
