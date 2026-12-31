import { MSG } from "../../core/messages.js";
import { buildWordTimeline, findNearestSubtitleIndex, findSubtitleIndex } from "../../core/parsers/timing.js";
import { tokenizeSubtitleText } from "../../core/parsers/tokenizer.js";
import { computeJumpTargetIndex, needsSubtitleWork } from "../../core/parsers/subtitle-nav.js";

export function computeLoopBounds(sub, subs, subIndex, startWordIdx = null, endWordIdx = null, lang = "auto", endSubIndex = null) {
  if (!sub) return null;
  const list = Array.isArray(subs) ? subs : [sub];
  let sSubIdx = subIndex;
  let eSubIdx = Number.isInteger(endSubIndex) ? endSubIndex : subIndex;
  let sWordRaw = startWordIdx;
  let eWordRaw = endWordIdx;

  // Normalize order when user picks end before start (across sentences or within a sentence).
  if (eSubIdx < sSubIdx || (eSubIdx === sSubIdx && Number.isInteger(sWordRaw) && Number.isInteger(eWordRaw) && eWordRaw < sWordRaw)) {
    [sSubIdx, eSubIdx] = [eSubIdx, sSubIdx];
    [sWordRaw, eWordRaw] = [eWordRaw, sWordRaw];
  }

  const startSub = list[sSubIdx] || sub;
  const endSub = list[eSubIdx] || startSub;
  const startSubStart = Math.max(0, Number(startSub.startMs) || 0);
  const endSubStart = Math.max(0, Number(endSub.startMs) || 0);
  const endSubEnd = Math.max(endSubStart + 80, Number(endSub.endMs) || endSubStart + 500);
  const nextSub = list[eSubIdx + 1] || null;
  const hasNextSub = nextSub && Number.isFinite(Number(nextSub.startMs));
  const gap = hasNextSub ? Math.max(0, Number(nextSub.startMs) - endSubEnd) : 300;
  // Let the speaker finish the final syllable without ever crossing into the next cue.
  const sentenceTailMs = hasNextSub
    ? (gap > 15 ? Math.min(180, gap - 15) : Math.max(0, gap - 5))
    : 180;
  const maxSafeEndMs = endSubEnd + sentenceTailMs;

  if (Number.isInteger(sWordRaw) && Number.isInteger(eWordRaw)) {
    const startTokens = tokenizeSubtitleText(startSub.text || "", lang).filter((tk) => !tk.isSpace);
    const endTokens = sSubIdx === eSubIdx
      ? startTokens
      : tokenizeSubtitleText(endSub.text || "", lang).filter((tk) => !tk.isSpace);

    if (startTokens.length > 0 && endTokens.length > 0) {
      const sIdx = Math.max(0, Math.min(sWordRaw, startTokens.length - 1));
      const eIdx = sSubIdx === eSubIdx
        ? Math.max(sIdx, Math.min(eWordRaw, endTokens.length - 1))
        : Math.max(0, Math.min(eWordRaw, endTokens.length - 1));

      const startTimeline = buildWordTimeline(startSub, startTokens, 1);
      const endTimeline = sSubIdx === eSubIdx ? startTimeline : buildWordTimeline(endSub, endTokens, 1);
      const rawStart = startTimeline[sIdx]?.startMs ?? startSubStart;
      const rawEnd = endTimeline[eIdx]?.endMs ?? endSubEnd;
      const startMs = sIdx > 0 ? Math.max(startSubStart, rawStart - 40) : startSubStart;
      const minWordEnd = hasNextSub ? Math.min(startMs + 80, maxSafeEndMs) : startMs + 80;
      const endMs = eIdx === endTokens.length - 1
        ? maxSafeEndMs
        : Math.max(minWordEnd, Math.min(maxSafeEndMs, rawEnd + 70));

      return {
        subIndex: sSubIdx,
        startSubIndex: sSubIdx,
        endSubIndex: eSubIdx,
        startWordIdx: sIdx,
        endWordIdx: eIdx,
        startMs,
        endMs,
        isWordRange: true,
        pendingEnd: false,
        startWordText: startTokens[sIdx].text,
        endWordText: endTokens[eIdx].text
      };
    }
  }

  return {
    subIndex: sSubIdx,
    startSubIndex: sSubIdx,
    endSubIndex: eSubIdx,
    startWordIdx: null,
    endWordIdx: null,
    startMs: startSubStart,
    endMs: endSubEnd + sentenceTailMs,
    isWordRange: false,
    pendingEnd: false,
    startWordText: "",
    endWordText: ""
  };
}

