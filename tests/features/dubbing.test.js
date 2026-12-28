const test = require("node:test");
const assert = require("node:assert/strict");
const { dubbingPatch, mergeDubbing, speechSegment, isTooLate, fitRate, speechProfile } = require("../../src/core/dubbing.js");
const { segmentSemanticCues } = require("../../src/core/parsers/sentence-segmenter.js");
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

test("Semantic speechSegment merges ellipsis continuations seamlessly even across breath pauses", () => {
  const store = createContentStore({ getVideoId: () => "video-ellipsis" });
  store.setSubtitles([
    { text: "As you can see this TV...", startMs: 0, endMs: 2200, trans: "Như bạn đã thấy cái ti vi..." },
    { text: "...can connect to the Internet.", startMs: 3250, endMs: 5600, trans: "...này có khả năng kết nối Internet." },
    { text: "Next sentence.", startMs: 5800, endMs: 7000, trans: "Câu tiếp theo." }
  ], { lang: "en", selection: store.beginSelection("file") });

  const seg = speechSegment(store.track, 0, "vi", true);
  assert.equal(seg.text, "Như bạn đã thấy cái ti vi này có khả năng kết nối Internet.");
  assert.equal(seg.last, 1);
  assert.equal(seg.awaitingNext, undefined);

  // Unicode ellipsis (…) should behave identically
  store.track.subtitles[0].trans = "Như bạn đã thấy cái ti vi…";
  store.track.subtitles[1].trans = "…này có khả năng kết nối Internet.";
  const segUnicode = speechSegment(store.track, 0, "vi", true);
  assert.equal(segUnicode.text, "Như bạn đã thấy cái ti vi này có khả năng kết nối Internet.");
  assert.equal(segUnicode.last, 1);
});

test("Semantic speechSegment merges up to 5 unpunctuated fragments until a full sentence ends", () => {
  const store = createContentStore({ getVideoId: () => "video-5parts" });
  store.setSubtitles([
    { text: "One", startMs: 0, endMs: 1400, trans: "Hôm nay" },
    { text: "Two", startMs: 1600, endMs: 3000, trans: "chúng ta sẽ cùng nhau" },
    { text: "Three", startMs: 3200, endMs: 4600, trans: "tìm hiểu cách cấu hình" },
    { text: "Four", startMs: 4900, endMs: 6500, trans: "hệ thống thuyết minh" },
    { text: "Five", startMs: 6700, endMs: 8200, trans: "tự động bằng AI." }
  ], { lang: "en", selection: store.beginSelection("file") });

  const seg = speechSegment(store.track, 0, "vi", true);
  assert.equal(seg.last, 4);
  assert.equal(seg.text, "Hôm nay chúng ta sẽ cùng nhau tìm hiểu cách cấu hình hệ thống thuyết minh tự động bằng AI.");
});

test("Dubbing engine holds briefly for pending next-cue translation before speaking an incomplete sentence", async () => {
  const store = createContentStore({ getVideoId: () => "video-hold" });
  store.applyStoredAppearance({ showOrig: true, showTrans: true, showPhonetic: false });
  store.setSubtitles([
    { text: "As you can see this TV...", startMs: 1000, endMs: 3200, trans: "Như bạn đã thấy cái ti vi..." },
    { text: "...can connect to the Internet.", startMs: 3500, endMs: 5800, trans: "" }
  ], { lang: "en", selection: store.beginSelection("file") });
  const v = store.playback.videoEl = fakeVideo();
  v.currentTime = 1.05;

  const spoken = [];
  let activeSeg = null;
  const player = {
    stop() { activeSeg = null; }, destroy: noop, unlock: noop,
    get segment() { return activeSeg; },
    play(args) { spoken.push(args.segment.text); activeSeg = args.segment; args.onStart(); }
  };
  const requestedTranslate = [];
  const engine = createDubbingEngine({
    store, player, notify: noop,
    translate: idx => requestedTranslate.push(idx),
    sendBgMessage: async () => ({ success: true })
  });

  try {
    engine.enable(true);
    v.dispatchEvent(new Event("timeupdate"));
    // At 1050ms (< 1000 + 550ms hold), cue 1 is still translating -> must hold instead of speaking half a sentence!
    assert.deepEqual(spoken, []);
    assert.ok(requestedTranslate.includes(1));

    // Once cue 1 translation arrives, it speaks the complete merged sentence in one utterance
    store.track.subtitles[1].trans = "...này có khả năng kết nối Internet.";
    v.currentTime = 1.25;
    v.dispatchEvent(new Event("timeupdate"));
    assert.deepEqual(spoken, ["Như bạn đã thấy cái ti vi này có khả năng kết nối Internet."]);
  } finally {
    engine.enable(false);
  }
});

test("rebalanceSentenceBoundaries moves trailing unfinished clauses across cues with exact word timing", () => {
  const mkWords = (text, startMs, stepMs = 200) =>
    text.split(" ").map((w, i) => ({ text: w, startMs: startMs + i * stepMs }));

  const c1 = "It's extremely loud. You hear car horns this way, that way, all around. As you";
  const c2 = "can see, most people are on foot. Most of us are walking because otherwise you";
  const c3 = "take a taxi and you're going to end up waiting at a stop light.";

  const result = segmentSemanticCues([
    { startMs: 7000, endMs: 14600, text: c1, words: mkWords(c1, 7000, 450) },
    { startMs: 14700, endMs: 20700, text: c2, words: mkWords(c2, 14700, 400) },
    { startMs: 20800, endMs: 25200, text: c3, words: mkWords(c3, 20800, 320) }
  ]);

  assert.equal(result.length, 3);
  assert.equal(result[0].text, "It's extremely loud. You hear car horns this way, that way, all around.");
  assert.equal(result[1].text, "As you can see, most people are on foot.");
  assert.equal(result[2].text, "Most of us are walking because otherwise you take a taxi and you're going to end up waiting at a stop light.");
  // Monotonic boundary timestamps preserved from the exact word "As" and "Most"
  assert.equal(result[0].endMs, result[1].startMs);
  assert.equal(result[1].endMs, result[2].startMs);
  assert.equal(result[1].words[0].text, "As");
  assert.equal(result[2].words[0].text, "Most");
});
