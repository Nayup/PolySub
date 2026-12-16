const test = require("node:test");
const assert = require("node:assert/strict");

function createMockApi(initial = {}) {
  const store = structuredClone(initial);
  const listeners = [];
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  let coordinator = null;

  const api = {
    runtime: {
      id: "ext-id",
      lastError: null,
      getURL: (p) => `chrome-extension://ext-id/${p || ""}`,
      sendMessage: (msg, cb) => {
        if (msg.type === "STORAGE_MUTATE" && coordinator) {
          coordinator
            .handleStorageMutate(msg, { id: "ext-id", url: "chrome-extension://ext-id/popup.html" })
            .then((value) => cb && cb({ success: true, value }))
            .catch((err) => cb && cb({ success: false, error: err.message }));
        }
      }
    },
    storage: {
      local: {
        get: async (keys) => {
          await delay(5);
          if (typeof keys === "string") return { [keys]: structuredClone(store[keys]) };
          const out = {};
          (Array.isArray(keys) ? keys : Object.keys(store)).forEach((k) => {
            if (Object.prototype.hasOwnProperty.call(store, k)) out[k] = structuredClone(store[k]);
          });
          return out;
        },
        set: async (obj) => {
          await delay(5);
          const changes = {};
          Object.entries(obj).forEach(([k, v]) => {
            changes[k] = { oldValue: store[k], newValue: structuredClone(v) };
            store[k] = structuredClone(v);
          });
          listeners.forEach((fn) => fn(changes, "local"));
        }
      },
      onChanged: {
        addListener: (fn) => listeners.push(fn),
        removeListener: (fn) => {
          const idx = listeners.indexOf(fn);
          if (idx >= 0) listeners.splice(idx, 1);
        }
      }
    }
  };
  return { api, store, setCoordinator: (c) => { coordinator = c; } };
}

test("PR-3 Platform StorageCoordinator serializes concurrent cross-origin mutations cleanly", async () => {
  const { createStorageCoordinator } = await import("../../src/platform/storage-coordinator.js");
  const { api, store } = createMockApi({
    ltSettings: { enabled: true, targetLang: "vi", geminiKey: "secret-key" },
    ltSavedWords: [],
    ltLyricsOffsets: {}
  });
  const coord = createStorageCoordinator(api);

  const ytSender = { id: "ext-id", url: "https://www.youtube.com/watch?v=abc" };
  const biliSender = { id: "ext-id", url: "https://www.bilibili.com/video/BV1xx" };
  const optSender = { id: "ext-id", url: "chrome-extension://ext-id/options.html" };

  await Promise.all([
    coord.handleStorageMutate({ key: "ltSavedWords", op: "append", payload: { word: "alpha", meaning: "A" } }, ytSender),
    coord.handleStorageMutate({ key: "ltSavedWords", op: "append", payload: { word: "beta", meaning: "B" } }, biliSender),
    coord.handleStorageMutate({ key: "ltLyricsOffsets", op: "setOffset", payload: { videoId: "yt1", offsetMs: 250 } }, ytSender),
    coord.handleStorageMutate({ key: "ltLyricsOffsets", op: "setOffset", payload: { videoId: "bili1", offsetMs: -500 } }, biliSender),
    coord.handleStorageMutate({ key: "ltSettings", op: "patch", payload: { enabled: false } }, ytSender),
    coord.handleStorageMutate({ key: "ltSettings", op: "patch", payload: { groqKey: "gsk_new" } }, optSender)
  ]);

  assert.equal(store.ltSavedWords.length, 2);
  assert.equal(store.ltLyricsOffsets.yt1, 250);
  assert.equal(store.ltLyricsOffsets.bili1, -500);
  assert.equal(store.ltSettings.enabled, false);
  assert.equal(store.ltSettings.geminiKey, "secret-key");
  assert.equal(store.ltSettings.groqKey, "gsk_new");
});

test("PR-3 Platform storage client routes mutations through STORAGE_MUTATE and notifies onStorageChanged", async () => {
  const { createStorageCoordinator } = await import("../../src/platform/storage-coordinator.js");
  const storage = await import("../../src/platform/storage.js");
  const { api, setCoordinator } = createMockApi({ ltSettings: { targetLang: "vi" } });
  setCoordinator(createStorageCoordinator(api));

  const seenChanges = [];
  const off = storage.onStorageChanged((ch) => seenChanges.push(ch), api);

  const updated = await storage.patchSettings({ targetLang: "ja" }, api);
  assert.equal(updated.targetLang, "ja");
  assert.equal((await storage.getSettings(api)).targetLang, "ja");
  assert.equal(seenChanges.length, 1);
  off();
});
