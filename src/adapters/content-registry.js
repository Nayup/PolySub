import { createYoutubeContentAdapter } from "./youtube/content-adapter.js";
import { createBilibiliContentAdapter } from "./bilibili/content-adapter.js";

export function createContentAdapterRegistry() {
  const factories = [createYoutubeContentAdapter, createBilibiliContentAdapter];
  return {
    register(factory) {
      factories.push(factory);
    },
    resolve(loc = window.location) {
      for (const make of factories) {
        const adapter = make();
        if (adapter.matches(loc)) return adapter;
      }
      return null;
    }
  };
}

export function resolveContentAdapter(loc = window.location) {
  return createContentAdapterRegistry().resolve(loc);
}
