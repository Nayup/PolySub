// Mask only line-edge speaker cues. Keep character offsets so a timed word
// still maps to its original segment, even when the two arrows span segments.
const marker = "(?:<{2,}|>{2,}|(?:&lt;){2,}|(?:&gt;){2,})";
const markers = new RegExp(marker + "(?:\\s*" + marker + ")*", "gi");
const leadingMarkerRe = new RegExp("^\\s*" + marker, "i");

const NON_SPEAKER_HEADERS = new Set([
  "NOTE", "NOTES", "WARNING", "TIP", "TIPS", "EXAMPLE", "CHAPTER", "PART",
  "EPISODE", "SCENE", "ACT", "HTTP", "HTTPS", "TODO", "STEP", "SOURCE",
  "TITLE", "AUDIO", "VIDEO", "SUBTITLE", "SUBTITLES", "CAPTION", "MUSIC",
  "SFX", "BGM", "SOUND", "NOISE", "APPLAUSE", "LAUGHTER", "URL", "TIME",
  "DATE", "SCORE", "LEVEL", "STATUS", "ERROR", "INFO"
]);

const NOISE_TAG_RE = /^(?:music|âm nhạc|nhạc|instrumental|singing|applause|vỗ tay|laughter|tiếng cười|cheering|sigh|sighs|gasp|gasps|cough|coughs|音乐|掌声|笑|叹气|박수|음악)$/i;

export function maskSpeakerMarkers(text) {
  if (!/[<>&]/.test(text)) return text;
  return text.replace(/[^\r\n]+/g, line => {
    const first = line.search(/\S/);
    const end = line.trimEnd().length;
    return line.replace(markers, (run, offset) =>
      offset === first || offset + run.length === end ? " ".repeat(run.length) : run
    );
  });
}

function genderFromClasses(cls = "") {
  const lower = String(cls || "").toLowerCase();
  if (/\b(?:female|woman|girl|f1|f2)\b/.test(lower)) return "F";
  if (/\b(?:male|man|boy|m1|m2)\b/.test(lower)) return "M";
  if (/\b(?:narrator|vo)\b/.test(lower)) return "N";
  return "";
}

function stripInlineTags(str) {
  return String(str || "")
    .replace(/<\/?[a-z][\w.-]*(?:[ \t][^<>]*)?\/?>|<(?:\d+:)?\d{2}:\d{2}\.\d{3}>/gi,
      (tag, index, input) => input[index - 1] === "<" && input[index + tag.length] === ">" ? tag : "")
    .replace(/\[\s*(?:music|âm nhạc|nhạc|instrumental|singing|applause|vỗ tay|laughter|tiếng cười|cheering|音乐|掌声)\s*\]|[♪♫]+/gi, " ");
}

