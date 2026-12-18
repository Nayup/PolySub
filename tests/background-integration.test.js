const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");

function createBgHarness({ storedSettings = {}, fetchImpl }) {
  let messageHandler = null;
  let onChanged;
  const storageData = { ltSettings: storedSettings };
  const sessionData = {};

  const chromeMock = {
    permissions: { contains: async () => true },
    runtime: {
      getURL: (p = "") => `chrome-extension://test-ext-id/${p}`,
      onMessage: {
        addListener(fn) {
          messageHandler = fn;
        }
      }
    },
    storage: {
      onChanged: { addListener(fn) { onChanged = fn; } },
      local: {
        async get(keys) {
          if (typeof keys === "string") return { [keys]: storageData[keys] };
          return { ...storageData };
        },
        async set(obj) {
          Object.assign(storageData, obj);
        }
      },
      session: {
        async get(keys) {
          if (typeof keys === "string") return { [keys]: sessionData[keys] };
          return { ...sessionData };
        },
        async set(obj) {
          Object.assign(sessionData, obj);
        },
        async remove(key) {
          delete sessionData[key];
        }
      }
    }
  };

  const sandbox = {
    chrome: chromeMock,
    console,
    URL,
    URLSearchParams,
    AbortController,
    TextDecoder,
    Blob,
    FormData,
    Uint8Array,
    atob,
    setTimeout,
    clearTimeout,
    fetch: fetchImpl,
    importScripts(...files) {
      for (const rel of files) {
        const code = fs.readFileSync(path.join(ROOT, rel), "utf8");
        vm.runInContext(code, ctx, { filename: rel });
      }
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const ctx = vm.createContext(sandbox);
  const bgCode = fs.readFileSync(path.join(ROOT, "dist", "background.js"), "utf8");
  vm.runInContext(bgCode, ctx, { filename: "dist/background.js" });

  function dispatch(request, sender = { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }) {
    return new Promise((resolve) => {
      const keepOpen = messageHandler(request, sender, (res) => {
        // Mirror Chrome runtime IPC structured clone across realms
        resolve(res === undefined ? undefined : JSON.parse(JSON.stringify(res)));
      });
      if (!keepOpen) resolve(undefined);
    });
  }

  function setEnabled(enabled) {
    storageData.ltSettings = { ...storageData.ltSettings, enabled };
    onChanged({ ltSettings: { newValue: storageData.ltSettings } }, "local");
  }
  return { dispatch, storageData, setEnabled };
}

test("A02 background rejects OFF requests and cancels provider fallback across OFF/ON", async () => {
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  const calls = [];
  const { dispatch, setEnabled } = createBgHarness({
    storedSettings: { enabled: false, fallbackProvider: "auto" },
    fetchImpl(url, opts) {
      calls.push(url);
      started.resolve(opts.signal);
      return pending.promise;
    }
  });
  const request = { type: "TRANSLATE_BATCH", texts: ["One.", "Two."], sourceLang: "en", targetLang: "vi" };
  assert.equal((await dispatch(request)).success, false);
  assert.equal((await dispatch({ type: "CHECK_ASR_READY" })).ready, false);
  assert.equal(calls.length, 0);
  setEnabled(true);
  const running = dispatch(request);
  const signal = await started.promise;
  setEnabled(false);
  setEnabled(true);
  assert.equal(signal.aborted, true);
  pending.resolve(makeRes({}, 403));
  assert.equal((await running).success, false);
  assert.equal(calls.length, 1, "no fallback request from cancelled run");
});

function makeRes(body, status = 200, headers = {}) {
  const txt = typeof body === "string" ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => headers[k.toLowerCase()] || null },
    async text() {
      return txt;
    },
    async json() {
      return JSON.parse(txt);
    }
  };
}

test("background rejects SSRF FETCH_BILI_SUB_URL and allows valid hdslb URL from bilibili tab", async () => {
  let calledUrls = [];
  const { dispatch } = createBgHarness({
    fetchImpl: async (url) => {
      calledUrls.push(url);
      return makeRes({ body: [{ from: 0, to: 1, content: "你好" }] });
    }
  });

  const ssrf = await dispatch(
    { type: "FETCH_BILI_SUB_URL", url: "http://localhost:11434/api/tags" },
    { url: "https://www.bilibili.com/video/BV1xx411c7mD" }
  );
  assert.equal(ssrf.success, false);
  assert.equal(calledUrls.length, 0);

  const wrongSender = await dispatch(
    { type: "FETCH_BILI_SUB_URL", url: "https://aisubtitle.hdslb.com/bfs/sub.json" },
    { url: "https://www.youtube.com/watch?v=12345678901" }
  );
  assert.equal(wrongSender.success, false);
  assert.equal(calledUrls.length, 0);

  const ok = await dispatch(
    { type: "FETCH_BILI_SUB_URL", url: "//aisubtitle.hdslb.com/bfs/sub.json" },
    { url: "https://www.bilibili.com/video/BV1xx411c7mD" }
  );
  assert.equal(ok.success, true);
  assert.equal(calledUrls[0], "https://aisubtitle.hdslb.com/bfs/sub.json");
});

