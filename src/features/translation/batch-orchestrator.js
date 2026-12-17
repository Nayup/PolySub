import { MSG } from "../../core/messages.js";
import { findNearestSubtitleIndex } from "../../core/parsers/timing.js";
import { buildPendingBatches } from "../../core/parsers/subtitle-nav.js";

export function createBatchOrchestrator({
  store,
  sendBgMessage,
  t,
  setStatus,
  onUpdateOverlayTranslation,
  onNotifyPopup,
  onEmptySubtitlesRetranslate
}) {
  async function translateAllSubtitles(sourceLang, startAt = null, options = {}) {
    if (!store.canTranslate(options.explicit) || store.asr.aiAsrActive) return;
    const provider = store.config.settings.provider || "google";
    const isAI = ["gemini", "groq", "ollama", "custom"].includes(provider);
    const BATCH_SIZE = provider === "mymemory" ? 7 : isAI ? 14 : 15;
    const BATCH_DELAY = provider === "mymemory" ? 320 : isAI ? 450 : 140;
    const targetVideoId = store.track.currentVideoId;
    store.translation.cancelDelay?.();
    const runId = ++store.translation.translateRunId;
    const isCurrent = () => store.canTranslate(options.explicit) && store.isCurrentVideo(targetVideoId) &&
      store.translation.translateRunId === runId;
    store.translation.inflightIndices.clear();
    store.translation.isTranslating = false;
    const tl = store.config.settings.targetLang || "vi";
    const fullVideo = options.fullVideo !== undefined ? !!options.fullVideo : !store.config.settings.slidingWindowTranslate;
    const forceRefresh = !!options.forceRefresh;

    const startIdx =
      startAt !== null && startAt !== undefined
        ? startAt
        : store.playback.videoEl
          ? findNearestSubtitleIndex(store.track.subtitles, store.playback.videoEl.currentTime * 1000, store.playback.activeIndex)
          : 0;

    const needPhonetic = store.isPhoneticEnabled();
    const batches = buildPendingBatches(store.track.subtitles, startIdx, BATCH_SIZE, {
      windowAhead: fullVideo ? Infinity : 32,
      windowBehind: fullVideo ? Infinity : 12,
      needPhonetic,
      direction: options.direction || 1
    });
    if (batches.length === 0) return;

    store.translation.isTranslating = true;
    setStatus(`${t("status_translating")} (${provider.toUpperCase()})...`, false);

    let lastFallbackUsed = null;
    let consecutiveFailures = 0;

    async function runSingleBatch(indexList) {
      if (!isCurrent()) return "cancelled";

      const validIndices = indexList.filter((idx) => store.track.subtitles[idx] && store.track.subtitles[idx].text);
      if (validIndices.length === 0) return "ok";

      validIndices.forEach((idx) => store.translation.inflightIndices.add(idx));
      const texts = validIndices.map((idx) => store.track.subtitles[idx].text);

      let res;
      try {
        res = await sendBgMessage({
          type: MSG.TRANSLATE_BATCH,
          texts,
          sourceLang,
          targetLang: tl,
          needPhonetic,
          ipaAccent: store.config.appearance.ipaAccent || "auto",
          forceRefresh
        });
      } catch (err) {
        res = { success: false, error: err?.message || "Extension context invalidated" };
      } finally {
        if (store.translation.translateRunId === runId) {
          validIndices.forEach((idx) => store.translation.inflightIndices.delete(idx));
        }
      }

      if (!isCurrent()) return "cancelled";

      if (!res?.success) {
        consecutiveFailures++;
        setStatus(`${t("status_translate_err")}: ${res?.error || "?"}`, true);
        return consecutiveFailures >= 2 ? "abort" : "failed";
      }

      consecutiveFailures = 0;
      if (res.fallbackUsed && res.fallbackUsed !== lastFallbackUsed) {
        lastFallbackUsed = res.fallbackUsed;
        setStatus(`${provider.toUpperCase()} → ${t("status_fallback")} ${res.fallbackUsed.toUpperCase()}`, false);
      }

      if (Array.isArray(res.translations)) {
        let activeUpdated = false;
        res.translations.forEach((tr, k) => {
          const subIndex = validIndices[k];
          const sub = store.track.subtitles[subIndex];
          if (sub) {
            sub.trans = tr || "";
            if (res.skipped?.[k]) sub.transSkipped = true;
            if (res.phonetics?.[k]) sub.phonetic = res.phonetics[k];
            if (needPhonetic) sub.phoneticChecked = true;
            if (subIndex === store.playback.activeIndex) activeUpdated = true;
          }
        });
        if (activeUpdated && store.playback.activeIndex !== -1) {
          onUpdateOverlayTranslation(store.track.subtitles[store.playback.activeIndex]);
        }
        onNotifyPopup({
          type: MSG.LT_POPUP_PATCH_INDICES,
          indices: validIndices,
          translations: res.translations,
          phonetics: res.phonetics || []
        });
      }
      return "ok";
    }

    if (!isAI && provider !== "mymemory" && batches.length >= 2) {
      const head = batches.splice(0, 2);
      const statuses = await Promise.all(head.map(runSingleBatch));
      if (statuses.includes("cancelled") || statuses.includes("abort")) {
        if (store.translation.translateRunId === runId) store.translation.isTranslating = false;
        return;
      }
    }

    for (const indexList of batches) {
      if (!isCurrent()) return;
      await new Promise((resolve) => {
        const finish = () => {
          clearTimeout(timer);
          store.translation.cancelDelay = null;
          resolve();
        };
        const timer = setTimeout(finish, BATCH_DELAY);
        store.translation.cancelDelay = finish;
      });
      const outcome = await runSingleBatch(indexList);
      if (outcome === "cancelled" || outcome === "abort") {
        if (store.translation.translateRunId === runId) store.translation.isTranslating = false;
        return;
      }
    }

    if (store.translation.translateRunId === runId) {
      store.translation.isTranslating = false;
      if (!store.status.statusIsError && !lastFallbackUsed) setStatus("", false);
    }
  }

  function maybeTranslateNextWindow(currentIdx, direction = 1) {
    if (!store.canTranslate() || !store.config.settings.slidingWindowTranslate || store.asr.aiAsrActive || store.translation.isTranslating) return;
    if (Date.now() - store.translation.lastErrorAt < 3500) return;
    const subs = store.track.subtitles;
    if (subs.length === 0 || currentIdx < 0) return;

    const lookBehindStart = Math.max(0, currentIdx - 6);
    const lookaheadEnd = Math.min(subs.length, currentIdx + 14);
    let needsMore = false;
    for (let i = lookBehindStart; i < lookaheadEnd; i++) {
      const s = subs[i];
      if (s && s.text && ((!s.trans && !s.transSkipped) || (store.isPhoneticEnabled() && !s.phonetic && !s.phoneticChecked))) {
        needsMore = true;
        break;
      }
    }
    if (needsMore) {
      translateAllSubtitles(store.track.currentLang, currentIdx, { fullVideo: false, direction });
    }
  }

  function retranslateAll(forceRefresh = true) {
    if (forceRefresh && !store.canTranslate()) return;
    store.cancelActiveTranslation();
    store.translation.lastErrorAt = 0;
    if (store.track.subtitles.length === 0) {
      onEmptySubtitlesRetranslate?.();
      return;
    }
    store.track.subtitles.forEach((s) => {
      s.trans = "";
      s.phonetic = "";
      s.transSkipped = false;
      s.phoneticChecked = false;
    });
    if (store.playback.activeIndex !== -1) {
      onUpdateOverlayTranslation(store.track.subtitles[store.playback.activeIndex]);
    }
    onNotifyPopup({
      type: MSG.LT_POPUP_SYNC,
      subtitles: store.track.subtitles,
      activeIndex: store.playback.activeIndex
    });
    const startIdx = store.playback.videoEl
      ? findNearestSubtitleIndex(store.track.subtitles, store.playback.videoEl.currentTime * 1000, store.playback.activeIndex)
      : 0;
    translateAllSubtitles(store.track.currentLang, startIdx, {
      forceRefresh,
      fullVideo: !store.config.settings.slidingWindowTranslate
    });
  }

  return {
    translateAllSubtitles,
    maybeTranslateNextWindow,
    retranslateAll
  };
}
