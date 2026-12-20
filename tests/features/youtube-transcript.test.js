const test = require("node:test");
const assert = require("node:assert/strict");
const { createYoutubeMainHook } = require("../../src/adapters/youtube/main-hook.js");
const { transcriptEvents } = require("../../src/adapters/youtube/transcript.js");
const { parseJson3Events } = require("../../src/core/parsers/json3.js");
const { createContentStore } = require("../../src/features/overlay/content-store.js");
const { createPlaybackSync } = require("../../src/features/overlay/playback-sync.js");

const videoId = "i7MtYfUhfiQ";
const track = { languageCode: "en", kind: "asr", vssId: "a.en" };

function transcriptPanel() {
  // Same cue boundaries as the first five minutes of the reported playlist video.
  const cues = [
    [960, 10540, "[Music]"], [59920, 62920, "First"], [95380, 96580, "Second"],
    [96580, 98560, "[Applause]"], [98560, 101430, "Third"], [121880, 124960, "Fourth"],
    [174590, 182940, "Fifth."], [182940, 189350, "Sixth."]
  ];
  const rows = cues.map(([start, , simpleText]) => ({
    macroMarkersPanelItemViewModel: {
      item: { timelineItemViewModel: { contentItems: [{ transcriptSegmentViewModel: { simpleText } }] } },
      onTap: { innertubeCommand: { watchEndpoint: { videoId, startTimeSeconds: start / 1000 } } }
    }
  }));
  const timedSyncDataList = cues.map(([a, b]) => ({ videoTimeMs: String(a), endTimeMs: String(b) }));
  const content = { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: rows } }] } };
  const payload = { timedMarkersListSyncEntity: { timedListData: { sections: [{ timedSyncDataList }] } } };
  return {
    content: { engagementPanelSectionListRenderer: { content } },
    frameworkUpdates: { entityBatchUpdate: { mutations: [{ payload }] } }
  };
}

test("YouTube transcript preserves fractional start times and silence and rejects other playlist videos", () => {
  const panel = transcriptPanel();
  const lines = parseJson3Events({ events: transcriptEvents(panel, videoId) });
  assert.deepEqual(lines.map((s) => [s.startMs, s.endMs]), [
    [59920, 62920], [95380, 96580], [98560, 101430], [121880, 124960], [174590, 182930], [182940, 189350]
  ]);
  assert.deepEqual(transcriptEvents(panel, "XXXXXXXXXXX"), []);
  assert.deepEqual(transcriptEvents({}, videoId), []);
});

function setupHook(t, tracks = [track], metadataReady = true, panelCommand = null) {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const messages = [];
  const listeners = {};
  const pending = Promise.withResolvers();
  const origin = "https://www.youtube.com";
  global.location = { origin, pathname: "/watch", search: "?v=" + videoId + "&list=fixture&index=2" };
  global.window = {
    location, ytcfg: { get: () => "test-version" },
    postMessage: (m) => messages.push(m), addEventListener: (k, fn) => { listeners[k] = fn; }
  };
  const player = {
    getPlayerResponse: () => ({
      videoDetails: { videoId }, captions: { playerCaptionsTracklistRenderer: { captionTracks: tracks } }
    }),
    querySelector() {}
  };
  const showEngagementPanelEndpoint = { identifier: { tag: "PAmodern_transcript_view" }, globalConfiguration: { params: "test" } };
  const commands = [panelCommand || { showEngagementPanelEndpoint }];
  const button = { data: { command: { commandExecutorCommand: { commands } } } };
  global.document = {
    readyState: "complete", getElementById: () => player,
    querySelector: (s) => metadataReady && s.includes("transcript-section") ? button : null
  };
  t.after(() => { delete global.window; delete global.location; delete global.document; });
  const request = t.mock.method(global, "fetch", () => pending.promise);
  const hook = createYoutubeMainHook();
  hook.init();
  const enable = (enabled) => listeners.message({ source: window, origin, data: { type: "LT_PLAYER_ENABLED", enabled } });
  enable(true);
  t.mock.timers.tick(100);
  t.mock.timers.tick(2500);
  const captions = () => messages.filter((m) => m.type === "LT_TIMEDTEXT_DATA");
  const select = (index, requestId) => {
    const track = messages.find(m => m.type === "LT_CAPTIONS_DATA").tracks[index];
    listeners.message({ source: window, origin, data: { type: "LT_SELECT_TRACK", requestId, track } });
  };
  const respond = async (panel = transcriptPanel()) => {
    pending.resolve({ ok: true, json: async () => panel });
    await new Promise(setImmediate);
  };
  return { hook, enable, request, captions, respond, select, showButton: () => { metadataReady = true; } };
}

test("Empty timedtext falls back to the public transcript once without opening the panel", async (t) => {
  const { request, captions, respond } = setupHook(t);
  assert.equal(request.mock.calls.length, 1);
  const [path, init] = request.mock.calls[0].arguments;
  assert.equal(path, "/youtubei/v1/get_panel");
  assert.equal(init.credentials, "omit");
  await respond();
  assert.equal(captions().length, 1);
  assert.equal(captions()[0].fromTranscript, true);
  assert.equal(captions()[0].videoId, videoId);
  assert.equal(captions()[0].data.events[1].tStartMs, 59920);
});

