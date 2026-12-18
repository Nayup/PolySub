import { convertLyricsPlusToLines } from "../../core/parsers/lyricsplus.js";
import { safeFetchJson } from "../http.js";

export async function fetchLyricsPlusWordSync(track, artist, durationSec, signal) {
  if (!track) return null;
  const mirrors = [
    "https://lyricsplus.prjktla.workers.dev",
    "https://lyricsplus.atomix.one",
    "https://lyricsplus-seven.vercel.app"
  ];
  const params = new URLSearchParams({
    title: track,
    source: "apple,lyricsplus,spotify,musixmatch-word,musixmatch"
  });
  if (artist) params.set("artist", artist);
  if (durationSec > 0) params.set("duration", String(Math.round(durationSec)));

  try {
    return await Promise.any(
      mirrors.map(async (base) => {
        const data = await safeFetchJson(
          `${base}/v2/lyrics/get?${params.toString()}`,
          { signal, headers: { Accept: "application/json" } },
          3600,
          "LyricsPlus"
        );
        const lines = convertLyricsPlusToLines(data);
        if (!lines) throw new Error("empty");
        const hasWordSync = lines.some((l) => Array.isArray(l.words) && l.words.length > 1);
        return {
          source: hasWordSync ? "LyricsPlus (Word-Sync)" : "LyricsPlus",
          trackName: data?.metadata?.title || track,
          artistName: data?.metadata?.artist || artist,
          structuredLines: lines,
          isWordSynced: hasWordSync,
          isVideoSynced: false
        };
      })
    );
  } catch {
    return null;
  }
}
