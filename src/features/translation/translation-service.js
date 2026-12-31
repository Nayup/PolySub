import { withRequestBudget } from "../../providers/http.js";
import { restrictCloud, LANG_NAMES, providerConfig, validateProviderSettings } from "../../core/constants.js";
import { detectTextMatchesTarget, isSameLanguage } from "../../core/language.js";
import { buildTranslationCacheKey, dedupeBatchTexts, getFallbackChain, translationText } from "../../core/translator-utils.js";
import { TRANS_CACHE_TTL_MS } from "../../platform/idb-cache.js";
import { requireProviderPermission } from "../../platform/permissions.js";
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
    await requireProviderPermission(providerId, settings, api);
    settings.signal?.throwIfAborted();
    const provider = providerRegistry.get(providerId);
    if (!provider) throw new Error("Unknown translation provider");
    const source = normalizeProviderSourceLang(sl);
    if (source === "auto" && providerConfig(providerId)?.supportsAuto === false) {
      throw new Error(providerId + " requires a source language (auto unsupported)");
    }
    return await provider.translateBatch(texts, source, tl, settings);
  }

  // Reserve each line before the first IndexedDB read. A later forced refresh
  // owns the cache write, even when the original request finishes last.
  const pending = new Map();

  async function loadRows(rows, field, settings, forceRefresh, fetchRows) {
    const owns = (row) => pending.get(row.key) === row;
    try {
      const hits = forceRefresh ? new Map() :
        await cacheStore.idbGetMany("translations", rows.map((r) => r.key), TRANS_CACHE_TTL_MS);
      settings.signal?.throwIfAborted();
      const missing = [];
      for (const row of rows) {
        const hit = hits.get(row.key);
        if (!translationText(hit?.[field])) {
          missing.push(row);
          continue;
        }
        row.value = hit;
        if (owns(row)) cacheStore.l1Set(cacheStore.l1TransCache, row.key, hit);
      }
      if (!missing.length) return;
      const { values, fallbackIds, error, details } = await fetchRows(missing.map((r) => r.text));
      settings.signal?.throwIfAborted();
      const records = [];
      missing.forEach((row, i) => {
        const value = translationText(values[i]);
        const fallbackUsed = fallbackIds?.[i];
        row.value = { [field]: value, detail: details?.[i], fallbackUsed, error: value ? null : error };
        if (!value || fallbackUsed || (row.value.detail && row.value.detail.accent !== row.value.detail.requested) || !owns(row)) return;
        cacheStore.l1Set(cacheStore.l1TransCache, row.key, row.value);
        records.push({ k: row.key, [field]: value, detail: row.value.detail, ts: Date.now() });
      });
      if (records.length) cacheStore.idbPutMany("translations", records, 12000).catch(() => {});
    } finally {
      for (const row of rows) if (owns(row)) pending.delete(row.key);
    }
  }

  async function cachedRows(texts, keyFor, field, settings, forceRefresh, fetchRows) {
    const { uniqueTexts, indexMap } = dedupeBatchTexts(texts);
    const fresh = [];
    const rows = uniqueTexts.map((text) => {
      const key = keyFor(text);
      if (!forceRefresh) {
        const active = pending.get(key);
        if (active && active.signal === settings.generation) return active;
        const hit = cacheStore.l1TransCache.get(key);
        if (translationText(hit?.[field])) return { value: hit };
      }
      const row = { text, key, signal: settings.generation };
      pending.set(key, row);
      fresh.push(row);
      return row;
    });
    if (fresh.length) {
      const work = loadRows(fresh, field, settings, forceRefresh, fetchRows);
      for (const row of fresh) row.work = work;
    }
    await Promise.all(rows.map((row) => row.work));
    return indexMap.map((i) => rows[i].value);
  }

  async function translateWithFallback(provider, texts, sl, tl, settings) {
    const values = texts.map(() => "");
    const fallbackIds = texts.map(() => null);
    let pendingIndices = texts.map((_, i) => i);
    let primaryError;
    for (const id of [provider, ...getFallbackChain(provider, restrictCloud(settings) ? "none" : settings.fallbackProvider)]) {
      if (!pendingIndices.length) break;
      try {
        const translated = await runProviderBatch(id, pendingIndices.map((i) => texts[i]), sl, tl, settings);
        if (!Array.isArray(translated) || translated.length !== pendingIndices.length) {
          throw new Error("Translation count mismatch");
        }
        pendingIndices.forEach((index, k) => {
          values[index] = translationText(translated[k]);
          if (values[index] && id !== provider) fallbackIds[index] = id;
        });
        pendingIndices = pendingIndices.filter((index) => !values[index]);
        if (pendingIndices.length && id === provider) primaryError = new Error("Missing or invalid translation");
      } catch (err) {
        settings.signal?.throwIfAborted();
        if (id === provider) {
          primaryError = err;
          if (err.code === "PERMISSION_REQUIRED") break;
        }
      }
    }
    return { values, fallbackIds, error: primaryError };
  }

  function runBatchTranslate(texts, sl, tl, settings, options = {}) {
    return withRequestBudget(settings.signal, signal =>
      runBatch(texts, sl, tl, { ...settings, generation: settings.signal, signal }, options));
  }

  async function runBatch(texts, sl, tl, settings, options) {
    const provider = settings.provider || "google";
    const needTranslation = options.needTranslation !== false;
    const needPhonetic = options.needPhonetic ?? !!settings.showPhonetic;
    const ipaAccent = options.ipaAccent || "auto";
    const lines = texts.map((text) => String(text || "").trim());
    const translations = lines.map(() => "");
    const phoneticDetails = [];
    const phonetics = lines.map(() => "");
    const sameLang = isSameLanguage(sl, tl);
    const skipReasons = lines.map((line) => {
      if (!line) return "empty";
      if (sameLang) return "same-language";
      if (!/[\p{L}\p{N}]/u.test(line)) return "symbols";
      if (sl === "auto" && detectTextMatchesTarget(line, tl)) return "target-language";
      return null;
    });
    const skipped = skipReasons.map(Boolean);
    const phoneticStatus = lines.map((line) => {
      if (!needPhonetic) return "off";
      if (restrictCloud(settings) && phoneticRegistry?.resolveForLine?.(line, sl)?.type !== "ipa") return "unsupported";
      if (!line || (phoneticRegistry?.resolveForLine && !phoneticRegistry.resolveForLine(line, sl))) return "unsupported";
      return "retry";
    });
    let fallbackUsed = null;
    let translationError = null;

    async function fillTranslations() {
      if (!needTranslation) return;
      validateProviderSettings(settings);
      const list = lines.filter((_, i) => !skipped[i]);
      const batchSettings = options.context ? { ...settings, batchContext: options.context } : settings;
      const rows = await cachedRows(list,
        (text) => buildTranslationCacheKey(provider, settings, sl, tl, text),
        "tr", batchSettings, options.forceRefresh,
        (batch) => translateWithFallback(provider, batch, sl, tl, batchSettings));
      let j = 0;
      skipped.forEach((skip, i) => {
        if (skip) return;
        const row = rows[j++];
        translations[i] = row.tr;
        if (row.fallbackUsed) fallbackUsed = row.fallbackUsed;
        if (row.error) translationError = row.error.message;
      });
      if (translationError && !translations.some(Boolean) && !skipped.some(Boolean)) throw rows.find((r) => r.error).error;
    }

    async function fillPhonetics() {
      if (!needPhonetic) return;
      const details = [];
      const list = lines.filter((_, i) => phoneticStatus[i] === "retry");
      const rows = await cachedRows(list,
        (text) => buildTranslationCacheKey(provider, settings, sl, tl, text, true, ipaAccent),
        "ph", settings, options.forceRefresh,
        async (batch) => ({ details, values: await runPhoneticsBatch(batch, sl, tl, { details,
          ipaAccent, signal: settings.signal, allowOnlineOov: !restrictCloud(settings) && (options.allowOnlineOov ?? needTranslation)
        }) }));
      let j = 0;
      phoneticStatus.forEach((status, i) => {
        if (status !== "retry") return;
        phoneticDetails[i] = rows[j].detail;
        phonetics[i] = rows[j++].ph;
        if (phonetics[i]) {
          // Keep the provider API slash-delimited. In the UI only wrap actual IPA.
          if (phoneticDetails[i] && /[⟨≈]/.test(phonetics[i])) {
            phonetics[i] = phonetics[i].slice(1, -1).split(/(⟨[^⟩]*⟩|≈\S+)/u)
              .map((part, k) => k % 2 || !part.trim() ? part : part.replace(/\S.*\S|\S/u, "/$&/")).join("");
          }
          phoneticStatus[i] = "ready";
        }
      });
    }

    settings.signal?.throwIfAborted();
    await Promise.all([
      fillTranslations().catch((error) => {
        if (!needPhonetic) throw error;
        translationError = error.message || String(error);
      }),
      // A failed romanization stays retryable without losing a successful translation.
      fillPhonetics().catch(() => {})
    ]);
    settings.signal?.throwIfAborted();
    const translationStatus = translations.map((value, i) =>
      !needTranslation ? "off" : skipped[i] ? "skipped" : value ? "ready" : "error");
    return { translations, phonetics, phoneticDetails, skipped, skipReasons, translationStatus, phoneticStatus, fallbackUsed, translationError };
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
    if (restrictCloud(settings)) {
      const [translation] = await runProviderBatch(settings.provider, [text], sl, tl, settings);
      if (!translationText(translation)) throw new Error("Local translation unavailable");
      return { translation, detectedLang: sl, dictEntries: [], examples: [], phonetic: "", aiContextNote: "" };
    }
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
    const isAI = providerConfig(settings.provider)?.isAI;
    if (isAI) {
      try {
        const langName = LANG_NAMES[tl] || tl;
        const contextPart = contextSentence
          ? ` trong câu phụ đề: "${contextSentence}".`
          : ".";
        const prompt = `Với từ/cụm từ "${text}"${contextPart}
Hãy trả về DUY NHẤT một JSON object hợp lệ (không markdown) theo định dạng:
{"note": "Giải thích ngắn gọn 1-2 câu bằng ${langName} về nghĩa/sắc thái của từ", "examples": [{"orig": "Câu ví dụ tự nhiên 1 dùng từ này (ngôn ngữ gốc)", "trans": "Bản dịch câu 1 sang ${langName}"}, {"orig": "Câu ví dụ tự nhiên 2 dùng từ này (ngôn ngữ gốc)", "trans": "Bản dịch câu 2 sang ${langName}"}]}`;
        await requireProviderPermission(settings.provider, settings, api);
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

  return {
    runBatchTranslate,
    lookupWord: (text, sl, tl, settings, ...args) => withRequestBudget(settings.signal, signal =>
      lookupWord(text, sl, tl, { ...settings, signal }, ...args))
  };
}
