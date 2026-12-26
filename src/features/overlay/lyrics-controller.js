import { MSG } from "../../core/messages.js";
import { clampOverlappingSubs } from "../../core/parsers/timing.js";
import { parseLrc } from "../../core/parsers/lrc.js";

export function createLyricsController({
  store,
  sendBgMessage,
  getSavedOffsets,
  saveOffset,
  getVideoMusicMeta,
  getVideoElement,
  commitTrack,
  hideOverlay,
  setStatus,
  t,
  onTimelineShifted,
  onCheckSubtitleTick,
  onNotifyPopup
}) {
  async function getSavedVideoOffset(videoId) {
    if (!videoId) return null;
    try {
      const map = await getSavedOffsets();
      if (map && Number.isFinite(map[videoId])) return map[videoId];
    } catch {}
    return null;
  }

  function shiftLines(lines, newOffsetMs) {
    lines.forEach((s) => {
      if (s.origStartMs === undefined) s.origStartMs = s.startMs;
      if (s.origEndMs === undefined) s.origEndMs = s.endMs;
      s.startMs = Math.max(0, s.origStartMs + newOffsetMs);
      s.endMs = Math.max(s.startMs + 1, s.origEndMs + newOffsetMs);
      if (!s.origWords && Array.isArray(s.words)) s.origWords = s.words;
      if (Array.isArray(s.origWords)) {
        s.words = s.origWords.map((w) => ({ ...w, startMs: Math.max(0, w.startMs + newOffsetMs) }));
      }
    });
  }

  async function applySubOffset(newOffsetMs, persist = true) {
    if (persist) {
      const subs = store.track.subtitles;
      const meta = getVideoMusicMeta();
      if (!meta.videoId) throw new Error("Missing video");
      await saveOffset(meta.videoId, newOffsetMs);
      if (subs !== store.track.subtitles) return;
    }
    if (newOffsetMs === null) newOffsetMs = store.config.settings.enableSponsorBlock ? store.track.autoOffsetMs : 0;
    store.track.lrcOffsetMs = newOffsetMs;
    shiftLines(store.track.subtitles, newOffsetMs);
    onTimelineShifted?.();
    hideOverlay();
    store.clearLoopTimer();
    store.playback.activeIndex = -1;
    store.playback.pausedAtIndex = -1;
    store.playback.pendingSeek = null;
    onCheckSubtitleTick();
    onNotifyPopup({
      type: MSG.LT_POPUP_SYNC,
      subtitles: store.track.subtitles,
      activeIndex: store.playback.activeIndex
    });
  }

  // Calculate each delta from the last acknowledged offset, including rapid clicks.
  let pendingOffset = Promise.resolve();
  function shiftOffsetBy(delta, reset, automatic = false) {
    const subs = store.track.subtitles;
    pendingOffset = pendingOffset.catch(() => {}).then(() => {
      if (subs !== store.track.subtitles) return;
      if (automatic) return applySubOffset(null);
      return applySubOffset(reset ? 0 : store.track.lrcOffsetMs + delta);
    });
    return pendingOffset;
  }

  async function loadLrclibForCurrentVideo(customQuery = "") {
    const cancelled = { success: false, cancelled: true };
    if (!store.canProcess()) return cancelled;
    const meta = getVideoMusicMeta();
    const request = store.beginSelection("lyrics");
    const current = () => store.canProcess() && store.isCurrent(request);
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

      if (!current()) return cancelled;
      if (!res?.success || (!res.syncedLyrics && !Array.isArray(res.structuredLines))) {
        const errMsg = res?.error || t("status_lrc_not_found");
        setStatus(errMsg, true);
        return { success: false, error: errMsg };
      }

      const v = store.playback.videoEl || getVideoElement();
      const durMs = v && Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : 0;

      let parsed = [];
      if (Array.isArray(res.structuredLines) && res.structuredLines.length > 0) {
        parsed = clampOverlappingSubs(res.structuredLines.filter((line) =>
          typeof line?.text === "string" && line.text.trim() && Number.isFinite(line.startMs) &&
          Number.isFinite(line.endMs) && line.endMs > line.startMs
        ).map((l) => ({
          startMs: l.startMs,
          endMs: l.endMs,
          text: l.text,
          trans: "",
          phonetic: "",
          words: Array.isArray(l.words) ? l.words.map((w) => ({ ...w })) : null
        })));
      } else {
        parsed = parseLrc(res.syncedLyrics, durMs);
      }

      if (parsed.length === 0) {
        setStatus(t("status_lrc_empty"), true);
        return { success: false, error: t("status_lrc_empty") };
      }

      const savedOffset = await getSavedVideoOffset(meta.videoId);
      if (!current()) return cancelled;
      const autoOffsetMs = Number.isFinite(res.autoOffsetMs) && res.autoOffsetMs > 0 ? res.autoOffsetMs : 0;
      let appliedOffset = 0;
      let offsetTag = "";
      if (savedOffset !== null) {
        appliedOffset = savedOffset;
        offsetTag = ` • Offset ${(savedOffset > 0 ? "+" : "") + (savedOffset / 1000).toFixed(1)}s`;
      } else if (store.config.settings.enableSponsorBlock && autoOffsetMs) {
        appliedOffset = autoOffsetMs;
        offsetTag = ` • Auto Intro +${(res.autoOffsetMs / 1000).toFixed(1)}s`;
      }

      if (appliedOffset) shiftLines(parsed, appliedOffset);
      if (!commitTrack(request, parsed, { lang: "auto", isLrclib: true, offsetMs: appliedOffset, autoOffsetMs })) return cancelled;

      const srcLabel = res.source || "LRCLIB";
      const displayTitle = [res.artistName, res.trackName].filter(Boolean).join(" - ") || meta.title;
      setStatus(`🎵 [${srcLabel}] ${displayTitle}${offsetTag}`, false);

      return {
        success: true,
        source: srcLabel,
        trackName: res.trackName,
        artistName: res.artistName,
        lrcOffsetMs: store.track.lrcOffsetMs,
        count: parsed.length
      };
    } catch (err) {
      if (!current()) return cancelled;
      const msg = err?.message || t("status_lrc_err");
      setStatus(msg, true);
      return { success: false, error: msg };
    } finally {
      if (store.track.pending === request) store.track.pending = null;
    }
  }

  return {
    applySubOffset,
    shiftOffsetBy,
    loadLrclibForCurrentVideo
  };
}
