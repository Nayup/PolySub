import { getGlowEffect } from "./registry.js";

export function computeWordTransform(glowMode, wordIndex, floatPos, activeWordIdx, tSec) {
  const dist = activeWordIdx >= 0 ? wordIndex - floatPos : 99;
  const crest = activeWordIdx >= 0 ? -4.8 * Math.exp(-0.55 * dist * dist) : 0;
  if (glowMode === "ripple") {
    const y = Math.sin(tSec * 3.1 - wordIndex * 0.62) * 3.8 + crest;
    return `translate(0px, ${y.toFixed(2)}px)`;
  }
  if (glowMode === "ribbon") {
    const phase = tSec * 2.7 - wordIndex * 0.56;
    const y = Math.sin(phase) * 4.4 + crest * 0.9;
    const x = Math.cos(phase) * 2.1;
    const rot = Math.cos(phase) * 3.4;
    return `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${rot.toFixed(2)}deg)`;
  }
  if (glowMode === "starlight") {
    const phase = tSec * 2.2 - wordIndex * 0.68;
    const x = Math.sin(phase) * 2.4;
    const y = Math.sin(phase * 2) * 2.4 + crest * 0.45;
    return `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
  }
  return "";
}

export function applyWordStateClasses(wordEls, activeWordIdx, glowMode) {
  const fx = getGlowEffect(glowMode);
  const usesWaveNeighbors = fx.usesWaveNeighbors;
  for (let i = 0; i < wordEls.length; i++) {
    const el = wordEls[i].el || wordEls[i];
    const dist = activeWordIdx >= 0 ? Math.abs(i - activeWordIdx) : 99;
    el.classList.toggle("lt-near1", usesWaveNeighbors && dist === 1);
    el.classList.toggle("lt-near2", usesWaveNeighbors && dist === 2);
    if (i < activeWordIdx) {
      el.classList.remove("lt-dim", "lt-now");
      el.classList.add("lt-sung");
      if (glowMode === "karaoke") el.style.removeProperty("--lt-p");
    } else if (i === activeWordIdx) {
      el.classList.remove("lt-dim", "lt-sung");
      el.classList.add("lt-now");
    } else {
      el.classList.remove("lt-sung", "lt-now");
      el.classList.add("lt-dim");
      if (glowMode === "karaoke") el.style.removeProperty("--lt-p");
    }
  }
}

export function computeKaraokeProgress(targetMs, startMs, endMs) {
  const dur = Math.max(1, (endMs ?? startMs + 350) - startMs);
  return Math.max(0, Math.min(100, ((targetMs - startMs) / dur) * 100));
}

export function applyRafWaveTransforms(wordEls, activeWordIdx, floatPos, glowMode, glowSpeed, nowMs) {
  const fx = getGlowEffect(glowMode);
  if (!fx.usesRafMath) return;
  const spd = Math.max(0.5, Math.min(3.0, parseFloat(glowSpeed) || 1.0));
  const tSec = nowMs * 0.001 * spd;
  for (let i = 0; i < wordEls.length; i++) {
    const el = wordEls[i].el || wordEls[i];
    // Keep movement local to the sung phrase on very long lines.
    const near = wordEls.length <= 18 || Math.abs(i - activeWordIdx) <= 6;
    const value = near ? computeWordTransform(glowMode, i, floatPos, activeWordIdx, tSec) : "";
    if (el.style.transform !== value) el.style.transform = value;
  }
}

export function clearWordTransforms(wordEls) {
  for (let i = 0; i < wordEls.length; i++) {
    const el = wordEls[i].el || wordEls[i];
    el.style.removeProperty("transform");
  }
}