test("YouTube combined timeline requests the transcript content source, not the timeline panel", async t => {
  const updateEngagementPanelContentCommand = {
    targetPanelIdentifier: { tag: "engagement-panel-timeline-view-consolidated" },
    contentSourcePanelIdentifier: { tag: "PAmodern_transcript_view" },
    globalConfiguration: { params: "transcript-params" }
  };
  const { request, respond, captions } = setupHook(t, [track], true, { updateEngagementPanelContentCommand });
  const body = JSON.parse(request.mock.calls[0].arguments[1].body);
  assert.equal(body.panelId, "PAmodern_transcript_view");
  assert.equal(body.params, "transcript-params");
  await respond();
  assert.equal(captions()[0].data.events.length, 8);
});

test("YouTube may mount the transcript button after the player is already running", async (t) => {
  const { request, captions, respond, showButton } = setupHook(t, [track], false);
  await new Promise(setImmediate);
  assert.equal(request.mock.calls.length, 0);
  assert.deepEqual(captions(), []);
  showButton();
  t.mock.timers.tick(500);
  await respond();
  assert.equal(request.mock.calls.length, 1);
  assert.equal(captions()[0].data.events[1].tStartMs, 59920);
});

test("Playlist navigation rejects a pending transcript even if the request completes", async (t) => {
  const { captions, respond, request } = setupHook(t);
  location.search = "?v=XXXXXXXXXXX";
  location.href = location.origin + location.pathname + location.search;
  t.mock.timers.tick(600);
  await respond();
  assert.ok(request.mock.calls[0].arguments[1].signal.aborted);
  assert.deepEqual(captions(), []);
});

test("A slow transcript cannot overwrite native word timings", async (t) => {
  const { hook, request, captions, respond } = setupHook(t);
  const data = { events: [{ segs: [{ utf8: "Native" }, { utf8: " text", tOffsetMs: 430 }] }] };
  hook.handleCapturedJson("/api/timedtext?lang=en&kind=asr", data, hook.captureContext());
  assert.ok(request.mock.calls[0].arguments[1].signal.aborted);
  await respond();
  assert.deepEqual(captions().map((m) => m.data), [data]);
});

test("Disabling PolySub cancels the YouTube transcript request", async (t) => {
  const { enable, request, captions, respond } = setupHook(t);
  enable(false);
  assert.ok(request.mock.calls[0].arguments[1].signal.aborted);
  await respond();
  assert.deepEqual(captions(), []);
});

test("The transcript fallback never guesses between multiple caption tracks", (t) => {
  const { request } = setupHook(t, [track, { languageCode: "fr" }]);
  assert.equal(request.mock.calls.length, 0);
});

const multilingual = [
  { languageCode: "en", vssId: ".en" },
  { languageCode: "ko", vssId: ".ko" },
  { languageCode: "ko", vssId: "a.ko", kind: "asr" }
];

test("A manual Korean choice requests a localized transcript and rejects an English default", async t => {
  const { select, request, respond, captions, hook } = setupHook(t, multilingual);
  select(1, 12);
  t.mock.timers.tick(2500);
  assert.equal(request.mock.calls.length, 1);
  const [, init] = request.mock.calls[0].arguments;
  assert.equal(JSON.parse(init.body).context.client.hl, "ko");
  assert.equal(init.credentials, "omit");
  await respond();
  assert.deepEqual(captions()[0].data.events, []);
  hook.handleCapturedJson("/api/timedtext?lang=ko", {
    events: [{ tStartMs: 11000, segs: [{ utf8: "안녕하세요" }] }]
  }, hook.captureContext());
  assert.equal(captions()[1].requestId, 12);
  assert.equal(captions()[1].lang, "ko");
});

test("Changing to Korean ASR cancels the creator transcript and never reuses it for ASR", async t => {
  const { select, request, respond, captions } = setupHook(t, multilingual);
  select(1, 12);
  t.mock.timers.tick(2500);
  select(2, 13);
  assert.ok(request.mock.calls[0].arguments[1].signal.aborted);
  await respond();
  assert.deepEqual(captions(), []);
  t.mock.timers.tick(2500);
  assert.equal(request.mock.calls.length, 1);
  assert.equal(captions()[0].requestId, 13);
  assert.deepEqual(captions()[0].data.events, []);
});

test("A paused seek previews the target cue before buffering completes, without translating", () => {
  const store = createContentStore();
  const video = Object.assign(new EventTarget(), { paused: true, currentTime: 0, seeking: false });
  store.setSubtitles(parseJson3Events({ events: transcriptEvents(transcriptPanel(), videoId) }));
  const rendered = [];
  const playback = createPlaybackSync({
    store, getVideoElement: () => video, onNotifyPopup() {}, onUpdateWordGlow() {},
    onRenderOverlay: (sub) => rendered.push(sub?.text), onMaybeTranslateNextWindow: () => assert.fail()
  });
  playback.bindVideoEvents();
  video.seeking = true;
  for (const time of [59.95, 75, 95.5]) {
    video.currentTime = time;
    video.dispatchEvent(new Event("seeking"));
  }
  assert.deepEqual(rendered, ["First", undefined, "Second"]);
});
