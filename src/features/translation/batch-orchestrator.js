import { providerConfig } from "../../core/constants.js";
import { MSG } from "../../core/messages.js";
import { findNearestSubtitleIndex } from "../../core/parsers/timing.js";
import {
  applyPhoneticResult, buildPendingBatches, needsPhonetic, needsSubtitleWork, needsTranslation
} from "../../core/parsers/subtitle-nav.js";

export function createBatchOrchestrator({
  store,
  sendBgMessage,
  t,
  setStatus,
  getVideoTitle,
  onUpdateOverlayTranslation,
  onNotifyPopup,
  onTranslationsReady,
  onEmptySubtitlesRetranslate
}) {
  async function translateAllSubtitles(sourceLang, startAt = null, options = {}) {
    if (!store.canTranslate(options.explicit) || store.asr.aiAsrActive) return;
    const provider = store.config.settings.provider || "google";
    const config = providerConfig(provider);
    if (!config) return setStatus(t("status_translate_err") + " (" + provider + ")", true);
    const { batchSize: BATCH_SIZE, delayMs: BATCH_DELAY, parallel } = config;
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

    const needTranslation = !!options.explicit || store.workLayers().showTrans !== false;
    const needPhonetic = store.isPhoneticEnabled();
    const batches = buildPendingBatches(store.track.subtitles, startIdx, BATCH_SIZE, {
      windowAhead: fullVideo ? Infinity : 32,
      windowBehind: fullVideo ? Infinity : 12,
      needTranslation, needPhonetic,
      direction: options.direction || 1
    });
    if (batches.length === 0) {
      if (!store.status.statusIsError) setStatus("", false);
      return;
    }

    store.translation.isTranslating = true;
    setStatus(`${t("status_translating")} (${provider.toUpperCase()})...`, false);

    let lastFallbackUsed = null;
    let consecutiveFailures = 0;

    function patchPopup(indices, subs) {
      onNotifyPopup({
        type: MSG.LT_POPUP_PATCH_INDICES, indices,
        translations: subs.map((s) => s.trans || ""),
        phonetics: subs.map((s) => s.phonetic || ""),
        skipped: subs.map((s) => !!s.transSkipped),
        failed: subs.map((s) => !!s.transError)
      });
    }

    async function requestLayer(indices, phonetic) {
      if (!indices.length) return;
      let res;
      try {
        const payload = {
          type: MSG.TRANSLATE_BATCH,
          texts: indices.map((i) => store.track.subtitles[i].text),
          sourceLang,
          targetLang: tl,
          needTranslation: !phonetic,
          needPhonetic: phonetic,
          allowOnlineOov: needTranslation,
          ipaAccent: store.config.appearance.ipaAccent || "auto",
          forceRefresh
        };
        if (!phonetic) {
          const title = typeof getVideoTitle === "function" ? String(getVideoTitle() || "").trim() : "";
          if (title) payload.videoTitle = title.slice(0, 160);
          const minIdx = Math.min(...indices);
          const prevRows = [];
          for (let k = Math.max(0, minIdx - 3); k < minIdx; k++) {
            const s = store.track.subtitles[k];
            if (s?.text?.trim()) {
              prevRows.push({ orig: s.text.trim().slice(0, 180), trans: (s.trans || "").trim().slice(0, 180) });
            }
          }
          if (prevRows.length) payload.prevContext = prevRows;
        }
        res = await sendBgMessage(payload);
      } catch (err) {
        res = { success: false, error: err?.message || "Extension context invalidated" };
      }
      if (!isCurrent()) return;
      const subs = indices.map((i) => store.track.subtitles[i]);
      if (!res?.success) {
        if (!phonetic) {
          consecutiveFailures++;
          subs.forEach((sub) => { sub.transError = true; });
          patchPopup(indices, subs);
        }
        setStatus(`${t("status_translate_err")}: ${res?.error || "?"}`, true);
        return;
      }
      if (!phonetic) consecutiveFailures = 0;
      if (res.fallbackUsed && res.fallbackUsed !== lastFallbackUsed) {
        lastFallbackUsed = res.fallbackUsed;
        setStatus(`${provider.toUpperCase()} → ${t("status_fallback")} ${res.fallbackUsed.toUpperCase()}`, false);
      }

      if (res.translationError) setStatus(t("status_translate_err") + " · " + res.translationError, true);
      subs.forEach((sub, k) => {
        if (phonetic) {
          applyPhoneticResult(sub, res, k);
        } else {
          sub.trans = res.translations?.[k] || "";
          sub.transSkipped = !!res.skipped?.[k];
          sub.skipReason = res.skipReasons?.[k];
          sub.transError = !sub.trans && !sub.transSkipped;
        }
      });
      if (!phonetic) onTranslationsReady?.();
      if (indices.includes(store.playback.activeIndex)) {
        onUpdateOverlayTranslation(store.track.subtitles[store.playback.activeIndex]);
      }
      patchPopup(indices, subs);
    }

    async function runSingleBatch(indices) {
      if (!isCurrent()) return "cancelled";
      indices.forEach((i) => store.translation.inflightIndices.add(i));
      try {
        // Publish local IPA immediately, even while a remote provider is retrying.
        const subs = store.track.subtitles;
        const translate = needTranslation && consecutiveFailures < 2;
        await Promise.all([
          requestLayer(translate ? indices.filter((i) => needsTranslation(subs[i])) : [], false),
          requestLayer(needPhonetic ? indices.filter((i) => needsPhonetic(subs[i])) : [], true)
        ]);
      } finally {
        if (store.translation.translateRunId === runId) {
          indices.forEach((i) => store.translation.inflightIndices.delete(i));
        }
      }
      if (!isCurrent()) return "cancelled";
      return consecutiveFailures >= 2 && !needPhonetic ? "abort" : "ok";
    }

    const head = batches.splice(0, parallel);
    const statuses = await Promise.all(head.map(runSingleBatch));
    if (statuses.includes("cancelled") || statuses.includes("abort")) {
      if (store.translation.translateRunId === runId) store.translation.isTranslating = false;
      return;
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
      if (needsSubtitleWork(s, store.workLayers())) {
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
      onEmptySubtitlesRetranslate?.(forceRefresh);
      return;
    }
    store.track.subtitles.forEach((s) => {
      s.trans = "";
      s.phonetic = "";
      s.transSkipped = false;
      s.skipReason = undefined;
      s.transError = false;
      s.phoneticChecked = false;
      s.phoneticAttempts = 0;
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
