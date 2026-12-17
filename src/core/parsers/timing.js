import { countSyllables, tokenizeSubtitleText } from "./tokenizer.js";

function estimateStarts(tokens, startMs, endMs, speed = 1) {
  const weights = tokens.map((tk) => tk.isCjk ? tk.text.length * 1.15 : countSyllables(tk.text) + 0.15);
  const total = weights.reduce((a, b) => a + b, 0);
  let elapsed = 0;
  return weights.map((weight) => {
    // Scale the remaining weight so slow settings cannot push words past the cue.
    const fraction = elapsed / (elapsed + (total - elapsed) * speed);
    elapsed += weight;
    return Math.max(startMs, Math.min(endMs - 1, startMs + Math.round((endMs - startMs) * fraction)));
  });
}

export function buildEstimatedWords(text, startMs, endMs) {
  const tokens = tokenizeSubtitleText(text).filter((tk) => !tk.isSpace);
  const starts = estimateStarts(tokens, startMs, endMs);
  return tokens.map((tk, i) => ({ text: tk.text, startMs: starts[i] }));
}

export function buildWordTimeline(sub, tokens, glowSpeed = 1) {
  const startMs = Number(sub.startMs) || 0;
  const endMs = Math.max(startMs + 1, Number(sub.endMs) || startMs + 2000);
  const speed = Math.max(0.5, Math.min(3, Number(glowSpeed) || 1));
  const mapped = mapRealWordStartsToTokens(sub.words, tokens);
  let starts;
  if (!mapped || !mapped.some((ms) => Number.isFinite(ms) && ms >= startMs && ms < endMs)) {
    starts = estimateStarts(tokens, startMs, endMs, speed);
  } else {
    // Keep source anchors in media time. Fill only runs sharing a timestamp
    // (multi-word segments, CJK splits or missing offsets) up to the next anchor.
    starts = [];
    let first = 0;
    let anchor = Math.max(startMs, Number.isFinite(mapped[0]) ? mapped[0] : startMs);
    if (anchor >= endMs) anchor = startMs;
    for (let i = 1; i <= tokens.length; i++) {
      const next = i === tokens.length ? endMs : mapped[i];
      if (!Number.isFinite(next) || next <= anchor || (i < tokens.length && next >= endMs)) continue;
      if (i === first + 1) starts.push(anchor);
      else starts.push(...estimateStarts(tokens.slice(first, i), anchor, next));
      first = i;
      anchor = next;
    }
  }
  return starts.map((startMs, i) => ({ startMs, endMs: starts[i + 1] ?? endMs }));
}

export function clampOverlappingSubs(subs) {
  for (let i = 0; i < subs.length - 1; i++) {
    const nextStart = subs[i + 1].startMs;
    if (subs[i].endMs >= nextStart && nextStart > subs[i].startMs) {
      subs[i].endMs = Math.max(subs[i].startMs, nextStart - 10);
    }
  }
  return subs;
}

export function findSubtitleIndex(subs, ms, cur = -1) {
  const n = subs ? subs.length : 0;
  if (n === 0) return -1;
  if (cur >= 0 && cur < n) {
    if (ms >= subs[cur].startMs && ms <= subs[cur].endMs) return cur;
    if (cur + 1 < n && ms >= subs[cur + 1].startMs && ms <= subs[cur + 1].endMs) return cur + 1;
  }
  let lo = 0;
  let hi = n - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ms < subs[mid].startMs) hi = mid - 1;
    else if (ms > subs[mid].endMs) lo = mid + 1;
    else return mid;
  }
  return -1;
}

export function findNearestSubtitleIndex(subs, ms, cur = -1) {
  if (!subs || subs.length === 0) return 0;
  const exact = findSubtitleIndex(subs, ms, cur);
  if (exact !== -1) return exact;
  let lo = 0;
  let hi = subs.length - 1;
  let ans = subs.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (subs[mid].startMs >= ms) {
      ans = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return ans;
}

export function mapRealWordStartsToTokens(subWords, wordTokens) {
  if (!Array.isArray(subWords) || subWords.length === 0 || !Array.isArray(wordTokens) || wordTokens.length === 0) {
    return null;
  }
  if (subWords.length === wordTokens.length) {
    return subWords.map((w) => w.startMs);
  }
  // Build character-level timestamp stream from subWords so CJK Intl.Segmenter tokens,
  // split contractions, or punctuation differences still keep real YouTube/eLRC word timing.
  const charStarts = [];
  subWords.forEach((w) => {
    const clean = String(w.text || "").replace(/\s+/g, "");
    const len = Math.max(1, clean.length);
    for (let c = 0; c < len; c++) charStarts.push(w.startMs);
  });
  if (charStarts.length === 0) return null;

  const totalTkChars = wordTokens.reduce((acc, tk) => acc + Math.max(1, String(tk.text || "").replace(/\s+/g, "").length), 0);
  if (totalTkChars === 0) return null;

  const scale = charStarts.length / totalTkChars;
  const mapped = [];
  let pos = 0;
  let lastMs = charStarts[0];
  for (const tk of wordTokens) {
    const charIdx = Math.min(charStarts.length - 1, Math.max(0, Math.round(pos * scale)));
    const ms = Math.max(lastMs, charStarts[charIdx]);
    mapped.push(ms);
    lastMs = ms;
    pos += Math.max(1, String(tk.text || "").replace(/\s+/g, "").length);
  }
  return mapped;
}
