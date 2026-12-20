const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function bootDistContent({ hostname, pathname, search = "", settings = {}, appearance, deferStorage = false }) {
  let resolveStorage;
  let storageListener;
  const origin = `https://${hostname}`;
  const href = `${origin}${pathname}${search}`;
  const winListeners = {};
  const bgSent = [];
  let runtimeListener = null;

  const win = {
    location: { hostname, pathname, search, origin, href },
    addEventListener: (type, fn) => {
      (winListeners[type] = winListeners[type] || []).push(fn);
    },
    removeEventListener: () => {},
    postMessage: () => {}
  };
  win.top = win;

  const sandbox = {
    window: win,
    location: win.location,
    document: {
      body: null,
      hidden: false,
      title: "Test Video",
      addEventListener: () => {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => []
    },
    chrome: {
      runtime: {
        id: "test-ext-id",
        onMessage: { addListener: (fn) => { runtimeListener = fn; } },
        sendMessage: (msg, cb) => {
          bgSent.push(msg);
          cb && cb({ success: true });
        }
      },
      storage: {
        local: { get: (_k, cb) => {
          resolveStorage = () => cb({ ltSettings: settings, ltAppearance: appearance });
          if (!deferStorage) resolveStorage();
        } },
        onChanged: { addListener: (fn) => { storageListener = fn; } }
      }
    },
    Intl,
    URL,
    URLSearchParams,
    performance: { now: () => 0 },
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    console
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const code = fs.readFileSync(path.join(__dirname, "..", "..", "dist", "content.js"), "utf8");
  vm.runInContext(code, vm.createContext(sandbox), { filename: "dist/content.js" });

  function firePageMessage(data, overrides = {}) {
    const ev = {
      source: win,
      origin,
      data,
      ...overrides
    };
    (winListeners.message || []).forEach((fn) => fn(ev));
  }

  function queryState() {
    let out = null;
    runtimeListener({ type: "GET_STATE" }, {}, (r) => { out = r; });
    return out;
  }

  return {
    firePageMessage, queryState, bgSent, win,
    resolveStorage: () => resolveStorage(),
    change: (key, value) => storageListener({ [key]: { newValue: value } }, "local")
  };
}

test("PR-6 Security: YouTube ISOLATED content rejects spoofed page messages (bad videoId, wrong origin, oversized events, privileged command)", async () => {
  const { firePageMessage, queryState, bgSent } = bootDistContent({
    hostname: "www.youtube.com",
    pathname: "/watch",
    search: "?v=dQw4w9WgXcQ"
  });
  await new Promise(setImmediate);

  // 1. Spoofed mismatched videoId must be rejected
  firePageMessage({
    type: "LT_CAPTIONS_DATA",
    videoId: "XXXXXXXXXXX",
    tracks: [{ languageCode: "en", name: "English", isAuto: false }]
  });
  assert.equal(queryState().tracks.length, 0);

  // 2. Spoofed cross-origin message must be rejected
  firePageMessage(
    {
      type: "LT_CAPTIONS_DATA",
      videoId: "dQw4w9WgXcQ",
      tracks: [{ languageCode: "en", name: "English", isAuto: false }]
    },
    { origin: "https://evil.example.com" }
  );
  assert.equal(queryState().tracks.length, 0);

  // 3. Oversized events (> 20,000) must be rejected
  const hugeEvents = new Array(20001).fill({ tStartMs: 0, dDurationMs: 100, segs: [{ utf8: "a" }] });
  firePageMessage({
    type: "LT_TIMEDTEXT_DATA",
    videoId: "dQw4w9WgXcQ",
    lang: "en",
    data: { events: hugeEvents }
  });
  assert.equal(queryState().subtitles.length, 0);

  // 4. Spoofed privileged message from host page must NOT trigger STORAGE_MUTATE
  const beforeBgCount = bgSent.filter((m) => m.type === "STORAGE_MUTATE").length;
  firePageMessage({ type: "STORAGE_MUTATE", key: "ltSettings", op: "patch", payload: { geminiKey: "stolen" } });
  const afterBgCount = bgSent.filter((m) => m.type === "STORAGE_MUTATE").length;
  assert.equal(afterBgCount, beforeBgCount);

  // 5. Valid same-origin caption track list matching active videoId succeeds
  firePageMessage({
    type: "LT_CAPTIONS_DATA",
    videoId: "dQw4w9WgXcQ",
    tracks: [{ languageCode: "en", name: "English", isAuto: false }]
  });
  assert.equal(queryState().tracks.length, 1);
});

test("PR-6 Security: Bilibili ISOLATED content rejects spoofed SSRF subtitle URLs and oversized bodies", async () => {
  const { firePageMessage, bgSent } = bootDistContent({
    hostname: "www.bilibili.com",
    pathname: "/video/BV1xx411c7mD"
  });
  await new Promise(setImmediate);

  // Forged internal/evil URLs must NOT be forwarded to FETCH_BILI_SUB_URL
  firePageMessage({ type: "DT_BILI_RESOURCE_URL", url: "http://127.0.0.1:11434/api/tags" });
  firePageMessage({ type: "DT_BILI_RESOURCE_URL", url: "https://evil.com/sub.json" });
  firePageMessage({
    type: "DT_BILI_TRACKS",
    tracks: [{ languageCode: "zh-CN", name: "Bad", url: "https://evil.com/sub.json", isAuto: false }]
  });
  assert.equal(bgSent.filter((m) => m.type === "FETCH_BILI_SUB_URL").length, 0);

  // Valid hdslb.com URL IS forwarded
  firePageMessage({ type: "DT_BILI_RESOURCE_URL", url: "https://aisubtitle.hdslb.com/bfs/subtitle/ok.json" });
  assert.equal(bgSent.filter((m) => m.type === "FETCH_BILI_SUB_URL").length, 1);
});

function timedText(text, lang = "en") {
  return {
    type: "LT_TIMEDTEXT_DATA", videoId: "dQw4w9WgXcQ", lang,
    data: { events: Array.from({ length: 8 }, (_, i) => ({
      tStartMs: i * 3000, dDurationMs: 2500, segs: [{ utf8: text + i + "." }]
    })) }
  };
}

test("YouTube English transcript strips recurring Chinese translations before both translation and IPA", async () => {
  const videoId = "qzTVjRayZaI";
  const ctx = bootDistContent({
    hostname: "www.youtube.com", pathname: "/watch", search: "?v=" + videoId,
    settings: { mergeShortSubs: false }, appearance: { showPhonetic: true, ipaAccent: "en-GB" }
  });
  await new Promise(setImmediate);
  // The transcript panel flattens line breaks and can attach the previous translation
  // to the beginning of the next English cue, including a short interjection.
  const lines = [
    "We can go now. 我们现在可以走了。",
    "外面很冷，穿上外套。 It's cold outside.",
    "我们到了！ Oh 哦...",
    "我们到了！ Here we are. 我们到了！"
  ];
  const expected = ["We can go now.", "It's cold outside.", "Oh", "Here we are."];
  const events = lines.map((utf8, i) => ({ tStartMs: 51000 + i * 4000, segs: [{ utf8 }] }));
  ctx.firePageMessage({ type: "LT_TIMEDTEXT_DATA", videoId, lang: "en", fromTranscript: true, data: { events } });
  const texts = () => Array.from(ctx.queryState().subtitles, s => s.text);
  assert.deepEqual(texts(), expected);
  const batches = ctx.bgSent.filter(m => m.type === "TRANSLATE_BATCH");
  assert.equal(batches.length, 2);
  for (const batch of batches) assert.deepEqual(Array.from(batch.texts), expected);
  assert.ok(batches.some(m => m.needPhonetic && m.ipaAccent === "en-GB"));
  ctx.change("ltSettings", { mergeShortSubs: true });
  assert.equal(texts().join(" "), expected.join(" "));
});

test("A02 waits for settings, respects stored OFF and resumes only the latest window once", async () => {
  const ctx = bootDistContent({
    hostname: "www.youtube.com", pathname: "/watch", search: "?v=dQw4w9WgXcQ",
    settings: { enabled: false }, deferStorage: true
  });
  const batches = () => ctx.bgSent.filter((m) => m.type === "TRANSLATE_BATCH");
  ctx.firePageMessage(timedText("early"));
  assert.equal(batches().length, 0);
  ctx.resolveStorage();
  await new Promise(setImmediate);
  assert.equal(ctx.queryState().enabled, false);
  ctx.firePageMessage(timedText("latest"));
  assert.equal(batches().length, 0);
  ctx.change("ltSettings", { enabled: true });
  assert.deepEqual(batches().map((msg) => msg.texts.length), [5, 3]);
  assert.equal(batches()[0].texts[0], "latest0.");
  ctx.change("ltSettings", { enabled: false });
  ctx.firePageMessage(timedText("disabled"));
  assert.equal(batches().length, 2);
});

test("A02 original-only suppresses automatic batches until translation is visible", async () => {
  const ctx = bootDistContent({
    hostname: "www.youtube.com", pathname: "/watch", search: "?v=dQw4w9WgXcQ",
    appearance: { showTrans: false, showOrig: true, showPhonetic: false }
  });
  ctx.firePageMessage(timedText("early"));
  await new Promise(setImmediate);
  assert.equal(ctx.bgSent.some((m) => m.type === "TRANSLATE_BATCH"), false);
  ctx.change("ltAppearance", { showTrans: true });
  assert.equal(ctx.bgSent.filter((m) => m.type === "TRANSLATE_BATCH").length, 2);
});

test("A05 YouTube navigation immediately empties the snapshot before metadata arrives", async () => {
  const ctx = bootDistContent({ hostname: "www.youtube.com", pathname: "/watch", search: "?v=dQw4w9WgXcQ" });
  await new Promise(setImmediate);
  ctx.firePageMessage(timedText("old"));
  assert.equal(ctx.queryState().subtitles.length, 8);
  ctx.win.location.search = "?v=XXXXXXXXXXX";
  ctx.firePageMessage(timedText("late"));
  assert.equal(ctx.queryState().subtitles.length, 0);
  assert.equal(ctx.queryState().activeIndex, -1);
  assert.equal(ctx.bgSent.filter((m) => m.type === "LT_POPUP_FULL_REFRESH").at(-1).subtitles.length, 0);
});
