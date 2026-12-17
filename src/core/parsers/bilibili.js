import { clampOverlappingSubs } from "./timing.js";

export function parseBiliSubtitleJson(jsonData, cacheMap = null) {
  if (!jsonData || !Array.isArray(jsonData.body)) return [];
  const parsed = jsonData.body
    .filter((item) => typeof item?.content === "string")
    .map((item) => {
      const startMs = Math.round((Number(item.from) || 0) * 1000);
      const endMs = Math.max(startMs + 350, Math.round((Number(item.to) || (Number(item.from) || 0) + 2) * 1000));
      const text = (item.content || "").replace(/\s+/g, " ").trim();
      const cached = cacheMap ? cacheMap.get(text) : null;
      const trans = typeof cached === "string" ? cached : cached?.trans || "";
      const phonetic = typeof cached === "object" && cached ? cached.phonetic || "" : "";
      return { startMs, endMs, text, trans, phonetic };
    })
    .filter((c) => c.text)
    .sort((a, b) => a.startMs - b.startMs);
  return clampOverlappingSubs(parsed);
}
