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

// Some sources serialize seconds as decimal strings. Missing or invalid times
// must never become cues at the start of a video.
export function parseMediaTime(value, scale = 1) {
  if (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim())) value = Number(value);
  if (!Number.isFinite(value) || value < 0) return NaN;
  const ms = Math.round(value * scale);
  return Number.isSafeInteger(ms) ? ms : NaN;
}

export function clampOverlappingSubs(subs) {
  const ordered = subs.filter((s) => Number.isFinite(s.startMs) && s.startMs >= 0 &&
    Number.isFinite(s.endMs) && s.endMs > s.startMs).sort((a, b) => a.startMs - b.startMs);
  const timeline = [];
  for (const sub of ordered) {
    const prev = timeline.at(-1);
    if (prev && prev.startMs === sub.startMs) {
      // Simultaneous native lines share a single display interval.
      prev.endMs = Math.max(prev.endMs, sub.endMs);
      if (prev.text !== sub.text) {
        prev.text += " " + sub.text;
        prev.trans = "";
        prev.phonetic = "";
        if (prev.words || sub.words) prev.words = null;
      } else if (!prev.words && sub.words) prev.words = sub.words;
      continue;
    }
    if (prev && prev.endMs >= sub.startMs) {
      // Leave the usual 10 ms gap, shortened for very short cues.
      const gap = Math.min(10, Math.floor((sub.startMs - prev.startMs) / 2));
      prev.endMs = sub.startMs - gap;
    }
    timeline.push(sub);
  }
  return timeline;
}

export function findSubtitleIndex(subs, ms, cur = -1) {
  const n = subs?.length || 0;
  if (!n || !Number.isFinite(ms)) return -1;
  // A hint is valid only if no later cue has started. The binary search uses
  // the same rightmost-start rule, including while seeking backwards.
  if (cur >= 0 && cur < n && subs[cur].startMs <= ms &&
      (cur + 1 === n || ms < subs[cur + 1].startMs)) return ms <= subs[cur].endMs ? cur : -1;
  let lo = 0, hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (subs[mid].startMs <= ms) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && ms <= subs[lo - 1].endMs ? lo - 1 : -1;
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
