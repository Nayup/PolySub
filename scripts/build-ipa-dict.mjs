import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "assets", "ipa");

const IPA_US_URL = "https://raw.githubusercontent.com/open-dict-data/ipa-dict/972cd67dd5f96bc5660e28070cde26e3928abcd7/data/en_US.txt";
const IPA_UK_URL = "https://raw.githubusercontent.com/open-dict-data/ipa-dict/972cd67dd5f96bc5660e28070cde26e3928abcd7/data/en_UK.txt";
const FREQ_URL = "https://raw.githubusercontent.com/hermitdave/FrequencyWords/525f9b560de45753a5ea01069454e72e9aa541c6/content/2018/en/en_50k.txt";

// Normalize narrow CMU/ipa-dict General American transcription into crisp learner-friendly IPA
export function normalizeLearnerEnIpa(rawIpa) {
  let s = String(rawIpa || "").trim().replace(/^\/|\/$/g, "");
  if (!s) return "";

  // Standard readable glyphs across all OS fonts (Windows Segoe UI, Roboto, Arial, SF Pro)
  s = s
    .replace(/ɹ/g, "r")
    .replace(/ɫ/g, "l")
    .replace(/ɝ/g, "ɜr")
    .replace(/ɚ/g, "ər")
    .replace(/ɡ/g, "ɡ");

  // Remove redundant primary stress mark on single-syllable words
  const vowelClusters = s.match(/[aeiouæɑɔəɛɪʊʌɜ]+/g) || [];
  if (vowelClusters.length <= 1) {
    s = s.replace(/ˈ/g, "");
  }
  return s;
}

