const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function jsonRes(obj, status = 200, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    url: "https://www.bing.com/translator",
    headers: { get: (k) => headers[k.toLowerCase()] || null },
    text: async () => JSON.stringify(obj)
  };
}

function loadDistBackground({ initialStorage = {}, fetchImpl, grantedOrigins = null }) {
  const storageData = structuredClone(initialStorage);
  let listener = null;
  const api = {
    runtime: {
      id: "ext-id",
      getURL: (p) => `chrome-extension://ext-id/${p || ""}`,
      onMessage: { addListener: (fn) => { listener = fn; } }
    },
    storage: {
      local: {
        get: async (k) => (typeof k === "string" ? { [k]: structuredClone(storageData[k]) } : structuredClone(storageData)),
        set: async (obj) => { Object.assign(storageData, structuredClone(obj)); }
      },
      session: {
        get: async () => ({}),
        set: async () => {},
        remove: async () => {}
      }
    },
    permissions: {
      contains: async ({ origins }) => {
        if (!grantedOrigins) return true;
        return origins.every((o) => grantedOrigins.includes(o));
      }
    }
  };

  const sandbox = {
    chrome: api,
    fetch: fetchImpl,
    URL,
    URLSearchParams,
    AbortController,
    TextDecoder,
    FormData,
    Blob,
    Uint8Array,
    atob,
    btoa,
    setTimeout,
    clearTimeout,
    console
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const code = fs.readFileSync(path.join(__dirname, "..", "..", "dist", "background.js"), "utf8");
  vm.runInContext(code, vm.createContext(sandbox), { filename: "dist/background.js" });

  function dispatch(msg, sender = { id: "ext-id", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }) {
    return new Promise((resolve) => listener(msg, sender, resolve));
  }
  return { dispatch, storageData };
}

test("PR-4 Provider Registry registers all 7 providers and allows adding a custom provider", async () => {
  const { createTranslationProviderRegistry } = await import("../../src/providers/translation/registry.js");
  const reg = createTranslationProviderRegistry(null);
  assert.deepEqual(reg.listIds().sort(), ["custom", "gemini", "google", "groq", "microsoft", "mymemory", "ollama"]);
  reg.register({
    id: "deepl-mock",
    isAI: false,
    translateBatch: async (texts) => texts.map((t) => `[DeepL] ${t}`)
  });
  assert.equal(reg.has("deepl-mock"), true);
  assert.deepEqual(await reg.get("deepl-mock").translateBatch(["Hi"], "en", "vi"), ["[DeepL] Hi"]);
});

test("PR-4 Modular dist/background.js preserves SSRF guard, Gemini header auth, AI split recovery, fallback permissions, and C-01..C-05 storage", async () => {
  const calls = [];
  const { dispatch, storageData } = loadDistBackground({
    initialStorage: {
      ltSettings: { provider: "gemini", geminiKey: "AIza_STORED", fallbackProvider: "auto", targetLang: "vi" },
      ltSavedWords: []
    },
    grantedOrigins: ["https://generativelanguage.googleapis.com/*"],
    fetchImpl: async (url, opts = {}) => {
      calls.push({ url, opts });
      if (url.includes("generativelanguage.googleapis.com")) {
        const body = JSON.parse(opts.body);
        const txt = body.contents[0].parts[0].text;
        if (txt.includes("[\"A\",\"B\"]")) {
          // Force mismatch on 2 lines to test split recovery
          return jsonRes({ candidates: [{ content: { parts: [{ text: JSON.stringify(["A+B"]) }] } }] });
        }
        if (txt.includes("[\"A\"]")) return jsonRes({ candidates: [{ content: { parts: [{ text: JSON.stringify(["Một"]) }] } }] });
        if (txt.includes("[\"B\"]")) return jsonRes({ candidates: [{ content: { parts: [{ text: JSON.stringify(["Hai"]) }] } }] });
      }
      if (url.includes("hdslb.com")) return jsonRes({ body: [{ from: 0, to: 1, content: "ok" }] });
      throw new Error("Unexpected URL: " + url);
    }
  });

  // SSRF block
  const badBili = await dispatch(
    { type: "FETCH_BILI_SUB_URL", url: "http://127.0.0.1/secret" },
    { id: "ext-id", url: "https://www.bilibili.com/video/BV1xx" }
  );
  assert.equal(badBili.success, false);

  const okBili = await dispatch(
    { type: "FETCH_BILI_SUB_URL", url: "https://aisubtitle.hdslb.com/bfs/subtitle/a.json" },
    { id: "ext-id", url: "https://www.bilibili.com/video/BV1xx" }
  );
  assert.equal(okBili.success, true);

  // Gemini header auth + split recovery
  const tr = await dispatch({ type: "TRANSLATE_BATCH", texts: ["A", "B"], sourceLang: "en", targetLang: "vi", geminiKey: "SPOOF" });
  assert.equal(tr.success, true);
  assert.deepEqual(Array.from(tr.translations), ["Một", "Hai"]);
  const gemCall = calls.find((c) => c.url.includes("generativelanguage.googleapis.com"));
  assert.equal(gemCall.opts.headers["x-goog-api-key"], "AIza_STORED");

  // Storage coordinator concurrency
  await Promise.all([
    dispatch({ type: "STORAGE_MUTATE", key: "ltSavedWords", op: "append", payload: { word: "w1", meaning: "m1" } }),
    dispatch(
      { type: "STORAGE_MUTATE", key: "ltSavedWords", op: "append", payload: { word: "w2", meaning: "m2" } },
      { id: "ext-id", url: "https://www.bilibili.com/video/BV1xx" }
    )
  ]);
  assert.equal(storageData.ltSavedWords.length, 2);
});
