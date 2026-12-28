import { buildEstimatedWords } from "./timing.js";

const TERMINAL_PUNCT_RE = /[.!?。！？]+["'”’)\]]*$/u;
const TRAILING_ELLIPSIS_RE = /(?:\.{2,}|…)["'”’)\]]*$/u;
const LEADING_ELLIPSIS_RE = /^["'“‘(\[]*(?:\.{2,}|…)\s*/u;
const CLAUSE_PUNCT_RE = /[,;:—–，、；：]["'”’)\]]*$/u;
const ABBREV_END_RE = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Mt|vs|etc|e\.g|i\.e|U\.S|U\.K|No|Fig|Vol|TP|ThS|TS|GS)\.$/i;
const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

// Function words, prepositions, auxiliaries, complementizers, and particles that
// grammatically demand a following phrase and must never end a subtitle cue if avoidable.
const DANGLING_END_LATIN_RE = /\b(?:a|an|the|my|your|his|her|its|our|their|this|that|these|those|some|any|each|every|no|to|of|in|on|at|for|with|by|from|into|onto|upon|about|between|through|during|before|after|under|over|without|within|across|behind|beyond|against|among|around|toward|towards|and|but|or|nor|so|yet|because|since|although|though|while|whereas|if|unless|until|whether|which|who|whom|whose|where|when|how|why|as|than|is|am|are|was|were|be|been|being|have|has|had|having|do|does|did|will|would|shall|should|can|could|may|might|must|need|needs|needed|ought|don't|doesn't|didn't|can't|couldn't|won't|wouldn't|shouldn't|isn't|aren't|wasn't|weren't|haven't|hasn't|hadn't|I'm|you're|we're|they're|he's|she's|it's|that's|there's|what's|let's|very|really|quite|too|also|just|only|even|still|already|not|want|wanted|trying|going|like|such|là|và|hoặc|hay|nhưng|mà|thì|vì|bởi|nếu|khi|để|của|cho|với|trong|trên|dưới|từ|đến|tới|về|theo|như|rằng|đang|đã|sẽ|vừa|mới|vẫn|còn|không|chưa|chẳng|đừng|rất|quá|được|bị|phải|cần|muốn|hãy|một|những|các|mọi|mỗi)$/iu;

const DANGLING_END_CJK_RE = /(?:的|地|得|和|与|及|或|但|而|因为|所以|如果|虽然|当|在|把|被|对|向|从|到|是|有|要|会|能|可以|这个|那个|一个|我们|他们|你们|は|が|を|に|で|と|から|まで|より|へ|の|も|や|て|けど|けれど|ので|のに|たり|ながら|して|という|은|는|이|가|을|를|에|에서|으로|로|와|과|하고|고|면|지만|는데|어서|아서)$/u;

// Words at the beginning of the next fragment that strongly continue the preceding clause.
const CONTINUATION_START_LATIN_RE = /^(?:and|but|or|nor|so|yet|because|since|although|though|while|whereas|if|unless|until|whether|that|which|who|whom|whose|where|when|how|why|as|than|to|of|in|on|at|for|with|by|from|into|about|between|through|without|within|instead|especially|including|such|like|not|only|even|also|then|và|hoặc|hay|nhưng|mà|thì|vì|bởi|nếu|khi|để|của|cho|với|trong|trên|dưới|từ|đến|tới|về|theo|như|rằng|không|chưa|được|bị|phải|này|đó|kia|ấy|nọ|nào|đây|đấy|cũng|lại|vẫn|đều|nên|mới|thế|vậy)\b/iu;

const CONTINUATION_START_CJK_RE = /^(?:的|地|得|了|着|过|但|但是|而且|并且|或者|所以|因此|如果|虽然|不过|然后|以及|而是|けど|けれど|から|ので|のに|そして|しかし|でも|また|それに|지만|그리고|하지만|그래서|그런데)/u;

export function endsWithContinuationEllipsis(text) {
  const clean = String(text || "").trim();
  return Boolean(clean && TRAILING_ELLIPSIS_RE.test(clean));
}

export function startsWithContinuationEllipsis(text) {
  const clean = String(text || "").trim();
  return Boolean(clean && LEADING_ELLIPSIS_RE.test(clean));
}

export function joinSemanticFragments(prevText, nextText, isCjk = false) {
  let left = String(prevText || "").trim();
  let right = String(nextText || "").trim();
  if (!left) return right;
  if (!right) return left;
  if (TRAILING_ELLIPSIS_RE.test(left)) {
    left = left.replace(TRAILING_ELLIPSIS_RE, "").trimEnd();
  }
  if (LEADING_ELLIPSIS_RE.test(right)) {
    right = right.replace(LEADING_ELLIPSIS_RE, "").trimStart();
  }
  if (!left) return right;
  if (!right) return left;
  const joiner = isCjk && !/[A-Za-z0-9]$/.test(left) && !/^[A-Za-z0-9]/.test(right) ? "" : " ";
  return `${left}${joiner}${right}`.replace(/\s+/g, " ").trim();
}

export function endsWithCompleteSentence(text) {
  const clean = String(text || "").trim();
  if (!clean) return false;
  if (TRAILING_ELLIPSIS_RE.test(clean)) return false;
  if (!TERMINAL_PUNCT_RE.test(clean)) return false;
  if (ABBREV_END_RE.test(clean)) return false;
  return true;
}

export function endsWithClauseBreak(text) {
  const clean = String(text || "").trim();
  return Boolean(clean && CLAUSE_PUNCT_RE.test(clean));
}

export function isIncompleteClauseEnd(text) {
  const clean = String(text || "").trim();
  if (!clean) return false;
  if (TRAILING_ELLIPSIS_RE.test(clean)) return true;
  if (endsWithCompleteSentence(clean) || endsWithClauseBreak(clean)) return false;
  return DANGLING_END_LATIN_RE.test(clean) || DANGLING_END_CJK_RE.test(clean);
}

export function isContinuationStart(text) {
  const clean = String(text || "").trim();
  if (!clean) return false;
  if (LEADING_ELLIPSIS_RE.test(clean)) return true;
  if (/^[,.;:!?)\]}]|^['’](?:s|t|d|m|re|ve|ll)\b/i.test(clean)) return true;
  if (CONTINUATION_START_LATIN_RE.test(clean) || CONTINUATION_START_CJK_RE.test(clean)) return true;
  if (/^[a-zà-ỹ0-9(,;'"]/u.test(clean)) return true;
  return false;
}

function measureUnits(text) {
  const clean = String(text || "").trim();
  if (!clean) return { isCjk: false, units: 0, chars: 0 };
  const cjkMatches = clean.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  if (cjkCount * 2 >= clean.replace(/\s+/g, "").length && CJK_CHAR_RE.test(clean)) {
    return { isCjk: true, units: cjkCount, chars: clean.length };
  }
  const words = clean.split(/\s+/).filter(Boolean).length;
  return { isCjk: false, units: words, chars: clean.length };
}

function hasSameSpeakerContext(prev, curr) {
  if (curr.speakerMeta?.speakerTurn || curr.speakerMeta?.rawSpeaker) {
    const prevName = prev.speakerMeta?.rawSpeaker?.toLowerCase() || "";
    const currName = curr.speakerMeta?.rawSpeaker?.toLowerCase() || "";
    if (curr.speakerMeta?.speakerTurn && (!prevName || prevName !== currName)) return false;
    if (currName && prevName !== currName) return false;
  }
  if (prev.speakerMeta?.dialogueLines || curr.speakerMeta?.dialogueLines) return false;
  if (/^[-–—―]\s*\S/.test(curr.text)) return false;
  const prevPos = prev.speakerMeta?.winPosId ?? null;
  const currPos = curr.speakerMeta?.winPosId ?? null;
  if (prevPos !== null && currPos !== null && prevPos !== currPos) return false;
  return true;
}

function formatWordsText(words, isCjk) {
  if (!words.length) return "";
  let out = words[0].text;
  for (let i = 1; i < words.length; i++) {
    const prev = words[i - 1].text;
    const curr = words[i].text;
    const noSpace =
      (isCjk && !/[A-Za-z0-9]$/.test(prev) && !/^[A-Za-z0-9]/.test(curr)) ||
      /^[,.;:!?)\]}…。！？，、；：]/u.test(curr);
    out += (noSpace ? "" : " ") + curr;
  }
  return out.replace(/\s+/g, " ").trim();
}

/**
 * Re-aligns mid-sentence cue splits when a cue contains one or more complete sentences
 * followed by a trailing unfinished clause (e.g. "...all around. As you" + "can see, ...").
 * Shifts the trailing clause with its exact word timestamps to the start of the next cue
 * so both translation and AI dubbing always receive complete grammatical sentences.
 */
export function rebalanceSentenceBoundaries(cues) {
  if (!Array.isArray(cues) || cues.length <= 1) return cues || [];

  for (let i = 0; i < cues.length - 1; i++) {
    const prev = cues[i];
    const next = cues[i + 1];
    if (!prev || !next) continue;
    if (endsWithCompleteSentence(prev.text)) continue;
    if (!hasSameSpeakerContext(prev, next)) continue;
    if (next.startMs - prev.endMs > 1500) continue;
    if (next.startMs <= prev.startMs) continue;

    const prevWords = Array.isArray(prev.words) && prev.words.length > 0
      ? prev.words
      : buildEstimatedWords(prev.text, prev.startMs, prev.endMs);
    if (prevWords.length < 3) continue;

    // Find the last internal word that ends a complete sentence (never the very last word).
    let splitIdx = -1;
    for (let k = prevWords.length - 2; k >= 1; k--) {
      if (endsWithCompleteSentence(prevWords[k].text)) {
        splitIdx = k;
        break;
      }
    }
    if (splitIdx < 1) continue;

    const headWords = prevWords.slice(0, splitIdx + 1);
    const tailWords = prevWords.slice(splitIdx + 1);
    if (!headWords.length || !tailWords.length) continue;

    const nextWords = Array.isArray(next.words) && next.words.length > 0
      ? next.words
      : buildEstimatedWords(next.text, next.startMs, next.endMs);

    const isCjk = measureUnits(prev.text).isCjk || measureUnits(next.text).isCjk;
    const newPrevText = formatWordsText(headWords, isCjk);
    const tailText = formatWordsText(tailWords, isCjk);
    const newNextText = joinSemanticFragments(tailText, next.text, isCjk);

    // Guard against runaway growth if a track has no terminal punctuation for a very long stretch
    if (newNextText.length > 360) continue;

    const rawBoundary = typeof tailWords[0].startMs === "number" ? tailWords[0].startMs : prev.endMs;
    const boundaryMs = Math.max(prev.startMs + 50, Math.min(rawBoundary, next.startMs));

    prev.text = newPrevText;
    prev.words = headWords;
    prev.endMs = boundaryMs;

    next.text = newNextText;
    next.words = [...tailWords, ...nextWords];
    next.startMs = boundaryMs;
  }

  return cues;
}

/**
 * Groups fragmented subtitle cues into complete grammatical thoughts / clauses
 * while preserving word-level timing for Lyric Glow and speaker boundaries.
 */
export function segmentSemanticCues(cues) {
  if (!Array.isArray(cues) || cues.length <= 1) return cues || [];
  const merged = [];

  for (let i = 0; i < cues.length; i++) {
    const item = cues[i];
    if (!merged.length) {
      merged.push(item);
      continue;
    }

    const prev = merged[merged.length - 1];
    const gap = item.startMs - prev.endMs;
    const isRepeatedLine = prev.text.trim().toLowerCase() === item.text.trim().toLowerCase();

    if (
      item.startMs <= prev.startMs ||
      isRepeatedLine ||
      !hasSameSpeakerContext(prev, item) ||
      endsWithCompleteSentence(prev.text)
    ) {
      merged.push(item);
      continue;
    }

    const prevM = measureUnits(prev.text);
    const currM = measureUnits(item.text);
    const isCjk = prevM.isCjk || currM.isCjk;
    const combinedUnits = prevM.units + currM.units;
    const combinedChars = prev.text.length + (isCjk ? 0 : 1) + item.text.length;
    const combinedDuration = Math.max(prev.endMs, item.endMs) - prev.startMs;

    const dangling = isIncompleteClauseEnd(prev.text);
    const contStart = isContinuationStart(item.text);
    const clauseEnd = endsWithClauseBreak(prev.text);
    const currFinishesSentence = endsWithCompleteSentence(item.text);
    const isOrphanConclusion = currFinishesSentence && (isCjk ? currM.units <= 5 : currM.units <= 3);

    // Pause threshold: tolerate slightly longer hesitation when the clause is syntactically unfinished
    const maxGap = dangling ? 1100 : clauseEnd ? 450 : 850;
    if (gap > maxGap || combinedDuration > 11500) {
      merged.push(item);
      continue;
    }

    // If `prev` already reached a natural comma/clause break and is large enough to stand as a full thought,
    // break cleanly here unless `item` is a short concluding tail that finishes the sentence.
    const comfortableUnits = isCjk ? 18 : 11;
    const comfortableChars = isCjk ? 22 : 62;
    if (clauseEnd && (prevM.units >= comfortableUnits || prevM.chars >= comfortableChars) && !isOrphanConclusion) {
      merged.push(item);
      continue;
    }

    // Budget limits: expand slightly to finish a dangling syntactic phrase or absorb a short concluding tail
    const maxUnits = isCjk
      ? (dangling || isOrphanConclusion ? 46 : 36)
      : (dangling || isOrphanConclusion ? 27 : 22);
    const maxChars = isCjk
      ? (dangling || isOrphanConclusion ? 52 : 42)
      : (dangling || isOrphanConclusion ? 155 : 125);

    if (combinedUnits > maxUnits || combinedChars > maxChars) {
      merged.push(item);
      continue;
    }

    const shouldMerge =
      dangling ||
      contStart ||
      isOrphanConclusion ||
      (isCjk ? currM.units <= 10 || prevM.units < 14 : currM.units <= 4 || prevM.units < 12);

    if (shouldMerge) {
      const pWords = prev.words || buildEstimatedWords(prev.text, prev.startMs, prev.endMs);
      const cWords = item.words || buildEstimatedWords(item.text, item.startMs, item.endMs);
      prev.words = [...pWords, ...cWords];
      prev.text = joinSemanticFragments(prev.text, item.text, isCjk);
      prev.endMs = Math.max(prev.endMs, item.endMs);
      continue;
    }

    merged.push(item);
  }

  return rebalanceSentenceBoundaries(merged);
}
