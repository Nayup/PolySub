import { cleanArtistName, cleanMusicTitle, normSearchStr } from "../../core/parsers/lyricsplus.js";
import { LYRICS_CACHE_TTL_MS } from "../../platform/idb-cache.js";
import { fetchSponsorBlockIntroMs } from "./sponsorblock.js";
import { fetchSimpMusicByVideoId } from "./simpmusic.js";
import { fetchLyricsPlusWordSync } from "./lyricsplus.js";
import { fetchFromLrclib } from "./lrclib.js";
import { fetchKugouLyrics } from "./kugou.js";

export function createLyricsService({ cacheStore }) {
  async function fetchLyrics(
    { videoId = "", title = "", channel = "", duration = 0, customQuery = "", forceRefresh = false },
    settings = {}
  ) {
    const { signal } = settings;
    const rawInput = (customQuery || "").trim() || title;
    const cleaned = cleanMusicTitle(rawInput);
    if (!cleaned && !videoId) throw new Error("Không xác định được tên bài hát.");

    const cacheKey = `lrc|${customQuery ? normSearchStr(customQuery) : videoId || normSearchStr(cleaned)}|sb:${settings.enableSponsorBlock ? 1 : 0}`;
    if (!forceRefresh) {
      if (cacheStore.l1LyricsCache.has(cacheKey)) return cacheStore.l1LyricsCache.get(cacheKey);
      const hits = await cacheStore.idbGetMany("lyrics", [cacheKey], LYRICS_CACHE_TTL_MS);
      signal?.throwIfAborted();
      const rec = hits.get(cacheKey);
      if (rec?.data) {
        cacheStore.l1Set(cacheStore.l1LyricsCache, cacheKey, rec.data);
        return rec.data;
      }
    }

    let artist = "";
    let track = cleaned;
    const sepMatch = cleaned.match(/^(.+?)\s*(?:-|–|—|\|)\s*(.+)$/);
    if (sepMatch) {
      artist = cleanArtistName(sepMatch[1]);
      track = cleanMusicTitle(sepMatch[2]);
    } else if (!customQuery && channel) {
      artist = cleanArtistName(channel);
    }

    const introOffsetMs =
      settings.enableSponsorBlock && !customQuery && videoId
        ? await fetchSponsorBlockIntroMs(videoId, signal)
        : 0;
    const musicDuration = duration > 0 ? Math.max(10, duration - Math.round(introOffsetMs / 1000)) : 0;

    const [simpRes, plusRes, lrcRes] = await Promise.all([
      !customQuery && videoId ? fetchSimpMusicByVideoId(videoId, signal) : Promise.resolve(null),
      fetchLyricsPlusWordSync(track, artist, musicDuration, signal),
      fetchFromLrclib(track, artist, cleaned, customQuery, musicDuration, signal)
    ]);

    let chosen = null;
    if (plusRes && plusRes.isWordSynced) {
      chosen = { ...plusRes, autoOffsetMs: introOffsetMs };
    } else if (simpRes) {
      chosen = { ...simpRes, autoOffsetMs: 0 };
    } else if (plusRes) {
      chosen = { ...plusRes, autoOffsetMs: introOffsetMs };
    } else if (lrcRes) {
      chosen = { ...lrcRes, autoOffsetMs: introOffsetMs };
    } else {
      const kgQuery = artist && track ? `${artist} ${track}` : cleaned;
      const kgRes = await fetchKugouLyrics(kgQuery, musicDuration, signal);
      if (kgRes) chosen = { ...kgRes, autoOffsetMs: introOffsetMs };
    }

    signal?.throwIfAborted();
    if (!chosen) {
      throw new Error(`Không tìm thấy lời đồng bộ trên tất cả nguồn cho "${cleaned}". Hãy thử gõ gọn "Tên bài - Ca sĩ" rồi bấm Tìm.`);
    }

    cacheStore.l1Set(cacheStore.l1LyricsCache, cacheKey, chosen);
    cacheStore.idbPutMany("lyrics", [{ k: cacheKey, data: chosen, ts: Date.now() }], 200).catch(() => {});
    return chosen;
  }

  return { fetchLyrics };
}
