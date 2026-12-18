import { maskSpeakerMarkers } from "./speaker-markers.js";
import { clampOverlappingSubs, parseMediaTime } from "./timing.js";

export function parseBiliSubtitleJson(jsonData, cacheMap = null) {
  if (!jsonData || !Array.isArray(jsonData.body)) return [];
  const parsed = jsonData.body
    .filter((item) => typeof item?.content === "string")
    .map((item) => {
      const startMs = parseMediaTime(item.from, 1000);
      const endMs = parseMediaTime(item.to, 1000);
      const text = maskSpeakerMarkers(item.content).replace(/\s+/g, " ").trim();
      const cached = cacheMap ? cacheMap.get(text) : null;
      const trans = typeof cached === "string" ? cached : cached?.trans || "";
      const phonetic = typeof cached === "object" && cached ? cached.phonetic || "" : "";
      return { startMs, endMs, text, trans, phonetic };
    })
    .filter((c) => c.text);
  return clampOverlappingSubs(parsed);
}