test("background reads Gemini key from storage (ignoring content-script payload) and sends via x-goog-api-key header", async () => {
  const calls = [];
  const { dispatch } = createBgHarness({
    storedSettings: { provider: "gemini", geminiKey: "STORED_SECRET_KEY", geminiModel: "gemini-2.5-flash", targetLang: "vi" },
    fetchImpl: async (url, opts) => {
      calls.push({ url, opts });
      return makeRes({
        candidates: [{ content: { parts: [{ text: '["Xin chào", "Tạm biệt"]' }] } }]
      });
    }
  });

  const res = await dispatch({
    type: "TRANSLATE_BATCH",
    texts: ["Hello", "Goodbye", "Hello"], // duplicate "Hello" should be deduped!
    sourceLang: "en",
    targetLang: "vi",
    settings: { geminiKey: "FORGED_KEY" } // must be ignored
  });

  assert.equal(res.success, true);
  assert.deepEqual(res.translations, ["Xin chào", "Tạm biệt", "Xin chào"]);
  assert.equal(calls.length, 1);
  assert.ok(!calls[0].url.includes("STORED_SECRET_KEY"), "Gemini API key must NOT be in URL query string");
  assert.equal(calls[0].opts.headers["x-goog-api-key"], "STORED_SECRET_KEY");
});

test("background splits AI batch cleanly on length mismatch instead of shifting subtitles", async () => {
  let callNum = 0;
  const { dispatch } = createBgHarness({
    storedSettings: { provider: "gemini", geminiKey: "KEY", fallbackProvider: "none" },
    fetchImpl: async () => {
      callNum++;
      if (callNum === 1) {
        // AI mistakenly merged 2 lines into 1!
        return makeRes({ candidates: [{ content: { parts: [{ text: '["Merged line"]' }] } }] });
      }
      if (callNum === 2) {
        return makeRes({ candidates: [{ content: { parts: [{ text: '["Một"]' }] } }] });
      }
      return makeRes({ candidates: [{ content: { parts: [{ text: '["Hai"]' }] } }] });
    }
  });

  const res = await dispatch({ type: "TRANSLATE_BATCH", texts: ["One", "Two"], sourceLang: "en", targetLang: "vi" });
  assert.equal(res.success, true);
  assert.deepEqual(res.translations, ["Một", "Hai"]);
  assert.equal(callNum, 3);
});

test("background falls back from failing AI provider to Google when fallbackProvider=auto", async () => {
  const { dispatch } = createBgHarness({
    storedSettings: { provider: "groq", groqKey: "gsk_test", fallbackProvider: "auto" },
    fetchImpl: async (url) => {
      if (url.includes("api.groq.com")) {
        return makeRes({ error: { message: "Rate limit" } }, 401); // non-retryable auth failure
      }
      if (url.includes("clients5.google.com")) {
        return makeRes(["Xin chào", "Thế giới"]);
      }
      return makeRes([[["Xin chào"]]]);
    }
  });

  const res = await dispatch({ type: "TRANSLATE_BATCH", texts: ["Hello", "World"], sourceLang: "en", targetLang: "vi" });
  assert.equal(res.success, true);
  assert.equal(res.fallbackUsed, "google");
  assert.deepEqual(res.translations, ["Xin chào", "Thế giới"]);
});

test("background skips translation when source language equals target language", async () => {
  let fetchCount = 0;
  const { dispatch } = createBgHarness({
    storedSettings: { provider: "google", targetLang: "vi" },
    fetchImpl: async () => {
      fetchCount++;
      return makeRes([[["should not be called"]]]);
    }
  });

  const res = await dispatch({ type: "TRANSLATE_BATCH", texts: ["Xin chào các bạn"], sourceLang: "vi", targetLang: "vi" });
  assert.equal(res.success, true);
  assert.equal(fetchCount, 0);
  assert.deepEqual(res.skipped, [true]);

  const resAuto = await dispatch({ type: "TRANSLATE_BATCH", texts: ["Hôm nay trời đẹp quá"], sourceLang: "auto", targetLang: "vi" });
  assert.equal(resAuto.success, true);
  assert.equal(fetchCount, 0);
  assert.deepEqual(resAuto.skipped, [true]);
});

