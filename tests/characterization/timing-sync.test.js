const test = require("node:test");
const assert = require("node:assert/strict");
const parsers = require("../../src/core/parsers/index.js");

test("Characterization timing: findSubtitleIndex fast-path, binary search, and boundaries", () => {
  const subs = [
    { startMs: 1000, endMs: 2500, text: "A" },
    { startMs: 2600, endMs: 4000, text: "B" },
    { startMs: 7000, endMs: 9000, text: "C" }
  ];

  // Exact start/end inclusive
  assert.equal(parsers.findSubtitleIndex(subs, 1000, -1), 0);
  assert.equal(parsers.findSubtitleIndex(subs, 2500, 0), 0);
  // Adjacent fast-path cur + 1
  assert.equal(parsers.findSubtitleIndex(subs, 2600, 0), 1);
  // Gaps return -1
  assert.equal(parsers.findSubtitleIndex(subs, 2550, 0), -1);
  assert.equal(parsers.findSubtitleIndex(subs, 5000, 1), -1);
  assert.equal(parsers.findSubtitleIndex(subs, 500, -1), -1);
  assert.equal(parsers.findSubtitleIndex(subs, 9500, 2), -1);
  // Seek backward via binary search
  assert.equal(parsers.findSubtitleIndex(subs, 1500, 2), 0);
});

test("Characterization batching: forward sliding window, backward jump priority, and phonetic re-work", () => {
  const subs = Array.from({ length: 60 }, (_, i) => ({
    startMs: i * 1000,
    endMs: i * 1000 + 900,
    text: `Line ${i}`,
    trans: i >= 10 && i <= 12 ? `Dịch ${i}` : "",
    phonetic: "",
    transSkipped: i === 15
  }));

  const fwd = parsers.buildPendingBatches(subs, 10, 10, { windowAhead: 20, windowBehind: 4, needPhonetic: false, direction: 1 });
  // Fast batch starts at 10..14 skipping already translated 10,11,12 -> picks 13,14
  assert.deepEqual(fwd[0], [13, 14]);
  // Skips index 15 (transSkipped)
  assert.equal(fwd.flat().includes(15), false);
  // Behind window [6..9] appears in reverse order (nearest first: 9,8,7,6)
  assert.deepEqual(fwd[fwd.length - 1], [9, 8, 7, 6]);

  // With needPhonetic=true, already-translated 10..12 still need phonetic work!
  const withPh = parsers.buildPendingBatches(subs, 10, 10, { windowAhead: 6, windowBehind: 0, needPhonetic: true, direction: 1 });
  assert.deepEqual(withPh[0], [10, 11, 12, 13, 14]);

  // Backward direction prioritizes current + 4 preceding lines
  const back = parsers.buildPendingBatches(subs, 25, 8, { windowAhead: 5, windowBehind: 10, direction: -1 });
  assert.deepEqual(back[0], [25, 24, 23, 22, 21]);
  assert.deepEqual(back[1].slice(0, 3), [20, 19, 18]);
});

test("Characterization navigation: computeJumpTargetIndex edge cases", () => {
  const subs = [
    { startMs: 1000, endMs: 2000 },
    { startMs: 5000, endMs: 6000 },
    { startMs: 9000, endMs: 10000 }
  ];

  assert.equal(parsers.computeJumpTargetIndex([], -1, 0, 1), -1);
  assert.equal(parsers.computeJumpTargetIndex(subs, 0, 1500, -1), 0);
  assert.equal(parsers.computeJumpTargetIndex(subs, 2, 9500, 1), 2);
  assert.equal(parsers.computeJumpTargetIndex(subs, -1, 3000, 1), 1);
  assert.equal(parsers.computeJumpTargetIndex(subs, -1, 3000, -1), 0);
  assert.equal(parsers.computeJumpTargetIndex(subs, -1, 12000, -1), 2);
  assert.equal(parsers.computeJumpTargetIndex(subs, -1, 12000, 1), 2);
});

test("Lyric Glow Sync: merged human-captioned cues preserve segment boundary timestamps & mapRealWordStartsToTokens aligns mismatched token counts", () => {
  // 1. Two human-captioned cues (no tOffsetMs) merged across a 400ms pause must keep Cue 2 anchored at 3400ms
  const fixture = {
    events: [
      { tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: "I was a government major," }] },
      { tStartMs: 3400, dDurationMs: 2200, segs: [{ utf8: "which means I wrote papers." }] }
    ]
  };
  const subs = parsers.parseJson3Events(fixture, true);
  assert.equal(subs.length, 1);
  assert.ok(Array.isArray(subs[0].words) && subs[0].words.length === 10);
  // First word of cue 1 starts at 1000ms; first word of cue 2 ("which", index 5) starts right at 3400ms
  assert.equal(subs[0].words[0].startMs, 1000);
  assert.equal(subs[0].words[5].text, "which");
  assert.equal(subs[0].words[5].startMs, 3400);

  // 2. mapRealWordStartsToTokens preserves YouTube ASR word timing even when token counts differ (e.g. split contraction)
  const subWords = [
    { text: "I", startMs: 1000 },
    { text: "don", startMs: 1200 },
    { text: "'t", startMs: 1350 },
    { text: "know", startMs: 1600 },
    { text: "why.", startMs: 2000 }
  ];
  const tokens = [
    { text: "I" },
    { text: "don't" },
    { text: "know" },
    { text: "why." }
  ];
  const mapped = parsers.mapRealWordStartsToTokens(subWords, tokens);
  assert.ok(Array.isArray(mapped) && mapped.length === 4);
  assert.equal(mapped[0], 1000);
  assert.ok(mapped[1] >= 1200 && mapped[1] <= 1350);
  assert.equal(mapped[2], 1600);
  assert.equal(mapped[3], 2000);
});
