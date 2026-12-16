import { createYoutubeMainHook } from "./youtube/main-hook.js";
import { createBilibiliMainHook } from "./bilibili/main-hook.js";

export function resolveMainAdapter(loc = window.location) {
  const candidates = [createYoutubeMainHook(), createBilibiliMainHook()];
  return candidates.find((a) => a.matches(loc)) || null;
}