test("background cache respects forceRefresh and rejects unauthorized TEST_TRANSLATE", async () => {
  let fetchCount = 0;
  const { dispatch } = createBgHarness({
    storedSettings: { provider: "google", targetLang: "vi" },
    fetchImpl: async () => {
      fetchCount++;
      return makeRes([[[`Lần ${fetchCount}`]]]);
    }
  });

  const r1 = await dispatch({ type: "TRANSLATE_BATCH", texts: ["Hello"], sourceLang: "en", targetLang: "vi" });
  const r2 = await dispatch({ type: "TRANSLATE_BATCH", texts: ["Hello"], sourceLang: "en", targetLang: "vi" });
  assert.equal(r1.translations[0], "Lần 1");
  assert.equal(r2.translations[0], "Lần 1");
  assert.equal(fetchCount, 1, "Second identical call must hit cache");

  const r3 = await dispatch({ type: "TRANSLATE_BATCH", texts: ["Hello"], sourceLang: "en", targetLang: "vi", forceRefresh: true });
  assert.equal(r3.translations[0], "Lần 2");
  assert.equal(fetchCount, 2, "forceRefresh must bypass cache");

  const unauthTest = await dispatch({ type: "TEST_TRANSLATE", texts: ["Hi"] }, { url: "https://www.youtube.com/watch?v=1" });
  assert.equal(unauthTest.success, false);
});

test("background retries HTTP 429 with backoff and succeeds on next attempt", async () => {
  let attempts = 0;
  const { dispatch } = createBgHarness({
    storedSettings: { provider: "google", targetLang: "vi", fallbackProvider: "none" },
    fetchImpl: async () => {
      attempts++;
      if (attempts === 1) return makeRes({ error: { message: "Too Many Requests" } }, 429, { "retry-after": "0.05" });
      return makeRes([[["Thành công"]]]);
    }
  });

  const res = await dispatch({ type: "TRANSLATE_BATCH", texts: ["Success"], sourceLang: "en", targetLang: "vi" });
  assert.equal(res.success, true);
  assert.equal(res.translations[0], "Thành công");
  assert.equal(attempts, 2);
});

test("background returns CJK phonetics when showPhonetic is enabled", async () => {
  const { dispatch } = createBgHarness({
    storedSettings: { provider: "google", targetLang: "vi", showPhonetic: true },
    fetchImpl: async (url) => {
      if (url.includes("dt=rm")) {
        return makeRes([[["Xin chào", "你好", null, null], [null, null, null, "Nǐ hǎo"]]]);
      }
      return makeRes([[["Xin chào", "你好"]]]);
    }
  });

  const res = await dispatch({ type: "TRANSLATE_BATCH", texts: ["你好"], sourceLang: "zh-CN", targetLang: "vi" });
  assert.equal(res.success, true);
  assert.equal(res.translations[0], "Xin chào");
  assert.equal(res.phonetics[0], "Nǐ hǎo");
});

test("background returns marked batch phonetics for Japanese (spaced markers) and non-Latin scripts (Russian, Thai, Arabic, Hindi)", async () => {
  const { dispatch } = createBgHarness({
    storedSettings: { provider: "google", targetLang: "vi", showPhonetic: false },
    fetchImpl: async (url) => {
      if (url.includes("clients5.google.com")) {
        return makeRes(["Xin chào", "Cảm ơn", "Tạm biệt", "OK"]);
      }
      if (url.includes("dt=rm")) {
        // Simulate Google Japanese dt=rm turning \n[[1]]\n into " [ [1 ] ] " on a single line
        return makeRes([
          [
            ["Translated", "Orig", null, null],
            [null, null, null, "Kon'nichiwa [ [1 ] ] arigatō [ [2 ] ] sayōnara"]
          ]
        ]);
      }
      return makeRes([[["Xin chào"]]]);
    }
  });

  const res = await dispatch({
    type: "TRANSLATE_BATCH",
    texts: ["こんにちは", "ありがとう", "さようなら", "OK"],
    sourceLang: "ja",
    targetLang: "vi",
    needPhonetic: true
  });
  assert.equal(res.success, true);
  assert.deepEqual(res.translations, ["Xin chào", "Cảm ơn", "Tạm biệt", "OK"]);
  assert.deepEqual(res.phonetics, ["Kon'nichiwa", "arigatō", "sayōnara", ""]);
});

test("background lyrics fetches SponsorBlock only when enableSponsorBlock is true", async () => {
  const called = [];
  const { dispatch } = createBgHarness({
    storedSettings: { enableSponsorBlock: true },
    fetchImpl: async (url) => {
      called.push(url);
      if (url.includes("sponsor.ajay.app")) {
        return makeRes([{ category: "music_offtopic", segment: [0, 12.5] }]);
      }
      if (url.includes("lrclib.net")) {
        return makeRes([{ trackName: "Song", artistName: "Artist", duration: 200, syncedLyrics: "[00:05.00]Hello world lyrics" }]);
      }
      return makeRes({}, 404);
    }
  });

  const res = await dispatch({
    type: "FETCH_LRCLIB_LYRICS",
    videoId: "dQw4w9WgXcQ",
    title: "Artist - Song",
    duration: 212
  });
  assert.equal(res.success, true);
  assert.equal(res.autoOffsetMs, 12500);
  assert.ok(called.some((u) => u.includes("sponsor.ajay.app")));
});
