const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");

function requireDistExists() {
  assert.ok(fs.existsSync(DIST), "dist/ directory must exist (run npm run build first)");
}

test("dist/ contains strictly 5 isolated JS entry bundles, 0 shared chunks, and no logo.png", () => {
  requireDistExists();
  const jsFiles = fs.readdirSync(DIST).filter((f) => f.endsWith(".js")).sort();
  assert.deepEqual(jsFiles, ["background.js", "content.js", "injected.js", "options.js", "popup.js"]);

  const iconFiles = fs.readdirSync(path.join(DIST, "icons")).sort();
  assert.deepEqual(iconFiles, ["icon128.png", "icon16.png", "icon48.png"]);
  assert.equal(fs.existsSync(path.join(DIST, "icons", "logo.png")), false, "Unused logo.png must not be copied to dist/");
});

test("dist/manifest.json has 1 MAIN and 1 ISOLATED entry and all referenced files exist in dist/", () => {
  requireDistExists();
  const manifest = JSON.parse(fs.readFileSync(path.join(DIST, "manifest.json"), "utf8"));
  assert.equal(manifest.manifest_version, 3);

  const mainEntries = manifest.content_scripts.filter((c) => c.world === "MAIN");
  const isoEntries = manifest.content_scripts.filter((c) => c.world !== "MAIN");
  assert.equal(mainEntries.length, 1);
  assert.equal(isoEntries.length, 1);
  assert.deepEqual(mainEntries[0].js, ["injected.js"]);
  assert.deepEqual(isoEntries[0].js, ["content.js"]);

  const filesToCheck = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.options_ui.page,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap((cs) => [...(cs.js || []), ...(cs.css || [])])
  ];
  for (const rel of filesToCheck) {
    assert.ok(fs.existsSync(path.join(DIST, rel)), `Missing file in dist/: ${rel}`);
  }
});

test("dist/popup.html and dist/options.html each load strictly 1 bundled script with zero duplicates or inline scripts", () => {
  requireDistExists();
  for (const [htmlFile, expectedSrc] of [["popup.html", "popup.js"], ["options.html", "options.js"]]) {
    const html = fs.readFileSync(path.join(DIST, htmlFile), "utf8");
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    assert.equal(scripts.length, 1, `${htmlFile} must have strictly 1 <script> tag`);
    assert.ok(scripts[0][1].includes(`src="${expectedSrc}"`), `${htmlFile} must reference ${expectedSrc}`);
    assert.equal(scripts[0][2].trim(), "", `${htmlFile} must not have inline JS`);
    assert.equal(html.includes("shared/"), false, `${htmlFile} must not load unbundled shared/ scripts`);
    assert.equal(html.includes("i18n.js"), false, `${htmlFile} must not load duplicate i18n.js`);
  }
});

