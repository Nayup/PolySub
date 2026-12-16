// Deterministic English Grapheme-to-Phoneme (G2P) fallback for OOV / coined words.
// Pure module (zero DOM, zero network) used only when dictionary + morphology miss.

const VOWELS = new Set(["a", "e", "i", "o", "u", "y"]);

const DIGRAPHS_4 = {
  tion: "ʃən",
  sion: "ʒən",
  cial: "ʃəl",
  tial: "ʃəl",
  cious: "ʃəs",
  tious: "ʃəs",
  ough: "oʊ",
  augh: "ɔ",
  eigh: "eɪ",
  ight: "aɪt",
  ould: "ʊd"
};

const DIGRAPHS_3 = {
  tch: "tʃ",
  dge: "dʒ",
  igh: "aɪ",
  eau: "oʊ",
  eer: "ɪr",
  ear: "ɪr",
  air: "ɛr",
  are: "ɛr",
  ire: "aɪər",
  ore: "ɔr",
  ure: "ʊr",
  ing: "ɪŋ",
  ous: "əs",
  ful: "fəl",
  ble: "bəl",
  ple: "pəl",
  tle: "təl",
  dle: "dəl",
  gle: "ɡəl",
  kle: "kəl"
};

const DIGRAPHS_2 = {
  ch: "tʃ",
  sh: "ʃ",
  th: "θ",
  ph: "f",
  wh: "w",
  ck: "k",
  ng: "ŋ",
  qu: "kw",
  kn: "n",
  wr: "r",
  gn: "n",
  mb: "m",
  ee: "i",
  ea: "i",
  oo: "u",
  ou: "aʊ",
  ow: "oʊ",
  oi: "ɔɪ",
  oy: "ɔɪ",
  ai: "eɪ",
  ay: "eɪ",
  au: "ɔ",
  aw: "ɔ",
  oa: "oʊ",
  oe: "oʊ",
  ie: "i",
  ei: "eɪ",
  eu: "ju",
  ew: "u",
  ue: "u",
  ui: "u",
  ar: "ɑr",
  er: "ər",
  ir: "ɜr",
  or: "ɔr",
  ur: "ɜr"
};

const LONG_VOWELS = { a: "eɪ", e: "i", i: "aɪ", o: "oʊ", u: "ju" };
const SHORT_VOWELS = { a: "æ", e: "ɛ", i: "ɪ", o: "ɑ", u: "ʌ" };

const SINGLE_CONSONANTS = {
  b: "b",
  c: "k",
  d: "d",
  f: "f",
  g: "ɡ",
  h: "h",
  j: "dʒ",
  k: "k",
  l: "l",
  m: "m",
  n: "n",
  p: "p",
  q: "k",
  r: "r",
  s: "s",
  t: "t",
  v: "v",
  w: "w",
  x: "ks",
  y: "j",
  z: "z"
};

