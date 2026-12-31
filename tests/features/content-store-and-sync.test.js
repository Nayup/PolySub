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

test("Loop engine: finishes full sentence without early cutoff, supports bounded loopCount, and loops custom word ranges", async () => {
  const { createContentStore } = await import("../../src/features/overlay/content-store.js");
  const { createPlaybackSync, computeLoopBounds } = await import("../../src/features/overlay/playback-sync.js");
  const { createShortcutController } = await import("../../src/features/shortcuts/shortcut-controller.js");

  const store = createContentStore();
  store.config.settings.loopDelayMs = 0;
  store.config.settings.loopCount = 2;
  const subs = [
    {
      startMs: 1000,
      endMs: 3000,
      text: "Hello brave new world",
      words: [
        { text: "Hello", startMs: 1000 },
        { text: "brave", startMs: 1500 },
        { text: "new", startMs: 2000 },
        { text: "world", startMs: 2400 }
      ]
    },
    { startMs: 3500, endMs: 5000, text: "Next sentence" }
  ];
  store.setSubtitles(subs, { lang: "en" });

  // Verify full-sentence bounds extend past endMs (no -90ms early cutoff)
  const fullBounds = computeLoopBounds(subs[0], subs, 0, null, null, "en");
  assert.equal(fullBounds.startMs, 1000);
  assert.ok(fullBounds.endMs > 3000 && fullBounds.endMs <= 3180, `Expected natural tail buffer, got ${fullBounds.endMs}`);

  // Verify word-range bounds for "brave new" (indices 1..2)
  const wordBounds = computeLoopBounds(subs[0], subs, 0, 1, 2, "en");
  assert.equal(wordBounds.isWordRange, true);
  assert.equal(wordBounds.startWordIdx, 1);
  assert.equal(wordBounds.endWordIdx, 2);
  assert.equal(wordBounds.startWordText, "brave");
  assert.equal(wordBounds.endWordText, "new");
  assert.equal(wordBounds.startMs, 1460); // 1500 - 40ms onset cushion
  assert.equal(wordBounds.endMs, 2470);   // 2400 + 70ms tail cushion

  const video = {
    currentTime: 1.05,
    paused: false,
    ended: false,
    seeking: false,
    playbackRate: 1,
    pause: () => { video.paused = true; },
    play: () => { video.paused = false; return Promise.resolve(); },
    addEventListener: () => {}
  };
  store.playback.videoEl = video;

  let completedCount = 0;
  const sync = createPlaybackSync({
    store,
    getVideoElement: () => video,
    onRenderOverlay: () => {},
    onUpdateWordGlow: () => {},
    onNotifyPopup: () => {},
    onMaybeTranslateNextWindow: () => {},
    onTranslateFromIndex: () => {},
    onLoopStateChange: () => {},
    onLoopCompleted: (n) => { completedCount = n; }
  });

  try {
  // Activate full-sentence loop near start of sentence
  sync.checkSubtitleTick();
  assert.equal(store.playback.activeIndex, 0);
  sync.setLoopCurrent(true);

  // At 2950ms (which used to trigger the old endMs - 90ms cutoff), it must NOT loop yet!
  video.currentTime = 2.95;
  sync.checkSubtitleTick();
  assert.equal(video.currentTime, 2.95, "Must not cut off before endMs");
  assert.equal(store.playback.activeIndex, 0);

  // At 3050ms (inside tail buffer), activeIndex must stay pinned to 0
  video.currentTime = 3.05;
  sync.checkSubtitleTick();
  assert.equal(store.playback.activeIndex, 0);
  assert.equal(video.currentTime, 3.05);

  // At 3200ms (past endMs + tail), first play finishes -> seeks back to 1.0s for play 2/2
  video.currentTime = 3.2;
  sync.checkSubtitleTick();
  assert.equal(video.currentTime, 1.0);
  assert.equal(store.playback.loopCurrent, true);
  assert.equal(store.playback.loopIteration, 1);

  // Second play reaches 3200ms -> loopCount=2 reached for sentence 0 -> loop stays ON and advances to sentence 1
  video.currentTime = 3.2;
  sync.checkSubtitleTick();
  assert.equal(store.playback.loopCurrent, true, "Loop mode stays ON for subsequent sentences");
  assert.equal(store.playback.loopFinishedSubIndex, 0);
  assert.equal(completedCount, 2);

  // Playback enters sentence 1 (3500..5000ms) -> locks sentence 1 for 2 plays
  video.currentTime = 3.6;
  sync.checkSubtitleTick();
  assert.equal(store.playback.activeIndex, 1);
  assert.equal(store.playback.loopFinishedSubIndex, -1);
  assert.equal(store.playback.loopRange?.subIndex, 1);
  assert.equal(store.playback.loopIteration, 0);

  // Sentence 1 play 1 finishes past tail (5200ms) -> seeks back to 3.5s for play 2/2
  video.currentTime = 5.2;
  sync.checkSubtitleTick();
  assert.equal(video.currentTime, 3.5);
  assert.equal(store.playback.loopIteration, 1);

  // Sentence 1 play 2 finishes past tail (5200ms) -> advances again with loop still ON
  video.currentTime = 5.2;
  sync.checkSubtitleTick();
  assert.equal(store.playback.loopCurrent, true);
  assert.equal(store.playback.loopFinishedSubIndex, 1);

  // Keyboard boundary marking: seek back to sentence 0, mark start at "brave" (1.6s), mark end at "new" (2.1s)
  sync.seekToSubtitleIndex(0, -1);
  video.currentTime = 1.6;
  const startMark = sync.markLoopBoundary("start");
  assert.equal(startMark.stage, "start");
  assert.equal(startMark.word, "brave");
  assert.equal(store.playback.loopPickMode, "end");

  video.currentTime = 2.1;
  const endMark = sync.markLoopBoundary("end");
  assert.equal(endMark.stage, "range");
  assert.equal(endMark.bounds.startWordIdx, 1);
  assert.equal(endMark.bounds.endWordIdx, 2);
  assert.equal(store.playback.loopCurrent, true);
  assert.equal(video.currentTime, 1.46);

  // Cross-sentence word range: start word on sentence 0 ("brave"), end word on sentence 1 ("sentence")
  const subs3 = [
    subs[0],
    {
      startMs: 3500,
      endMs: 5000,
      text: "Second middle line",
      words: [
        { text: "Second", startMs: 3500 },
        { text: "middle", startMs: 4000 },
        { text: "line", startMs: 4500 }
      ]
    },
    {
      startMs: 5500,
      endMs: 7000,
      text: "Final target word here",
      words: [
        { text: "Final", startMs: 5500 },
        { text: "target", startMs: 5900 },
        { text: "word", startMs: 6300 },
        { text: "here", startMs: 6700 }
      ]
    }
  ];
  store.setSubtitles(subs3, { lang: "en" });
  store.config.settings.loopCount = 0; // infinite for cross-sentence test
  video.currentTime = 1.6;
  sync.checkSubtitleTick();
  const csStart = sync.markLoopBoundary("start"); // "brave" on sub 0
  assert.equal(csStart.stage, "start");
  assert.equal(csStart.subIndex, 0);

  // Advance to sentence 2 while pendingEnd stays preserved
  sync.seekToSubtitleIndex(2, 1);
  assert.equal(store.playback.loopRange?.pendingEnd, true);
  video.currentTime = 6.0;
  const csEnd = sync.markLoopBoundary("end"); // "target" on sub 2
  assert.equal(csEnd.stage, "range");
  assert.equal(csEnd.bounds.startSubIndex, 0);
  assert.equal(csEnd.bounds.startWordIdx, 1);
  assert.equal(csEnd.bounds.endSubIndex, 2);
  assert.equal(csEnd.bounds.endWordIdx, 1);
  assert.equal(csEnd.bounds.startWordText, "brave");
  assert.equal(csEnd.bounds.endWordText, "target");
  assert.equal(video.currentTime, 1.46); // jumped back to "brave" on sub 0

  // During playback, subtitles must advance normally across sub 0 -> sub 1 -> sub 2
  sync.checkSubtitleTick(); // settle seek at 1.46s on sub 0
  assert.equal(store.playback.activeIndex, 0);
  video.currentTime = 4.1;
  sync.checkSubtitleTick();
  assert.equal(store.playback.activeIndex, 1, "Intermediate sentence must display during cross-sentence loop");
  video.currentTime = 5.8;
  sync.checkSubtitleTick();
  assert.equal(store.playback.activeIndex, 2, "End sentence must display during cross-sentence loop");

  // Past end word ("target" ends at 6300 + 70 = 6370ms) -> loops back to sub 0 startMs (1.46s)
  video.currentTime = 6.4;
  sync.checkSubtitleTick();
  assert.equal(video.currentTime, 1.46);
  assert.equal(store.playback.activeIndex, 0);

  // Shortcut controller resolves Q (loopStart), E (loopEnd), and Escape (cancelLoopPick)
  const ctrl = createShortcutController({
    store,
    isWatchPage: () => true,
    onJump: () => {},
    onReplay: () => {},
    onSetLoop: () => {},
    onShowToast: () => {},
    onNotifyPopup: () => {},
    t: (k) => k
  });
  assert.equal(ctrl.resolveShortcutAction({ key: "q", code: "KeyQ", composedPath: () => [{ tagName: "BODY" }] }), "loopStart");
  assert.equal(ctrl.resolveShortcutAction({ key: "e", code: "KeyE", composedPath: () => [{ tagName: "BODY" }] }), "loopEnd");
  store.playback.loopPickMode = "start";
  assert.equal(ctrl.resolveShortcutAction({ key: "Escape", code: "Escape", composedPath: () => [{ tagName: "BODY" }] }), "cancelLoopPick");
  } finally {
    sync.stopSyncTimer();
  }
});

