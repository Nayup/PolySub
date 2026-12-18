const test = require("node:test");
const assert = require("node:assert/strict");
const { hasOriginsPermission, ensureOriginsPermission } = require("../../src/platform/permissions.js");
const { getRequiredOriginsForProvider, mergeSettings } = require("../../src/core/constants.js");
const { createStorageCoordinator } = require("../../src/platform/storage-coordinator.js");
const { createTranslationService } = require("../../src/features/translation/translation-service.js");
const { createContentStore, needsRetranslate } = require("../../src/features/overlay/content-store.js");
const { createBatchOrchestrator } = require("../../src/features/translation/batch-orchestrator.js");
const { buildTranslationCacheKey } = require("../../src/core/translator-utils.js");

test("A13 missing, partial and revoked permission fail closed", async () => {
  const origins = getRequiredOriginsForProvider("lyrics");
  assert.equal(await hasOriginsPermission(origins, {}), false);
  assert.equal(await hasOriginsPermission(origins, { permissions: { contains() { throw Error("unavailable"); } } }), false);
  const manual = getRequiredOriginsForProvider("lyrics", { enableSponsorBlock: true, customQuery: "title" });
  assert.ok(manual.length && !manual.some((url) => /simpmusic|sponsor/.test(url)));
  assert.ok(getRequiredOriginsForProvider("lyrics", { enableSponsorBlock: true }).some((url) => /sponsor/.test(url)));
  let granted = false;
  const api = { permissions: { contains: async () => granted, request: async () => true } };
  assert.equal(await ensureOriginsPermission(origins, api), false);
  granted = true;
  assert.equal(await ensureOriginsPermission(origins, api), true);
  granted = false;
  assert.equal(await hasOriginsPermission(origins, api), false);
  assert.deepEqual(getRequiredOriginsForProvider("ollama", { ollamaUrl: "http://localhost:2345" }), ["http://localhost/*"]);
});

test("A15 vocabulary at capacity keeps existing words and accepts duplicates without another write", async () => {
  const words = Array.from({ length: 5000 }, (_, i) => ({ word: "word" + i, meaning: "old" }));
  let writes = 0;
  const writer = createStorageCoordinator({
    runtime: { id: "test" },
    storage: { local: { get: async () => ({ ltSavedWords: words }), set: async () => { writes++; } } }
  });
  const save = (word) => writer.handleStorageMutate({ key: "ltSavedWords", op: "append", payload: { word, meaning: "example" } },
    { id: "test", url: "https://www.youtube.com/watch?v=i7MtYfUhfiQ", tab: { id: 1 } });
  await save("WORD0");
  await assert.rejects(save("new"), /VOCAB_FULL/);
  assert.equal(writes, 0);
  assert.equal(words.at(-1).word, "word4999");
});

function engine(translate, phonetic, supports = () => true) {
  const db = new Map();
  const cacheStore = {
    l1TransCache: new Map(),
    l1Set: (cache, key, val) => cache.set(key, val),
    idbGetMany: async () => db,
    idbPutMany: async (_, rows) => rows.forEach((row) => db.set(row.k, row))
  };
  const service = createTranslationService({
    cacheStore, api: { permissions: { contains: async () => true } },
    providerRegistry: { get: () => ({ translateBatch: translate }) },
    phoneticRegistry: { resolveForLine: (text, sl) => supports(text, sl) ? {} : null, fetchPhoneticsBatch: phonetic }
  });
  return { run: service.runBatchTranslate, cacheStore };
}

const settings = mergeSettings({ fallbackProvider: "none" });

test("A06 two tabs share overlapping in-flight lines, force refresh and other configurations stay separate", async () => {
  const pending = Promise.withResolvers();
  const calls = [];
  const { run } = engine(async (texts) => {
    calls.push(texts);
    await pending.promise;
    return texts.map((s) => "ok " + s);
  });
  const responses = [
    run(["a", "b", "a"], "en", "vi", settings), run(["b", "c"], "en", "vi", settings),
    run(["b"], "en", "fr", settings), run(["b"], "en", "vi", settings, { forceRefresh: true })
  ];
  await new Promise(setImmediate);
  pending.resolve();
  const result = await Promise.all(responses);
  assert.equal(calls.flat().filter((v) => v === "b").length, 3);
  assert.deepEqual(result[0].translations, ["ok a", "ok b", "ok a"]);
  assert.deepEqual(result[1].translations, ["ok b", "ok c"]);
});

