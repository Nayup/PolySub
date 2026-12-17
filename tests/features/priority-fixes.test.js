const test = require("node:test");
const assert = require("node:assert/strict");
const { createContentStore } = require("../../src/features/overlay/content-store.js");
const { createBatchOrchestrator } = require("../../src/features/translation/batch-orchestrator.js");
const { createWhisperCapturer } = require("../../src/features/asr/whisper-capturer.js");
const { createLyricsController } = require("../../src/features/overlay/lyrics-controller.js");
const { createPlayerConnection } = require("../../src/features/popup/player-connection.js");
const { createBilibiliContentAdapter } = require("../../src/adapters/bilibili/content-adapter.js");
const { createYoutubeContentAdapter } = require("../../src/adapters/youtube/content-adapter.js");

function trackContext(store, sendBgMessage) {
  return {
    store, sendBgMessage,
    t: (key) => key,
    setStatus: store.setStatus,
    notifyTrack() {},
    onNotifyPopup() {},
    ensureOverlayUI() {},
    commitTrack(selection, subs, options) {
      assert.ok(store.isCurrent(selection), "stale source tried to commit");
      store.setSubtitles(subs, { ...options, selection });
      return true;
    }
  };
}

test("A02 cancelled batches discard late results and never schedule another group", async () => {
  const store = createContentStore();
  store.setSubtitles(Array.from({ length: 35 }, (_, i) => ({ text: "Row " + i })));
  const pending = Promise.withResolvers();
  const sent = [];
  const batches = createBatchOrchestrator(trackContext(store, (msg) => {
    sent.push(msg);
    return pending.promise;
  }));
  const run = batches.translateAllSubtitles("en");
  assert.equal(sent.length, 2);
  store.setEnabled(false);
  store.cancelActiveTranslation();
  pending.resolve({ success: true, translations: ["late"] });
  await run;
  assert.equal(store.track.subtitles[0].trans, undefined);
  assert.equal(store.translation.cancelDelay, null);
  await batches.translateAllSubtitles("en", 0, { fullVideo: true, explicit: true });
  assert.equal(sent.length, 2);
  store.setEnabled(true);
  store.applyStoredAppearance({ showTrans: false });
  store.setSubtitles([{ text: "one" }]);
  await batches.translateAllSubtitles("en");
  assert.equal(sent.length, 2);
  await batches.translateAllSubtitles("en", 0, { fullVideo: true, explicit: true });
  assert.equal(sent.length, 3);
});

test("A02 OFF during Whisper readiness or recording stops all capture", async (t) => {
  const store = createContentStore();
  const pending = Promise.withResolvers();
  let captured = 0, tracksStopped = 0, recordings = 0, stops = 0;
  const video = {
    paused: false, currentTime: 0,
    captureStream() {
      captured++;
      return { getAudioTracks: () => [{ stop: () => tracksStopped++ }] };
    }
  };
  global.MediaStream = class {
    constructor(tracks) { this.getTracks = () => tracks; }
  };
  global.MediaRecorder = class {
    static isTypeSupported() { return true; }
    start() { recordings++; this.state = "recording"; }
    stop() { stops++; this.state = "inactive"; this.onstop(); }
  };
  t.after(() => { delete global.MediaStream; delete global.MediaRecorder; });
  const sent = [];
  const whisper = createWhisperCapturer({
    ...trackContext(store, (msg) => { sent.push(msg.type); return pending.promise; }),
    getVideoElement: () => video
  });
  const starting = whisper.start();
  store.setEnabled(false);
  whisper.stop();
  pending.resolve({ ready: true });
  await starting;
  assert.equal(captured, 0);
  store.setEnabled(true);
  store.setSubtitles([{ text: "prior" }]);
  await whisper.start();
  assert.equal(recordings, 1);
  assert.equal(store.track.subtitles.length, 0);
  store.setEnabled(false);
  whisper.stop();
  assert.equal(stops, 1);
  assert.equal(tracksStopped, 1);
  assert.deepEqual(sent, ["CHECK_ASR_READY", "CHECK_ASR_READY"]);
});

test("A03 only probes are broadcast, a lost acknowledgement cannot replay a command", async () => {
  const state = { activeTabId: 1 };
  const commands = [];
  let embed = false;
  const player = createPlayerConnection({
    async sendMessage(tab, msg, options) {
      if (msg.type === "GET_STATE") {
        if (options) return { isWatchPage: !embed };
        return { isWatchPage: true, frameId: 7 };
      }
      commands.push([tab, options?.frameId, msg.type]);
      if (msg.type === "JUMP_SUB") return undefined;
      if (msg.type === "REPLAY_TOGGLE") throw new Error("frame gone");
      return { success: true };
    }
  }, state);
  await player.discover(1);
  await player.send({ type: "JUMP_SUB" });
  embed = true;
  await player.send({ type: "REPLAY_TOGGLE" });
  await player.send({ type: "SEEK_TO" });
  assert.deepEqual(commands, [[1, 0, "JUMP_SUB"], [1, 7, "REPLAY_TOGGLE"], [1, 7, "SEEK_TO"]]);
});

