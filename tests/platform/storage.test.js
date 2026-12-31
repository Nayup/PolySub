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

  // Content script can unsave (delete) a single saved word, but cannot delete with empty word
  await coord.handleStorageMutate({ key: "ltSavedWords", op: "delete", payload: { word: "Alpha" } }, ytSender);
  assert.deepEqual(store.ltSavedWords.map((w) => w.word), ["beta"]);
  await assert.rejects(
    () => coord.handleStorageMutate({ key: "ltSavedWords", op: "delete", payload: { word: "  " } }, ytSender),
    /Invalid vocab delete payload/
  );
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

test("A01 invalid groups and all-invalid words never replace existing data", async () => {
  const { createStorageCoordinator } = await import("../../src/platform/storage-coordinator.js");
  const { importBackup } = await import("../../src/platform/storage.js");
  const initial = { ltSavedWords: [{ word: "keep" }], ltSettings: { enabled: false } };
  const { api, store, setCoordinator } = createMockApi(initial);
  setCoordinator(createStorageCoordinator(api));
  for (const bad of [
    { ltSavedWords: [{}] }, { ltSavedWords: null }, { ltSavedWords: ["x"] },
    { ltAppearance: [] }, { ltLyricsOffsets: { vid: "oops" } }, { ltSettings: { enabled: 1 } }
  ]) {
    await assert.rejects(importBackup({ ltSettings: { enabled: true }, ...bad }, initial, api));
    assert.deepEqual(store, initial);
  }
  await assert.rejects(importBackup({ ltSavedWords: [] }, undefined, api));
});

test("A01 preview, partial legacy settings, explicit empty list, offsets and recovery", async () => {
  const { createStorageCoordinator } = await import("../../src/platform/storage-coordinator.js");
  const { importBackup } = await import("../../src/platform/storage.js");
  const { backupPreview } = await import("../../src/features/options/backup-tab.js");
  const { dtT } = await import("../../src/i18n/index.js");
  const initial = {
    ltSavedWords: [{ word: "keep" }],
    ltSettings: { enabled: false, geminiKey: "existing", shortcuts: { prev: "z" } },
    ltAppearance: { transSize: 25 }, ltLyricsOffsets: { old: 500 }
  };
  const { api, store, setCoordinator } = createMockApi(initial);
  setCoordinator(createStorageCoordinator(api));
  const backup = {
    ltSavedWords: [], ltSettings: { shortcuts: { next: "b" } },
    ltAppearance: { displayMode: "orig" }, ltLyricsOffsets: { new: -500 }
  };
  const preview = backupPreview(backup, initial, 0, (key) => dtT("en", key));
  assert.match(preview, /delete 1/);
  assert.match(preview, /delete all saved words/);
  await importBackup(backup, initial, api);
  assert.equal(store.ltSettings.geminiKey, "existing");
  assert.equal(store.ltSettings.enabled, false);
  assert.equal(store.ltSettings.shortcuts.prev, "z");
  assert.equal(store.ltSettings.shortcuts.next, "b");
  assert.equal(store.ltAppearance.transSize, 25);
  assert.equal(store.ltAppearance.showTrans, false);
  assert.deepEqual(store.ltSavedWords, []);
  assert.deepEqual(store.ltLyricsOffsets, { new: -500 });
  assert.equal(store.ltBackupRecovery.ltSettings.geminiKey, undefined);
  await importBackup(store.ltBackupRecovery, structuredClone(store), api);
  assert.equal(store.ltSavedWords[0].word, "keep");
  assert.deepEqual(store.ltLyricsOffsets, { old: 500 });
  assert.equal(store.ltAppearance.showTrans, true);
});

test("A01 concurrent edits invalidate the preview and quota failures preserve data", async () => {
  const { createStorageCoordinator } = await import("../../src/platform/storage-coordinator.js");
  const { importBackup, appendSavedWord } = await import("../../src/platform/storage.js");
  const { api, store, setCoordinator } = createMockApi({ ltSavedWords: [] });
  setCoordinator(createStorageCoordinator(api));
  const expected = structuredClone(store);
  const append = appendSavedWord({ word: "new" }, api);
  await assert.rejects(importBackup({ ltSavedWords: [] }, expected, api), /BACKUP_CHANGED/);
  await append;
  assert.equal(store.ltSavedWords[0].word, "new");
  api.storage.local.set = async () => { throw new Error("quota"); };
  await assert.rejects(importBackup({ ltSavedWords: [] }, structuredClone(store), api), /quota/);
  assert.equal(store.ltSavedWords.length, 1);
  assert.equal(store.ltBackupRecovery, undefined);
});
