import { defineProvider, providerChoices, providerConfig } from "../../core/constants.js";
import { getApi } from "../../platform/api.js";
import { googleProvider } from "./google.js";
import { createBingProvider } from "./bing.js";
import { mymemoryProvider } from "./mymemory.js";
import { createAIProvider } from "./ai-batch.js";

export function createTranslationProviderRegistry(api = getApi()) {
  const providers = new Map();

  function register(provider) {
    if (!provider || !provider.id || typeof provider.translateBatch !== "function") {
      throw new Error("Invalid translation provider");
    }
    if (provider.config && !providerConfig(provider.id)) defineProvider(provider.id, provider.config);
    providers.set(provider.id, provider);
    return provider;
  }

  function get(id) {
    return providers.get(id) || null;
  }

  function has(id) {
    return providers.has(id);
  }

  function listIds() {
    return Array.from(providers.keys());
  }

  register(googleProvider);
  register(createBingProvider(api));
  register(mymemoryProvider);
  for (const def of providerChoices()) {
    if (def.isAI && !has(def.id)) register(createAIProvider(def.id));
  }

  return { register, get, has, listIds };
}
