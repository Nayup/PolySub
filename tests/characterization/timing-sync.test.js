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
