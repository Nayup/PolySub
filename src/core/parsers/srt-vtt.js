import { clampOverlappingSubs } from "./timing.js";

export function timeStrToMs(str) {
  const clean = String(str || "").trim().replace(",", ".");
  const parts = clean.split(":").map(Number);
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000);
  if (parts.length === 2) return Math.round((parts[0] * 60 + parts[1]) * 1000);
  return 0;
}

export function parseSrtOrVtt(rawText) {
  const normalized = String(rawText || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/^WEBVTT[^\n]*\n+/i, "").trim();
  if (!normalized) return [];
  const blocks = normalized.split(/\n{2,}/);
  const subs = [];
  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const timeLineIdx = lines.findIndex((l) => l.includes("-->"));
    if (timeLineIdx === -1) continue;
    const timeParts = lines[timeLineIdx].split("-->");
    if (timeParts.length !== 2) continue;
    const start = timeParts[0].trim();
    const end = timeParts[1].trim().split(/\s+/)[0];
    const timestamp = /^(?:\d+:)?\d+:[0-5]?\d(?:[,.]\d+)?$/;
    if (!timestamp.test(start) || !timestamp.test(end)) continue;
    const startMs = timeStrToMs(start);
    const endMs = timeStrToMs(end);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
    const text = lines.slice(timeLineIdx + 1).join(" ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    if (text && endMs > startMs) subs.push({ startMs, endMs, text, trans: "", phonetic: "" });
  }
  subs.sort((a, b) => a.startMs - b.startMs);
  return clampOverlappingSubs(subs);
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

export function formatSubtitlesExport(subtitles, format = "srt_dual") {
  if (!Array.isArray(subtitles) || subtitles.length === 0) return { content: "", ext: "srt" };

  if (format === "txt_dual") {
    return {
      ext: "txt",
      content: subtitles.map((s) => (s.trans ? s.text + "\n" + s.trans : s.text)).join("\n\n")
    };
  }
  if (format === "vtt_dual") {
    return {
      ext: "vtt",
      content: "WEBVTT\n\n" + subtitles.map((s, i) => {
        const line = s.trans ? s.text + "\n" + s.trans : s.text;
        return (i + 1) + "\n" + msToSubTime(s.startMs, ".") + " --> " + msToSubTime(s.endMs, ".") + "\n" + line;
      }).join("\n\n")
    };
  }
  return {
    ext: "srt",
    content: subtitles.map((s, i) => {
      let line = s.text;
      if (format === "srt_dual" && s.trans) line = s.text + "\n" + s.trans;
      else if (format === "srt_trans") line = s.trans || s.text;
      return (i + 1) + "\n" + msToSubTime(s.startMs, ",") + " --> " + msToSubTime(s.endMs, ",") + "\n" + line;
    }).join("\n\n")
  };
}
