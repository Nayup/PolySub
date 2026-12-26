import { extractSpeakerSignals, maskSpeakerMarkers } from "./speaker-markers.js";
import { segmentSemanticCues } from "./sentence-segmenter.js";
import { clampOverlappingSubs } from "./timing.js";

export function timeStrToMs(str) {
  const clean = String(str || "").trim().replace(",", ".");
  const match = /^(?:(\d+):)?(\d+):([0-5]?\d(?:\.\d+)?)$/.exec(clean);
  if (!match || (match[1] !== undefined && Number(match[2]) >= 60)) return NaN;
  const ms = Math.round((Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3])) * 1000);
  return Number.isSafeInteger(ms) ? ms : NaN;
}

export function parseSrtOrVtt(rawText, options = {}) {
  const normalized = String(rawText || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/^WEBVTT[^\n]*\n+/i, "").trim();
  if (!normalized) return [];
  const blocks = normalized.split(/\n(?:[ \t]*\n)+/);
  const subs = [];
  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const timeLineIdx = lines.findIndex((l) => l.includes("-->"));
    if (timeLineIdx === -1) continue;
    const timeParts = lines[timeLineIdx].split("-->");
    if (timeParts.length !== 2) continue;
    const start = timeParts[0].trim();
    const end = timeParts[1].trim().split(/\s+/)[0];
    const startMs = timeStrToMs(start);
    const endMs = timeStrToMs(end);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
    // Strip formatting and VTT timestamps, never the words inside << ... >>.
    const rawBody = lines.slice(timeLineIdx + 1).join("\n");
    const speakerMeta = extractSpeakerSignals(rawBody);
    const body = rawBody
      .replace(/<\/?[a-z][\w.-]*(?:[ \t][^<>]*)?\/?>|<(?:\d+:)?\d{2}:\d{2}\.\d{3}>/gi,
        (tag, index, input) => input[index - 1] === "<" && input[index + tag.length] === ">" ? tag : "");
    const text = maskSpeakerMarkers(body).replace(/\s+/g, " ").trim();
    if (text && endMs > startMs) {
      const cue = { startMs, endMs, text, trans: "", phonetic: "" };
      if (speakerMeta) cue.speakerMeta = speakerMeta;
      subs.push(cue);
    }
  }
  const finalSubs = options?.mergeShortSubs ? segmentSemanticCues(subs) : subs;
  return clampOverlappingSubs(finalSubs);
}

export function msToSubTime(ms, sep) {
  const safe = Math.max(0, Math.round(ms));
  const h = Math.floor(safe / 3600000);
  const m = Math.floor((safe % 3600000) / 60000);
  const s = Math.floor((safe % 60000) / 1000);
  const rem = safe % 1000;
  const p2 = (n) => (n < 10 ? "0" : "") + n;
  const p3 = (n) => (n < 10 ? "00" : n < 100 ? "0" : "") + n;
  return p2(h) + ":" + p2(m) + ":" + p2(s) + sep + p3(rem);
}

export function summarizeSubtitles(subtitles) {
  const counts = { total: subtitles.length, ready: 0, skipped: 0, pending: 0, failed: 0 };
  for (const sub of subtitles) {
    if (hasTranslation(sub)) counts.ready++;
    else if (sub.transSkipped) counts.skipped++;
    else if (sub.transError) counts.failed++;
    else counts.pending++;
  }
  return counts;
}

function hasTranslation(sub) {
  return typeof sub.trans === "string" && sub.trans.trim() !== "";
}

export function formatSubtitlesExport(subtitles, format = "srt_dual") {
  if (!Array.isArray(subtitles) || subtitles.length === 0) return { content: "", ext: "srt" };

  if (format === "srt_trans") subtitles = subtitles.filter(hasTranslation);
  if (format === "txt_dual") {
    return {
      ext: "txt",
      content: subtitles.map((s) => (hasTranslation(s) ? s.text + "\n" + s.trans : s.text)).join("\n\n")
    };
  }
  if (format === "vtt_dual") {
    return {
      ext: "vtt",
      content: "WEBVTT\n\n" + subtitles.map((s, i) => {
        const line = hasTranslation(s) ? s.text + "\n" + s.trans : s.text;
        return (i + 1) + "\n" + msToSubTime(s.startMs, ".") + " --> " + msToSubTime(s.endMs, ".") + "\n" + line;
      }).join("\n\n")
    };
  }
  return {
    ext: "srt",
    content: subtitles.map((s, i) => {
      let line = s.text;
      if (format === "srt_dual" && hasTranslation(s)) line = s.text + "\n" + s.trans;
      else if (format === "srt_trans") line = s.trans;
      return (i + 1) + "\n" + msToSubTime(s.startMs, ",") + " --> " + msToSubTime(s.endMs, ",") + "\n" + line;
    }).join("\n\n")
  };
}
