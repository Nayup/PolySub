import { buildEstimatedWords, clampOverlappingSubs, parseMediaTime } from "./timing.js";
import { maskSpeakerMarkers } from "./speaker-markers.js";

function maskCaptionNoise(segs) {
  const text = segs.map(seg => typeof seg?.utf8 === "string" ? seg.utf8 : "").join("");
  return maskSpeakerMarkers(text.replace(
    /\[\s*(?:music|âm nhạc|nhạc|instrumental|singing|applause|vỗ tay|laughter|cheering)\s*\]|[♪♫]+/gi,
    match => " ".repeat(match.length)
  ));
}

export function getJson3CaptionText(event) {
  if (!Array.isArray(event?.segs)) return "";
  return maskCaptionNoise(event.segs).replace(/\s+/g, " ").trim();
}

export function parseJson3Events(json3Data, mergeShortSubs = true) {
  const events = Array.isArray(json3Data?.events) ? json3Data.events : [];
  // Discard marker-only cues before calculating the next real cue boundary.
  const rawEvents = events.filter((ev) => Array.isArray(ev?.segs))
    .map((ev) => ({ segs: ev.segs, masked: maskCaptionNoise(ev.segs), startMs: parseMediaTime(ev.tStartMs),
      duration: ev.dDurationMs == null ? 4000 : parseMediaTime(ev.dDurationMs) }))
    .filter((ev) => Number.isFinite(ev.startMs) && ev.duration > 0 && ev.masked.trim())
    .sort((a, b) => a.startMs - b.startMs);

  const cleaned = [];
  for (let i = 0; i < rawEvents.length; i++) {
    const ev = rawEvents[i];
    const startMs = ev.startMs;
    const nextStart = rawEvents[i + 1]?.startMs ?? Infinity;
    const endMs = Math.min(startMs + ev.duration, nextStart > startMs ? nextStart : Infinity);

    let hasTiming = false;
    let segAbsMs = startMs;
    const rawWords = [];
    const text = ev.masked.replace(/\s+/g, " ").trim();

    let offset = 0;
    for (const s of ev.segs) {
      if (typeof s?.utf8 !== "string" || !s.utf8) continue;
      const piece = ev.masked.slice(offset, offset + s.utf8.length);
      offset += s.utf8.length;
      if (Number.isFinite(s.tOffsetMs) && s.tOffsetMs > 0) {
        hasTiming = true;
        segAbsMs = startMs + s.tOffsetMs;
      }
      const parts = piece.match(/\S+/g) || [];
      for (const part of parts) rawWords.push({ text: part, startMs: segAbsMs });
    }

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
          item.startMs > prev.startMs && !isRepeatedLine &&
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
