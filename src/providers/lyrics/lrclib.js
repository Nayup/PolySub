import { normSearchStr, pickBestLrclibMatch } from "../../core/parsers/lyricsplus.js";
import { safeFetchJson } from "../http.js";

async function lrclibSearchRequest(params) {
  const qs = new URLSearchParams(params).toString();
  const data = await safeFetchJson(
    `https://lrclib.net/api/search?${qs}`,
    { headers: { "Lrclib-Client": "PolySub v2.1.0" } },
    4500,
    "LRCLIB"
  );
  return Array.isArray(data) ? data : [];
}

export async function fetchFromLrclib(track, artist, cleaned, customQuery, durationSec) {
  let candidates = [];
  if (artist && track) {
    try {
      candidates = await lrclibSearchRequest({ track_name: track, artist_name: artist });
    } catch {}
  }
  let best = pickBestLrclibMatch(candidates, track, artist, durationSec);

  if (!best) {
    const q =
      (customQuery || "").trim() ||
      (artist && !normSearchStr(cleaned).includes(normSearchStr(artist)) ? `${artist} ${track}` : cleaned);
    try {
      const res2 = await lrclibSearchRequest({ q });
      best = pickBestLrclibMatch(res2, track, artist, durationSec);
    } catch {}
  }

  if (!best && track && track !== cleaned) {
    try {
      const res3 = await lrclibSearchRequest({ q: track });
      best = pickBestLrclibMatch(res3, track, artist, durationSec);
    } catch {}
  }

  if (!best) return null;
  return {
    source: "LRCLIB",
    trackName: best.trackName || track,
    artistName: best.artistName || artist,
    albumName: best.albumName || "",
    duration: best.duration || 0,
    syncedLyrics: best.syncedLyrics,
    isVideoSynced: false
  };
}
