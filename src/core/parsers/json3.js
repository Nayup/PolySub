import { buildEstimatedWords, clampOverlappingSubs, parseMediaTime } from "./timing.js";
import { extractSpeakerSignals, maskSpeakerMarkers } from "./speaker-markers.js";
import { segmentSemanticCues } from "./sentence-segmenter.js";
import { isLikelyEnglishText, normalizeLangCode } from "../language.js";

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

const isSourceToken = ([word]) => !/^\p{P}*\p{Script=Han}[\p{Script=Han}\p{P}]*$/u.test(word);

// Native timedtext can send the translation as a separate event at the same
// timestamp. Detect a repeated pattern so an isolated Chinese line survives.
function withoutParallelTranslations(events) {
  const han = new Set(events.filter(e => /\p{Script=Han}/u.test(e.masked) && /^[\p{Script=Han}\p{P}\s\d]+$/u.test(e.masked)));
  if (han.size < 2) return events;
  const starts = new Set(events.filter(e => isLikelyEnglishText(e.masked, "en")).map(e => e.startMs));
  const paired = new Set();
  for (const e of han) if (starts.has(e.startMs)) paired.add(e.startMs);
  if (paired.size < 2 || paired.size * 2 < starts.size) return events;

  const kept = [];
  for (const event of events) {
    if (han.has(event)) {
      if (paired.has(event.startMs)) continue;
      // A translation can trail the preceding cue at its exact end. Only the
      // final one has its own display interval, which belongs to the lyric.
      const prev = kept.at(-1);
      if (prev?.hasDuration && paired.has(prev.startMs) && prev.startMs + prev.duration === event.startMs) {
        if (!event.hasDuration) continue;
        if (event === events.at(-1)) {
          prev.duration += event.duration;
          continue;
        }
      }
    }
    kept.push(event);
  }
  return kept;
}

// Some English tracks include a Chinese translation on a second line.
// The transcript panel can flatten that line onto either end of a cue.
function maskChineseTranslations(events) {
  const candidates = [];
  let pairs = 0;
  for (const event of events) {
    const text = event.masked;
    if (!/\p{Script=Han}/u.test(text) || !/[a-z]/i.test(text)) continue;

    // Only consider separate blocks at the edges, never Han inside the sentence.
    const tokens = [...text.matchAll(/\S+/gu)];
    const start = tokens.find(isSourceToken).index;
    const last = tokens.findLast(isSourceToken);
    const end = last.index + last[0].length;
    const source = text.slice(start, end);
    if (!isLikelyEnglishText(source, "en")) continue;

    const prefix = text.slice(0, start).trimStart();
    const suffix = text.slice(end).trimEnd();
    const stacked = (!prefix || /[\r\n]/.test(prefix)) && (!suffix || /[\r\n]/.test(suffix));
    if (text.match(/\p{Script=Han}/gu).length >= 4 && tokens.filter(([word]) => /[a-z]/i.test(word)).length >= 2) pairs++;
    candidates.push({ event, start, source, stacked });
  }

  // A single inline mention is ambiguous. Require repeated sentence pairs
  // across the track before treating spaces alone as translation boundaries.
  const bilingual = pairs >= 2 && pairs * 2 >= events.length;
  for (const { event, start, source, stacked } of candidates) {
    if (!stacked && !bilingual) continue;
    // Preserve segment offsets for the word timeline, without touching the raw JSON3.
    event.masked = (" ".repeat(start) + source).padEnd(event.masked.length);
  }
}

export function parseJson3Events(json3Data, mergeShortSubs = true, lang = "auto") {
  const events = Array.isArray(json3Data?.events) ? json3Data.events : [];
  // Discard marker-only cues before calculating the next real cue boundary.
  let rawEvents = events.filter((ev) => Array.isArray(ev?.segs))
    .map((ev) => {
      const rawText = ev.segs.map(seg => typeof seg?.utf8 === "string" ? seg.utf8 : "").join("");
      const speakerMeta = extractSpeakerSignals(rawText, {
        winPosId: Number.isInteger(ev.wpWinPosId) ? ev.wpWinPosId : null
      });
      return {
        segs: ev.segs,
        masked: maskCaptionNoise(ev.segs),
        speakerMeta,
        startMs: parseMediaTime(ev.tStartMs),
        hasDuration: ev.dDurationMs != null,
        duration: ev.dDurationMs == null ? 4000 : parseMediaTime(ev.dDurationMs)
      };
    })
    .filter((ev) => Number.isFinite(ev.startMs) && ev.duration > 0 && ev.masked.trim())
    .sort((a, b) => a.startMs - b.startMs);

  if (normalizeLangCode(lang) === "en") {
    rawEvents = withoutParallelTranslations(rawEvents);
    maskChineseTranslations(rawEvents);
  }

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
        const nextCue = { startMs, endMs, text: rest, trans: "", phonetic: "", words: null };
        if (ev.speakerMeta) nextCue.speakerMeta = ev.speakerMeta;
        cleaned.push(nextCue);
        continue;
      }
    }
    const cue = { startMs, endMs, text, trans: "", phonetic: "", words };
    if (ev.speakerMeta) cue.speakerMeta = ev.speakerMeta;
    cleaned.push(cue);
  }

  const finalList = mergeShortSubs ? segmentSemanticCues(cleaned) : cleaned;

  return clampOverlappingSubs(finalList);
}