export function g2pEnglishWord(rawWord) {
  const w = String(rawWord || "").toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return "";
  if (w.length === 1) {
    if (w === "a") return "ə";
    if (w === "i") return "aɪ";
    return SINGLE_CONSONANTS[w] || w;
  }

  let out = "";
  let i = 0;
  const n = w.length;

  while (i < n) {
    // Handle double 'cc': before e/i/y -> /ks/ (accent, accept), otherwise /k/ (account, accustom)
    if (i + 1 < n && w[i] === "c" && w[i + 1] === "c") {
      const after = i + 2 < n ? w[i + 2] : "";
      out += after === "e" || after === "i" || after === "y" ? "ks" : "k";
      i += 2;
      continue;
    }

    // Handle 'nk' -> /ŋk/ (bank, debunk, think)
    if (i + 1 < n && w[i] === "n" && w[i + 1] === "k") {
      out += "ŋk";
      i += 2;
      continue;
    }

    // Skip duplicate consonant letters (e.g. "tt", "pp", "ll", "ss")
    if (i + 1 < n && w[i] === w[i + 1] && !VOWELS.has(w[i])) {
      i++;
      continue;
    }

    const s4 = i + 4 <= n ? w.slice(i, i + 4) : "";
    if (s4 && DIGRAPHS_4[s4]) {
      out += DIGRAPHS_4[s4];
      i += 4;
      continue;
    }

    const s3 = i + 3 <= n ? w.slice(i, i + 3) : "";
    if (s3 && DIGRAPHS_3[s3]) {
      // Only match syllabic -ble/-ple/... at word end
      if (["ble", "ple", "tle", "dle", "gle", "kle"].includes(s3) && i + 3 !== n) {
        // fall through
      } else {
        out += DIGRAPHS_3[s3];
        i += 3;
        continue;
      }
    }

    const s2 = i + 2 <= n ? w.slice(i, i + 2) : "";
    if (s2 && DIGRAPHS_2[s2]) {
      // kn/wr/gn only silent at start, mb only at end
      if ((s2 === "kn" || s2 === "wr" || s2 === "gn") && i !== 0) {
        // fall through
      } else if (s2 === "mb" && i + 2 !== n) {
        // fall through
      } else {
        out += DIGRAPHS_2[s2];
        i += 2;
        continue;
      }
    }

    const ch = w[i];
    const next = i + 1 < n ? w[i + 1] : "";
    const next2 = i + 2 < n ? w[i + 2] : "";

    // Silent trailing 'e' after consonant if there's an earlier vowel
    if (ch === "e" && i === n - 1 && out.length > 0 && /[aeiouæɑɔəɛɪʊʌɜ]/.test(out)) {
      i++;
      continue;
    }

    // Soft c / g before e, i, y
    if (ch === "c" && (next === "e" || next === "i" || next === "y")) {
      out += "s";
      i++;
      continue;
    }
    if (ch === "g" && (next === "e" || next === "i" || next === "y")) {
      out += "dʒ";
      i++;
      continue;
    }

    // Trailing 'y' -> /i/ in multi-syllable, /aɪ/ in short word
    if (ch === "y") {
      if (i === 0) out += "j";
      else if (i === n - 1) out += n <= 3 ? "aɪ" : "i";
      else out += "ɪ";
      i++;
      continue;
    }

    // Magic-e long vowel pattern (V + C + e at end)
    if (SHORT_VOWELS[ch]) {
      const hasMagicE = i + 2 === n - 1 && next && !VOWELS.has(next) && next2 === "e";
      out += hasMagicE ? LONG_VOWELS[ch] : SHORT_VOWELS[ch];
      i++;
      continue;
    }

    out += SINGLE_CONSONANTS[ch] || "";
    i++;
  }

  return out;
}

// Valid English word-initial consonant clusters (for phonotactic plausibility gating)
const VALID_EN_ONSETS = new Set([
  "", "b", "c", "d", "f", "g", "h", "j", "k", "l", "m", "n", "p", "q", "r", "s", "t", "v", "w", "x", "y", "z",
  "bl", "br", "ch", "cl", "cr", "dr", "dw", "fl", "fr", "gh", "gl", "gn", "gr", "kn", "ph", "pl", "pr", "qu",
  "rh", "sc", "sh", "sk", "sl", "sm", "sn", "sp", "sq", "st", "sw", "th", "tr", "tw", "wh", "wr",
  "chr", "phr", "sch", "scr", "shr", "spl", "spr", "squ", "str", "thr"
]);

// Common English ASR typo / misspelling patterns & phonotactically illegal / non-English clusters
const IMPLAUSIBLE_EN_CLUSTERS_RE =
  /(?:[bcdfghjklmnpqrstvwxz]{4,}|q(?!u)|(?:nv|kp|pt|pf|zm|bh|kh|hl|hr|hm|hn|nh|aa|ii|uu|ao|zq|xq|jq|zx|dʒs|gpt|sql|jsn|ctrl|hdr|fps)|^[qxz][bcdfghjklmnpqrstvwxz]|[aeiou]h$)/i;

/**
 * Assesses whether a raw OOV token is safe for deterministic G2P fallback.
 * Returns { allowed: boolean, ipa: string, reason: string }.
 * Rejects proper nouns, camelCase tech names, consonant-only/implausible clusters,
 * non-ASCII foreign words, and long multi-syllable OOV words (> 6 chars) where G2P
 * has >90% vowel/stress error rate.
 */