export function stripSpeakerPrefix(line) {
  const trimmed = String(line || "").trim();
  if (!trimmed) return { rawSpeaker: "", body: "" };

  // 1. Bracketed / parenthesized label with colon: [John]: Hello / (Nam 1): Xin chào
  const bracketMatch = /^(?:\[\s*([^\][\r\n:：]{1,28})\s*\]|\(\s*([^()\r\n:：]{1,28})\s*\))\s*[:：]\s*(.+)$/u.exec(trimmed);
  if (bracketMatch) {
    const label = (bracketMatch[1] || bracketMatch[2] || "").trim();
    if (label && !NOISE_TAG_RE.test(label)) {
      return { rawSpeaker: label, body: bracketMatch[3].trim() };
    }
  }

  // 2. Title + Name or Vietnamese honorific + Name with colon: Mr. Smith: ... / Anh Minh: ...
  const titleMatch = /^((?:Mr|Mrs|Ms|Miss|Dr|Prof)\.?\s+[\p{Lu}][\p{L}]{1,18}|(?:Anh|Chị|Ông|Bà|Cô|Chú|Bác|Thầy)\s+[\p{Lu}][\p{L}]{1,15})\s*[:：]\s+(.+)$/u.exec(trimmed);
  if (titleMatch) {
    return { rawSpeaker: titleMatch[1].trim(), body: titleMatch[2].trim() };
  }

  // 3. CJK speaker role prefix with colon: 男：... / 女1：... / 旁白：...
  const cjkMatch = /^((?:男|女|旁白|主持人|记者|男主|女主|男生|女生|先生|女士|老师|医生|妈妈|爸爸)\s*[0-9一二三四AB]?)\s*[:：]\s*(.+)$/u.exec(trimmed);
  if (cjkMatch) {
    return { rawSpeaker: cjkMatch[1].trim(), body: cjkMatch[2].trim() };
  }

  // 4. ALL-CAPS speaker label with colon: JOHN: Hello / SPEAKER 1: Hi
  const capsMatch = /^([\p{Lu}][\p{Lu}0-9 ._#-]{1,22})\s*:\s+(.+)$/u.exec(trimmed);
  if (capsMatch) {
    const label = capsMatch[1].trim();
    const headWord = label.split(/\s+/)[0].toUpperCase();
    if (!NON_SPEAKER_HEADERS.has(headWord) && !/^\d+$/.test(label)) {
      return { rawSpeaker: label, body: capsMatch[2].trim() };
    }
  }

  return { rawSpeaker: "", body: trimmed };
}

export function extractSpeakerSignals(rawText, { winPosId = null } = {}) {
  const src = String(rawText || "");
  if (!src.trim()) return null;

  let speakerTurn = false;
  let rawSpeaker = "";
  let genderHint = "";
  const dialogueLines = [];

  // Check WebVTT <v.class Speaker Name>...</v> voice spans before HTML stripping
  if (/<v(?:[.\s>])/i.test(src)) {
    const vRegex = /<v(?:\.([\w.-]+))?(?:[ \t]+([^<>]*))?>([\s\S]*?)(?=<v(?:[.\s>])|<\/v>|$)/gi;
    let m;
    const spans = [];
    while ((m = vRegex.exec(src)) !== null) {
      const cls = (m[1] || "").trim();
      const vName = (m[2] || "").trim();
      const rawChunk = stripInlineTags(m[3] || "");
      if (leadingMarkerRe.test(rawChunk)) speakerTurn = true;
      const cleanChunk = maskSpeakerMarkers(rawChunk).replace(/\s+/g, " ").trim();
      if (!cleanChunk) continue;
      const parsedPrefix = stripSpeakerPrefix(cleanChunk);
      spans.push({
        rawSpeaker: vName || parsedPrefix.rawSpeaker,
        genderHint: genderFromClasses(cls),
        text: parsedPrefix.body || cleanChunk
      });
    }
    if (spans.length === 1) {
      rawSpeaker = spans[0].rawSpeaker;
      genderHint = spans[0].genderHint;
      if (rawSpeaker || genderHint) speakerTurn = true;
    } else if (spans.length >= 2) {
      speakerTurn = true;
      rawSpeaker = spans[0].rawSpeaker;
      genderHint = spans[0].genderHint;
      dialogueLines.push(...spans);
    }
  }

  // Line-by-line inspection for >> markers, dialogue dashes (- A / - B), and SPEAKER: prefixes
  const rawLines = src.split(/\r?\n/).map(l => stripInlineTags(l).trim()).filter(Boolean);
  for (const line of rawLines) {
    if (leadingMarkerRe.test(line)) speakerTurn = true;
  }

  if (dialogueLines.length === 0 && rawLines.length >= 2) {
    const lineItems = rawLines.map(line => {
      const hasTurn = leadingMarkerRe.test(line);
      const unmasked = maskSpeakerMarkers(line).replace(/\s+/g, " ").trim();
      const dashMatch = /^[-–—―]\s*(.+)$/.exec(unmasked);
      const core = dashMatch ? dashMatch[1].trim() : unmasked;
      const pref = stripSpeakerPrefix(core);
      return {
        isDash: Boolean(dashMatch),
        hasTurn,
        rawSpeaker: pref.rawSpeaker,
        text: pref.body || core
      };
    }).filter(item => item.text);

    const dashCount = lineItems.filter(x => x.isDash).length;
    const namedCount = lineItems.filter(x => x.rawSpeaker).length;
    const turnCount = lineItems.filter((x, idx) => idx > 0 && x.hasTurn).length;
    if (lineItems.length >= 2 && (dashCount >= 2 || (dashCount >= 1 && lineItems[0].rawSpeaker) || namedCount >= 2 || turnCount >= 1)) {
      speakerTurn = true;
      if (!rawSpeaker && lineItems[0].rawSpeaker) rawSpeaker = lineItems[0].rawSpeaker;
      for (const item of lineItems) {
        dialogueLines.push({
          rawSpeaker: item.rawSpeaker,
          genderHint: "",
          text: item.text
        });
      }
    }
  }

  if (dialogueLines.length === 0 && !rawSpeaker) {
    const singleClean = maskSpeakerMarkers(stripInlineTags(src)).replace(/\s+/g, " ").trim();
    const dashStripped = singleClean.replace(/^[-–—―]\s*/, "");
    const pref = stripSpeakerPrefix(dashStripped);
    if (pref.rawSpeaker) {
      rawSpeaker = pref.rawSpeaker;
      speakerTurn = true;
    }
  }

  const pos = Number.isInteger(winPosId) ? winPosId : null;
  if (!speakerTurn && !rawSpeaker && !genderHint && dialogueLines.length === 0 && pos === null) {
    return null;
  }

  const meta = {};
  if (speakerTurn) meta.speakerTurn = true;
  if (rawSpeaker) meta.rawSpeaker = rawSpeaker;
  if (genderHint) meta.genderHint = genderHint;
  if (pos !== null) meta.winPosId = pos;
  if (dialogueLines.length >= 2) meta.dialogueLines = dialogueLines;
  return meta;
}