test("A04 selecting lyrics checks identity after both network and offset reads", async () => {
  const store = createContentStore();
  store.track.currentVideoId = "A";
  const first = Promise.withResolvers();
  const offsets = Promise.withResolvers();
  const result = (text) => ({ success: true, structuredLines: [{ startMs: 10, endMs: 500, text }] });
  const lyrics = createLyricsController({
    ...trackContext(store, ({ customQuery }) => customQuery === "first" ? first.promise : result(customQuery)),
    getVideoMusicMeta: () => ({ videoId: store.track.currentVideoId }),
    getVideoElement: () => null,
    getSavedOffsets: () => offsets.promise
  });
  const old = lyrics.loadLrclibForCurrentVideo("first");
  const waiting = lyrics.loadLrclibForCurrentVideo("waiting");
  await new Promise(setImmediate);
  assert.equal(store.track.subtitles.length, 0);
  store.track.currentVideoId = "B";
  store.resetTrackState();
  const latest = lyrics.loadLrclibForCurrentVideo("latest");
  offsets.resolve({ B: 500 });
  assert.equal((await latest).success, true);
  first.resolve(result("old"));
  assert.ok((await old).cancelled);
  assert.ok((await waiting).cancelled);
  assert.equal(store.track.subtitles[0].text, "latest");
  assert.equal(store.track.subtitles[0].startMs, 510);
});

test("A04 Bilibili honors the latest manual track in both completion orders", async (t) => {
  global.location = { pathname: "/video/BV123", search: "", hostname: "www.bilibili.com" };
  global.window = { location };
  t.after(() => { delete global.location; delete global.window; });
  for (const order of [[0, 1], [1, 0]]) {
    const adapter = createBilibiliContentAdapter();
    const store = createContentStore({ getVideoId: adapter.getVideoId });
    const requests = [Promise.withResolvers(), Promise.withResolvers()];
    const tracks = ["zh-CN", "en"].map((languageCode) => ({
      languageCode, url: "https://aisubtitle.hdslb.com/bfs/subtitle/" + languageCode + ".json"
    }));
    store.track.tracks = tracks;
    const ctx = trackContext(store, ({ url }) => requests[tracks.findIndex((tr) => tr.url === url)].promise);
    const tasks = tracks.map((track) => adapter.selectTrack(track, ctx));
    const data = (i) => ({ body: [{ from: 0, to: 2, content: tracks[i].languageCode }] });
    for (const i of order) {
      requests[i].resolve({ success: true, data: data(i) });
      await tasks[i];
    }
    adapter.handlePageMessage({ type: "DT_BILI_JSON", url: tracks[0].url, data: data(0) }, ctx);
    assert.equal(store.track.currentTrackIndex, 1);
    assert.equal(store.track.subtitles[0].text, "en");
  }
});

test("A04 YouTube tracks reject earlier selections, preserve live updates and never overwrite a file", (t) => {
  const videoId = "dQw4w9WgXcQ";
  global.window = { location: { pathname: "/watch", search: "?v=" + videoId }, postMessage() {} };
  t.after(() => { delete global.window; });
  const adapter = createYoutubeContentAdapter();
  const store = createContentStore({ getVideoId: adapter.getVideoId });
  const ctx = trackContext(store);
  const tracks = [{ languageCode: "en" }, { languageCode: "en", isAuto: true }];
  const metadata = { type: "LT_CAPTIONS_DATA", tracks, videoId };
  adapter.handlePageMessage(metadata, ctx);
  const timed = (requestId, text) => adapter.handlePageMessage({
    type: "LT_TIMEDTEXT_DATA", requestId, videoId, lang: "en",
    data: { events: [{ tStartMs: 0, dDurationMs: 2000, segs: [{ utf8: text }] }] }
  }, ctx);
  adapter.selectTrack(tracks[0], ctx);
  const first = store.track.pending.id;
  adapter.selectTrack(tracks[1], ctx);
  const second = store.track.pending.id;
  timed(second, "chosen");
  timed(first, "stale");
  assert.equal(store.track.subtitles[0].text, "chosen");
  timed(second, "live");
  assert.equal(store.track.subtitles[0].text, "live");
  assert.ok(adapter.handleMergeShortSubsChange(false, ctx));
  ctx.commitTrack(store.beginSelection("file"), [{ text: "imported" }], { lang: "de" });
  assert.equal(store.track.rawJson3, null);
  adapter.handlePageMessage(metadata, ctx);
  timed(second, "late");
  assert.equal(adapter.handleMergeShortSubsChange(true, ctx), false);
  assert.equal(store.track.subtitles[0].text, "imported");
});

