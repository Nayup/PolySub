import { CJK_CHAR_RE } from "./tokenizer.js";

export function convertLyricsPlusToLines(data) {
  const rawLines = Array.isArray(data?.lyrics) ? data.lyrics : [];
  if (rawLines.length === 0) return null;
  const lines = [];

  for (let i = 0; i < rawLines.length; i++) {
    const item = rawLines[i];
    const startMs = Math.max(0, Math.round(Number(item.time) || 0));
    const durMs = Math.max(300, Math.round(Number(item.duration) || 3500));
    const nextStart = rawLines[i + 1] ? Math.round(Number(rawLines[i + 1].time) || 0) : 0;
    const endMs = nextStart > startMs + 250 ? Math.min(startMs + durMs, nextStart - 15) : startMs + durMs;

    let text = String(item.text || "").replace(/[♪♫]+/g, "").replace(/\s+/g, " ").trim();
    let words = null;

    if (Array.isArray(item.syllabus) && item.syllabus.length > 0) {
      const builtWords = [];
      let curBuf = "";
      let curStart = -1;

      const flushBuf = () => {
        const clean = curBuf.trim();
        if (clean) builtWords.push({ text: clean, startMs: curStart >= 0 ? curStart : startMs });
        curBuf = "";
        curStart = -1;
      };

      for (const syl of item.syllabus) {
        const rawSyl = String(syl.text || "");
        if (!rawSyl) continue;
        const sTime = Math.max(startMs, Math.round(Number(syl.time) || startMs));
        const sDur = Math.max(60, Math.round(Number(syl.duration) || 180));

        if (CJK_CHAR_RE.test(rawSyl)) {
          flushBuf();
          const chars = Array.from(rawSyl.replace(/\s+/g, ""));
          chars.forEach((ch, idx) => {
            builtWords.push({
              text: ch,
              startMs: sTime + Math.round((idx / Math.max(1, chars.length)) * sDur)
            });
          });
        } else {
          const leadsSpace = /^\s/.test(rawSyl);
          const trailsSpace = /\s$/.test(rawSyl);
          if (leadsSpace) flushBuf();
          const trimmed = rawSyl.trim();
          if (trimmed) {
            if (curStart < 0) curStart = sTime;
            curBuf += trimmed;
          }
          if (trailsSpace) flushBuf();
        }
      }
      flushBuf();

      if (builtWords.length > 0) {
        words = builtWords;
        if (!text) {
          text = builtWords.map((w) => w.text).join(CJK_CHAR_RE.test(builtWords[0].text) ? "" : " ");
        }
      }
    }

    if (!text) continue;
    lines.push({ startMs, endMs, text, words });
  }

  return lines.length > 0 ? lines : null;
}

export function cleanMusicTitle(raw) {
  return (raw || "")
    .replace(/^\(\d+\)\s*/, "")
    .replace(/\s*-\s*YouTube$/i, "")
    .replace(/_哔哩哔哩_bilibili$/i, "")
    .replace(/[\(\[【]\s*(?:official|music\s*video|lyric\s*video|lyrics?|audio|m\/?v|hd|4k|hq|visualizer|live|ver\.?|version|vietsub|engsub|color\s*coded|full\s*ver|teaser|ost|prod\.?[^\)\]】]*|ft\.?[^\)\]】]*|feat\.?[^\)\]】]*)[^\)\]】]*[\)\]】]/gi, " ")
    .replace(/\s*\|\s*(?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|m\/?v|lyrics?|vietsub).*$/i, "")
    .replace(/\s+(?:ft\.?|feat\.?)\s+.+$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanArtistName(raw) {
  return (raw || "")
    .replace(/\s*-\s*Topic$/i, "")
    .replace(/\s*VEVO$/i, "")
    .replace(/\s*Official$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normSearchStr(s) {
  return (s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function pickBestLrclibMatch(candidates, expectedTrack, expectedArtist, durationSec) {
  const synced = (candidates || []).filter((c) => c && typeof c.syncedLyrics === "string" && c.syncedLyrics.trim().length > 15);
  if (synced.length === 0) return null;

  const nTrack = normSearchStr(expectedTrack);
  const nArtist = normSearchStr(expectedArtist);

  let best = synced[0];
  let bestScore = -1e9;

  for (const item of synced) {
    let score = 0;
    const iTrack = normSearchStr(item.trackName);
    const iArtist = normSearchStr(item.artistName);

    if (nTrack && iTrack) {
      if (iTrack === nTrack) score += 40;
      else if (iTrack.includes(nTrack) || nTrack.includes(iTrack)) score += 20;
    }
    if (nArtist && iArtist) {
      if (iArtist === nArtist) score += 30;
      else if (iArtist.includes(nArtist) || nArtist.includes(iArtist)) score += 15;
    }
    if (durationSec > 0 && item.duration > 0) {
      const diff = Math.abs(item.duration - durationSec);
      if (diff <= 3) score += 50;
      else if (diff <= 8) score += 35;
      else if (diff <= 15) score += 20;
      else if (diff <= 30) score += 5;
      else if (diff > 50) score -= 25;
    }
    if (item.instrumental) score -= 50;

    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return best;
}
