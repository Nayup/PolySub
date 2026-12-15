(function (root) {
  const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
  const segmenterCache = new Map();

  function getWordSegmenter(locale) {
    if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return null;
    const key = locale || "zh";
    if (!segmenterCache.has(key)) {
      try {
        segmenterCache.set(key, new Intl.Segmenter(key, { granularity: "word" }));
      } catch {
        segmenterCache.set(key, null);
      }
    }
    return segmenterCache.get(key);
  }

  function countSyllables(word) {
    const w = String(word || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z]/g, "");
    if (!w) return 1;
    if (w.length <= 3) return 1;
    const cleaned = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
    const m = cleaned.match(/[aeiouy]{1,2}/g);
    return Math.max(1, m ? m.length : 1);
  }

  function inferSegmenterLocale(text, langHint = "") {
    const h = String(langHint || "").toLowerCase();
    if (h.startsWith("ja")) return "ja";
    if (h.startsWith("zh")) return "zh-CN";
    if (h.startsWith("ko")) return "ko";
    if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return "ja";
    if (/[\p{Script=Hangul}]/u.test(text)) return "ko";
    return "zh-CN";
  }

  function tokenizeSubtitleText(text, langHint = "", options = {}) {
    const raw = String(text || "");
    if (!raw) return [];
    const splitCjkChars = !!options.splitCjkChars;

    if (!splitCjkChars && CJK_CHAR_RE.test(raw)) {
      const seg = getWordSegmenter(inferSegmenterLocale(raw, langHint));
      if (seg) {
        const out = [];
        for (const item of seg.segment(raw)) {
          const part = item.segment;
          if (!part) continue;
          const isSpace = /^\s+$/.test(part);
          const isCjk = !isSpace && CJK_CHAR_RE.test(part);
          out.push({ text: part, isSpace, isCjk });
        }
        return out;
      }
    }

    const out = [];
    const re = /(\s+|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+)/gu;
    let m;
    while ((m = re.exec(raw)) !== null) {
      const part = m[0];
      const isSpace = /^\s+$/.test(part);
      const isCjk = !isSpace && CJK_CHAR_RE.test(part);
      out.push({ text: part, isSpace, isCjk });
    }
    return out;
  }

  function buildEstimatedWords(text, startMs, endMs) {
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

  function clampOverlappingSubs(subs) {
    for (let i = 0; i < subs.length - 1; i++) {
      const nextStart = subs[i + 1].startMs;
      if (subs[i].endMs >= nextStart) {
        subs[i].endMs = Math.max(subs[i].startMs + 250, nextStart - 10);
      }
    }
    return subs;
  }

  function parseJson3Events(json3Data, mergeShortSubs = true) {
    const rawEvents = (json3Data?.events || []).filter(
      (ev) => ev.segs && ev.segs.some((s) => s.utf8 && s.utf8.replace(/\n/g, "").trim() !== "")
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
        const piece = (s.utf8 || "").replace(/\s+/g, " ");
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

      let text = fullText
        .replace(/\[\s*(?:music|âm nhạc|nhạc|instrumental|singing|applause|vỗ tay|laughter|cheering)\s*\]/gi, " ")
        .replace(/[♪♫]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (!text) continue;

      const words = hasTiming && rawWords.length > 0 ? rawWords : null;

      if (cleaned.length > 0) {
        const prev = cleaned[cleaned.length - 1];
        // Only collapse true same-timestamp ghost duplicates (< 350ms apart), NOT repeated song lyric lines!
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
            if (prev.words || item.words) {
              const pWords = prev.words || buildEstimatedWords(prev.text, prev.startMs, prev.endMs);
              const cWords = item.words || buildEstimatedWords(item.text, item.startMs, item.endMs);
              prev.words = [...pWords, ...cWords];
            }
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

  function parseLrc(lrcText, videoDurationMs = 0) {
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
        rawEntries.push({ startMs, text, words });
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
        endMs = gap > 8500 ? cur.startMs + 6000 : Math.max(cur.startMs + 350, next.startMs - 20);
      } else {
        endMs = videoDurationMs > cur.startMs + 500
          ? Math.min(videoDurationMs, cur.startMs + 6000)
          : cur.startMs + 5000;
      }
      subs.push({
        startMs: cur.startMs,
        endMs,
        origStartMs: cur.startMs,
        origEndMs: endMs,
        text: cur.text,
        trans: "",
        phonetic: "",
        words: cur.words ? cur.words.map((w) => ({ ...w })) : null,
        origWords: cur.words ? cur.words.map((w) => ({ ...w })) : null
      });
    }
    return subs;
  }

  function timeStrToMs(str) {
    const clean = String(str || "").trim().replace(",", ".");
    const parts = clean.split(":").map(Number);
    if (parts.some((n) => Number.isNaN(n))) return 0;
    if (parts.length === 3) return Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000);
    if (parts.length === 2) return Math.round((parts[0] * 60 + parts[1]) * 1000);
    return 0;
  }

  function parseSrtOrVtt(rawText) {
    const normalized = String(rawText || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/^WEBVTT[^\n]*\n+/i, "").trim();
    if (!normalized) return [];
    const blocks = normalized.split(/\n{2,}/);
    const subs = [];
    for (const block of blocks) {
      const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      const timeLineIdx = lines.findIndex((l) => l.includes("-->"));
      if (timeLineIdx === -1) continue;
      const timeParts = lines[timeLineIdx].split("-->");
      if (timeParts.length < 2) continue;
      const startMs = timeStrToMs(timeParts[0]);
      const endMs = timeStrToMs(timeParts[1].trim().split(/\s+/)[0]);
      const text = lines.slice(timeLineIdx + 1).join(" ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
      if (text && endMs > startMs) subs.push({ startMs, endMs, text, trans: "", phonetic: "" });
    }
    subs.sort((a, b) => a.startMs - b.startMs);
    return clampOverlappingSubs(subs);
  }

  function parseBiliSubtitleJson(jsonData, cacheMap = null) {
    if (!jsonData || !Array.isArray(jsonData.body)) return [];
    const parsed = jsonData.body
      .map((item) => {
        const startMs = Math.round((Number(item.from) || 0) * 1000);
        const endMs = Math.max(startMs + 350, Math.round((Number(item.to) || (Number(item.from) || 0) + 2) * 1000));
        const text = (item.content || "").replace(/\s+/g, " ").trim();
        return { startMs, endMs, text, trans: (cacheMap && cacheMap.get(text)) || "", phonetic: "" };
      })
      .filter((c) => c.text)
      .sort((a, b) => a.startMs - b.startMs);
    return clampOverlappingSubs(parsed);
  }

  function convertLyricsPlusToLines(data) {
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

  function cleanMusicTitle(raw) {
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

  function cleanArtistName(raw) {
    return (raw || "")
      .replace(/\s*-\s*Topic$/i, "")
      .replace(/\s*VEVO$/i, "")
      .replace(/\s*Official$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function normSearchStr(s) {
    return (s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }

  function pickBestLrclibMatch(candidates, expectedTrack, expectedArtist, durationSec) {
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

  function findSubtitleIndex(subs, ms, cur = -1) {
    const n = subs ? subs.length : 0;
    if (n === 0) return -1;
    if (cur >= 0 && cur < n) {
      if (ms >= subs[cur].startMs && ms <= subs[cur].endMs) return cur;
      if (cur + 1 < n && ms >= subs[cur + 1].startMs && ms <= subs[cur + 1].endMs) return cur + 1;
    }
    let lo = 0, hi = n - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (ms < subs[mid].startMs) hi = mid - 1;
      else if (ms > subs[mid].endMs) lo = mid + 1;
      else return mid;
    }
    return -1;
  }

  function findNearestSubtitleIndex(subs, ms, cur = -1) {
    if (!subs || subs.length === 0) return 0;
    const exact = findSubtitleIndex(subs, ms, cur);
    if (exact !== -1) return exact;
    let lo = 0, hi = subs.length - 1, ans = subs.length - 1;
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

  function computeJumpTargetIndex(subs, activeIndex, currentMs, offset) {
    const n = subs ? subs.length : 0;
    if (n === 0) return -1;
    if (activeIndex >= 0 && activeIndex < n) {
      return Math.max(0, Math.min(n - 1, activeIndex + offset));
    }
    const nextIdx = subs.findIndex((s) => s.startMs > currentMs);
    if (nextIdx === -1) {
      // Currently past the last subtitle
      if (offset < 0) return Math.max(0, n - 1 + (offset + 1));
      return n - 1;
    }
    if (offset < 0) {
      return Math.max(0, nextIdx + offset);
    }
    return Math.min(n - 1, nextIdx + (offset - 1));
  }

  function buildPendingBatches(subs, startIdx, normalBatchSize, options = {}) {
    const n = subs ? subs.length : 0;
    if (n === 0) return [];
    const windowAhead = Number.isFinite(options.windowAhead) ? options.windowAhead : Infinity;
    const windowBehind = Number.isFinite(options.windowBehind) ? options.windowBehind : Infinity;
    const needPhonetic = !!options.needPhonetic;
    const direction = Number(options.direction) || 1;

    const batches = [];
    const added = new Set();

    function needsWork(sub) {
      if (!sub || !sub.text) return false;
      if (!sub.trans && !sub.transSkipped) return true;
      if (needPhonetic && !sub.phonetic && !sub.phoneticChecked) return true;
      return false;
    }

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
      // Jumping backward: prioritize current line + 4 lines immediately before it in the fast batch
      const backFast = [safeStart];
      for (let i = safeStart - 1; i >= Math.max(minStart, safeStart - 4); i--) backFast.push(i);
      collectList(backFast, 5);
      // Remaining backward window (nearest first)
      const backRest = [];
      for (let i = safeStart - 5; i >= minStart; i--) backRest.push(i);
      collectList(backRest, normalBatchSize);
      if (maxEnd > safeStart + 1) collectRange(safeStart + 1, maxEnd, normalBatchSize);
      return batches;
    }

    const fastEnd = Math.min(n, safeStart + 5);
    collectRange(safeStart, Math.min(fastEnd, maxEnd), 5);
    if (maxEnd > fastEnd) collectRange(fastEnd, maxEnd, normalBatchSize);
    if (minStart < safeStart) {
      // Nearest lines behind first so stepping back is warmed up immediately
      const backNear = [];
      for (let i = safeStart - 1; i >= minStart; i--) backNear.push(i);
      collectList(backNear, normalBatchSize);
    }
    return batches;
  }

  function msToSubTime(ms, sep) {
    const safe = Math.max(0, Math.round(ms));
    const h = Math.floor(safe / 3600000);
    const m = Math.floor((safe % 3600000) / 60000);
    const s = Math.floor((safe % 60000) / 1000);
    const rem = safe % 1000;
    const p2 = (n) => (n < 10 ? "0" : "") + n;
    const p3 = (n) => (n < 10 ? "00" : n < 100 ? "0" : "") + n;
    return p2(h) + ":" + p2(m) + ":" + p2(s) + sep + p3(rem);
  }

  function formatSubtitlesExport(subtitles, format = "srt_dual") {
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

  const exported = {
    countSyllables,
    tokenizeSubtitleText,
    buildEstimatedWords,
    clampOverlappingSubs,
    parseJson3Events,
    parseLrc,
    timeStrToMs,
    parseSrtOrVtt,
    parseBiliSubtitleJson,
    convertLyricsPlusToLines,
    cleanMusicTitle,
    cleanArtistName,
    normSearchStr,
    pickBestLrclibMatch,
    findSubtitleIndex,
    findNearestSubtitleIndex,
    computeJumpTargetIndex,
    buildPendingBatches,
    msToSubTime,
    formatSubtitlesExport
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  root.DuazShared = Object.assign(root.DuazShared || {}, exported);
})(typeof globalThis !== "undefined" ? globalThis : self);
