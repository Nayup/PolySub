import { assessEnglishConfidence, normalizeLangCode } from "../../core/language.js";
import { transcribeEnglishSentenceSync } from "./ipa-en-context.js";

const MAX_ONLINE_OOV_PER_BATCH = 2;
const BRITISH_REGION_RE = /^en-(?:gb|uk|au|nz|ie)$/i;

export function resolveEnglishIpaAccent(sourceLang = "auto", preferredAccent = "auto") {
  if (preferredAccent === "en-GB") return "en-GB";
  if (preferredAccent === "en-US") return "en-US";
  const cleanLang = String(sourceLang || "").trim().replace(/_/g, "-");
  if (BRITISH_REGION_RE.test(cleanLang)) return "en-GB";
  return "en-US";
}

function createCompositeLookupView(dictMap, dictLoader, langCode) {
  return {
    get size() {
      return dictMap ? dictMap.size : 0;
    },
    has(w) {
      if (dictMap && dictMap.has(w)) return true;
      return !!(dictLoader && typeof dictLoader.getOovCached === "function" && dictLoader.getOovCached(langCode, w));
    },
    get(w) {
      if (dictMap && dictMap.has(w)) return dictMap.get(w);
      if (dictLoader && typeof dictLoader.getOovCached === "function") {
        return dictLoader.getOovCached(langCode, w) || undefined;
      }
      return undefined;
    }
  };
}

export function createEnglishIpaProvider({ dictLoader } = {}) {
  return {
    id: "ipa-en",
    type: "ipa",
    languages: ["en", "en-US", "en-GB"],

    supports(text, lang = "auto") {
      return assessEnglishConfidence(text, lang).isEnglish;
    },

    async fetchBatch(texts, lang = "en", options = {}) {
      if (!Array.isArray(texts) || texts.length === 0) return [];
      const requestedAccent = resolveEnglishIpaAccent(lang, options.ipaAccent || "auto");
      let effectiveAccent = requestedAccent;
      let dictKey = effectiveAccent === "en-GB" ? "en-gb" : "en";
      let dictMap = dictLoader ? await dictLoader.loadLanguageDict(dictKey) : null;

      // Explicit batch-level fallback: if en-GB dict is unavailable, switch the ENTIRE batch cleanly
      // to en-US so a sentence NEVER mixes US and UK IPA tokens!
      if (effectiveAccent === "en-GB" && (!dictMap || dictMap.size === 0) && dictLoader) {
        const usFallback = await dictLoader.loadLanguageDict("en");
        if (usFallback && usFallback.size > 0) {
          effectiveAccent = "en-US";
          dictKey = "en";
          dictMap = usFallback;
        }
      }

      const lookupView = createCompositeLookupView(dictMap, dictLoader, dictKey);
      const oovWords = new Set();
      const normLang = normalizeLangCode(lang);

      const eligible = texts.map((line) => {
        if (normLang === "en") return true;
        return assessEnglishConfidence(line, lang, lookupView).isEnglish;
      });

      function transcribe(collector) {
        return texts.map((line, i) => {
          if (!eligible[i]) return "";
          const sources = [];
          const result = transcribeEnglishSentenceSync(line, lookupView, collector, effectiveAccent, sources);
          if (options.details) options.details[i] = { requested: requestedAccent, accent: effectiveAccent, sources };
          return result;
        });
      }
      let results = transcribe(effectiveAccent === "en-US" ? oovWords : null);

      // Online OOV enrichment is US-only (to avoid injecting US pronunciations into British RP sentences)
      if (
        effectiveAccent === "en-US" &&
        oovWords.size > 0 &&
        dictLoader &&
        typeof dictLoader.lookupOnlineOovEn === "function" &&
        options.allowOnlineOov !== false &&
        dictMap &&
        dictMap.size > 0
      ) {
        const candidates = Array.from(oovWords).slice(0, MAX_ONLINE_OOV_PER_BATCH);
        const fetched = await Promise.all(
          candidates.map(async (w) => [w, await dictLoader.lookupOnlineOovEn(w, options.signal)])
        );
        const enrichedAny = fetched.some(([, ipa]) => !!ipa);
        if (enrichedAny) {
          results = transcribe(null);
        }
      }

      return results;
    }
  };
}
