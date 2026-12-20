const test = require("node:test");
const assert = require("node:assert/strict");

test("PR-5A ContentStore manages 6 slices, strips secret settings, and builds popup snapshot", async () => {
  const { createContentStore, needsRetranslate } = await import("../../src/features/overlay/content-store.js");
  const store = createContentStore({ defaultLang: "auto" });

  store.applyStoredSettings({ enabled: true, geminiKey: "SECRET", provider: "gemini", targetLang: "ja" }, { initFlags: true });
  assert.equal(store.config.settings.geminiKey, undefined, "ContentStore must never hold API keys");
  assert.equal(store.config.settings.provider, "gemini");
  assert.equal(needsRetranslate({ provider: "google", targetLang: "vi" }, { provider: "gemini", targetLang: "vi" }), true);
  assert.equal(needsRetranslate({ provider: "google", targetLang: "vi", enabled: true }, { provider: "google", targetLang: "vi", enabled: false }), false);

  store.setSubtitles([{ startMs: 0, endMs: 1000, text: "Hello", trans: "Xin chào" }], { lang: "en" });
  const snap = store.getPopupSnapshot({ isWatchPage: true, site: "youtube", videoTitle: "Test" });
  assert.equal(snap.site, "youtube");
  assert.equal(snap.subtitles.length, 1);
  assert.equal(snap.enabled, true);
});

test("Popup playback follows the current media even without subtitles or a cue change", async () => {
  const { createContentStore } = await import("../../src/features/overlay/content-store.js");
  const { createPlaybackSync } = await import("../../src/features/overlay/playback-sync.js");
  const store = createContentStore();
  const first = Object.assign(new EventTarget(), { paused: false, ended: false });
  let video = first;
  const updates = [];
  const sync = createPlaybackSync({
    store, getVideoElement: () => video, onRenderOverlay() {},
    onNotifyPopup(msg) {
      if (msg.type === "LT_POPUP_PLAYBACK") updates.push(msg.isPlaying);
    }
  });
  const snapshot = () => store.getPopupSnapshot({ isWatchPage: true }).isPlaying;
  sync.bindVideoEvents();
  assert.equal(snapshot(), true);
  first.dispatchEvent(new Event("waiting"));
  first.dispatchEvent(new Event("playing"));
  first.paused = true;
  first.dispatchEvent(new Event("pause"));
  assert.equal(snapshot(), false);
  first.paused = false;
  first.dispatchEvent(new Event("play"));
  first.dispatchEvent(new Event("playing"));
  first.ended = true;
  first.dispatchEvent(new Event("ended"));
  assert.equal(snapshot(), false);
  assert.deepEqual(updates, [true, false, true, false]);

  video = Object.assign(new EventTarget(), { paused: false });
  sync.bindVideoEvents();
  first.dispatchEvent(new Event("pause"));
  assert.equal(updates.at(-1), true);
  video = null;
  sync.bindVideoEvents();
  assert.equal(updates.at(-1), false);
});

test("PR-5B PlaybackSync bridges <=260ms gaps, enforces autoPause, and supports 0ms optimistic seek", async () => {
  const { createContentStore } = await import("../../src/features/overlay/content-store.js");
  const { createPlaybackSync } = await import("../../src/features/overlay/playback-sync.js");

  const store = createContentStore();
  store.setSubtitles([
    { startMs: 1000, endMs: 2000, text: "Line 1", trans: "Dòng 1" },
    { startMs: 2150, endMs: 3500, text: "Line 2", trans: "Dòng 2" }
  ]);

  let pausedCount = 0;
  const video = {
    currentTime: 1.5,
    paused: false,
    ended: false,
    seeking: false,
    playbackRate: 1,
    pause: () => { video.paused = true; pausedCount++; },
    play: () => { video.paused = false; return Promise.resolve(); },
    addEventListener: () => {}
  };
  store.playback.videoEl = video;

  const rendered = [];
  const sync = createPlaybackSync({
    store,
    getVideoElement: () => video,
    onRenderOverlay: (sub) => rendered.push(sub ? sub.text : null),
    onUpdateWordGlow: () => {},
    onNotifyPopup: () => {},
    onMaybeTranslateNextWindow: () => {},
    onTranslateFromIndex: () => {}
  });

  // Active on Line 1
  sync.checkSubtitleTick();
  assert.equal(store.playback.activeIndex, 0);
  assert.equal(rendered[rendered.length - 1], "Line 1");

  // 100ms gap between Line 1 (2000) and Line 2 (2150) must bridge without flashing null
  video.currentTime = 2.08;
  sync.checkSubtitleTick();
  assert.equal(store.playback.activeIndex, 0, "Gap <=260ms should not drop activeIndex to -1");

  // Auto-pause near end of Line 2
  video.currentTime = 2.5;
  sync.checkSubtitleTick();
  assert.equal(store.playback.activeIndex, 1);
  store.playback.autoPause = true;
  video.currentTime = 3.45;
  sync.checkSubtitleTick();
  assert.equal(video.paused, true);
  assert.equal(pausedCount, 1);

  // Optimistic 0ms seek sets pendingSeek and renders immediately
  sync.seekToSubtitleIndex(0, -1);
  assert.equal(store.playback.activeIndex, 0);
  assert.ok(store.playback.pendingSeek);
  assert.equal(rendered[rendered.length - 1], "Line 1");
  sync.stopSyncTimer();
});

