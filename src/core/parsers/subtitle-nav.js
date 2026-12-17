export function computeJumpTargetIndex(subs, activeIndex, currentMs, offset) {
  const n = subs ? subs.length : 0;
  if (n === 0) return -1;
  if (activeIndex >= 0 && activeIndex < n) {
    return Math.max(0, Math.min(n - 1, activeIndex + offset));
  }
  const nextIdx = subs.findIndex((s) => s.startMs > currentMs);
  if (nextIdx === -1) {
    if (offset < 0) return Math.max(0, n - 1 + (offset + 1));
    return n - 1;
  }
  if (offset < 0) {
    return Math.max(0, nextIdx + offset);
  }
  return Math.min(n - 1, nextIdx + (offset - 1));
}

export function needsTranslation(sub) {
  return !!sub?.text && !sub.trans && !sub.transSkipped;
}

export function needsPhonetic(sub) {
  // Retry a temporary miss only on a later playback update or seek, at most twice.
  return !!sub?.text && !sub.phonetic && !sub.phoneticChecked && (sub.phoneticAttempts || 0) < 3;
}

export function needsSubtitleWork(sub, { showTrans = true, showPhonetic = false }) {
  return (showTrans && needsTranslation(sub)) || (showPhonetic && needsPhonetic(sub));
}

export function applyPhoneticResult(sub, result, index) {
  sub.phonetic = result.phonetics?.[index] || "";
  const info = result.phoneticDetails?.[index];
  if (sub.phonetic && info && info.requested !== info.accent) sub.phonetic = "US·" + sub.phonetic;
  sub.phoneticChecked = !!sub.phonetic || result.phoneticStatus?.[index] === "unsupported";
  if (!sub.phoneticChecked) sub.phoneticAttempts = (sub.phoneticAttempts || 0) + 1;
}

export function buildPendingBatches(subs, startIdx, normalBatchSize, options = {}) {
  const n = subs ? subs.length : 0;
  if (n === 0) return [];
  const windowAhead = Number.isFinite(options.windowAhead) ? options.windowAhead : Infinity;
  const windowBehind = Number.isFinite(options.windowBehind) ? options.windowBehind : Infinity;
  const layers = { showTrans: options.needTranslation !== false, showPhonetic: !!options.needPhonetic };
  const direction = Number(options.direction) || 1;

  const batches = [];
  const added = new Set();

  const needsWork = (sub) => needsSubtitleWork(sub, layers);

  function collectRange(from, to, size) {
    let cur = [];
    for (let i = from; i < to; i++) {
      if (needsWork(subs[i]) && !added.has(i)) {
        cur.push(i);
        added.add(i);
        if (cur.length >= size) {
          batches.push(cur);
          cur = [];
        }
      }
    }
    if (cur.length > 0) batches.push(cur);
  }

  function collectList(indices, size) {
    let cur = [];
    for (const i of indices) {
      if (i >= 0 && i < n && needsWork(subs[i]) && !added.has(i)) {
        cur.push(i);
        added.add(i);
        if (cur.length >= size) {
          batches.push(cur);
          cur = [];
        }
      }
    }
    if (cur.length > 0) batches.push(cur);
  }

  const safeStart = Math.max(0, Math.min(n - 1, startIdx || 0));
  const maxEnd = windowAhead === Infinity ? n : Math.min(n, safeStart + windowAhead);
  const minStart = windowBehind === Infinity ? 0 : Math.max(0, safeStart - windowBehind);

  if (direction < 0) {
    const backFast = [safeStart];
    for (let i = safeStart - 1; i >= Math.max(minStart, safeStart - 4); i--) backFast.push(i);
    collectList(backFast, Math.min(5, normalBatchSize));
    const backRest = [];
    for (let i = safeStart - 5; i >= minStart; i--) backRest.push(i);
    collectList(backRest, normalBatchSize);
    if (maxEnd > safeStart + 1) collectRange(safeStart + 1, maxEnd, normalBatchSize);
    return batches;
  }

  const fastEnd = Math.min(n, safeStart + 5);
  collectRange(safeStart, Math.min(fastEnd, maxEnd), Math.min(5, normalBatchSize));
  if (maxEnd > fastEnd) collectRange(fastEnd, maxEnd, normalBatchSize);
  if (minStart < safeStart) {
    const backNear = [];
    for (let i = safeStart - 1; i >= minStart; i--) backNear.push(i);
    collectList(backNear, normalBatchSize);
  }
  return batches;
}