test("A07 reading a cached translation can retry missing phonetics without another translation", async () => {
  let translations = 0, attempts = 0;
  const { run, cacheStore } = engine(async () => { translations++; return ["translated"]; },
    async () => [++attempts === 1 ? "" : "reading"]);
  const options = { needPhonetic: true };
  const first = await run(["你好"], "zh", "vi", settings, options);
  cacheStore.l1TransCache.clear();
  const next = await run(["你好"], "zh", "vi", settings, options);
  assert.deepEqual(next.phonetics, ["reading"]);
  assert.equal(first.phoneticStatus[0], "retry");
  assert.equal(translations, 1);
  assert.equal(attempts, 2);
});

test("A07 translation failure leaves offline IPA, skipped and unsupported lines aligned", async () => {
  let translations = 0;
  const { run } = engine(async () => { translations++; throw Error("offline"); },
    async (texts) => texts.map(() => "/hi/"), (s) => s !== "...");
  const texts = ["hi", "...", "hi"];
  const only = await run(texts, "en", "vi", settings, { needTranslation: false, needPhonetic: true });
  assert.equal(translations, 0);
  assert.deepEqual(only.phonetics, ["/hi/", "", "/hi/"]);
  assert.deepEqual(only.phoneticStatus, ["ready", "unsupported", "ready"]);
  const both = await run(texts, "en", "vi", settings, { needPhonetic: true });
  assert.match(both.translationError, /offline/);
  assert.deepEqual(both.phonetics, only.phonetics);
  const same = await run(texts, "en", "en", settings, { needPhonetic: true });
  assert.deepEqual(same.skipped, [true, true, true]);
  assert.deepEqual(same.phonetics, only.phonetics);
  assert.equal(translations, 1);
});

test("A07 all seven nonempty layer combinations request exactly their visible work", async () => {
  for (let mask = 1; mask <= 7; mask++) {
    const store = createContentStore();
    const showTrans = !!(mask & 2), showPhonetic = !!(mask & 4);
    store.applyStoredAppearance({ showOrig: !!(mask & 1), showTrans, showPhonetic });
    store.setSubtitles([{ text: "hello", startMs: 0, endMs: 500 }], { lang: "en" });
    const requests = [];
    const orchestrator = createBatchOrchestrator({
      store, t: (k) => k, setStatus: store.setStatus, onNotifyPopup() {},
      sendBgMessage: async (m) => {
        requests.push([m.needTranslation, m.needPhonetic]);
        return { success: true, translations: [showTrans ? "hello!" : ""], phonetics: [""], phoneticStatus: ["unsupported"] };
      }
    });
    await orchestrator.translateAllSubtitles("en");
    await orchestrator.translateAllSubtitles("en");
    const expected = [];
    if (showTrans) expected.push([true, false]);
    if (showPhonetic) expected.push([false, true]);
    assert.deepEqual(requests, expected, "mask " + mask);
  }
});

test("A10 Ollama host and port affect both cache and track invalidation, trailing slashes do not", () => {
  const one = { provider: "ollama", ollamaUrl: "http://localhost:1000", ollamaModel: "same" };
  const two = { ...one, ollamaUrl: "http://localhost:2000" };
  const same = { ...one, ollamaUrl: "http://LOCALHOST:1000/" };
  const key = (s) => buildTranslationCacheKey("ollama", s, "en", "vi", "hello");
  assert.notEqual(key(one), key(two));
  assert.equal(needsRetranslate(one, two), true);
  assert.equal(key(one), key(same));
  assert.equal(needsRetranslate(one, same), false);
});

test("A15 UTF-8 quota preflight preserves existing words and allows retry after freeing space", async () => {
  let used = 9600;
  const writes = [];
  const local = {
    QUOTA_BYTES: 10000,
    getBytesInUse: async () => used,
    get: async () => ({ ltSavedWords: [{ word: "existing" }] }),
    set: async (data) => { writes.push(data); }
  };
  const writer = createStorageCoordinator({ runtime: { id: "test" }, storage: { local } });
  const save = () => writer.handleStorageMutate({
    key: "ltSavedWords", op: "append", payload: { word: "你好", sentence: "界".repeat(200) }
  }, { id: "test", url: "https://www.youtube.com/watch?v=i7MtYfUhfiQ", tab: { id: 1 } });
  await assert.rejects(save(), /STORAGE_QUOTA/);
  assert.equal(writes.length, 0);
  used = 100;
  await save();
  assert.deepEqual(writes[0].ltSavedWords.map((w) => w.word), ["你好", "existing"]);
});

