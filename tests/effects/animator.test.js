const test = require("node:test");
const assert = require("node:assert/strict");

test("PR-7 Effects Registry covers all 17 glow entries (16 modes + legacy spotify alias), 4 box styles, and 5 line transitions", async () => {
  const { GLOW_EFFECTS, BOX_STYLES, LINE_TRANSITIONS, getGlowEffect } = await import("../../src/effects/registry.js");
  assert.equal(GLOW_EFFECTS.length, 17);
  assert.deepEqual(BOX_STYLES.map(style => style.id), ["solid", "glass", "glass-mint", "cinema"]);
  assert.equal(LINE_TRANSITIONS.length, 5);
  assert.equal(getGlowEffect("ripple").usesRafMath, true);
  assert.equal(getGlowEffect("ribbon").usesRafMath, true);
  assert.equal(getGlowEffect("starlight").usesRafMath, true);
  assert.equal(getGlowEffect("karaoke").usesRafMath, false);
  assert.equal(getGlowEffect("pulsewave").usesWaveNeighbors, true);
});

test("PR-7 Effects Animator produces bit-exact transforms vs legacy math for ripple, ribbon, starlight, and karaoke", async () => {
  const { computeWordTransform, computeKaraokeProgress } = await import("../../src/effects/animator.js");

  const tSec = 12.345;
  const activeWordIdx = 4;
  const floatPos = 4.35;

  for (let i = 0; i < 10; i++) {
    const dist = i - floatPos;
    const crest = -4.8 * Math.exp(-0.55 * dist * dist);

    // Ripple exact check
    const expectedRipple = `translate(0px, ${(Math.sin(tSec * 3.1 - i * 0.62) * 3.8 + crest).toFixed(2)}px)`;
    assert.equal(computeWordTransform("ripple", i, floatPos, activeWordIdx, tSec), expectedRipple);

    // Ribbon exact check
    const pRib = tSec * 2.7 - i * 0.56;
    const expectedRibbon = `translate(${(Math.cos(pRib) * 2.1).toFixed(2)}px, ${(Math.sin(pRib) * 4.4 + crest * 0.9).toFixed(2)}px) rotate(${(Math.cos(pRib) * 3.4).toFixed(2)}deg)`;
    assert.equal(computeWordTransform("ribbon", i, floatPos, activeWordIdx, tSec), expectedRibbon);

    // Starlight exact check
    const pStar = tSec * 2.2 - i * 0.68;
    const expectedStar = `translate(${(Math.sin(pStar) * 2.4).toFixed(2)}px, ${(Math.sin(pStar * 2) * 2.4 + crest * 0.45).toFixed(2)}px)`;
    assert.equal(computeWordTransform("starlight", i, floatPos, activeWordIdx, tSec), expectedStar);
  }

  assert.equal(computeKaraokeProgress(1200, 1000, 1400), 50);
  assert.equal(computeKaraokeProgress(900, 1000, 1400), 0);
  assert.equal(computeKaraokeProgress(2000, 1000, 1400), 100);
});

test("Regression (Group 2): Pop, Equalizer, Jelly, Slide, and Cascade use GPU transform instead of layout-shifting top", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const effectsCss = fs.readFileSync(path.resolve(__dirname, "../../src/effects/effects.css"), "utf8");
  const overlayCss = fs.readFileSync(path.resolve(__dirname, "../../src/effects/overlay.css"), "utf8");

  // Base .lt-word must transition transform, not top/left
  const wordBlock = overlayCss.match(/\.lt-word\s*\{[^}]+\}/)?.[0] || "";
  assert.ok(wordBlock.includes("transform"), "Expected .lt-word transition to include transform");
  assert.ok(!/\btop\s+\.16s/.test(wordBlock), ".lt-word must not transition layout property top");

  // Verify the 5 converted effects have zero `top:` declarations while Bass Impact retains its intentional shockwave keyframes
  const sections = [
    ["Pop / Float", /\.dt-fx-surface\.lt-fx-pop[\s\S]*?(?=\/\*\s*4\.)/],
    ["Soundwave Equalizer", /\.dt-fx-surface\.lt-fx-equalizer[\s\S]*?(?=\/\*\s*11\.)/],
    ["Jelly Bounce", /@keyframes ltJellyDrop[\s\S]*?(?=\/\*\s*12\.)/],
    ["Line Slide & Cascade", /@keyframes ltLineSlideIn[\s\S]*?(?=@keyframes ltLineLetterExpand)/]
  ];
  for (const [label, regex] of sections) {
    const chunk = effectsCss.match(regex)?.[0] || "";
    assert.ok(chunk.length > 40, `Missing CSS section for ${label}`);
    assert.ok(chunk.includes("transform:"), `Expected ${label} to use transform`);
    assert.ok(!/\btop\s*:/.test(chunk), `Expected ${label} to not animate or set layout property top`);
  }
});
