const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function bootDistContent({ hostname, pathname, search = "" }) {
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
        local: { get: (_k, cb) => cb && cb({}) },
        onChanged: { addListener: () => {} }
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

  return { firePageMessage, queryState, bgSent };
}

test("PR-6 Security: YouTube ISOLATED content rejects spoofed page messages (bad videoId, wrong origin, oversized events, privileged command)", () => {
  const { firePageMessage, queryState, bgSent } = bootDistContent({
    hostname: "www.youtube.com",
    pathname: "/watch",
    search: "?v=dQw4w9WgXcQ"
  });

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

test("PR-6 Security: Bilibili ISOLATED content rejects spoofed SSRF subtitle URLs and oversized bodies", () => {
  const { firePageMessage, bgSent } = bootDistContent({
    hostname: "www.bilibili.com",
    pathname: "/video/BV1xx411c7mD"
  });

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
