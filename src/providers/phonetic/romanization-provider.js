import { needsPhoneticRomanization } from "../../core/language.js";
import { fetchPhoneticsBatch as fetchGoogleRomanizationBatch } from "../translation/google.js";

export function createRomanizationProvider() {
  return {
    id: "google-romanization",
    type: "romanization",
    languages: ["*non-latin"],

    supports(text, lang = "auto") {
      return needsPhoneticRomanization(text, lang);
    },

    async fetchBatch(texts, sourceLang = "auto", options = {}) {
      return await fetchGoogleRomanizationBatch(texts, sourceLang, options.targetLang || "en", options.signal);
    }
  };
}
