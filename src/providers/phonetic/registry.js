import { createIpaDictLoader } from "./ipa-dict-loader.js";
import { createEnglishIpaProvider } from "./ipa-en-provider.js";
import { createRomanizationProvider } from "./romanization-provider.js";

export function createPhoneticProviderRegistry(api, options = {}) {
  const providers = new Map();
  const dictLoader = options.dictLoader || createIpaDictLoader(api, options);

  function register(provider) {
    if (!provider || !provider.id || typeof provider.supports !== "function" || typeof provider.fetchBatch !== "function") {
      throw new Error("Invalid phonetic provider: requires id, supports(), and fetchBatch()");
    }
    providers.set(provider.id, provider);
    return provider;
  }

  function get(id) {
    return providers.get(id) || null;
  }

  function list() {
    return Array.from(providers.values());
  }

  // Default providers:
  // 1. Romanization (all non-Latin scripts: CJK, Cyrillic, Thai, Arabic, Hindi, etc.)
  // 2. IPA for English (extensible: register additional ipa-fr, ipa-de, ipa-es, ipa-it providers here)
  register(createRomanizationProvider());
  register(createEnglishIpaProvider({ dictLoader }));

  function resolveForLine(text, sourceLang = "auto") {
    const clean = String(text || "").replace(/\n+/g, " ").trim();
    if (!clean) return null;
    for (const provider of providers.values()) {
      if (provider.supports(clean, sourceLang)) return provider;
    }
    return null;
  }

  async function fetchPhoneticsBatch(texts, sourceLang = "auto", targetLang = "en", batchOptions = {}) {
    if (!Array.isArray(texts) || texts.length === 0) return [];
    const out = new Array(texts.length).fill("");
    const groups = new Map(); // providerId -> { provider, indices: [], texts: [] }

    for (let i = 0; i < texts.length; i++) {
      const clean = String(texts[i] || "").replace(/\n+/g, " ").trim();
      if (!clean) continue;
      const provider = resolveForLine(clean, sourceLang);
      if (!provider) continue;
      let g = groups.get(provider.id);
      if (!g) {
        g = { provider, indices: [], texts: [] };
        groups.set(provider.id, g);
      }
      g.indices.push(i);
      g.texts.push(clean);
    }

    await Promise.all(
      Array.from(groups.values()).map(async ({ provider, indices, texts: groupTexts }) => {
        try {
          const details = [];
          const phs = await provider.fetchBatch(groupTexts, sourceLang, {
            ...batchOptions, details,
            targetLang
          });
          indices.forEach((origIdx, k) => {
            if (batchOptions.details) batchOptions.details[origIdx] = details[k];
            out[origIdx] = phs?.[k] || "";
          });
        } catch {}
      })
    );

    return out;
  }

  function clearCache() {
    dictLoader?.clearCache?.();
  }

  return {
    register,
    get,
    list,
    resolveForLine,
    fetchPhoneticsBatch,
    clearCache,
    dictLoader
  };
}
