export function buildEstimatedWords(text, startMs, endMs) {
  const tokens = String(text || "").split(/\s+/).filter(Boolean);
  // Add a per-word baseline (+2.5) so short words ("I", "a", "to") don't flash in <70ms
  const weights = tokens.map((w) => Math.max(1, w.length) + 2.5);
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;
  const rawDur = Math.max(250, endMs - startMs);
  const totalChars = tokens.reduce((acc, w) => acc + w.length, 0) || 1;
  const speechCap = Math.max(900, totalChars * 115 + tokens.length * 65);
  const spanMs = Math.min(rawDur * 0.92, Math.max(rawDur * 0.78, speechCap));
  let acc = 0;
  return tokens.map((tk, idx) => {
    const wStart = startMs + Math.round((acc / totalWeight) * spanMs);
    acc += weights[idx];
    return { text: tk, startMs: wStart };
  });
}

export function clampOverlappingSubs(subs) {
  for (let i = 0; i < subs.length - 1; i++) {
    const nextStart = subs[i + 1].startMs;
    if (subs[i].endMs >= nextStart) {
      subs[i].endMs = Math.max(subs[i].startMs + 250, nextStart - 10);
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
