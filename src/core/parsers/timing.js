export function buildEstimatedWords(text, startMs, endMs) {
  const tokens = String(text || "").split(/\s+/).filter(Boolean);
  const totalChars = tokens.reduce((acc, w) => acc + w.length, 0) || 1;
  const rawDur = Math.max(250, endMs - startMs);
  const speechCap = Math.max(700, totalChars * 95 + tokens.length * 55);
  const spanMs = Math.min(rawDur * 0.85, speechCap);
  let acc = 0;
  return tokens.map((tk) => {
    const wStart = startMs + Math.round((acc / totalChars) * spanMs);
    acc += tk.length;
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
  if (!Array.isArray(subWords) || subWords.length === 0) return null;
  if (subWords.length === wordTokens.length) {
    return subWords.map((w) => w.startMs);
  }
  // Map character-timed CJK lyrics onto Intl.Segmenter word tokens
  const totalSubChars = subWords.reduce((acc, w) => acc + String(w.text || "").length, 0);
  const totalTkChars = wordTokens.reduce((acc, tk) => acc + tk.text.length, 0);
  if (Math.abs(totalSubChars - totalTkChars) <= 2) {
    const charStarts = [];
    subWords.forEach((w) => {
      const len = Math.max(1, String(w.text || "").length);
      for (let c = 0; c < len; c++) charStarts.push(w.startMs);
    });
    const mapped = [];
    let pos = 0;
    for (const tk of wordTokens) {
      mapped.push(charStarts[Math.min(pos, charStarts.length - 1)]);
      pos += tk.text.length;
    }
    return mapped;
  }
  return null;
}
