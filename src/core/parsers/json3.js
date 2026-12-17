import { buildEstimatedWords, clampOverlappingSubs } from "./timing.js";

export function parseJson3Events(json3Data, mergeShortSubs = true) {
  const rawEvents = (json3Data?.events || []).filter(
    (ev) => Array.isArray(ev?.segs) && ev.segs.some((s) => typeof s?.utf8 === "string" && s.utf8.trim())
  );

  const cleaned = [];
  for (let i = 0; i < rawEvents.length; i++) {
    const ev = rawEvents[i];
    const startMs = ev.tStartMs || 0;
    const nextStart = rawEvents[i + 1]?.tStartMs ?? startMs + 5000;
    const endMs = Math.max(startMs + 300, Math.min(startMs + (ev.dDurationMs || 4000), nextStart));

    let hasTiming = false;
    const rawWords = [];
    let fullText = "";

    for (const s of ev.segs) {
      if (typeof s?.utf8 !== "string") continue;
      const piece = s.utf8.replace(/\s+/g, " ");
      if (!piece) continue;
      if (typeof s.tOffsetMs === "number" && s.tOffsetMs > 0) hasTiming = true;
      const segAbsMs = startMs + (typeof s.tOffsetMs === "number" ? s.tOffsetMs : 0);
      fullText += piece;

      const cleanPiece = piece
        .replace(/\[\s*(?:music|âm nhạc|nhạc|instrumental|singing|applause|vỗ tay|laughter|cheering)\s*\]/gi, " ")
        .replace(/[♪♫]+/g, " ");
      const parts = cleanPiece.trim().split(/\s+/).filter(Boolean);
      if (parts.length === 1) {
        rawWords.push({ text: parts[0], startMs: segAbsMs });
      } else if (parts.length > 1) {
        parts.forEach((p, pIdx) => {
          rawWords.push({ text: p, startMs: segAbsMs + pIdx * 110 });
        });
      }
    }

    const text = fullText
      .replace(/\[\s*(?:music|âm nhạc|nhạc|instrumental|singing|applause|vỗ tay|laughter|cheering)\s*\]/gi, " ")
      .replace(/[♪♫]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;

    const words = hasTiming && rawWords.length > 0 ? rawWords : null;

    if (cleaned.length > 0) {
      const prev = cleaned[cleaned.length - 1];
      // Only collapse true same-timestamp ghost duplicates (< 350ms apart), NOT repeated song lyric lines
      if (prev.text.toLowerCase() === text.toLowerCase() && Math.abs(startMs - prev.startMs) < 350) {
        prev.endMs = Math.max(prev.endMs, endMs);
        continue;
      }
      const contrMatch = text.match(/^(['’](?:s|t|d|m|re|ve|ll))\b(.*)$/i);
      if (contrMatch && /[a-zA-Z]$/.test(prev.text)) {
        prev.text = prev.text + contrMatch[1];
        if (prev.words && prev.words.length > 0) {
          prev.words[prev.words.length - 1].text += contrMatch[1];
        }
        const rest = contrMatch[2].trim();
        if (!rest) {
          prev.endMs = Math.max(prev.endMs, endMs);
          continue;
        }
        cleaned.push({ startMs, endMs, text: rest, trans: "", phonetic: "", words: null });
        continue;
      }
    }
    cleaned.push({ startMs, endMs, text, trans: "", phonetic: "", words });
  }

  let finalList = cleaned;

  if (mergeShortSubs) {
    const merged = [];
    const trailingWordsRe = /\b(a|an|the|my|your|his|her|its|our|their|to|of|in|on|at|for|with|by|from|and|but|or|so|that|which|who|when|where|if|as|is|are|was|were|be|been|have|has|had|will|would|can|could|should|do|does|did|don't|can't|won't|I'm|you're|we're|they're|it's)$/i;

    for (const item of cleaned) {
      if (merged.length > 0) {
        const prev = merged[merged.length - 1];
        const gap = item.startMs - prev.endMs;
        const combinedLen = prev.text.length + 1 + item.text.length;
        const prevWordsCount = prev.text.split(/\s+/).length;
        const prevEndsSentence = /[.!?…\]"]$/.test(prev.text);
        const currWords = item.text.split(/\s+/).length;
        const prevEndsCommaOrLink = /[,;:\-–—]$/.test(prev.text) || trailingWordsRe.test(prev.text);
        const currStartsLower = /^[a-zà-ỹ0-9(,;'"]/.test(item.text);
        const isRepeatedLine = prev.text.toLowerCase() === item.text.toLowerCase();

        if (
          !isRepeatedLine &&
          !prevEndsSentence &&
          gap < 750 &&
          combinedLen <= 80 &&
          prevWordsCount < 14 &&
          (currWords <= 3 || currStartsLower || prevEndsCommaOrLink)
        ) {
          // Always preserve cue boundary word timestamps when merging two cues so Lyric Glow stays synced across pauses
          const pWords = prev.words || buildEstimatedWords(prev.text, prev.startMs, prev.endMs);
          const cWords = item.words || buildEstimatedWords(item.text, item.startMs, item.endMs);
          prev.words = [...pWords, ...cWords];
          prev.text = `${prev.text} ${item.text}`.replace(/\s+/g, " ").trim();
          prev.endMs = Math.max(prev.endMs, item.endMs);
          continue;
        }
      }
      merged.push(item);
    }
    finalList = merged;
  }

  return clampOverlappingSubs(finalList);
}
