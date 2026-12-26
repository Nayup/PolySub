const test = require("node:test");
const assert = require("node:assert/strict");
const { dubbingPatch, mergeDubbing, speechSegment, isTooLate, fitRate, speechProfile } = require("../../src/core/dubbing.js");
const { createContentStore } = require("../../src/features/overlay/content-store.js");
const { createBatchOrchestrator } = require("../../src/features/translation/batch-orchestrator.js");
const { createDubbingEngine } = require("../../src/features/dubbing/dubbing-engine.js");
const { createAudioMix } = require("../../src/features/dubbing/audio-mix.js");
const { createAudioPlayer, selectVoice } = require("../../src/features/dubbing/audio-player.js");
const { sanitizeImportedBackup, planBackupImport } = require("../../src/core/backup.js");
const { createStorageCoordinator } = require("../../src/platform/storage-coordinator.js");
const { MSG } = require("../../src/core/messages.js");

const noop = () => {};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function makeStore(n = 6) {
  const store = createContentStore({ getVideoId: () => "video" });
  store.applyStoredAppearance({ showOrig: true, showTrans: false, showPhonetic: false });
  const cues = Array.from({ length: n }, (_, i) => ({
    text: "Test " + i + ".", startMs: i * 1000, endMs: i * 1000 + 960, trans: ""
  }));
  store.setSubtitles(cues, { lang: "en", selection: store.beginSelection("file") });
  return store;
}
function fakeVideo() {
  return Object.assign(new EventTarget(), { volume: 0.8, muted: false, currentTime: 0, playbackRate: 1, paused: false });
}

test("Dubbing joins fragments without changing displayed cues and respects a late deadline", () => {
  const track = makeStore().track;
  ["Hôm nay", "chúng ta học", "tiếng Anh.", "[Music]", "Xin chào"].forEach((s, i) => track.subtitles[i].trans = s);
  const before = structuredClone(track);
  const seg = speechSegment(track, 0, "vi", true);
  assert.equal(seg.text, "Hôm nay chúng ta học tiếng Anh.");
  assert.equal(seg.last, 2);
  assert.equal(seg.deadline, 2950);
  assert.equal(speechSegment(track, 0, "vi", false).last, 0);
  assert.equal(speechSegment(track, 3, "vi", true), null);
  assert.equal(speechSegment(track, 5, "vi", true), null);
  assert.equal(speechSegment(track, 5, "en", true).text, "Test 5.");
  assert.equal(isTooLate(seg, 801), true);
  assert.equal(isTooLate(seg, 399), false);
  assert.equal(fitRate(seg, 0, 1, 6000), 1.45);
  assert.equal(fitRate(seg, 0, 2, 1500), 2);
  assert.deepEqual(track, before);
});

test("Hidden translations keep sliding across 90 cues only while dubbing needs them", async () => {
  const store = makeStore(90);
  let requests = 0;
  const runner = createBatchOrchestrator({
    store, t: String, setStatus: noop, onNotifyPopup: noop, onUpdateOverlayTranslation: noop,
    sendBgMessage: async msg => {
      requests++;
      assert.equal(msg.needTranslation, true);
      return { success: true, translations: msg.texts.map(x => "Dịch " + x) };
    }
  });
  await runner.translateAllSubtitles("en");
  assert.equal(requests, 0);
  store.dubbing.enabled = true;
  await runner.translateAllSubtitles("en");
  assert.equal(store.track.subtitles.filter(s => s.trans).length, 32);
  runner.maybeTranslateNextWindow(30);
  for (let i = 0; i < 50 && store.translation.isTranslating; i++) await wait(20);
  assert.equal(store.track.subtitles.filter(s => s.trans).length, 62);
  assert.equal(store.config.appearance.showTrans, false);
  store.track.source = "asr";
  assert.equal(store.canTranslate(), false);
  store.track.source = "file";
  store.dubbing.enabled = false;
  assert.equal(store.canTranslate(), false);
});

test("Volume guard yields immediately to hand edits and never changes mute", async () => {
  const v = fakeVideo();
  let muted;
  const mix = createAudioMix(v, () => mergeDubbing({ mode: "custom", idle: 40, gapMs: 0 }), x => { muted = x; });
  try {
    mix.start();
    await wait(170);
    assert.ok(Math.abs(v.volume - 0.16) < 0.001);
    mix.finish();
    await wait(40);
    v.volume = 0.62;
    v.dispatchEvent(new Event("volumechange"));
    v.muted = true;
    v.dispatchEvent(new Event("volumechange"));
    assert.equal(muted, true);
    mix.restore();
    assert.equal(v.volume, 0.62);
    assert.equal(v.muted, true);
  } finally { mix.destroy(); }
});