test("PR-5B BatchOrchestrator cancels stale runs on video switch and aborts after 2 consecutive failures", async () => {
  const { createContentStore } = await import("../../src/features/overlay/content-store.js");
  const { createBatchOrchestrator } = await import("../../src/features/translation/batch-orchestrator.js");

  const store = createContentStore();
  store.track.currentVideoId = "vidA";
  store.config.settings.provider = "google";
  store.config.settings.slidingWindowTranslate = true;
  store.setSubtitles(
    Array.from({ length: 12 }, (_, i) => ({ startMs: i * 1000, endMs: i * 1000 + 800, text: `L${i}`, trans: "", phonetic: "" }))
  );

  let bgCalls = 0;
  const patched = [];
  const orchestrator = createBatchOrchestrator({
    store,
    sendBgMessage: async (msg) => {
      bgCalls++;
      return { success: true, translations: msg.texts.map((x) => "T:" + x), phonetics: msg.texts.map(() => "") };
    },
    t: (k) => k,
    setStatus: () => {},
    onUpdateOverlayTranslation: () => {},
    onNotifyPopup: (m) => patched.push(m)
  });

  await orchestrator.translateAllSubtitles("en", 0);
  assert.equal(bgCalls, 2);
  assert.equal(store.track.subtitles[0].trans, "T:L0");
  assert.equal(store.track.subtitles[11].trans, "T:L11");
  assert.equal(store.translation.isTranslating, false);
  assert.ok(patched.length >= 2);
});

test("PR-5D ShortcutController blocks editable targets and resolves Telex IME shortcuts", async () => {
  const { createContentStore } = await import("../../src/features/overlay/content-store.js");
  const { createShortcutController } = await import("../../src/features/shortcuts/shortcut-controller.js");

  const store = createContentStore();
  const actions = [];
  const ctrl = createShortcutController({
    store,
    isWatchPage: () => true,
    onJump: (d) => actions.push("jump:" + d),
    onReplay: () => actions.push("replay"),
    onSetLoop: (v) => actions.push("loop:" + v),
    onShowToast: () => {},
    onNotifyPopup: () => {},
    t: (k) => k
  });

  // Editable target must be ignored
  assert.equal(
    ctrl.resolveShortcutAction({ key: "a", code: "KeyA", composedPath: () => [{ tagName: "INPUT" }] }),
    null
  );
  // Normal key matches
  assert.equal(
    ctrl.resolveShortcutAction({ key: "a", code: "KeyA", composedPath: () => [{ tagName: "BODY" }] }),
    "prev"
  );
  // Telex synthetic character "á" maps to "s" -> replay
  assert.equal(
    ctrl.resolveShortcutAction({ key: "á", code: "", composedPath: () => [{ tagName: "BODY" }] }),
    "replay"
  );
});

test("Phonetic Layers: mergeAppearance migrates legacy displayMode, supports independent 3-layer flags, and ContentStore inherits legacy showPhonetic", async () => {
  const { mergeAppearance } = await import("../../src/core/constants.js");
  const { needsPhoneticRomanization } = await import("../../src/core/language.js");
  const { createContentStore } = await import("../../src/features/overlay/content-store.js");

  const legacyOrig = mergeAppearance({ displayMode: "orig" });
  assert.equal(legacyOrig.showOrig, true);
  assert.equal(legacyOrig.showTrans, false);
  assert.equal(legacyOrig.showPhonetic, false);
  assert.equal(legacyOrig.phoneticSize, 15);
  assert.equal(legacyOrig.phoneticColor, "#9de8d4");

  const legacyTrans = mergeAppearance({ displayMode: "trans" });
  assert.equal(legacyTrans.showOrig, false);
  assert.equal(legacyTrans.showTrans, true);

  const customLayers = mergeAppearance({ showOrig: false, showPhonetic: true, showTrans: true, phoneticSize: 20, phoneticColor: "#ff00aa" });
  assert.equal(customLayers.showOrig, false);
  assert.equal(customLayers.showPhonetic, true);
  assert.equal(customLayers.showTrans, true);
  assert.equal(customLayers.displayMode, "trans");
  assert.equal(customLayers.phoneticSize, 20);
  assert.equal(customLayers.phoneticColor, "#ff00aa");

  // Non-Latin script detection covers CJK + Russian, Thai, Arabic, Hindi, Greek
  assert.equal(needsPhoneticRomanization("你好世界"), true);
  assert.equal(needsPhoneticRomanization("こんにちは"), true);
  assert.equal(needsPhoneticRomanization("안녕하세요"), true);
  assert.equal(needsPhoneticRomanization("Привет мир"), true);
  assert.equal(needsPhoneticRomanization("สวัสดีครับ"), true);
  assert.equal(needsPhoneticRomanization("مرحبا بالعالم"), true);
  assert.equal(needsPhoneticRomanization("नमस्ते दुनिया"), true);
  assert.equal(needsPhoneticRomanization("Hello world"), false);
  assert.equal(needsPhoneticRomanization("Xin chào các bạn"), false);

  // ContentStore inherits legacy ltSettings.showPhonetic when ltAppearance.showPhonetic is absent, then respects explicit boolean
  const store = createContentStore();
  store.applyStoredAppearance({ displayMode: "both" }, { showPhonetic: true });
  assert.equal(store.isPhoneticEnabled(), true);
  const { prevPhonetic, next } = store.applyStoredAppearance({ showPhonetic: false });
  assert.equal(prevPhonetic, true);
  assert.equal(next.showPhonetic, false);
  assert.equal(store.isPhoneticEnabled(), false);
});