test("A06 a forced result remains cached after a slower overlapping batch finishes", async () => {
  const first = Promise.withResolvers();
  const started = Promise.withResolvers();
  let calls = 0;
  const { run, cacheStore } = engine(async () => {
    if (++calls === 1) {
      started.resolve();
      return first.promise;
    }
    return ["fresh"];
  });
  const query = (forceRefresh) => run(["line"], "en", "vi", settings, { forceRefresh });
  const old = query(false);
  await started.promise;
  assert.deepEqual((await query(true)).translations, ["fresh"]);
  first.resolve(["stale"]);
  assert.deepEqual((await old).translations, ["stale"]);
  cacheStore.l1TransCache.clear();
  assert.deepEqual((await query(false)).translations, ["fresh"]);
  assert.equal(calls, 2);
});

test("A06 an aborted generation cannot absorb requests made after re-enabling", async () => {
  const first = Promise.withResolvers();
  const started = Promise.withResolvers();
  const abort = new AbortController();
  let calls = 0;
  const { run } = engine(async () => {
    if (++calls === 1) {
      started.resolve();
      return first.promise;
    }
    return ["new"];
  });
  const query = (signal) => run(["line"], "en", "vi", { ...settings, signal });
  const old = query(abort.signal);
  await started.promise;
  abort.abort();
  const current = query(new AbortController().signal);
  first.resolve(["stale"]);
  await assert.rejects(old, { name: "AbortError" });
  assert.deepEqual((await current).translations, ["new"]);
  assert.equal(calls, 2);
});

test("A07 publish IPA before a delayed translation and retry only missing supported lines", async () => {
  const store = createContentStore();
  store.applyStoredAppearance({ showTrans: true, showPhonetic: true });
  store.setSubtitles([{ text: "one" }, { text: "two" }, { text: "..." }]);
  const waiting = Promise.withResolvers();
  const calls = [];
  const patches = [];
  const runner = createBatchOrchestrator({
    store, t: (k) => k, setStatus: store.setStatus,
    onNotifyPopup: (msg) => patches.push(msg),
    sendBgMessage: async (msg) => {
      calls.push(msg.texts);
      if (msg.needTranslation) return waiting.promise;
      if (msg.texts.length === 1) return { success: true, phonetics: [""], phoneticStatus: ["retry"] };
      return { success: true, phonetics: ["/one/", "", ""], phoneticStatus: ["ready", "retry", "unsupported"] };
    }
  });
  const first = runner.translateAllSubtitles("en");
  await new Promise(setImmediate);
  assert.deepEqual(patches[0].phonetics, ["/one/", "", ""]);
  waiting.resolve({ success: true, translations: ["một", "hai", "..."] });
  await first;
  assert.deepEqual(patches[1].phonetics, ["/one/", "", ""]);
  for (let i = 0; i < 5; i++) await runner.translateAllSubtitles("en");
  assert.deepEqual(calls.slice(2), [["two"], ["two"]]);
  assert.deepEqual(patches.at(-1).translations, ["hai"]);
});

test("A10 identical models on different endpoints do not share cached rows", async () => {
  const ports = [];
  const { run, cacheStore } = engine(async (_texts, _sl, _tl, config) => {
    const port = new URL(config.ollamaUrl).port;
    ports.push(port);
    return [port];
  });
  const query = async (url) => {
    cacheStore.l1TransCache.clear();
    const s = { ...settings, provider: "ollama", ollamaUrl: url };
    return (await run(["test"], "en", "vi", s)).translations[0];
  };
  assert.equal(await query("http://localhost:1000"), "1000");
  assert.equal(await query("http://localhost:2000"), "2000");
  assert.equal(await query("http://LOCALHOST:1000/"), "1000");
  assert.deepEqual(ports, ["1000", "2000"]);
});