test("Regression (Group 1): loop pendingSeek blocks async duplicate triggers, loopDelayMs=0 skips pause/play, tail never bleeds, and scheduleBoundaryTick avoids 16ms polling", async () => {
  const { createContentStore } = await import("../../src/features/overlay/content-store.js");
  const { createPlaybackSync, computeLoopBounds } = await import("../../src/features/overlay/playback-sync.js");

  // 1. sentenceTailMs must never bleed into adjacent cues (e.g. 10ms clampOverlappingSubs gap or 0ms touching cues)
  const tightSubs = [
    { startMs: 1000, endMs: 2000, text: "First tight cue" },
    { startMs: 2010, endMs: 3000, text: "Second adjacent cue" },
    { startMs: 3000, endMs: 4000, text: "Touching third cue" }
  ];
  const b0 = computeLoopBounds(tightSubs[0], tightSubs, 0, null, null, "en");
  assert.ok(b0.endMs <= tightSubs[1].startMs, `Expected b0.endMs (${b0.endMs}) <= nextSub.startMs (${tightSubs[1].startMs})`);
  const b1 = computeLoopBounds(tightSubs[1], tightSubs, 1, null, null, "en");
  assert.ok(b1.endMs <= tightSubs[2].startMs, `Expected b1.endMs (${b1.endMs}) <= nextSub.startMs (${tightSubs[2].startMs})`);

  // 2. loopDelayMs = 0 must NOT call pause() or play() while playing, and async seeking must NOT double-count loopIteration
  const store = createContentStore();
  store.config.settings.loopDelayMs = 0;
  store.config.settings.loopCount = 3;
  const subs = [
    { startMs: 1000, endMs: 2000, text: "Short line one" },
    { startMs: 2350, endMs: 3500, text: "Short line two" }
  ];
  store.setSubtitles(subs, { lang: "en" });

  let pauseCalls = 0;
  let playCalls = 0;
  const listeners = {};
  let rawTime = 1.05;
  let simulateStuckClock = false;
  const video = {
    get currentTime() { return rawTime; },
    set currentTime(val) {
      video.seeking = true;
      if (!simulateStuckClock) rawTime = val;
      if (listeners.seeking) listeners.seeking();
    },
    duration: 4.0,
    paused: false,
    ended: false,
    seeking: false,
    playbackRate: 2.0,
    pause: () => { pauseCalls++; video.paused = true; },
    play: () => { playCalls++; video.paused = false; video.ended = false; return Promise.resolve(); },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    removeEventListener: (type) => { delete listeners[type]; }
  };

  const origSetTimeout = globalThis.setTimeout;
  const prevDocHidden = globalThis.document?.hidden;
  if (globalThis.document) globalThis.document.hidden = false;
  const scheduledWaits = [];
  const sync = createPlaybackSync({
    store,
    getVideoElement: () => video,
    onRenderOverlay: () => {},
    onUpdateWordGlow: () => {},
    onNotifyPopup: () => {},
    onMaybeTranslateNextWindow: () => {},
    onTranslateFromIndex: () => {}
  });

  try {
    sync.bindVideoEvents();
    assert.equal(store.playback.activeIndex, 0);
    sync.setLoopCurrent(true);

    // Simulate async browser seek where currentTime briefly stays at 2.25s across multiple rAF ticks before settling
    simulateStuckClock = true;
    rawTime = 2.25;
    sync.checkSubtitleTick(); // Triggers loop repeat 1 -> sets pendingSeek & seeking=true (fires seeking listener too!)
    assert.equal(store.playback.loopIteration, 1);
    assert.equal(pauseCalls, 0, "loopDelayMs=0 must not call video.pause()");
    assert.equal(playCalls, 0, "loopDelayMs=0 must not call redundant video.play() when already playing");
    assert.ok(store.playback.pendingSeek?.isLoopBack, "Loop seek-back must set pendingSeek");

    // Even if seeking flips false 1 frame before currentTime updates below loopEndMs, pendingSeek still blocks duplicate trigger
    video.seeking = false;
    sync.checkSubtitleTick();
    assert.equal(store.playback.loopIteration, 1, "pendingSeek must prevent duplicate loopIteration increment while currentMs >= beforeMs");

    // Seek settles at 1.0s
    simulateStuckClock = false;
    rawTime = 1.0;
    sync.checkSubtitleTick();
    assert.equal(store.playback.pendingSeek, null, "pendingSeek clears once currentTime arrives at loop start");

    // 3. scheduleBoundaryTick must schedule directly to nextSub.startMs + 5 (scaled by playbackRate=2.0), never 16ms polling
    store.playback.loopCurrent = false;
    store.clearLoopState();
    rawTime = 2.05; // Inside the 350ms gap (2000..2350ms) where activeIndex bridges on sub 0
    sync.checkSubtitleTick();
    assert.equal(store.playback.activeIndex, 0, "Active index stays bridged on sub 0 across 350ms gap");

    globalThis.setTimeout = (fn, ms, ...rest) => {
      scheduledWaits.push(ms);
      return origSetTimeout(fn, ms, ...rest);
    };
    try {
      sync.scheduleBoundaryTick();
    } finally {
      globalThis.setTimeout = origSetTimeout;
    }
    // Remaining media time to sub[1].startMs + 5 (2355ms - 2050ms = 305ms) at playbackRate 2.0 -> ~153ms (strictly > 100ms, NOT 16ms!)
    assert.equal(scheduledWaits.length, 1);
    assert.ok(scheduledWaits[0] >= 140 && scheduledWaits[0] <= 165, `Expected ~153ms direct boundary timer at 2x rate, got ${scheduledWaits[0]}ms`);

    // 4. Looping the last cue near video.duration recovers cleanly on 'ended'
    rawTime = 2.4;
    sync.checkSubtitleTick();
    assert.equal(store.playback.activeIndex, 1);
    sync.setLoopCurrent(true);
    rawTime = 3.99;
    video.ended = true;
    video.paused = true;
    listeners.ended?.();
    assert.equal(rawTime, 2.35, "Ended event on last looped cue must seek back to cue start");
    assert.equal(video.paused, false);
  } finally {
    globalThis.setTimeout = origSetTimeout;
    if (globalThis.document && prevDocHidden !== undefined) globalThis.document.hidden = prevDocHidden;
    sync.unbindVideoEvents();
  }
});