// Select the most standard modern General American variant from comma-separated CMU/ipa-dict entries.
// Avoids archaic hw- ("what" -> hwət), dropped final -d ("around" -> ɜrˈaʊn), and dropped medial -t ("twenty" -> ˈtwɛni).
function pickBestUsVariant(word, rawLineVariants) {
  const candidates = rawLineVariants.split(",").map(normalizeLearnerEnIpa).filter(Boolean);
  if (candidates.length === 0) return "";

  const scoreVariant = (ipa, idx) => {
    let score = -idx * 2; // slight preference for earlier CMU order when tied
    // Penalize archaic voiceless labiovelar /hw/ on wh- words (prefer modern GenAm /w/)
    if (word.startsWith("wh") && /^ˈ?hw/.test(ipa)) score -= 40;
    // Prefer preserving final /d/ or /t/ when spelling ends in nd/ld/nt/n't (e.g. "around" -> ɜrˈaʊnd, "don't" -> doʊnt)
    if (/(?:nd|ld)$/.test(word) && ipa.endsWith("d")) score += 25;
    if (/n'?t$/.test(word) && ipa.endsWith("t")) score += 20;
    // Prefer preserving /nt/ in "-nty" ("twenty" -> ˈtwɛnti over ˈtwɛni)
    if (/nty$/.test(word) && ipa.includes("nt")) score += 15;
    return score;
  };

  let best = candidates[0];
  let bestScore = scoreVariant(best, 0);
  for (let i = 1; i < candidates.length; i++) {
    const s = scoreVariant(candidates[i], i);
    if (s > bestScore) {
      bestScore = s;
      best = candidates[i];
    }
  }

  // If all CMU variants of a wh- word start with archaic /hw/ (e.g. single-variant entries), normalize hw -> w
  if (word.startsWith("wh") && /^ˈ?hw/.test(best)) {
    best = best.replace(/^(ˈ?)hw/, "$1w");
  }
  // Fix CMUdict's awkward syllable split for "youtube"
  if (word === "youtube" && best === "ˈjutˌjub") {
    best = "ˈjuˌtub";
  }
  return best;
}

// Essential contractions and subtitle vocabulary guaranteed to be included
const ESSENTIAL_EXTRAS = [
  "i'm", "i've", "i'll", "i'd", "you're", "you've", "you'll", "you'd",
  "he's", "he'll", "he'd", "she's", "she'll", "she'd", "it's", "it'll", "it'd",
  "we're", "we've", "we'll", "we'd", "they're", "they've", "they'll", "they'd",
  "that's", "there's", "here's", "what's", "who's", "where's", "when's", "why's", "how's",
  "isn't", "aren't", "wasn't", "weren't", "don't", "doesn't", "didn't",
  "can't", "couldn't", "won't", "wouldn't", "shouldn't", "mustn't",
  "haven't", "hasn't", "hadn't", "let's", "ain't", "y'all", "gonna", "wanna", "gotta", "kinda", "sorta",
  "youtube", "bilibili", "podcast", "smartphone", "wifi", "online", "offline", "download", "upload", "subtitle", "subtitles"
];

const LEGAL_UK_ONSETS_3 = new Set(["spl", "spr", "str", "skr", "skw", "spj", "stj", "skj"]);
const LEGAL_UK_ONSETS_2 = new Set([
  "tʃ", "dʒ",
  "pl", "pr", "pj", "bl", "br", "bj", "tr", "tw", "tj", "dr", "dw", "dj",
  "kl", "kr", "kw", "kj", "ɡl", "ɡr", "ɡw", "fl", "fr", "fj", "vj",
  "θr", "θw", "θj", "ʃr", "sp", "st", "sk", "sf", "sm", "sn", "sl", "sw", "sj",
  "mj", "nj", "lj", "hj", "tʃr", "dʒr"
]);

export function shiftPreVocalicStressToOnset(ipa) {
  // eSpeak-NG en_UK.txt places ˈ / ˌ immediately before the stressed vowel (e.g. wˈɔːtə, təmˈɑːtəʊ, kəmpjˈuːtə).
  // Shift each stress mark left across the maximal valid English syllable onset (Cambridge/Oxford IPA convention).
  return ipa.replace(/([pbtdkɡfvθðszʃʒhmnŋlrwj]+)([ˈˌ])(?=[aeiouæɑɒɔəɛɪʊʌɜ])/g, (match, cons, mark, offset) => {
    if (offset === 0) return mark + cons;
    if (cons.length >= 3 && LEGAL_UK_ONSETS_3.has(cons.slice(-3))) {
      return cons.slice(0, -3) + mark + cons.slice(-3);
    }
    if (cons.length >= 2 && LEGAL_UK_ONSETS_2.has(cons.slice(-2))) {
      return cons.slice(0, -2) + mark + cons.slice(-2);
    }
    const last1 = cons.slice(-1);
    if (last1 !== "ŋ") {
      return cons.slice(0, -1) + mark + last1;
    }
    return cons + mark;
  });
}

export function normalizeLearnerUkIpa(rawIpa) {
  let s = String(rawIpa || "").trim().replace(/^\/|\/$/g, "");
  if (!s) return "";
  s = s
    .replace(/ɹ/g, "r")
    .replace(/ɫ/g, "l")
    .replace(/ɐ/g, "ə")
    .replace(/g/g, "ɡ");
  s = shiftPreVocalicStressToOnset(s);
  const vowelClusters = s.match(/[aeiouæɑɒɔəɛɪʊʌɜ]+/g) || [];
  if (vowelClusters.length <= 1) {
    s = s.replace(/ˈ/g, "");
  }
  return s;
}

// Essential British RP function words & contractions missing from en_UK.txt
const ESSENTIAL_UK_EXTRAS = {
  no: "nəʊ",
  yes: "jɛs",
  the: "ðə",
  a: "ə",
  an: "ən",
  to: "tuː",
  of: "ɒv",
  and: "ænd",
  or: "ɔː",
  for: "fɔː",
  from: "frɒm",
  are: "ɑː",
  were: "wɜː",
  here: "hɪə",
  there: "ðeə",
  where: "weə",
  "i'm": "aɪm", "i've": "aɪv", "i'll": "aɪl", "i'd": "aɪd",
  "you're": "jɔː", "you've": "juːv", "you'll": "juːl", "you'd": "juːd",
  "he's": "hiːz", "he'll": "hiːl", "he'd": "hiːd",
  "she's": "ʃiːz", "she'll": "ʃiːl", "she'd": "ʃiːd",
  "it's": "ɪts", "it'll": "ˈɪtəl",
  "we're": "wɪə", "we've": "wiːv", "we'll": "wiːl", "we'd": "wiːd",
  "they're": "ðeə", "they've": "ðeɪv", "they'll": "ðeɪl", "they'd": "ðeɪd",
  "that's": "ðæts", "there's": "ðeəz", "here's": "hɪəz", "what's": "wɒts", "who's": "huːz",
  "isn't": "ˈɪzənt", "aren't": "ɑːnt", "wasn't": "ˈwɒzənt", "weren't": "wɜːnt",
  "don't": "dəʊnt", "doesn't": "ˈdʌzənt", "didn't": "ˈdɪdənt",
  "can't": "kɑːnt", "couldn't": "ˈkʊdənt", "won't": "wəʊnt", "wouldn't": "ˈwʊdənt", "shouldn't": "ˈʃʊdənt",
  "haven't": "ˈhævənt", "hasn't": "ˈhæzənt", "hadn't": "ˈhædənt", "let's": "lɛts",
  "would've": "ˈwʊdəv", "could've": "ˈkʊdəv", "should've": "ˈʃʊdəv",
  "shouldn't've": "ˈʃʊdəntəv", "couldn't've": "ˈkʊdəntəv", "wouldn't've": "ˈwʊdəntəv",
  gonna: "ˈɡɒnə", wanna: "ˈwɒnə", gotta: "ˈɡɒtə", kinda: "ˈkaɪndə", sorta: "ˈsɔːtə",
  youtube: "ˈjuːtjuːb"
};

function writeGzippedDict(filename, pickedMap) {
  const sorted = Array.from(pickedMap.entries()).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const tsv = sorted.map(([w, ipa]) => `${w}\t${ipa}`).join("\n") + "\n";
  const gz = zlib.gzipSync(Buffer.from(tsv, "utf8"), { level: 9 });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const outPath = path.join(OUT_DIR, filename);
  if (process.argv.includes("--verify")) {
    const bundled = zlib.gunzipSync(fs.readFileSync(outPath));
    if (!bundled.equals(Buffer.from(tsv))) throw new Error("Dictionary content mismatch: " + filename);
    console.log("Verified TSV", filename, createHash("sha256").update(bundled).digest("hex"));
    return;
  }
  fs.writeFileSync(outPath, gz);
  console.log(
    `[build-ipa-dict] Wrote ${outPath}: entries=${sorted.length}, raw=${(tsv.length / 1024).toFixed(1)} KB, gz=${(gz.length / 1024).toFixed(1)} KB`
  );
}

async function main() {
  console.log("[build-ipa-dict] Downloading en_US, en_UK IPA dicts & OpenSubtitles frequency list...");
  async function verifiedText(url, sha256) {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error("HTTP " + response.status + " " + url);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Error("Source mismatch: " + url);
    return bytes.toString("utf8");
  }
  const [usTxt, ukTxt, freqTxt] = await Promise.all([
    verifiedText(IPA_US_URL, "2af6f154a5c363275f052d1f85acedef38ed185ca9745aa4314be77f6b70de67"),
    verifiedText(IPA_UK_URL, "221394caef0cf723b4f2df81a98ac33191293257b88aed5b1fb89466d3a0dc77"),
    verifiedText(FREQ_URL, "5351ff405b1126ef555791dd4d9798a48e3e9a501a9fc481a9da957752cfb458")
  ]);
  const freqWords = freqTxt
    .split(/\r?\n/)
    .map((l) => l.split(/\s+/)[0]?.trim().toLowerCase())
    .filter(Boolean);

  // 1. Build en-US (General American)
  const fullUs = new Map();
  for (const line of usTxt.split(/\r?\n/)) {
    const tab = line.indexOf("\t");
    if (tab <= 0) continue;
    const word = line.slice(0, tab).trim().toLowerCase();
    const norm = pickBestUsVariant(word, line.slice(tab + 1));
    if (word && norm && !fullUs.has(word)) fullUs.set(word, norm);
  }
  const pickedUs = new Map();
  for (const word of freqWords) {
    if (!pickedUs.has(word) && fullUs.has(word)) pickedUs.set(word, fullUs.get(word));
  }
  for (const w of ESSENTIAL_EXTRAS) {
    if (!pickedUs.has(w) && fullUs.has(w)) pickedUs.set(w, fullUs.get(w));
  }
  writeGzippedDict("ipa-en.tsv.gz", pickedUs);

  // 2. Build en-GB (British RP)
  const fullUk = new Map();
  for (const line of ukTxt.split(/\r?\n/)) {
    const tab = line.indexOf("\t");
    if (tab <= 0) continue;
    const word = line.slice(0, tab).trim().toLowerCase();
    const firstVar = line.slice(tab + 1).split(",")[0];
    const norm = normalizeLearnerUkIpa(firstVar);
    if (word && norm && !fullUk.has(word)) fullUk.set(word, norm);
  }
  const pickedUk = new Map();
  for (const word of freqWords) {
    if (!pickedUk.has(word) && fullUk.has(word)) pickedUk.set(word, fullUk.get(word));
  }
  for (const [w, ipa] of Object.entries(ESSENTIAL_UK_EXTRAS)) {
    if (!pickedUk.has(w)) pickedUk.set(w, ipa);
  }
  writeGzippedDict("ipa-en-gb.tsv.gz", pickedUk);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[build-ipa-dict] Failed:", err);
    process.exit(1);
  });
}
