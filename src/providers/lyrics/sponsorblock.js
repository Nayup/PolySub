import { safeFetchJson } from "../http.js";

export async function fetchSponsorBlockIntroMs(videoId, signal) {
  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return 0;
  try {
    const cats = encodeURIComponent(JSON.stringify(["music_offtopic", "intro"]));
    const segments = await safeFetchJson(
      `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${cats}`,
      { signal, headers: { Accept: "application/json" } },
      2500,
      "SponsorBlock"
    );
    if (!Array.isArray(segments)) return 0;
    const introSeg = segments.find(
      (s) =>
        s &&
        s.category === "music_offtopic" &&
        Array.isArray(s.segment) &&
        s.segment[0] <= 2.5 &&
        s.segment[1] >= 2.0 &&
        s.segment[1] <= 90
    );
    return introSeg ? Math.round(introSeg.segment[1] * 1000) : 0;
  } catch {
    return 0;
  }
}