test("Dubbing ignores the overlay hold, never repeats a tick, cancels stale work on seek and releases the old player", async () => {
  const store = makeStore();
  store.track.currentLang = "vi";
  store.playback.activeIndex = 0;
  const v = store.playback.videoEl = fakeVideo();
  v.currentTime = 2.02;
  const spoken = [];
  let segment;
  const player = {
    stop() { segment = null; }, destroy: noop, unlock: noop,
    get segment() { return segment; },
    play(args) { spoken.push(args.segment.index); segment = args.segment; args.onStart(); }
  };
  const messages = [];
  let release;
  const engine = createDubbingEngine({
    store, player, notify: noop, translate: noop,
    sendBgMessage: async m => {
      messages.push(m);
      if (m.type === MSG.DUBBING_SYNTHESIZE) return new Promise(resolve => { release = resolve; });
    }
  });
  const tick = () => v.dispatchEvent(new Event("timeupdate"));
  try {
    tick();
    assert.deepEqual(spoken, []);
    engine.enable(true);
    tick(); tick();
    assert.deepEqual(spoken, [2]);
    await wait(150);
    assert.ok(v.volume < 0.2);
    const other = store.playback.videoEl = fakeVideo();
    engine.attach(other);
    assert.equal(v.volume, 0.8);
    tick();
    assert.deepEqual(spoken, [2]);
    engine.configure({ provider: "local" });
    assert.equal(store.dubbing.enabled, false);
    engine.enable(true);
    other.dispatchEvent(new Event("timeupdate"));
    assert.equal(messages[0].type, MSG.DUBBING_SYNTHESIZE);
    other.seeking = true;
    other.dispatchEvent(new Event("seeking"));
    assert.equal(messages[1].type, MSG.DUBBING_ABORT);
    assert.equal(messages[1].epoch, messages[0].epoch);
    release({ success: true, audioBase64: "AA==", mime: "audio/wav" });
    await wait(10);
    assert.deepEqual(spoken, [2]);
  } finally { engine.enable(false); }
});

test("Voice selection restricts network voices in local-only mode", async () => {
  const saved = global.speechSynthesis;
  global.speechSynthesis = { getVoices: () => [{ name: "Online", lang: "vi-VN", localService: false }] };
  try {
    await assert.rejects(selectVoice("vi-VN", "", true), /dub_voice_error/);
    assert.equal((await selectVoice("vi-VN", "", false)).name, "Online");
  } finally { global.speechSynthesis = saved; }
});

test("System driver waits for actual speech, clamps volume and resumes from a known word boundary", async () => {
  const savedSynth = global.speechSynthesis;
  const savedUtter = global.SpeechSynthesisUtterance;
  const spoken = [];
  let started = 0, ended = 0, cancelled = 0;
  const player = createAudioPlayer();
  global.speechSynthesis = {
    getVoices: () => [{ name: "local-vi", lang: "vi-VN", localService: true }],
    speak: u => spoken.push(u), cancel: () => cancelled++
  };
  global.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  try {
    const video = fakeVideo();
    const params = { segment: { text: "Xin chào", start: 0, end: 1800, deadline: 2000 }, video,
      cfg: mergeDubbing({ volume: 150 }), lang: "vi-VN", localOnly: true,
      onStart: () => started++, onEnd: () => ended++ };
    player.play(params);
    await wait(0);
    assert.equal(started, 0);
    assert.equal(spoken[0].volume, 1);
    spoken[0].onstart();
    spoken[0].onboundary({ name: "word", charIndex: 4 });
    assert.equal(started, 1);
    player.pause();
    assert.equal(cancelled, 1);
    assert.equal(spoken[0].onend, null);
    player.resume();
    assert.equal(spoken[1].text, "chào");
    spoken[1].onstart();
    spoken[1].onend();
    assert.equal(ended, 1);
    assert.equal(player.playing, false);
    player.play(params);
    player.stop();
    await wait(0);
    assert.equal(spoken.length, 2);
  } finally {
    player.destroy();
    global.speechSynthesis = savedSynth;
    global.SpeechSynthesisUtterance = savedUtter;
  }
});

test("Dubbing settings are allowlisted, clamped and recoverable without voice keys", async () => {
  assert.equal(dubbingPatch({ volume: 222 }).volume, 150);
  assert.throws(() => dubbingPatch({ enabled: true }));
  assert.throws(() => dubbingPatch({ voice: 789 }));
  assert.throws(() => sanitizeImportedBackup({ ltDubbing: { secret: "x" } }));
  const clean = sanitizeImportedBackup({ ltDubbing: { mode: "replace" } });
  const plan = planBackupImport(clean, { ltDubbing: { duck: 40 } });
  assert.equal(plan.next.ltDubbing.duck, 40);
  assert.equal(plan.recovery.ltDubbing.mode, "overlay");
  const data = {}, session = {};
  const api = {
    runtime: { getURL: () => "chrome-extension://test/" },
    storage: {
      session: { set: async value => Object.assign(session, value) },
      local: { get: async () => data, set: async value => Object.assign(data, value) }
    }
  };
  const coordinator = createStorageCoordinator(api);
  const request = { key: "ltDubbing", op: "patch", payload: { fields: {provider:"azure"}, secret: "TEST_KEY" } };
  await assert.rejects(coordinator.handleStorageMutate(request, { url: "https://www.youtube.com/" }));
  const result = await coordinator.handleStorageMutate(request, { url: "chrome-extension://test/options.html" });
  assert.equal(session["ttsKey:azure"], "TEST_KEY");
  assert.ok(!JSON.stringify([result, data]).includes("TEST_KEY"));
  assert.notEqual(speechProfile(result, "vi"), speechProfile(result, "en"));
});