export function g2pEnglishWordGated(rawWord, { isSentenceStart = false, dictMap = null } = {}) {
  const raw = String(rawWord || "").trim();
  if (!raw) return { allowed: false, ipa: "", reason: "empty" };

  // Reject non-ASCII (unrecognized foreign words) or strings containing digits/punctuation
  if (!/^[A-Za-z]+$/.test(raw)) {
    return { allowed: false, ipa: "", reason: "non-alpha" };
  }

  // Reject camelCase / internal-caps tech terms (ChatGPT, TypeScript, GraphQL, OpenAI, PostgreSQL, WebAssembly)
  if (/[a-z][A-Z]/.test(raw) || /^[A-Z]{2,}[a-z]/.test(raw)) {
    return { allowed: false, ipa: "", reason: "camelcase-tech" };
  }

  // Reject mid-sentence capitalized proper nouns (NVIDIA, Spotify, Elon, Ghibli, Kubernetes, Reykjavik)
  if (!isSentenceStart && /^[A-Z]/.test(raw)) {
    return { allowed: false, ipa: "", reason: "proper-noun" };
  }

  // Reject ALL-CAPS unknown strings
  if (raw.length >= 2 && raw === raw.toUpperCase()) {
    return { allowed: false, ipa: "", reason: "all-caps-unknown" };
  }

  const lower = raw.toLowerCase();

  // Must contain at least one vowel letter
  if (!/[aeiouy]/.test(lower)) {
    return { allowed: false, ipa: "", reason: "no-vowel" };
  }

  // Reject implausible consonant clusters
  if (IMPLAUSIBLE_EN_CLUSTERS_RE.test(lower)) {
    return { allowed: false, ipa: "", reason: "implausible-cluster" };
  }

  // Check initial onset phonotactics
  const onsetMatch = lower.match(/^([bcdfghjklmnpqrstvwxz]+)/);
  if (onsetMatch && !VALID_EN_ONSETS.has(onsetMatch[1])) {
    return { allowed: false, ipa: "", reason: "invalid-onset" };
  }

  // Unknown OOV words ending in bare -a, -o, or -i (dojo, aikido, matcha, boba, siesta, Haruki, abaco)
  // are overwhelmingly foreign loanwords/proper nouns where naive English G2P fails vowel quality.
  if (lower.length >= 4 && /[aoi]$/.test(lower)) {
    return { allowed: false, ipa: "", reason: "foreign-open-vowel-oov" };
  }

  // Audit 2 proved pure G2P on multi-syllable OOV words (>6 chars) has 90%+ vowel error & 95%+ stress error.
  // Also reject likely ASR misspellings (e.g. "messge", "recieve", "becuase", "wether") using edit-distance-1 check when dictMap is loaded.
  if (lower.length > 6) {
    return { allowed: false, ipa: "", reason: "too-long-for-reliable-g2p" };
  }

  if (dictMap && dictMap.size > 1000 && lower.length >= 4 && isLikelyAsrTypo(lower, dictMap)) {
    return { allowed: false, ipa: "", reason: "likely-asr-typo" };
  }

  const ipa = g2pEnglishWord(lower);
  if (!ipa || !/[aeiouæɑɔəɛɪʊʌɜ]/.test(ipa)) {
    return { allowed: false, ipa: "", reason: "invalid-ipa-output" };
  }

  return { allowed: true, ipa, reason: "gated-g2p-ok" };
}

// Fast O(len) check for adjacent-transposition or single-deletion ASR typos against loaded dictMap
function isLikelyAsrTypo(word, dictMap) {
  // 1. Adjacent character transposition (e.g. "becuase" -> "because", "recieve" -> "receive", "teh" -> "the")
  for (let i = 0; i < word.length - 1; i++) {
    if (word[i] === word[i + 1]) continue;
    const swapped = word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2);
    if (dictMap.has(swapped)) return true;
  }
  // 2. Single missing vowel or doubled consonant (e.g. "messge" -> "message", "adress" -> "address", "speling" -> "spelling")
  const commonInsert = ["a", "e", "h", "i", "o", "u"];
  for (let i = 1; i < word.length; i++) {
    // Check doubling an existing consonant (adress -> address, commitee -> committee, speling -> spelling)
    const chHere = word[i];
    if (/[bcdfglmnprstz]/.test(chHere) && dictMap.has(word.slice(0, i) + chHere + word.slice(i))) {
      return true;
    }
    for (const ch of commonInsert) {
      const cand = word.slice(0, i) + ch + word.slice(i);
      if (dictMap.has(cand)) return true;
    }
  }
  // 3. Single vowel substitution (e.g. "grammer" -> "grammar", "devces", "latancy")
  const vowels = ["a", "e", "i", "o", "u"];
  for (let i = 1; i < word.length; i++) {
    if (!vowels.includes(word[i])) continue;
    for (const v of vowels) {
      if (v === word[i]) continue;
      if (dictMap.has(word.slice(0, i) + v + word.slice(i + 1))) return true;
    }
  }
  return false;
}
