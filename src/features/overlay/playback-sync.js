import { MSG } from "../../core/messages.js";
import { findNearestSubtitleIndex, findSubtitleIndex } from "../../core/parsers/timing.js";
import { computeJumpTargetIndex, needsSubtitleWork } from "../../core/parsers/subtitle-nav.js";

export function createPlaybackSync({
  store,
  getVideoElement,
  allowEmptySubtitleJumpFallback = () => false,
  onRenderOverlay,
  onUpdateWordGlow,
  onNotifyPopup,
  onMaybeTranslateNextWindow,
  onTranslateFromIndex
}) {
  const hidden = () => typeof document !== "undefined" && document.hidden;
  let syncRafId = null;
  let boundaryTimer = null;

  function scheduleBoundaryTick() {
    if (boundaryTimer) {
      clearTimeout(boundaryTimer);
      boundaryTimer = null;
    }
    const v = store.playback.videoEl;
    const subs = store.track.subtitles;
    if (!v || v.paused || v.ended || !store.canProcess() || subs.length === 0 || hidden()) {
      return;
    }
    const rate = Math.max(0.25, v.playbackRate || 1);
    const curMs = store.playback.pendingSeek ? store.playback.pendingSeek.targetMs : v.currentTime * 1000;
    let nextTargetMs = null;

    const active = subs[store.playback.activeIndex];
    if (active) {
      if (store.playback.loopCurrent || store.playback.autoPause) {
        nextTargetMs = active.endMs - 85;
      } else {
        nextTargetMs = active.endMs + 5;
      }
    } else {
      const nearIdx = findNearestSubtitleIndex(subs, curMs, -1);
      if (subs[nearIdx] && subs[nearIdx].startMs > curMs) {
        nextTargetMs = subs[nearIdx].startMs + 5;
      }
    }

    if (nextTargetMs !== null) {
      const waitMs = Math.max(16, Math.min(1000, Math.round((nextTargetMs - curMs) / rate)));
      boundaryTimer = setTimeout(() => {
        boundaryTimer = null;
        checkSubtitleTick();
        scheduleBoundaryTick();
      }, waitMs);
    }
  }

  function syncLoop() {
    const v = store.playback.videoEl;
    if (!store.canProcess() || !v || v.paused || v.ended || hidden() || !store.track.subtitles.length) {
      syncRafId = null;
      return;
    }
    checkSubtitleTick();
    syncRafId = requestAnimationFrame(syncLoop);
  }

  function startSyncTimer() {
    if (!store.canProcess() || !store.track.subtitles.length) return;
    const useGlow = (store.config.appearance.glowMode || "none") !== "none";
    checkSubtitleTick();
    if (hidden() || store.playback.videoEl?.paused) return;
    if (useGlow) {
      if (syncRafId !== null) return;
      syncRafId = requestAnimationFrame(syncLoop);
    } else {
      scheduleBoundaryTick();
    }
  }

  function stopSyncTimer() {
    if (syncRafId !== null) {
      cancelAnimationFrame(syncRafId);
      syncRafId = null;
    }
    if (boundaryTimer) {
      clearTimeout(boundaryTimer);
      boundaryTimer = null;
    }
  }

  function checkSubtitleTick() {
    const v = store.playback.videoEl;
    const subs = store.track.subtitles;
    if (!v || !store.canProcess() || subs.length === 0) return;

    const currentMs = v.currentTime * 1000;

    if (store.playback.pendingSeek) {
      const ps = store.playback.pendingSeek;
      const targetSub = subs[ps.targetIdx];
      const arrived =
        targetSub &&
        !v.seeking &&
        currentMs >= targetSub.startMs - 150 &&
        currentMs <= targetSub.endMs + 150;
      if (arrived || Date.now() >= ps.expiresAt) {
        store.playback.pendingSeek = null;
      } else {
        onUpdateWordGlow(ps.targetMs);
        return;
      }
    }

    const currentActive = v.seeking ? null : subs[store.playback.activeIndex];

    if (store.playback.loopCurrent && currentActive && currentMs >= currentActive.endMs - 90) {
      if (!store.playback.loopResumeAt) {
        const delayMs = Math.max(0, Number(store.config.settings.loopDelayMs) || 0);
        store.playback.loopResumeAt = Date.now() + delayMs;
        if (!v.paused) v.pause();
        store.playback.loopResumeTimer = setTimeout(() => {
          store.playback.loopResumeTimer = null;
          checkSubtitleTick();
        }, delayMs);
      }
      if (Date.now() >= store.playback.loopResumeAt) {
        v.currentTime = currentActive.startMs / 1000 + 0.01;
        store.clearLoopTimer();
        v.play().catch(() => {});
      }
      return;
    }
    store.playback.loopResumeAt = 0;

    if (
      store.playback.autoPause &&
      currentActive &&
      store.playback.pausedAtIndex !== store.playback.activeIndex &&
      currentMs >= currentActive.endMs - 90 &&
      !v.paused
    ) {
      v.pause();
      store.playback.pausedAtIndex = store.playback.activeIndex;
      return;
    }

    const idx = findSubtitleIndex(subs, currentMs, store.playback.activeIndex);
    if (idx !== store.playback.activeIndex) {
      if (idx === -1 && store.playback.activeIndex >= 0 && !v.seeking) {
        const prevSub = subs[store.playback.activeIndex];
        const nextSub = subs[store.playback.activeIndex + 1];
        if (
          prevSub &&
          nextSub &&
          currentMs >= prevSub.endMs &&
          nextSub.startMs > currentMs &&
          nextSub.startMs - prevSub.endMs <= 550
        ) {
          onUpdateWordGlow(currentMs);
          return;
        }
      }
      store.playback.activeIndex = idx;
      onRenderOverlay(idx !== -1 ? subs[idx] : null);
      onNotifyPopup({ type: MSG.LT_POPUP_ACTIVE, activeIndex: idx });
      if (idx !== -1 && !v.seeking) onMaybeTranslateNextWindow(idx, 1);
      if ((store.config.appearance.glowMode || "none") === "none") scheduleBoundaryTick();
    }
    onUpdateWordGlow(currentMs);
  }

  function onVideoSeeked() {
    if (!store.canProcess()) return;
    const v = store.playback.videoEl;
    if (v && !v.seeking) {
      store.playback.pendingSeek = null;
    }
    checkSubtitleTick();
    if ((store.config.appearance.glowMode || "none") === "none") scheduleBoundaryTick();
    if (!store.canTranslate() || !v || store.track.subtitles.length === 0 || store.asr.aiAsrActive) return;
    if (Date.now() - store.translation.lastErrorAt < 3000) return;
    const ms = v.currentTime * 1000;
    const idx = findNearestSubtitleIndex(store.track.subtitles, ms, store.playback.activeIndex);
    const sub = store.track.subtitles[idx];
    if (needsSubtitleWork(sub, store.config.appearance)) {
      if (!(store.translation.isTranslating && store.translation.inflightIndices.has(idx))) {
        onTranslateFromIndex(idx, { fullVideo: !store.config.settings.slidingWindowTranslate, direction: 1 });
      }
    } else {
      onMaybeTranslateNextWindow(idx, 1);
    }
  }

  let boundVideo;
  let reportedPlaying;
  function notifyPlayback() {
    const { isPlaying } = store.playback;
    if (reportedPlaying === isPlaying) return;
    reportedPlaying = isPlaying;
    onNotifyPopup({ type: MSG.LT_POPUP_PLAYBACK, isPlaying });
  }

  const removers = [];
  function unbindVideoEvents() {
    stopSyncTimer();
    for (const remove of removers.splice(0)) remove();
    boundVideo = null;
    reportedPlaying = undefined;
  }
  function bindVideoEvents() {
    const v = getVideoElement();
    if (v === store.playback.videoEl && v === boundVideo) return;
    unbindVideoEvents();
    store.playback.videoEl = v;
    notifyPlayback();
    if (!v) {
      store.playback.activeIndex = -1;
      onRenderOverlay(null);
      onNotifyPopup({ type: MSG.LT_POPUP_ACTIVE, activeIndex: -1 });
      return;
    }
    boundVideo = v;
    attachVideoEvents(v);
    if (!v.paused && !hidden()) startSyncTimer();
    else checkSubtitleTick();
  }

  function attachVideoEvents(v) {
    const listen = (type, handler) => {
      const listener = () => {
        if (store.playback.videoEl === v && store.canProcess()) handler();
      };
      v.addEventListener(type, listener);
      removers.push(() => v.removeEventListener?.(type, listener));
    };

    // A buffering player still offers Pause. Only media state changes should
    // switch the button, independently of the subtitle timer.
    listen("play", () => {
      notifyPlayback();
      startSyncTimer();
    });
    listen("playing", () => {
      notifyPlayback();
      if (store.playback.pendingSeek && !v.seeking) store.playback.pendingSeek = null;
      startSyncTimer();
    });
    for (const type of ["pause", "ended", "emptied"]) {
      listen(type, () => {
        notifyPlayback();
        stopSyncTimer();
      });
    }
    listen("waiting", stopSyncTimer);
    listen("ratechange", () => {
      if ((store.config.appearance.glowMode || "none") === "none") scheduleBoundaryTick();
    });
    // A paused player may wait for the media buffer before firing seeked.
    // Preview the destination now and defer translation until the seek settles.
    listen("seeking", () => {
      store.clearLoopTimer();
      checkSubtitleTick();
    });
    listen("seeked", onVideoSeeked);
    listen("timeupdate", () => {
      if (syncRafId !== null || (hidden() && !store.playback.loopCurrent && !store.playback.autoPause)) return;
      checkSubtitleTick();
    });
  }

  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      const v = store.playback.videoEl;
      if (document.hidden) {
        stopSyncTimer();
      } else if (v && store.config.enabled && store.track.subtitles.length > 0) {
        checkSubtitleTick();
        if (!v.paused && !v.ended) startSyncTimer();
      }
    });
  }

  function seekToSubtitleIndex(targetIdx, direction = 1) {
    const v = store.playback.videoEl || getVideoElement();
    const targetSub = store.track.subtitles[targetIdx];
    if (!v || !targetSub) return;
    store.playback.videoEl = v;
    store.clearLoopTimer();
    store.playback.pausedAtIndex = -1;

    store.playback.activeIndex = targetIdx;
    const targetMs = targetSub.startMs + 10;
    store.playback.pendingSeek = {
      targetIdx,
      targetMs,
      expiresAt: Date.now() + 900
    };
    onRenderOverlay(targetSub);
    onNotifyPopup({ type: MSG.LT_POPUP_ACTIVE, activeIndex: targetIdx });

    if (store.canTranslate() && !store.asr.aiAsrActive && Date.now() - store.translation.lastErrorAt >= 3000) {
      if (needsSubtitleWork(targetSub, store.config.appearance)) {
        if (!(store.translation.isTranslating && store.translation.inflightIndices.has(targetIdx))) {
          onTranslateFromIndex(targetIdx, {
            fullVideo: !store.config.settings.slidingWindowTranslate,
            direction
          });
        }
      } else {
        onMaybeTranslateNextWindow(targetIdx, direction);
      }
    }

    v.currentTime = targetMs / 1000;
    v.play().catch(() => {});
    if ((store.config.appearance.glowMode || "none") === "none") scheduleBoundaryTick();
  }

  function seekToMs(startMs) {
    const idx = findSubtitleIndex(store.track.subtitles, (Number(startMs) || 0) + 10, -1);
    if (idx !== -1) {
      seekToSubtitleIndex(idx, 1);
      return;
    }
    const v = store.playback.videoEl || getVideoElement();
    if (v) {
      store.playback.videoEl = v;
      store.playback.pausedAtIndex = -1;
      store.playback.pendingSeek = null;
      v.currentTime = startMs / 1000 + 0.01;
      v.play().catch(() => {});
      checkSubtitleTick();
    }
  }

  function jumpSubtitle(offset) {
    const v = store.playback.videoEl || getVideoElement();
    if (!v) return;
    store.playback.videoEl = v;
    store.clearLoopTimer();

    if (store.track.subtitles.length === 0) {
      if (allowEmptySubtitleJumpFallback()) {
        v.currentTime = Math.max(0, Math.min(v.duration || v.currentTime + offset * 3, v.currentTime + offset * 3));
      }
      return;
    }

    const currentMs = v.currentTime * 1000;
    const targetIdx = computeJumpTargetIndex(store.track.subtitles, store.playback.activeIndex, currentMs, offset);
    if (targetIdx === -1 || !store.track.subtitles[targetIdx]) return;
    seekToSubtitleIndex(targetIdx, offset < 0 ? -1 : 1);
  }

  function replayOrToggle() {
    const v = store.playback.videoEl || getVideoElement();
    if (!v) return;
    store.playback.videoEl = v;
    if (v.paused) {
      if (store.playback.activeIndex !== -1 && store.playback.autoPause && store.track.subtitles[store.playback.activeIndex]) {
        seekToSubtitleIndex(store.playback.activeIndex, 1);
        return;
      }
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  }

  function setLoopCurrent(enabled) {
    const wasWaitingToRepeat = store.playback.loopResumeAt > 0;
    store.playback.loopCurrent = !!enabled;
    store.clearLoopTimer();
    if (wasWaitingToRepeat && store.playback.videoEl?.paused) {
      store.playback.videoEl.play().catch(() => {});
    }
  }

  return {
    bindVideoEvents,
    unbindVideoEvents,
    startSyncTimer,
    stopSyncTimer,
    scheduleBoundaryTick,
    checkSubtitleTick,
    onVideoSeeked,
    seekToSubtitleIndex,
    seekToMs,
    jumpSubtitle,
    replayOrToggle,
    setLoopCurrent
  };
}
