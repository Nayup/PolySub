import { MSG } from "../../core/messages.js";
import { parseLrc } from "../../core/parsers/lrc.js";

export function createLyricsController({
  store,
  sendBgMessage,
  getSavedOffsets,
  saveOffset,
  getVideoMusicMeta,
  getVideoElement,
  stopAiAsr,
  ensureOverlayUI,
  setStatus,
  t,
  onCheckSubtitleTick,
  onNotifyPopup,
  onTranslateAll
}) {
  async function getSavedVideoOffset(videoId) {
    if (!videoId) return null;
    try {
      const map = await getSavedOffsets();
      if (map && typeof map[videoId] === "number") return map[videoId];
    } catch {}
    return null;
  }

  function applySubOffset(newOffsetMs, persist = true) {
    store.track.lrcOffsetMs = newOffsetMs;
    store.track.subtitles.forEach((s) => {
      if (s.origStartMs === undefined) s.origStartMs = s.startMs;
      if (s.origEndMs === undefined) s.origEndMs = s.endMs;
      s.startMs = Math.max(0, s.origStartMs + newOffsetMs);
      s.endMs = Math.max(s.startMs + 350, s.origEndMs + newOffsetMs);
      if (Array.isArray(s.origWords)) {
        s.words = s.origWords.map((w) => ({ text: w.text, startMs: Math.max(0, w.startMs + newOffsetMs) }));
      }
    });
    store.playback.activeIndex = -1;
    store.playback.pausedAtIndex = -1;
    store.playback.pendingSeek = null;
    onCheckSubtitleTick();
    onNotifyPopup({
      type: MSG.LT_POPUP_SYNC,
      subtitles: store.track.subtitles,
      activeIndex: store.playback.activeIndex
    });
    if (persist) {
      const meta = getVideoMusicMeta();
      if (meta.videoId) saveOffset(meta.videoId, newOffsetMs).catch(() => {});
    }
  }

  async function loadLrclibForCurrentVideo(customQuery = "") {
    stopAiAsr();
    store.cancelActiveTranslation();
    ensureOverlayUI();
    const meta = getVideoMusicMeta();
    setStatus(t("status_lrc_searching"), false);

    try {
      const res = await sendBgMessage({
        type: MSG.FETCH_LRCLIB_LYRICS,
        videoId: meta.videoId,
        title: meta.title,
        channel: meta.channel,
        duration: meta.duration,
        customQuery: customQuery || ""
      });

      if (!res?.success || (!res.syncedLyrics && !Array.isArray(res.structuredLines))) {
        const errMsg = res?.error || t("status_lrc_not_found");
        setStatus(errMsg, true);
        return { success: false, error: errMsg };
      }

      const v = store.playback.videoEl || getVideoElement();
      const durMs = v && Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : 0;

      let parsed = [];
      if (Array.isArray(res.structuredLines) && res.structuredLines.length > 0) {
        parsed = res.structuredLines.map((l) => ({
          startMs: l.startMs,
          endMs: l.endMs,
          origStartMs: l.startMs,
          origEndMs: l.endMs,
          text: l.text,
          trans: "",
          phonetic: "",
          words: Array.isArray(l.words) ? l.words.map((w) => ({ ...w })) : null,
          origWords: Array.isArray(l.words) ? l.words.map((w) => ({ ...w })) : null
        }));
      } else {
        parsed = parseLrc(res.syncedLyrics, durMs);
      }

      if (parsed.length === 0) {
        setStatus(t("status_lrc_empty"), true);
        return { success: false, error: t("status_lrc_empty") };
      }

      store.setSubtitles(parsed, { lang: "auto", isLrclib: true, offsetMs: 0 });
      if (!store.track.currentVideoId) store.track.currentVideoId = meta.videoId || location.href;

      const savedOffset = await getSavedVideoOffset(meta.videoId);
      let appliedOffset = 0;
      let offsetTag = "";
      if (savedOffset !== null && savedOffset !== 0) {
        appliedOffset = savedOffset;
        offsetTag = ` • Offset ${(savedOffset > 0 ? "+" : "") + (savedOffset / 1000).toFixed(1)}s`;
      } else if (store.config.settings.enableSponsorBlock && res.autoOffsetMs > 0) {
        appliedOffset = res.autoOffsetMs;
        offsetTag = ` • Auto Intro +${(res.autoOffsetMs / 1000).toFixed(1)}s`;
      }

      if (appliedOffset !== 0) {
        applySubOffset(appliedOffset, false);
      } else {
        onNotifyPopup({ type: MSG.LT_POPUP_SYNC, subtitles: store.track.subtitles, activeIndex: -1 });
        onCheckSubtitleTick();
      }

      const srcLabel = res.source || "LRCLIB";
      const displayTitle = [res.artistName, res.trackName].filter(Boolean).join(" - ") || meta.title;
      setStatus(`🎵 [${srcLabel}] ${displayTitle}${offsetTag}`, false);
      onTranslateAll("auto");

      return {
        success: true,
        source: srcLabel,
        trackName: res.trackName,
        artistName: res.artistName,
        lrcOffsetMs: store.track.lrcOffsetMs,
        count: parsed.length
      };
    } catch (err) {
      const msg = err?.message || t("status_lrc_err");
      setStatus(msg, true);
      return { success: false, error: msg };
    }
  }

  return {
    applySubOffset,
    loadLrclibForCurrentVideo
  };
}