export function createPlaybackSync({
  store,
  getVideoElement,
  allowEmptySubtitleJumpFallback = () => false,
  onRenderOverlay,
  onUpdateWordGlow,
  onNotifyPopup,
  onMaybeTranslateNextWindow,
  onTranslateFromIndex,
  onLoopStateChange,
  onLoopCompleted
}) {
  const hidden = () => typeof document !== "undefined" && document.hidden;
  const needsBackgroundSync = () => Boolean(store.playback.loopCurrent || store.playback.autoPause);
  let syncRafId = null;
  let lastRafTickAt = 0;
  let boundaryTimer = null;
  let loopSeekCooldownUntil = 0;

  const isRafAlive = () => syncRafId !== null && !hidden() && (Date.now() - lastRafTickAt < 250);
  const needsBoundaryTimer = () =>
    (store.config.appearance.glowMode || "none") === "none" ||
    (needsBackgroundSync() && !isRafAlive());

  function effectiveLoopEndMs(v, loopTarget) {
    if (!loopTarget) return 0;
    if (v && Number.isFinite(v.duration) && v.duration > 0) {
      const maxMediaMs = Math.max(loopTarget.startMs + 50, v.duration * 1000 - 30);
      return Math.min(loopTarget.endMs, maxMediaMs);
    }
    return loopTarget.endMs;
  }

  function findNextCueStartTargetMs(subs, afterIndex, curMs) {
    if (afterIndex >= 0 && subs[afterIndex + 1] && subs[afterIndex + 1].startMs > curMs) {
      return subs[afterIndex + 1].startMs + 5;
    }
    const nearIdx = findNearestSubtitleIndex(subs, curMs, -1);
    if (subs[nearIdx] && subs[nearIdx].startMs > curMs) {
      return subs[nearIdx].startMs + 5;
    }
    if (subs[nearIdx + 1] && subs[nearIdx + 1].startMs > curMs) {
      return subs[nearIdx + 1].startMs + 5;
    }
    return null;
  }

  function scheduleBoundaryTick() {
    if (boundaryTimer) {
      clearTimeout(boundaryTimer);
      boundaryTimer = null;
    }
    const v = store.playback.videoEl;
    const subs = store.track.subtitles;
    if (!v || v.paused || v.ended || !store.canProcess() || subs.length === 0 || (hidden() && !needsBackgroundSync())) {
      return;
    }
    if (store.playback.loopResumeAt > 0) return;

    const rate = Math.max(0.25, v.playbackRate || 1);
    const curMs = store.playback.pendingSeek ? store.playback.pendingSeek.targetMs : v.currentTime * 1000;
    let nextTargetMs = null;

    const activeIdx = store.playback.activeIndex;
    const active = subs[activeIdx];
    const loopTarget = store.playback.loopCurrent ? getActiveLoopTarget() : null;
    if (loopTarget) {
      const loopEndTarget = effectiveLoopEndMs(v, loopTarget) + 5;
      const isMultiSentence = loopTarget.endSubIndex > loopTarget.startSubIndex;
      if (isMultiSentence && activeIdx >= loopTarget.startSubIndex && activeIdx < loopTarget.endSubIndex) {
        if (active && active.endMs + 5 > curMs) {
          nextTargetMs = Math.min(loopEndTarget, active.endMs + 5);
        } else {
          const nextStart = findNextCueStartTargetMs(subs, activeIdx, curMs);
          nextTargetMs = nextStart !== null ? Math.min(loopEndTarget, nextStart) : loopEndTarget;
        }
      } else {
        nextTargetMs = loopEndTarget;
      }
    } else if (active) {
      if (
        store.playback.autoPause &&
        store.playback.pausedAtIndex !== activeIdx &&
        active.endMs - 85 > curMs
      ) {
        nextTargetMs = active.endMs - 85;
      } else if (active.endMs + 5 > curMs) {
        nextTargetMs = active.endMs + 5;
      } else {
        nextTargetMs = findNextCueStartTargetMs(subs, activeIdx, curMs);
      }
    } else {
      nextTargetMs = findNextCueStartTargetMs(subs, -1, curMs);
    }

    if (nextTargetMs !== null) {
      const deltaMs = nextTargetMs - curMs;
      if (deltaMs <= 0 && Date.now() < loopSeekCooldownUntil) {
        nextTargetMs = curMs + Math.max(16, (loopSeekCooldownUntil - Date.now()) * rate);
      }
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
    lastRafTickAt = Date.now();
    checkSubtitleTick();
    syncRafId = requestAnimationFrame(syncLoop);
  }

  function startSyncTimer() {
    if (!store.canProcess() || !store.track.subtitles.length) return;
    const useGlow = (store.config.appearance.glowMode || "none") !== "none";
    checkSubtitleTick();
    if (store.playback.videoEl?.paused) return;
    if (hidden()) {
      if (needsBackgroundSync()) scheduleBoundaryTick();
      return;
    }
    if (useGlow) {
      if (syncRafId !== null) return;
      lastRafTickAt = Date.now();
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

  function performLoopSeekBack(v, subs, loopTarget, { resumePlay = false } = {}) {
    const targetMs = loopTarget.startMs;
    const beforeMs = effectiveLoopEndMs(v, loopTarget);
    store.clearLoopTimer();
    v.currentTime = targetMs / 1000;
    const postAssignMs = v.currentTime * 1000;
    store.playback.pendingSeek = {
      targetIdx: loopTarget.startSubIndex,
      targetMs,
      beforeMs,
      isLoopBack: true,
      settledAtAssign: !v.seeking && Math.abs(postAssignMs - targetMs) < 50,
      expiresAt: Date.now() + 900
    };
    if (store.playback.activeIndex !== loopTarget.startSubIndex && subs[loopTarget.startSubIndex]) {
      store.playback.activeIndex = loopTarget.startSubIndex;
      onRenderOverlay(subs[loopTarget.startSubIndex]);
      onNotifyPopup({ type: MSG.LT_POPUP_ACTIVE, activeIndex: loopTarget.startSubIndex });
    } else {
      onLoopStateChange?.();
    }
    if (resumePlay || v.ended) {
      v.play().catch(() => {});
    }
    if (needsBoundaryTimer()) scheduleBoundaryTick();
  }

  function checkSubtitleTick() {
    const v = store.playback.videoEl;
    const subs = store.track.subtitles;
    if (!v || !store.canProcess() || subs.length === 0) return;

    const currentMs = v.currentTime * 1000;

    if (store.playback.pendingSeek) {
      const ps = store.playback.pendingSeek;
      const targetSub = subs[ps.targetIdx];
      let arrived = false;
      if (ps.isLoopBack) {
        arrived = !v.seeking && (
          (currentMs >= ps.targetMs - 150 && currentMs < ps.beforeMs) ||
          ps.settledAtAssign
        );
      } else {
        arrived = Boolean(
          targetSub &&
          !v.seeking &&
          currentMs >= targetSub.startMs - 150 &&
          currentMs <= targetSub.endMs + 150
        );
      }
      const expired = Date.now() >= ps.expiresAt;
      if (arrived || expired) {
        store.playback.pendingSeek = null;
        if (expired && !arrived && ps.isLoopBack && currentMs >= ps.beforeMs) {
          loopSeekCooldownUntil = Date.now() + 250;
        }
      } else {
        onUpdateWordGlow(ps.targetMs);
        return;
      }
    }

    const currentActive = v.seeking ? null : subs[store.playback.activeIndex];
    const loopTarget = !v.seeking && store.playback.loopCurrent ? getActiveLoopTarget() : null;
    const loopEndMs = loopTarget ? effectiveLoopEndMs(v, loopTarget) : 0;

    if (loopTarget && currentMs >= loopEndMs && Date.now() >= loopSeekCooldownUntil) {
      const maxCount = Math.max(0, Math.floor(Number(store.config.settings.loopCount) || 0));
      if (!store.playback.loopResumeAt) {
        const nextIter = store.playback.loopIteration + 1;
        if (maxCount > 0 && nextIter >= maxCount) {
          // Sentence/range finished its N plays: keep loop mode ON and advance to the next sentence.
          store.clearLoopTimer();
          store.playback.loopFinishedSubIndex = loopTarget.endSubIndex;
          store.playback.loopRange = null;
          store.playback.loopIteration = 0;
          onLoopStateChange?.();
          onLoopCompleted?.(maxCount, loopTarget.endSubIndex);
          if (needsBoundaryTimer()) scheduleBoundaryTick();
        } else {
          store.playback.loopIteration = nextIter;
          const delayMs = Math.max(0, Number(store.config.settings.loopDelayMs) || 0);
          if (delayMs === 0) {
            performLoopSeekBack(v, subs, loopTarget, { resumePlay: false });
            return;
          }
          const shouldResume = !v.paused || v.ended;
          store.playback.loopResumeAt = Date.now() + delayMs;
          if (!v.paused) v.pause();
          onLoopStateChange?.();
          store.playback.loopResumeTimer = setTimeout(() => {
            store.playback.loopResumeTimer = null;
            if (!store.playback.loopCurrent || !store.playback.loopRange) return;
            const curTarget = getActiveLoopTarget();
            if (curTarget && store.playback.videoEl === v) {
              performLoopSeekBack(v, store.track.subtitles, curTarget, { resumePlay: shouldResume });
            }
          }, delayMs);
          return;
        }
      } else {
        if (Date.now() >= store.playback.loopResumeAt) {
          performLoopSeekBack(v, subs, loopTarget, { resumePlay: true });
        }
        return;
      }
    }
    if (!store.playback.loopCurrent || (loopTarget && currentMs < loopEndMs)) {
      store.playback.loopResumeAt = 0;
    }

    // Keep the end cue pinned on screen during the natural tail buffer (while still allowing
    // subtitles to advance normally across intermediate sentences in a multi-sentence range).
    if (loopTarget && store.playback.loopRange) {
      const endSub = subs[loopTarget.endSubIndex];
      const inSingleSubBounds =
        loopTarget.startSubIndex === loopTarget.endSubIndex &&
        currentMs >= loopTarget.startMs - 200 &&
        currentMs <= loopEndMs + 250;
      const inEndTailBuffer =
        endSub &&
        currentMs >= endSub.endMs &&
        currentMs <= loopEndMs + 250;
      if (inSingleSubBounds || inEndTailBuffer) {
        const pinIdx = inSingleSubBounds ? loopTarget.startSubIndex : loopTarget.endSubIndex;
        if (store.playback.activeIndex !== pinIdx && subs[pinIdx]) {
          store.playback.activeIndex = pinIdx;
          onRenderOverlay(subs[pinIdx]);
          onNotifyPopup({ type: MSG.LT_POPUP_ACTIVE, activeIndex: pinIdx });
        }
        onUpdateWordGlow(currentMs);
        return;
      }
    }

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
      if (idx !== -1 && idx !== store.playback.loopFinishedSubIndex) {
        store.playback.loopFinishedSubIndex = -1;
        if (store.playback.loopCurrent && !store.playback.loopRange) {
          store.playback.loopRange = computeLoopBounds(subs[idx], subs, idx, null, null, store.track.currentLang);
          store.playback.loopIteration = 0;
        }
      }
      onRenderOverlay(idx !== -1 ? subs[idx] : null);
      onNotifyPopup({ type: MSG.LT_POPUP_ACTIVE, activeIndex: idx });
      if (idx !== -1 && !v.seeking) onMaybeTranslateNextWindow(idx, 1);
      if (needsBoundaryTimer()) scheduleBoundaryTick();
    }
    onUpdateWordGlow(currentMs);
  }

  function getActiveLoopTarget() {
    const subs = store.track.subtitles;
    const range = store.playback.loopRange;
    if (range?.pendingEnd) return null;
    if (range && subs[range.startSubIndex] && subs[range.endSubIndex]) {
      return range;
    }
    const idx = store.playback.activeIndex;
    if (idx >= 0 && idx !== store.playback.loopFinishedSubIndex && subs[idx]) {
      const bounds = computeLoopBounds(subs[idx], subs, idx, null, null, store.track.currentLang);
      store.playback.loopRange = bounds;
      return bounds;
    }
    return null;
  }

  function onVideoSeeked() {
    if (!store.canProcess()) return;
    const v = store.playback.videoEl;
    if (v && !v.seeking) {
      store.playback.pendingSeek = null;
    }
    if (v && store.playback.loopCurrent) {
      const ms = v.currentTime * 1000;
      const r = store.playback.loopRange;
      if (!r || (!r.pendingEnd && (ms < r.startMs - 300 || ms > r.endMs + 300))) {
        const newIdx = findSubtitleIndex(store.track.subtitles, ms, -1);
        store.playback.loopFinishedSubIndex = -1;
        store.playback.loopRange = newIdx !== -1
          ? computeLoopBounds(store.track.subtitles[newIdx], store.track.subtitles, newIdx, null, null, store.track.currentLang)
          : null;
        store.playback.loopIteration = 0;
        onLoopStateChange?.();
      }
    }
    checkSubtitleTick();
    if (needsBoundaryTimer()) scheduleBoundaryTick();
    if (!store.canTranslate() || !v || store.track.subtitles.length === 0 || store.asr.aiAsrActive) return;
    if (Date.now() - store.translation.lastErrorAt < 3000) return;
    const ms = v.currentTime * 1000;
    const idx = findNearestSubtitleIndex(store.track.subtitles, ms, store.playback.activeIndex);
    const sub = store.track.subtitles[idx];
    if (needsSubtitleWork(sub, store.workLayers())) {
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
    listen("pause", () => {
      notifyPlayback();
      stopSyncTimer();
    });
    listen("ended", () => {
      if (store.playback.loopCurrent) checkSubtitleTick();
      notifyPlayback();
      if (v.paused || v.ended) stopSyncTimer();
    });
    listen("emptied", () => {
      store.clearLoopTimer();
      store.playback.pendingSeek = null;
      notifyPlayback();
      stopSyncTimer();
    });
    listen("waiting", stopSyncTimer);
    listen("ratechange", () => {
      if (needsBoundaryTimer()) scheduleBoundaryTick();
    });
    // A paused player may wait for the media buffer before firing seeked.
    // Preview the destination now and defer translation until the seek settles.
    listen("seeking", () => {
      if (!store.playback.pendingSeek?.isLoopBack) {
        store.clearLoopTimer();
      }
      checkSubtitleTick();
    });
    listen("seeked", onVideoSeeked);
    listen("timeupdate", () => {
      if (isRafAlive() || (hidden() && !needsBackgroundSync())) return;
      checkSubtitleTick();
      if (needsBackgroundSync() && !isRafAlive() && !boundaryTimer) {
        scheduleBoundaryTick();
      }
    });
  }

  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      const v = store.playback.videoEl;
      if (document.hidden) {
        if (syncRafId !== null) {
          cancelAnimationFrame(syncRafId);
          syncRafId = null;
        }
        if (needsBackgroundSync() && v && !v.paused && !v.ended && store.canProcess() && store.track.subtitles.length > 0) {
          scheduleBoundaryTick();
        } else if (boundaryTimer) {
          clearTimeout(boundaryTimer);
          boundaryTimer = null;
        }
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
    store.playback.loopFinishedSubIndex = -1;
    // Preserve pending start word when user jumps ahead to pick the end word on a later sentence.
    if (!store.playback.loopRange?.pendingEnd && (store.playback.loopCurrent || store.playback.loopRange)) {
      store.playback.loopRange = store.playback.loopCurrent
        ? computeLoopBounds(targetSub, store.track.subtitles, targetIdx, null, null, store.track.currentLang)
        : null;
      store.playback.loopIteration = 0;
      store.playback.loopPickMode = null;
      onLoopStateChange?.();
    }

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
      if (needsSubtitleWork(targetSub, store.workLayers())) {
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
    if (needsBoundaryTimer()) scheduleBoundaryTick();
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
    store.playback.loopFinishedSubIndex = -1;
    if (!store.playback.loopCurrent) {
      store.playback.loopRange = null;
      store.playback.loopIteration = 0;
      store.playback.loopPickMode = null;
    } else {
      const subs = store.track.subtitles;
      const v = store.playback.videoEl;
      const curMs = v ? v.currentTime * 1000 : 0;
      let idx = store.playback.activeIndex;
      if (idx < 0 || !subs[idx]) {
        idx = findSubtitleIndex(subs, curMs, -1);
      }
      if (idx >= 0 && subs[idx]) {
        const existing = store.playback.loopRange;
        if (!existing || existing.pendingEnd || existing.subIndex !== idx) {
          store.playback.loopRange = computeLoopBounds(subs[idx], subs, idx, null, null, store.track.currentLang);
        }
        const target = store.playback.loopRange;
        // If toggled mid-sentence, let the current incomplete play finish before counting repeats.
        store.playback.loopIteration = curMs > target.startMs + 250 ? -1 : 0;
      } else {
        store.playback.loopRange = null;
        store.playback.loopIteration = 0;
      }
      if (needsBoundaryTimer()) scheduleBoundaryTick();
    }
    onLoopStateChange?.();
    if (wasWaitingToRepeat && store.playback.videoEl?.paused) {
      store.playback.videoEl.play().catch(() => {});
    }
  }

  function setLoopWordRange(startSubIndex, startWordIdx, endSubIndexOrEndWordIdx, maybeEndWordIdx) {
    const subs = store.track.subtitles;
    const hasExplicitEndSub = Number.isInteger(maybeEndWordIdx);
    const endSubIndex = hasExplicitEndSub ? endSubIndexOrEndWordIdx : startSubIndex;
    const endWordIdx = hasExplicitEndSub ? maybeEndWordIdx : endSubIndexOrEndWordIdx;
    const startSub = subs[startSubIndex];
    const endSub = subs[endSubIndex];
    const v = store.playback.videoEl || getVideoElement();
    if (!startSub || !endSub || !v) return null;
    store.playback.videoEl = v;
    const bounds = computeLoopBounds(startSub, subs, startSubIndex, startWordIdx, endWordIdx, store.track.currentLang, endSubIndex);
    if (!bounds) return null;

    store.clearLoopTimer();
    store.playback.pausedAtIndex = -1;
    store.playback.loopFinishedSubIndex = -1;
    store.playback.loopRange = bounds;
    store.playback.loopCurrent = true;
    store.playback.loopIteration = 0;
    store.playback.loopPickMode = null;
    store.playback.activeIndex = bounds.startSubIndex;
    store.playback.pendingSeek = {
      targetIdx: bounds.startSubIndex,
      targetMs: bounds.startMs,
      expiresAt: Date.now() + 900
    };
    onRenderOverlay(subs[bounds.startSubIndex]);
    onLoopStateChange?.();
    onNotifyPopup({ type: MSG.LT_POPUP_LOOP, loopCurrent: true, loopIteration: 0 });
    v.currentTime = bounds.startMs / 1000;
    v.play().catch(() => {});
    if (needsBoundaryTimer()) scheduleBoundaryTick();
    return bounds;
  }

  function markLoopBoundary(which, preferredWordIdx = null) {
    const subs = store.track.subtitles;
    const v = store.playback.videoEl || getVideoElement();
    if (!v || !subs.length) return null;
    const curMs = v.currentTime * 1000;
    let subIndex = store.playback.activeIndex;
    if (subIndex < 0 || !subs[subIndex]) {
      subIndex = findNearestSubtitleIndex(subs, curMs, -1);
    }
    const sub = subs[subIndex];
    if (!sub) return null;
    const wordTokens = tokenizeSubtitleText(sub.text || "", store.track.currentLang).filter((tk) => !tk.isSpace);
    if (!wordTokens.length) return null;

    let wordIdx = Number.isInteger(preferredWordIdx) ? preferredWordIdx : -1;
    if (wordIdx < 0 || wordIdx >= wordTokens.length) {
      const timeline = buildWordTimeline(sub, wordTokens, 1);
      wordIdx = 0;
      for (let i = 0; i < timeline.length; i++) {
        if (curMs >= timeline[i].startMs) wordIdx = i;
        else break;
      }
    }

    const existing = store.playback.loopRange;
    if (which === "start") {
      if (existing && !existing.pendingEnd && existing.isWordRange && Number.isInteger(existing.endSubIndex) && Number.isInteger(existing.endWordIdx)) {
        const bounds = setLoopWordRange(subIndex, wordIdx, existing.endSubIndex, existing.endWordIdx);
        return bounds ? { stage: "range", bounds } : null;
      }
      const timeline = buildWordTimeline(sub, wordTokens, 1);
      store.playback.loopRange = {
        subIndex,
        startSubIndex: subIndex,
        endSubIndex: null,
        startWordIdx: wordIdx,
        endWordIdx: null,
        startMs: timeline[wordIdx]?.startMs ?? sub.startMs,
        endMs: sub.endMs,
        isWordRange: true,
        pendingEnd: true,
        startWordText: wordTokens[wordIdx].text,
        endWordText: ""
      };
      store.playback.loopPickMode = "end";
      onLoopStateChange?.();
      return { stage: "start", word: wordTokens[wordIdx].text, subIndex, wordIdx };
    }

    if (which === "end") {
      const hasStart = existing && Number.isInteger(existing.startSubIndex) && Number.isInteger(existing.startWordIdx);
      const startSubIdx = hasStart ? existing.startSubIndex : subIndex;
      const startWordIdx = hasStart ? existing.startWordIdx : 0;
      const bounds = setLoopWordRange(startSubIdx, startWordIdx, subIndex, wordIdx);
      return bounds ? { stage: "range", bounds } : null;
    }
    return null;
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
    setLoopCurrent,
    setLoopWordRange,
    markLoopBoundary
  };
}