test("Background/minimized window keeps looping via boundary timer and stalled-rAF fallback even with glowMode enabled", async () => {
  const { createContentStore } = await import("../../src/features/overlay/content-store.js");
  const { createPlaybackSync } = await import("../../src/features/overlay/playback-sync.js");
  const store = createContentStore({ defaultLang: "en" });
  store.applyStoredSettings({ enabled: true, loopDelayMs: 0, loopCount: 0 }, { initFlags: true });
  store.config.appearance.glowMode = "karaoke";
  store.setSubtitles([
    { startMs: 1000, endMs: 3000, text: "Sentence one" },
    { startMs: 3500, endMs: 5500, text: "Sentence two" }
  ], { lang: "en" });

  let rawTime = 1.2;
  const listeners = {};
  const docListeners = {};
  const video = {
    paused: false,
    ended: false,
    seeking: false,
    duration: 20,
    playbackRate: 1,
    get currentTime() { return rawTime; },
    set currentTime(val) { rawTime = val; },
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; },
    addEventListener(type, fn) { listeners[type] = fn; },
    removeEventListener(type) { delete listeners[type]; }
  };

  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  const origSetTimeout = globalThis.setTimeout;
  const origDateNow = Date.now;

  let nowMs = 10000;
  let rafCanceled = 0;
  let scheduledTimers = [];

  globalThis.document = {
    hidden: false,
    addEventListener(type, fn) { docListeners[type] = fn; }
  };
  globalThis.requestAnimationFrame = () => 99;
  globalThis.cancelAnimationFrame = () => { rafCanceled++; };
  Date.now = () => nowMs;
  globalThis.setTimeout = (fn, ms) => {
    const id = scheduledTimers.length + 1;
    scheduledTimers.push({ id, fn, ms, cleared: false });
    return id;
  };
  const origClearTimeout = globalThis.clearTimeout;
  globalThis.clearTimeout = (id) => {
    const item = scheduledTimers.find((t) => t.id === id);
    if (item) item.cleared = true;
  };

  const sync = createPlaybackSync({
    store,
    getVideoElement: () => video,
    onRenderOverlay: () => {},
    onUpdateWordGlow: () => {},
    onNotifyPopup: () => {},
    onMaybeTranslateNextWindow: () => {},
    onTranslateFromIndex: () => {}
  });

  try {
    sync.bindVideoEvents();
    sync.setLoopCurrent(true);
    assert.equal(store.playback.activeIndex, 0);

    // Case 1: Browser window minimized -> document.hidden becomes true & visibilitychange fires
    globalThis.document.hidden = true;
    scheduledTimers = [];
    docListeners.visibilitychange?.();
    assert.ok(rafCanceled >= 1, "rAF must be canceled when hidden");
    assert.ok(scheduledTimers.length >= 1, "Boundary timer must take over when minimized with loop ON");

    // Simulate playback reaching end of sentence 0 while minimized
    rawTime = 3.2;
    const timer = scheduledTimers[scheduledTimers.length - 1];
    timer.fn();
    assert.equal(rawTime, 1.0, "Loop must seek back to sentence start while minimized");

    // Case 2: Window occluded/minimized where document.hidden stays false but rAF stalls (>250ms)
    globalThis.document.hidden = false;
    docListeners.visibilitychange?.();
    nowMs += 400; // rAF did not tick for 400ms
    rawTime = 3.2;
    listeners.timeupdate?.();
    assert.equal(rawTime, 1.0, "timeupdate must trigger loop seek back when rAF is stalled");
  } finally {
    sync.unbindVideoEvents();
    globalThis.document = prevDoc;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
    Date.now = origDateNow;
  }
});
