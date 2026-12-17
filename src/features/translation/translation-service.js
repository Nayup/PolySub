import { LANG_NAMES, getRequiredOriginsForProvider } from "../../core/constants.js";
import { detectTextMatchesTarget, isSameLanguage } from "../../core/language.js";
import { buildTranslationCacheKey, dedupeBatchTexts, getFallbackChain } from "../../core/translator-utils.js";
import { TRANS_CACHE_TTL_MS } from "../../platform/idb-cache.js";
import { hasOriginsPermission } from "../../platform/permissions.js";
import { fetchPhoneticsBatch, translateGoogleSingle } from "../../providers/translation/google.js";
import { fetchMultilingualExamples } from "../../providers/translation/examples.js";
import { runAIText } from "../../providers/translation/ai-batch.js";

export function createTranslationService({ cacheStore, providerRegistry, phoneticRegistry = null, api }) {
  async function runPhoneticsBatch(list, sl, tl, opts = {}) {
    if (phoneticRegistry && typeof phoneticRegistry.fetchPhoneticsBatch === "function") {
      return await phoneticRegistry.fetchPhoneticsBatch(list, sl, tl, opts);
    }
    return await fetchPhoneticsBatch(list, sl, tl, opts.signal);
  }
  function normalizeProviderSourceLang(sl) {
    const raw = String(sl || "auto").trim();
    if (/^en[-_]/i.test(raw)) return "en";
    return raw || "auto";
  }

  async function runProviderBatch(providerId, texts, sl, tl, settings) {
    settings.signal?.throwIfAborted();
    const provider = providerRegistry.get(providerId);
    return await provider.translateBatch(texts, normalizeProviderSourceLang(sl), tl, settings);
  }

  async function runBatchTranslate(texts, sl, tl, settings, options = {}) {
    const provider = settings.provider || "google";
    const forceRefresh = !!options.forceRefresh;
    const needPhonetic = options.needPhonetic !== undefined ? !!options.needPhonetic : !!settings.showPhonetic;
    const ipaAccent = options.ipaAccent || "auto";
    const results = new Array(texts.length).fill("");
    const phonetics = new Array(texts.length).fill("");
    const skipped = new Array(texts.length).fill(false);

    if (texts.length === 0) {
      return { translations: results, phonetics, skipped, fallbackUsed: null };
    }

    const wholeSameLang = isSameLanguage(sl, tl);
    const candidateIndices = [];
    const candidateKeys = [];

    for (let idx = 0; idx < texts.length; idx++) {
      const t = String(texts[idx] || "").trim();
      if (!t || wholeSameLang || (sl === "auto" && detectTextMatchesTarget(t, tl))) {
        skipped[idx] = true;
        continue;
      }
      candidateIndices.push(idx);
      candidateKeys.push(buildTranslationCacheKey(provider, settings, sl, tl, t, needPhonetic, ipaAccent));
    }

    const missingIndices = [];
    const missingTexts = [];
    const missingKeys = [];

    if (!forceRefresh && candidateIndices.length > 0) {
      const idbLookupKeys = [];
      const idbLookupPos = [];
      candidateIndices.forEach((origIdx, k) => {
        const cacheKey = candidateKeys[k];
        if (cacheStore.l1TransCache.has(cacheKey)) {
          const cached = cacheStore.l1TransCache.get(cacheKey);
          results[origIdx] = cached.tr || "";
          phonetics[origIdx] = cached.ph || "";
        } else {
          idbLookupKeys.push(cacheKey);
          idbLookupPos.push(k);
        }
      });

      const idbHits = await cacheStore.idbGetMany("translations", idbLookupKeys, TRANS_CACHE_TTL_MS);
      idbLookupPos.forEach((k) => {
        const origIdx = candidateIndices[k];
        const cacheKey = candidateKeys[k];
        const hit = idbHits.get(cacheKey);
        if (hit && hit.tr) {
          cacheStore.l1Set(cacheStore.l1TransCache, cacheKey, { tr: hit.tr, ph: hit.ph || "" });
          results[origIdx] = hit.tr;
          phonetics[origIdx] = hit.ph || "";
        } else {
          missingIndices.push(origIdx);
          missingTexts.push(String(texts[origIdx] || "").trim());
          missingKeys.push(cacheKey);
        }
      });
    } else {
      candidateIndices.forEach((origIdx, k) => {
        missingIndices.push(origIdx);
        missingTexts.push(String(texts[origIdx] || "").trim());
        missingKeys.push(candidateKeys[k]);
      });
    }

    let fallbackUsed = null;
    if (missingTexts.length > 0) {
      const { uniqueTexts, indexMap } = dedupeBatchTexts(missingTexts);

      let uniqueTranslated = null;
      let primaryErr = null;
      try {
        uniqueTranslated = await runProviderBatch(provider, uniqueTexts, sl, tl, settings);
      } catch (err) {
        settings.signal?.throwIfAborted();
        primaryErr = err;
        const fallbacks = getFallbackChain(provider, settings.fallbackProvider);
        for (const fb of fallbacks) {
          const reqOrigins = getRequiredOriginsForProvider(fb, settings);
          if (!(await hasOriginsPermission(reqOrigins, api))) continue;
          try {
            uniqueTranslated = await runProviderBatch(fb, uniqueTexts, sl, tl, settings);
            fallbackUsed = fb;
            break;
          } catch {}
        }
        if (!uniqueTranslated) throw primaryErr;
      }

      settings.signal?.throwIfAborted();
      let uniquePhonetics = new Array(uniqueTexts.length).fill("");
      if (needPhonetic) {
        uniquePhonetics = await runPhoneticsBatch(uniqueTexts, sl, tl, { ipaAccent, signal: settings.signal });
      }

      settings.signal?.throwIfAborted();
      const now = Date.now();
      const toPersist = [];
      missingIndices.forEach((origIdx, k) => {
        const uIdx = indexMap[k];
        const tr = uniqueTranslated[uIdx] || "";
        const ph = uniquePhonetics[uIdx] || "";
        results[origIdx] = tr;
        phonetics[origIdx] = ph;
        if (tr && !fallbackUsed) {
          const key = missingKeys[k];
          cacheStore.l1Set(cacheStore.l1TransCache, key, { tr, ph });
          toPersist.push({ k: key, tr, ph, ts: now });
        }
      });

      if (toPersist.length > 0) {
        cacheStore.idbPutMany("translations", toPersist, 12000).catch(() => {});
      }
    }

    if (needPhonetic) {
      const skippedIdx = [];
      const skippedTexts = [];
      for (let i = 0; i < texts.length; i++) {
        if (skipped[i] && texts[i] && !phonetics[i]) {
          skippedIdx.push(i);
          skippedTexts.push(texts[i]);
        }
      }
      if (skippedTexts.length > 0) {
        const phs = await runPhoneticsBatch(skippedTexts, sl, tl, { ipaAccent, signal: settings.signal });
        skippedIdx.forEach((origI, k) => {
          phonetics[origI] = phs[k] || "";
        });
      }
    }

    return { translations: results, phonetics, skipped, fallbackUsed };
  }

  function decodeBasicHtmlEntities(str) {
    return String(str || "")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">");
  }

  function extractGoogleExamples(data) {
    const rawHtmlList = [];
    if (Array.isArray(data?.[13]?.[0])) {
      for (const row of data[13][0]) {
        if (Array.isArray(row) && typeof row[0] === "string") rawHtmlList.push(row[0]);
      }
    }
    if (Array.isArray(data?.[12])) {
      for (const group of data[12]) {
        const defs = Array.isArray(group?.[1]) ? group[1] : [];
        for (const def of defs) {
          if (Array.isArray(def) && typeof def[2] === "string") rawHtmlList.push(def[2]);
        }
      }
    }

    const candidates = [];
    const seen = new Set();
    for (const rawHtml of rawHtmlList) {
      if (!rawHtml) continue;
      const clean = decodeBasicHtmlEntities(rawHtml.replace(/<[^>]+>/g, ""))
        .replace(/\s+/g, " ")
        .trim();
      if (!clean || clean.length > 180) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ orig: clean, trans: "" });
    }
    // Prefer full sentences (>= 4 words or >= 18 chars) over 2-word fragments when available
    candidates.sort((a, b) => {
      const aFull = a.orig.split(/\s+/).length >= 4 || a.orig.length >= 18 ? 1 : 0;
      const bFull = b.orig.split(/\s+/).length >= 4 || b.orig.length >= 18 ? 1 : 0;
      return bFull - aFull;
    });
    return candidates.slice(0, 2);
  }

  function parseAiLookupResponse(rawText) {
    const raw = String(rawText || "").trim();
    if (!raw) return { note: "", examples: [] };
    try {
      let cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
      const s = cleaned.indexOf("{");
      const e = cleaned.lastIndexOf("}");
      if (s !== -1 && e > s) cleaned = cleaned.slice(s, e + 1);
      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const note = typeof parsed.note === "string" ? parsed.note.trim() : "";
        const examples = Array.isArray(parsed.examples)
          ? parsed.examples
              .filter((ex) => ex && typeof ex.orig === "string" && ex.orig.trim())
              .slice(0, 2)
              .map((ex) => ({
                orig: ex.orig.trim().slice(0, 200),
                trans: typeof ex.trans === "string" ? ex.trans.trim().slice(0, 240) : ""
              }))
          : [];
        if (note || examples.length > 0) return { note, examples };
      }
    } catch {}
    return { note: raw, examples: [] };
  }

  async function lookupWord(text, sl, tl, settings, contextSentence = "", options = {}) {
    const ipaAccent = options.ipaAccent || "auto";
    const translateSl = normalizeProviderSourceLang(sl);
    let mainTranslation = "";
    let phonetic = "";
    let detectedLang = sl && sl !== "auto" ? sl : "";
    const dictEntries = [];
    let examples = [];

    try {
      const data = await translateGoogleSingle(text, translateSl, tl, true, false, settings.signal);
      if (Array.isArray(data?.[0])) {
        mainTranslation = data[0].map((item) => (Array.isArray(item) && item[0] ? item[0] : "")).join("").trim();
        const phonItem = data[0].find((item) => Array.isArray(item) && typeof item[3] === "string" && item[3].trim());
        if (phonItem) phonetic = phonItem[3].trim();
      }
      if (typeof data?.[2] === "string" && data[2].trim()) {
        detectedLang = data[2].trim();
      }
      if (Array.isArray(data?.[1])) {
        data[1].forEach((entry) => {
          if (Array.isArray(entry) && Array.isArray(entry[1]) && entry[1].length > 0) {
            dictEntries.push({ pos: entry[0] || "", terms: entry[1].slice(0, 4).join(", ") });
          }
        });
      }
      examples = extractGoogleExamples(data);

      // Google Translate omits dt=ex examples for sentence-cased / capitalized words (e.g. "Beautiful", "Running").
      // Retry in lowercase with resolved sourceLang so first-word-of-sentence lookups still get full examples.
      const lowerText = String(text || "").toLowerCase();
      if (examples.length === 0 && lowerText && lowerText !== text && !/^[A-Z0-9]{2,}$/.test(text)) {
        try {
          const lowerData = await translateGoogleSingle(lowerText, normalizeProviderSourceLang(detectedLang || sl), tl, true, false, settings.signal);
          examples = extractGoogleExamples(lowerData);
          if (dictEntries.length === 0 && Array.isArray(lowerData?.[1])) {
            lowerData[1].forEach((entry) => {
              if (Array.isArray(entry) && Array.isArray(entry[1]) && entry[1].length > 0) {
                dictEntries.push({ pos: entry[0] || "", terms: entry[1].slice(0, 4).join(", ") });
              }
            });
          }
          if (!phonetic && Array.isArray(lowerData?.[0])) {
            const phonItem = lowerData[0].find((item) => Array.isArray(item) && typeof item[3] === "string" && item[3].trim());
            if (phonItem) phonetic = phonItem[3].trim();
          }
        } catch {}
      }
    } catch {
      try {
        const simple = await translateGoogleSingle(text, translateSl, tl, false, false, settings.signal);
        if (Array.isArray(simple?.[0])) {
          mainTranslation = simple[0].map((item) => (Array.isArray(item) && item[0] ? item[0] : "")).join("").trim();
        }
        if (typeof simple?.[2] === "string" && simple[2].trim()) {
          detectedLang = simple[2].trim();
        }
      } catch {
        const bingRes = await runProviderBatch("microsoft", [text], sl, tl, settings);
        mainTranslation = bingRes[0] || "";
      }
    }

    if (!mainTranslation) throw new Error("Không nhận được bản dịch");

    let aiContextNote = "";
    const isAI = ["gemini", "groq", "ollama", "custom"].includes(settings.provider);
    if (isAI) {
      try {
        const langName = LANG_NAMES[tl] || tl;
        const contextPart = contextSentence
          ? ` trong câu phụ đề: "${contextSentence}".`
          : ".";
        const prompt = `Với từ/cụm từ "${text}"${contextPart}
Hãy trả về DUY NHẤT một JSON object hợp lệ (không markdown) theo định dạng:
{"note": "Giải thích ngắn gọn 1-2 câu bằng ${langName} về nghĩa/sắc thái của từ", "examples": [{"orig": "Câu ví dụ tự nhiên 1 dùng từ này (ngôn ngữ gốc)", "trans": "Bản dịch câu 1 sang ${langName}"}, {"orig": "Câu ví dụ tự nhiên 2 dùng từ này (ngôn ngữ gốc)", "trans": "Bản dịch câu 2 sang ${langName}"}]}`;
        const rawAi = await runAIText(prompt, settings, true);
        const parsedAi = parseAiLookupResponse(rawAi);
        aiContextNote = parsedAi.note;
        if (parsedAi.examples.length > 0) {
          examples = parsedAi.examples;
        }
      } catch (e) {
        if (contextSentence) aiContextNote = `(${e.message})`;
      }
    }

    // Fallback to multilingual dictionary/corpus examples (Japanese, Chinese, Korean, Thai, Portuguese, etc.)
    // when Google dt=ex/dt=md and AI returned no examples.
    if (examples.length === 0) {
      try {
        examples = await fetchMultilingualExamples(text, detectedLang || sl || "auto", settings.signal);
      } catch {}
    }

    // Translate untranslated examples into target language
    if (examples.length > 0 && examples.some((ex) => !ex.trans)) {
      try {
        const exTexts = examples.map((ex) => ex.orig);
        const exTrans = await runProviderBatch("google", exTexts, detectedLang || sl || "auto", tl, settings);
        if (Array.isArray(exTrans)) {
          examples = examples.map((ex, i) => ({
            orig: ex.orig,
            trans: ex.trans || exTrans[i] || ""
          }));
        }
      } catch {}
    }

    if (!phonetic && phoneticRegistry) {
      try {
        const phoneticLang =
          sl && detectedLang && sl.toLowerCase().startsWith(`${detectedLang.toLowerCase()}-`)
            ? sl
            : detectedLang || sl || "auto";
        const phs = await runPhoneticsBatch([text], phoneticLang, tl, {
          allowOnlineOov: false,
          signal: settings.signal,
          ipaAccent
        });
        if (phs?.[0]) phonetic = phs[0].replace(/^\/|\/$/g, "").trim();
      } catch {}
    }

    return {
      translation: mainTranslation,
      phonetic,
      dictEntries,
      aiContextNote,
      detectedLang,
      examples
    };
  }

  return { runBatchTranslate, lookupWord };
}
