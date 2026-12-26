import { extractSpeakerSignals, maskSpeakerMarkers } from "./speaker-markers.js";
import { segmentSemanticCues } from "./sentence-segmenter.js";
import { clampOverlappingSubs, parseMediaTime } from "./timing.js";

export function parseBiliSubtitleJson(jsonData, cacheMap = null, options = {}) {
  if (!jsonData || !Array.isArray(jsonData.body)) return [];
  const parsed = jsonData.body
    .filter((item) => typeof item?.content === "string")
    .map((item) => {
      const startMs = parseMediaTime(item.from, 1000);
      const endMs = parseMediaTime(item.to, 1000);
      const speakerMeta = extractSpeakerSignals(item.content);
      const text = maskSpeakerMarkers(item.content).replace(/\s+/g, " ").trim();
      const cached = cacheMap ? cacheMap.get(text) : null;
      const trans = typeof cached === "string" ? cached : cached?.trans || "";
      const phonetic = typeof cached === "object" && cached ? cached.phonetic || "" : "";
      const cue = { startMs, endMs, text, trans, phonetic };
      if (speakerMeta) cue.speakerMeta = speakerMeta;
      return cue;
    })
    .filter((c) => c.text);
  const finalSubs = options?.mergeShortSubs ? segmentSemanticCues(parsed) : parsed;
  return clampOverlappingSubs(finalSubs);
}
