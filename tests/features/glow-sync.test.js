const test = require("node:test");
const assert = require("node:assert/strict");
const { parseJson3Events, parseLrc, tokenizeSubtitleText, findSubtitleIndex } = require("../../src/core/parsers/index.js");
const { buildWordTimeline } = require("../../src/core/parsers/timing.js");
const { createLyricsController } = require("../../src/features/overlay/lyrics-controller.js");
const { createContentStore } = require("../../src/features/overlay/content-store.js");

function timeline(sub, speed) {
  const tokens = tokenizeSubtitleText(sub.text).filter((tk) => !tk.isSpace);
  return buildWordTimeline(sub, tokens, speed).map((w) => w.startMs);
}

test("YouTube word anchors survive speed changes and multi-word segments fill only their own interval", () => {
  const [sub] = parseJson3Events({ events: [{
    tStartMs: 1000, dDurationMs: 4000, segs: [
      { utf8: "one two" }, { utf8: " three", tOffsetMs: 2000 }, { utf8: " four", tOffsetMs: 3000 }
    ]
  }] });
  for (const speed of [0.5, 1, 2]) {
    assert.deepEqual(timeline(sub, speed), [1000, 2000, 3000, 4000]);
  }
});

test("Estimated glow uses the cue duration and stays inside the cue at every speed", () => {
  const sub = { text: "one two three four", startMs: 1000, endMs: 5000 };
  assert.deepEqual(timeline(sub, 1), [1000, 2000, 3000, 4000]);
  for (const speed of [0.5, 3]) {
    const starts = timeline(sub, speed);
    assert.ok(starts.every((ms, i) => ms < sub.endMs && (!i || ms > starts[i - 1])));
  }
  assert.ok(timeline(sub, 0.5)[1] > timeline(sub, 3)[1]);
});

test("A repeated eLRC line keeps its word times relative to each occurrence", () => {
  const [, repeat] = parseLrc("[00:01.00][00:11.00]<00:01.00>Hold <00:02.25>on");
  assert.deepEqual(timeline(repeat, 1), [11000, 12250]);
});

test("Shifting and resetting a YouTube cue also shifts and resets its word anchors", () => {
  const [sub] = parseJson3Events({ events: [{ tStartMs: 250, dDurationMs: 2000,
    segs: [{ utf8: "one" }, { utf8: " two", tOffsetMs: 900 }] }] });
  const store = createContentStore();
  store.setSubtitles([sub]);
  const lyrics = createLyricsController({ store, hideOverlay() {}, onCheckSubtitleTick() {}, onNotifyPopup() {} });
  for (const offset of [-500, 300, 0]) {
    lyrics.applySubOffset(offset, false);
    assert.deepEqual(sub.words.map((w) => w.startMs), [Math.max(0, 250 + offset), 1150 + offset]);
  }
});

test("Rapid consecutive cues are visible throughout playback and on seek", () => {
  const subs = parseJson3Events({ events: [0, 100, 200, 300].map((tStartMs, i) => ({
    tStartMs, dDurationMs: 500, segs: [{ utf8: "Line " + i }]
  })) }, false);
  for (let i = 0; i < subs.length; i++) {
    const time = subs[i].startMs + 20;
    assert.equal(findSubtitleIndex(subs, time, i - 1), i);
    assert.equal(findSubtitleIndex(subs, time), i);
  }
});