test("MAIN world dist/injected.js has zero chrome/browser API references and patches XHR/fetch synchronously", () => {
  requireDistExists();
  const code = fs.readFileSync(path.join(DIST, "injected.js"), "utf8");
  assert.equal(/\bchrome\s*\./.test(code), false, "MAIN world injected.js must not reference chrome.*");
  assert.equal(/\bbrowser\s*\./.test(code), false, "MAIN world injected.js must not reference browser.*");

  const origOpen = function () {};
  const origSend = function () {};
  const origFetch = async function () { return { clone: () => ({ text: async () => "" }) }; };
  const listeners = [];
  const win = {
    location: { hostname: "www.youtube.com", pathname: "/watch", search: "?v=dQw4w9WgXcQ", origin: "https://www.youtube.com", href: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
    addEventListener: (type, fn) => listeners.push(type),
    postMessage: () => {},
    fetch: origFetch
  };
  win.top = win;
  const XHR = { prototype: { open: origOpen, send: origSend } };
  const ctx = vm.createContext({
    window: win,
    location: win.location,
    document: { readyState: "loading", addEventListener: () => {} },
    XMLHttpRequest: XHR,
    URL,
    URLSearchParams,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    console
  });
  vm.runInContext(code, ctx, { filename: "dist/injected.js" });

  assert.notEqual(XHR.prototype.open, origOpen, "XHR.prototype.open must be patched synchronously");
  assert.notEqual(XHR.prototype.send, origSend, "XHR.prototype.send must be patched synchronously");
  assert.notEqual(win.fetch, origFetch, "window.fetch must be patched synchronously");
  assert.ok(listeners.includes("message"));
});

test("dist/background.js has zero importScripts/DOM calls, registers onMessage synchronously, and matches root SW behavior", async () => {
  requireDistExists();
  const code = fs.readFileSync(path.join(DIST, "background.js"), "utf8");
  assert.equal(/\bimportScripts\s*\(/.test(code), false, "Bundled dist/background.js must not call importScripts()");
  assert.equal(/\bdocument\s*\./.test(code), false, "Service worker must not reference document.*");

  let registeredSync = false;
  let handler = null;
  const storageData = { ltSettings: { provider: "google", targetLang: "vi" } };
  const sandbox = {
    chrome: {
      runtime: {
        id: "test-ext-id",
        getURL: (p = "") => `chrome-extension://test-ext-id/${p}`,
        onMessage: {
          addListener(fn) {
            registeredSync = true;
            handler = fn;
          }
        }
      },
      storage: {
        local: {
          async get(k) { return typeof k === "string" ? { [k]: storageData[k] } : { ...storageData }; },
          async set(o) { Object.assign(storageData, o); }
        },
        session: { async get() { return {}; }, async set() {}, async remove() {} }
      }
    },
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
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => JSON.stringify([[["Xin chào"]]])
    })
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  vm.runInContext(code, vm.createContext(sandbox), { filename: "dist/background.js" });

  assert.equal(registeredSync, true, "onMessage.addListener must be registered synchronously at top-level");

  const res = await new Promise((resolve) => {
    handler(
      { type: "TRANSLATE_BATCH", texts: ["Hello"], sourceLang: "en", targetLang: "vi" },
      { id: "test-ext-id", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
      resolve
    );
  });
  assert.equal(res.success, true);
  assert.deepEqual(Array.from(res.translations), ["Xin chào"]);
});

test("dist/content.js initializes safely at document_start when document.body is null and registers capture shortcuts synchronously", () => {
  requireDistExists();
  const code = fs.readFileSync(path.join(DIST, "content.js"), "utf8");
  const winEvents = [];
  const docEvents = [];
  let runtimeListener = false;
  let storageListener = false;

  const win = {
    location: { hostname: "www.youtube.com", pathname: "/watch", search: "?v=dQw4w9WgXcQ", origin: "https://www.youtube.com", href: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
    addEventListener: (type, fn, opts) => winEvents.push({ type, capture: !!(opts && opts.capture) }),
    postMessage: () => {}
  };
  win.top = win;

  const sandbox = {
    window: win,
    location: win.location,
    document: {
      body: null,
      hidden: false,
      addEventListener: (type) => docEvents.push(type),
      getElementById: () => null,
      querySelector: () => null
    },
    chrome: {
      runtime: {
        id: "test-ext-id",
        onMessage: { addListener: () => { runtimeListener = true; } },
        sendMessage: (_m, cb) => cb && cb({ success: true })
      },
      storage: {
        local: { get: (_k, cb) => cb && cb({}) },
        onChanged: { addListener: () => { storageListener = true; } }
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

  vm.runInContext(code, vm.createContext(sandbox), { filename: "dist/content.js" });

  assert.equal(runtimeListener, true, "runtime.onMessage must register synchronously at document_start");
  assert.equal(storageListener, true, "storage.onChanged must register synchronously at document_start");
  assert.ok(winEvents.some((e) => e.type === "message"), "window message listener must register synchronously");
  assert.ok(winEvents.some((e) => e.type === "keydown" && e.capture), "keydown capture listener must register synchronously");
  assert.ok(winEvents.some((e) => e.type === "keypress" && e.capture), "keypress capture listener must register synchronously");
  assert.ok(winEvents.some((e) => e.type === "keyup" && e.capture), "keyup capture listener must register synchronously");
  assert.ok(docEvents.includes("fullscreenchange"));
  assert.ok(docEvents.includes("visibilitychange"));
});

test("A12 production includes notices and identified US/UK dictionary assets", () => {
  const {createHash} = require("node:crypto");
  const notices = fs.readFileSync(path.join(DIST,"THIRD_PARTY_NOTICES.txt"),"utf8");
  for (const name of ["ipa-en.tsv.gz","ipa-en-gb.tsv.gz"]) {
    const sha = createHash("sha256").update(fs.readFileSync(path.join(DIST,"data",name))).digest("hex");
    assert.ok(notices.includes(sha), name);
  }
  for (const file of ["PRIVACY.txt","LICENSE","licenses/ipa-dict-MIT.txt","licenses/cmudict.txt",
    "licenses/GPL-3.0.txt","licenses/CC-BY-SA-4.0.txt"]) {
    assert.ok(fs.statSync(path.join(DIST,file)).size > 1000, file);
  }
});