test("A04 captured requests use their send order and video, independent of arrival order", (t) => {
  const { createYoutubeMainHook } = require("../../src/adapters/youtube/main-hook.js");
  const { createBilibiliMainHook } = require("../../src/adapters/bilibili/main-hook.js");
  const messages = [];
  global.location = { origin: "https://www.youtube.com", pathname: "/watch", search: "?v=dQw4w9WgXcQ" };
  global.window = { location, postMessage: (m) => messages.push(m) };
  t.after(() => { delete global.window; delete global.location; });
  for (const [hook, url, data] of [
    [createYoutubeMainHook(), "/api/timedtext?lang=en", { events: [{ segs: [{ utf8: "Caption" }] }] }],
    [createBilibiliMainHook(), "https://aisubtitle.hdslb.com/subtitle/s.json", { body: [{}] }]
  ]) {
    messages.length = 0;
    location.search = "?v=dQw4w9WgXcQ";
    const first = hook.captureContext();
    const second = hook.captureContext();
    hook.handleCapturedJson(url, data, second);
    hook.handleCapturedJson(url, data, first);
    assert.equal(messages.length, 1);
    const newer = hook.captureContext();
    hook.handleCapturedJson(url, data, newer);
    assert.equal(messages.length, 2);
    const previousVideo = hook.captureContext();
    location.search = "?v=XXXXXXXXXXX";
    hook.handleCapturedJson(url, data, previousVideo);
    assert.equal(messages.length, 2);
  }
});

test("A04 an empty or unrelated YouTube response cannot block the selected captions arriving later", (t) => {
  const { createYoutubeMainHook } = require("../../src/adapters/youtube/main-hook.js");
  const messages = [];
  const listeners = {};
  const origin = "https://www.youtube.com";
  global.location = { origin, pathname: "/watch", search: "?v=dQw4w9WgXcQ" };
  global.window = { location, postMessage: (m) => messages.push(m), addEventListener: (k, fn) => { listeners[k] = fn; } };
  global.document = { readyState: "loading", addEventListener() {}, getElementById() {}, querySelector() {} };
  t.mock.method(global, "setInterval", () => 1);
  t.after(() => { delete global.window; delete global.location; delete global.document; });
  const hook = createYoutubeMainHook();
  hook.init();
  const send = (data) => listeners.message({ origin, source: window, data });
  send({ type: "LT_PLAYER_ENABLED", enabled: true });
  send({ type: "LT_SELECT_TRACK", requestId: 7, track: { languageCode: "en", isAuto: true } });
  const selected = hook.captureContext();
  const valid = { events: [{ tStartMs: 1000, segs: [{ utf8: "Selected" }] }] };
  const url = "/api/timedtext?lang=en&kind=asr";
  hook.handleCapturedJson(url, { events: [] }, hook.captureContext());
  hook.handleCapturedJson(url, { events: [{ segs: [{ utf8: "\n" }] }] }, hook.captureContext());
  hook.handleCapturedJson(url, { events: [{ segs: [{ utf8: "♪ [Music]" }] }] }, hook.captureContext());
  hook.handleCapturedJson("/api/timedtext?lang=fr", valid, hook.captureContext());
  hook.handleCapturedJson("/api/timedtext?lang=en", valid, hook.captureContext());
  hook.handleCapturedJson(url, valid, selected);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].lang, "en");
  assert.equal(messages[0].isAuto, true);
  assert.equal(messages[0].requestId, 7);
  assert.equal(messages[0].data, valid);
});

test("A05 the 550 ms hold only spans adjacent lines on the same timeline", () => {
  const { createPlaybackSync } = require("../../src/features/overlay/playback-sync.js");
  const store = createContentStore();
  const video = { paused: true, currentTime: 0 };
  store.playback.videoEl = video;
  store.setSubtitles([
    { text: "first", startMs: 0, endMs: 1000 },
    { text: "second", startMs: 1550, endMs: 2000 },
    { text: "third", startMs: 4000, endMs: 5000 }
  ]);
  const renders = [];
  const sync = createPlaybackSync({
    store, getVideoElement: () => video,
    onRenderOverlay: (sub) => renders.push(sub?.text || null),
    onNotifyPopup() {}, onMaybeTranslateNextWindow() {}, onUpdateWordGlow() {}
  });
  for (const time of [0, 1.02, 1.6, 3.9]) {
    video.currentTime = time;
    sync.checkSubtitleTick();
  }
  assert.deepEqual(renders, ["first", "second", null]);
  assert.equal(store.playback.activeIndex, -1);
});
