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
    providers.set(provider.id, provider);
    return provider;
  }

  function get(id) {
    return providers.get(id) || providers.get("google") || null;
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
  register(createAIProvider("gemini"));
  register(createAIProvider("groq"));
  register(createAIProvider("ollama"));
  register(createAIProvider("custom"));

  return { register, get, has, listIds };
}
