import { safeFetchJson } from "../http.js";

function decodeBase64Utf8(b64) {
  const bin = atob(String(b64 || "").replace(/\s+/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8").decode(bytes);
}

export async function fetchKugouLyrics(query, durationSec, signal) {
  if (!query) return null;
  try {
    const durMs = durationSec > 0 ? Math.round(durationSec * 1000) : 210000;
    const searchUrl = `https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(query)}&duration=${durMs}`;
    const data = await safeFetchJson(searchUrl, { signal }, 4000, "KuGou");
    const cands = Array.isArray(data?.candidates) ? data.candidates : [];
    if (cands.length === 0) return null;

    let best = cands[0];
    let bestDiff = 1e9;
    for (const c of cands) {
      const diff = Math.abs((Number(c.duration) || durMs) - durMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = c;
      }
    }
    if (!best?.id || !best?.accesskey) return null;

    const dlUrl = `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(best.id)}&accesskey=${encodeURIComponent(best.accesskey)}&fmt=lrc&charset=utf8`;
    const dlData = await safeFetchJson(dlUrl, { signal }, 4000, "KuGou");
    if (!dlData?.content) return null;

    const lrcText = decodeBase64Utf8(dlData.content).trim();
    if (lrcText.length < 15) return null;

    return {
      source: "KuGou",
      trackName: best.song || query,
      artistName: best.singer || "",
      syncedLyrics: lrcText,
      isVideoSynced: false
    };
  } catch {
    return null;
  }
}
