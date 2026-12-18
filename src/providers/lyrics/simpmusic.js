import { safeFetchJson } from "../http.js";

export async function fetchSimpMusicByVideoId(videoId, signal) {
  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;
  try {
    const json = await safeFetchJson(
      `https://api-lyrics.simpmusic.org/v1/${encodeURIComponent(videoId)}`,
      { signal, headers: { Accept: "application/json" } },
      3500,
      "SimpMusic"
    );
    const list = Array.isArray(json?.data) ? json.data : json?.data ? [json.data] : [];
    const item = list.find((x) => x && (x.richSyncLyrics || x.syncedLyrics));
    if (!item) return null;
    const lrc = (item.richSyncLyrics || item.syncedLyrics || "").trim();
    if (lrc.length < 15) return null;
    return {
      source: "SimpMusic (VideoID)",
      trackName: item.songTitle || "",
      artistName: item.artistName || "",
      syncedLyrics: lrc,
      isVideoSynced: true
    };
  } catch {
    return null;
  }
}
