const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..", "..");

function createBgContractHarness(storedSettings, fetchImpl) {
  let handler = null;
  const sessionData = {};
  const sandbox = {
    chrome: {
      permissions: { contains: async () => true },
      runtime: {
        id: "test-ext-id",
        getURL: (p = "") => `chrome-extension://test-ext-id/${p}`,
        onMessage: { addListener: (fn) => { handler = fn; } }
      },
      storage: {
        local: { async get() { return { ltSettings: storedSettings }; }, async set() {} },
        session: {
          async get(k) { return { [k]: sessionData[k] }; },
          async set(o) { Object.assign(sessionData, o); },
          async remove(k) { delete sessionData[k]; }
        }
      }
    },
    console,
    URL,
    URLSearchParams,
    AbortController,
    TextDecoder,
    TextEncoder,
    Blob,
    FormData,
    Uint8Array,
    atob,
    setTimeout,
    clearTimeout,
    fetch: fetchImpl,
    importScripts(...files) {
      for (const rel of files) {
        vm.runInContext(fs.readFileSync(path.join(ROOT, rel), "utf8"), ctx, { filename: rel });
      }
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "dist", "background.js"), "utf8"), ctx, { filename: "dist/background.js" });

  return (req, sender = { id: "test-ext-id", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }) =>
    new Promise((resolve) => {
      const open = handler(req, sender, (r) => resolve(r === undefined ? undefined : JSON.parse(JSON.stringify(r))));
      if (!open) resolve(undefined);
    });
}

function makeRes(body, status = 200, url = "https://www.bing.com/translator") {
  const txt = typeof body === "string" ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: { get: () => null },
    text: async () => txt
  };
}

test("Contract: Google POST batch, MyMemory chunking, Bing auth scrape, Ollama CORS 403, and TRANSLATE_WORD", async () => {
  // 1. Google POST batch
  const googleCalls = [];
  const dispatchGoogle = createBgContractHarness({ provider: "google", targetLang: "vi", fallbackProvider: "none" }, async (url, opts) => {
    googleCalls.push({ url, method: opts?.method || "GET", body: opts?.body });
    if (url.includes("clients5.google.com")) return makeRes(["Xin chào", "Thế giới"]);
    return makeRes([[["Xin chào", "Hello", null, "xin chao"]], [["noun", ["lời chào", "tiếng chào"]]]]);
  });

  const gBatch = await dispatchGoogle({ type: "TRANSLATE_BATCH", texts: ["Hello", "World"], sourceLang: "en", targetLang: "vi" });
  assert.equal(gBatch.success, true);
  assert.deepEqual(gBatch.translations, ["Xin chào", "Thế giới"]);
  assert.equal(googleCalls[0].method, "POST");
  assert.ok(googleCalls[0].url.includes("clients5.google.com/translate_a/t"));

  const gWord = await dispatchGoogle({ type: "TRANSLATE_WORD", text: "Hello", sourceLang: "en", targetLang: "vi" });
  assert.equal(gWord.success, true);
  assert.equal(gWord.translation, "Xin chào");
  assert.equal(gWord.phonetic, "xin chao");
  assert.deepEqual(gWord.dictEntries, [{ pos: "noun", terms: "lời chào, tiếng chào" }]);

  // 2. Bing HTML auth scrape + ttranslatev3
  const bingCalls = [];
  const dispatchBing = createBgContractHarness({ provider: "microsoft", targetLang: "vi", fallbackProvider: "none" }, async (url, opts) => {
    bingCalls.push({ url, method: opts?.method || "GET" });
    if (url.includes("/translator")) {
      return makeRes(`<script>IG:"ABC123",params_AbusePreventionHelper=[1700000,"TOK_XYZ",3600000]</script><div data-iid="translator.5028"></div>`, 200, "https://www.bing.com/translator");
    }
    return makeRes([{ translations: [{ text: "Xin chào" }] }]);
  });
  const bRes = await dispatchBing({ type: "TRANSLATE_BATCH", texts: ["Hello"], sourceLang: "en", targetLang: "vi" });
  assert.equal(bRes.success, true);
  assert.deepEqual(bRes.translations, ["Xin chào"]);
  assert.ok(bingCalls.some((c) => c.url.includes("/ttranslatev3") && c.method === "POST"));

  // 3. MyMemory request
  const dispatchMM = createBgContractHarness({ provider: "mymemory", mymemoryEmail: "a@b.com", targetLang: "vi", fallbackProvider: "none" }, async (url) => {
    assert.ok(url.includes("api.mymemory.translated.net/get"));
    assert.ok(url.includes("de=a%40b.com"));
    return makeRes({ responseStatus: 200, responseData: { translatedText: "Xin chào" } });
  });
  const mmRes = await dispatchMM({ type: "TRANSLATE_BATCH", texts: ["Hello"], sourceLang: "en", targetLang: "vi" });
  assert.equal(mmRes.success, true);
  assert.deepEqual(mmRes.translations, ["Xin chào"]);

  // 4. Ollama CORS 403 friendly error
  const dispatchOllama = createBgContractHarness({ provider: "ollama", ollamaUrl: "http://localhost:11434", ollamaModel: "qwen2.5:7b", fallbackProvider: "none" }, async (url) => {
    assert.equal(url, "http://localhost:11434/api/chat");
    return makeRes({ error: "forbidden" }, 403);
  });
  const olRes = await dispatchOllama({ type: "TRANSLATE_BATCH", texts: ["Hello"], sourceLang: "en", targetLang: "vi" });
  assert.equal(olRes.success, false);
  assert.match(olRes.error, /OLLAMA_ORIGINS/);
});
