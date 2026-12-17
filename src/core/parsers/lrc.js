import { clampOverlappingSubs } from "./timing.js";
import { tokenizeSubtitleText } from "./tokenizer.js";

export function parseLrc(lrcText, videoDurationMs = 0) {
  if (!lrcText) return [];
  const lines = String(lrcText).replace(/\r\n?/g, "\n").split("\n");
  let globalOffsetMs = 0;
  const rawEntries = [];
  const timeRe = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const wordTagRe = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;

  const tagToMs = (m1, m2, m3) => {
    const min = parseInt(m1, 10);
    const sec = parseInt(m2, 10);
    let ms = 0;
    if (m3) {
      if (m3.length === 1) ms = parseInt(m3, 10) * 100;
      else if (m3.length === 2) ms = parseInt(m3, 10) * 10;
      else ms = parseInt(m3, 10);
    }
    return Math.max(0, min * 60000 + sec * 1000 + ms - globalOffsetMs);
  };

  for (const rawLine of lines) {
    const offMatch = rawLine.match(/^\[offset:\s*([+-]?\d+)\s*\]$/i);
    if (offMatch) {
      globalOffsetMs = parseInt(offMatch[1], 10) || 0;
      continue;
    }

    const times = [];
    let m;
    timeRe.lastIndex = 0;
    while ((m = timeRe.exec(rawLine)) !== null) {
      times.push(tagToMs(m[1], m[2], m[3]));
    }
    if (times.length === 0) continue;

    const bodyRaw = rawLine.replace(timeRe, "").replace(/^\s*v\d+:\s*/i, "");
    let words = null;

    if (wordTagRe.test(bodyRaw)) {
      wordTagRe.lastIndex = 0;
      const wList = [];
      const matches = [...bodyRaw.matchAll(wordTagRe)];
      for (let k = 0; k < matches.length; k++) {
        const wStart = tagToMs(matches[k][1], matches[k][2], matches[k][3]);
        const segStart = matches[k].index + matches[k][0].length;
        const segEnd = k + 1 < matches.length ? matches[k + 1].index : bodyRaw.length;
        const segText = bodyRaw.slice(segStart, segEnd).replace(/[♪♫]+/g, "").trim();
        if (segText) {
          tokenizeSubtitleText(segText, "", { splitCjkChars: true }).filter((tk) => !tk.isSpace).forEach((tk) => {
            wList.push({ text: tk.text, startMs: wStart });
          });
        }
      }
      if (wList.length > 0) words = wList;
    }

    const text = bodyRaw
      .replace(wordTagRe, "")
      .replace(/[♪♫]+/g, "")
      .replace(/\s+/g, " ")
      .trim();

    for (const startMs of times) {
      const delta = startMs - times[0];
      const shifted = words && delta ? words.map((w) => ({ ...w, startMs: w.startMs + delta })) : words;
      rawEntries.push({ startMs, text, words: shifted });
    }
  }

  rawEntries.sort((a, b) => a.startMs - b.startMs);

  const subs = [];
  for (let i = 0; i < rawEntries.length; i++) {
    const cur = rawEntries[i];
    if (!cur.text) continue;
    const next = rawEntries[i + 1];
    let endMs;
    if (next) {
      const gap = next.startMs - cur.startMs;
      endMs = gap > 8500 ? cur.startMs + 6000 : Math.max(cur.startMs + 1, next.startMs - 20);
    } else {
      endMs = videoDurationMs > cur.startMs + 500
        ? Math.min(videoDurationMs, cur.startMs + 6000)
        : cur.startMs + 5000;
    }
    subs.push({
      startMs: cur.startMs,
      endMs,
      origStartMs: cur.startMs,
      text: cur.text,
      trans: "",
      phonetic: "",
      words: cur.words
    });
  }
  return clampOverlappingSubs(subs).map((line) => ({ ...line, origEndMs: line.endMs, origWords: line.words }));
}
