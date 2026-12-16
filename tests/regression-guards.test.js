const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");

function createCoordinatorHarness({ initialStorage = {}, delayMs = 10, permissionsContainsImpl = null, fetchImpl = null } = {}) {
  let messageHandler = null;
  const storageData = JSON.parse(JSON.stringify(initialStorage));
  let setCalls = 0;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const chromeMock = {
    runtime: {
      id: "test-ext-id",
      getURL: (p = "") => `chrome-extension://test-ext-id/${p}`,
      onMessage: {
        addListener(fn) {
          messageHandler = fn;
        }
      }
    },
    permissions: permissionsContainsImpl
      ? { contains: permissionsContainsImpl }
      : undefined,
    storage: {
      local: {
        async get(keys) {
          if (delayMs > 0) await sleep(delayMs);
          if (typeof keys === "string") return { [keys]: storageData[keys] === undefined ? undefined : JSON.parse(JSON.stringify(storageData[keys])) };
          return JSON.parse(JSON.stringify(storageData));
        },
        async set(obj) {
          if (delayMs > 0) await sleep(delayMs);
          setCalls++;
          for (const [k, v] of Object.entries(obj)) {
            storageData[k] = JSON.parse(JSON.stringify(v));
          }
        }
      },
      session: {
        async get() { return {}; },
        async set() {},
        async remove() {}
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
    fetch: fetchImpl || (async () => ({ ok: false, status: 500, headers: { get: () => null }, text: async () => "{}" })),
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
  vm.runInContext(fs.readFileSync(path.join(ROOT, "dist", "background.js"), "utf8"), ctx, { filename: "dist/background.js" });

  function dispatch(request, sender) {
    return new Promise((resolve) => {
      const keepOpen = messageHandler(request, sender, (res) => {
        resolve(res === undefined ? undefined : JSON.parse(JSON.stringify(res)));
      });
      if (!keepOpen) resolve(undefined);
    });
  }

  return { dispatch, storageData, getSetCalls: () => setCalls };
}

const YT_SENDER = { id: "test-ext-id", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", tab: { id: 101 } };
const BILI_SENDER = { id: "test-ext-id", url: "https://www.bilibili.com/video/BV1xx411c7mD", tab: { id: 202 } };
const OPTIONS_SENDER = { id: "test-ext-id", url: "chrome-extension://test-ext-id/options.html" };
const POPUP_SENDER = { id: "test-ext-id", url: "chrome-extension://test-ext-id/popup.html?floating=1&tabId=101" };

test("PR-1 C-01: concurrent YT & Bilibili ltSavedWords appends through STORAGE_MUTATE preserve both words", async () => {
  const { dispatch, storageData } = createCoordinatorHarness({ initialStorage: { ltSavedWords: [{ word: "existing", meaning: "cũ" }] }, delayMs: 12 });

  const [r1, r2, r3] = await Promise.all([
    dispatch({ type: "STORAGE_MUTATE", key: "ltSavedWords", op: "append", payload: { word: "apple", meaning: "táo" } }, YT_SENDER),
    dispatch({ type: "STORAGE_MUTATE", key: "ltSavedWords", op: "append", payload: { word: "banana", meaning: "chuối" } }, BILI_SENDER),
    dispatch({ type: "STORAGE_MUTATE", key: "ltSavedWords", op: "append", payload: { word: "Apple", meaning: "dup" } }, BILI_SENDER)
  ]);

  assert.equal(r1.success, true);
  assert.equal(r2.success, true);
  assert.equal(r3.success, true);
  const words = storageData.ltSavedWords.map((w) => w.word.toLowerCase());
  assert.deepEqual(words.sort(), ["apple", "banana", "existing"]);
});

test("PR-1 C-02: concurrent YT & Bilibili ltLyricsOffsets mutations preserve both offsets", async () => {
  const { dispatch, storageData } = createCoordinatorHarness({ initialStorage: { ltLyricsOffsets: { oldVid: 500 } }, delayMs: 12 });

  const [r1, r2] = await Promise.all([
    dispatch({ type: "STORAGE_MUTATE", key: "ltLyricsOffsets", op: "setOffset", payload: { videoId: "dQw4w9WgXcQ", offsetMs: -500 } }, YT_SENDER),
    dispatch({ type: "STORAGE_MUTATE", key: "ltLyricsOffsets", op: "setOffset", payload: { videoId: "/video/BV1xx411c7mD", offsetMs: 1200 } }, BILI_SENDER)
  ]);

  assert.equal(r1.success, true);
  assert.equal(r2.success, true);
  assert.equal(storageData.ltLyricsOffsets.oldVid, 500);
  assert.equal(storageData.ltLyricsOffsets.dQw4w9WgXcQ, -500);
  assert.equal(storageData.ltLyricsOffsets["/video/BV1xx411c7mD"], 1200);
});

test("PR-1 C-03 & C-04 & C-05: concurrent Content, Options & Floating Popup ltSettings patches preserve API keys and all fields", async () => {
  const { dispatch, storageData } = createCoordinatorHarness({
    initialStorage: { ltSettings: { enabled: true, provider: "google", targetLang: "vi", geminiKey: "" } },
    delayMs: 15
  });

  const [rOpt, rContent, rPopupLang, rPopupProv] = await Promise.all([
    dispatch({ type: "STORAGE_MUTATE", key: "ltSettings", op: "patch", payload: { geminiKey: "AIza_SECRET_999", groqKey: "gsk_SECRET_888" } }, OPTIONS_SENDER),
    dispatch({ type: "STORAGE_MUTATE", key: "ltSettings", op: "patch", payload: { enabled: false } }, YT_SENDER),
    dispatch({ type: "STORAGE_MUTATE", key: "ltSettings", op: "patch", payload: { targetLang: "ja" } }, POPUP_SENDER),
    dispatch({ type: "STORAGE_MUTATE", key: "ltSettings", op: "patch", payload: { provider: "gemini" } }, POPUP_SENDER)
  ]);

  assert.equal(rOpt.success, true);
  assert.equal(rContent.success, true);
  assert.equal(rPopupLang.success, true);
  assert.equal(rPopupProv.success, true);

  assert.equal(storageData.ltSettings.geminiKey, "AIza_SECRET_999");
  assert.equal(storageData.ltSettings.groqKey, "gsk_SECRET_888");
  assert.equal(storageData.ltSettings.enabled, false);
  assert.equal(storageData.ltSettings.targetLang, "ja");
  assert.equal(storageData.ltSettings.provider, "gemini");
});

test("PR-1 Security: STORAGE_MUTATE enforces strict sender validation and content field allowlist", async () => {
  const { dispatch, getSetCalls } = createCoordinatorHarness({ delayMs: 0 });

  const secretAttempt = await dispatch(
    { type: "STORAGE_MUTATE", key: "ltSettings", op: "patch", payload: { geminiKey: "HIJACKED" } },
    YT_SENDER
  );
  assert.equal(secretAttempt.success, false);

  const urlAttempt = await dispatch(
    { type: "STORAGE_MUTATE", key: "ltSettings", op: "patch", payload: { customUrl: "https://evil.example/v1" } },
    YT_SENDER
  );
  assert.equal(urlAttempt.success, false);

  const clearVocabAttempt = await dispatch(
    { type: "STORAGE_MUTATE", key: "ltSavedWords", op: "clear" },
    BILI_SENDER
  );
  assert.equal(clearVocabAttempt.success, false);

  const backupAttempt = await dispatch(
    { type: "STORAGE_MUTATE", key: "backupImport", op: "importBackup", payload: { ltSettings: { geminiKey: "X" } } },
    YT_SENDER
  );
  assert.equal(backupAttempt.success, false);

  const foreignSender = await dispatch(
    { type: "STORAGE_MUTATE", key: "ltSettings", op: "patch", payload: { enabled: false } },
    { id: "evil-extension-id", url: "https://www.youtube.com/watch?v=12345678901" }
  );
  assert.equal(foreignSender.success, false);

  const unknownSite = await dispatch(
    { type: "STORAGE_MUTATE", key: "ltSettings", op: "patch", payload: { enabled: false } },
    { id: "test-ext-id", url: "https://evil.example/page" }
  );
  assert.equal(unknownSite.success, false);

  assert.equal(getSetCalls(), 0, "Rejected mutations must never call storage.local.set");
});

test("PR-1 No-Bypass Check: dist/{content,popup,options}.js have zero direct storage.local.set calls", () => {
  for (const rel of ["dist/content.js", "dist/popup.js", "dist/options.js"]) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.equal(/storage\.local\.set\s*\(/.test(src), false, `${rel} must not call storage.local.set directly`);
    assert.equal(/\bstorageSet\s*\(/.test(src), false, `${rel} must not define/call storageSet bypass`);
  }
});

test("PR-1 R-05: fallback chain skips optional providers whose host permissions are not granted", async () => {
  const calledUrls = [];
  const { dispatch } = createCoordinatorHarness({
    initialStorage: { ltSettings: { provider: "google", fallbackProvider: "auto", targetLang: "vi" } },
    delayMs: 0,
    permissionsContainsImpl: async ({ origins }) => {
      // Simulate user has NOT granted bing.com or mymemory optional host permissions
      return !origins.some((o) => o.includes("bing.com") || o.includes("mymemory"));
    },
    fetchImpl: async (url) => {
      calledUrls.push(url);
      return { ok: false, status: 403, headers: { get: () => null }, text: async () => '{"error":{"message":"Blocked"}}' };
    }
  });

  const res = await dispatch({ type: "TRANSLATE_BATCH", texts: ["Hello"], sourceLang: "en", targetLang: "vi" }, YT_SENDER);
  assert.equal(res.success, false);
  assert.equal(calledUrls.some((u) => u.includes("bing.com") || u.includes("mymemory")), false, "Must skip ungranted optional fallback providers");
});

test("PR-1 R-04 & R-08: popup filters sender.tab.id in all modes and content/injected validate event.origin", () => {
  const popupStoreSrc = fs.readFileSync(path.join(ROOT, "src/features/popup/popup-store.js"), "utf8");
  assert.equal(popupStoreSrc.includes("if (isFloatingMode && sender?.tab?.id"), false, "Tab filter must not be gated by isFloatingMode");
  assert.ok(popupStoreSrc.includes("sender?.tab?.id && state.activeTabId && sender.tab.id !== state.activeTabId"));

  const contentSrc = fs.readFileSync(path.join(ROOT, "src/entries/content.js"), "utf8");
  assert.ok(contentSrc.includes("event.source !== window || event.origin !== TARGET_ORIGIN"));

  const ytMainSrc = fs.readFileSync(path.join(ROOT, "src/adapters/youtube/main-hook.js"), "utf8");
  assert.ok(ytMainSrc.includes("event.source !== window || event.origin !== TARGET_ORIGIN"));

  const biliMainSrc = fs.readFileSync(path.join(ROOT, "src/adapters/bilibili/main-hook.js"), "utf8");
  assert.ok(biliMainSrc.includes("event.source !== window || event.origin !== TARGET_ORIGIN"));
});
