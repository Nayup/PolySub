import { createDubbingEngine } from "../features/dubbing/dubbing-engine.js";
import { clearSpeechCache } from "../features/lookup/speech.js";
import { saveErrorKey } from "../core/save-feedback.js";
import { getApi } from "../platform/api.js";
import { MSG, WINDOW_MSG } from "../core/messages.js";
import { parseSrtOrVtt } from "../core/parsers/srt-vtt.js";
import { dtT } from "../i18n/index.js";
import {
  appendSavedWord,
  deleteSavedWord,
  getLyricsOffsets,
  getSavedWords,
  getStorageKeys,
  migrateGlowV2,
  onStorageChanged,
  patchAppearance,
  patchSettings,
  setLyricsOffset
} from "../platform/storage.js";
import { resolveContentAdapter } from "../adapters/content-registry.js";
import { createContentStore, needsRetranslate } from "../features/overlay/content-store.js";
import { createSubtitleExporter } from "../features/overlay/subtitle-exporter.js";
import { createOverlayRenderer } from "../features/overlay/overlay-renderer.js";
import { createPlayerToggle } from "../features/overlay/player-toggle.js";
import { createDictPopup } from "../features/lookup/dict-popup.js";
import { createPlaybackSync } from "../features/overlay/playback-sync.js";
import { createBatchOrchestrator } from "../features/translation/batch-orchestrator.js";
import { createLyricsController } from "../features/overlay/lyrics-controller.js";
import { createWhisperCapturer } from "../features/asr/whisper-capturer.js";
import { createShortcutController } from "../features/shortcuts/shortcut-controller.js";

(function initContentScript() {
  const api = getApi();
  const adapter = resolveContentAdapter(window.location);
  if (!adapter) return;

  const isSubframe = window !== window.top;
  if (isSubframe && !adapter.isEmbedFrame(window.location)) return;

  const TARGET_ORIGIN = window.location.origin;
  const store = createContentStore({ defaultLang: adapter.defaultLang, getVideoId: adapter.getVideoId, ready: false });

  function t(key) {
    return dtT(store.config.settings.uiLang || "vi", key);
  }

  function sendBgMessage(payload) {
    if (typeof browser !== "undefined" && browser.runtime?.sendMessage) {
      return browser.runtime.sendMessage(payload);
    }
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(payload, (res) => {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(res);
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  function notifyPopup(payload) {
    try {
      const p = api.runtime.sendMessage({ trackId: store.track.selection?.id || 0, ...payload });
      if (p && typeof p.catch === "function") p.catch(() => {});
    } catch {}
  }

  function setStatus(msg, isError = false) {
    store.setStatus(msg, isError);
    notifyPopup({ type: MSG.LT_POPUP_STATUS, statusMsg: msg, statusIsError: isError });
  }

  // Feature instances (unidirectional wiring)
  const requestExport = createSubtitleExporter(store);
  const dictPopup = createDictPopup({
    store,
    sendBgMessage,
    appendSavedWord: (entry) => appendSavedWord(entry, api),
    deleteSavedWord: (word) => deleteSavedWord(word, undefined, api),
    getSavedWords: () => getSavedWords(api),
    defaultSiteLang: adapter.defaultLang,
    t,
    onEnsureOverlay: () => ensureOverlayUI()
  });

  function formatLoopCountSuffix() {
    const maxCount = Math.max(0, Math.floor(Number(store.config.settings.loopCount) || 0));
    return maxCount > 0 ? ` (${maxCount}×)` : "";
  }

  function handleMarkLoopBoundary(which, preferredWordIdx = null) {
    const res = playbackSync.markLoopBoundary(which, preferredWordIdx);
    if (!res) return;
    if (res.stage === "start") {
      overlay.showToast(t("toast_loop_start_word").replace("{w}", res.word));
    } else if (res.stage === "range") {
      if (store.dubbing.enabled) dubbing.reset(false);
      const msg = t("toast_loop_range")
        .replace("{a}", res.bounds.startWordText)
        .replace("{b}", res.bounds.endWordText);
      overlay.showToast(msg + formatLoopCountSuffix());
    }
  }

  function cancelLoopPickMode() {
    store.playback.loopPickMode = null;
    if (store.playback.loopRange?.pendingEnd) store.playback.loopRange = null;
    overlay.syncLoopVisuals();
    overlay.showToast(t("toast_loop_pick_cancel"));
  }

  const LOOP_COUNT_STEPS = [0, 2, 3, 5, 10];
  function cycleLoopCount() {
    const cur = Math.max(0, Math.floor(Number(store.config.settings.loopCount) || 0));
    const idx = LOOP_COUNT_STEPS.indexOf(cur);
    const next = idx >= 0 ? LOOP_COUNT_STEPS[(idx + 1) % LOOP_COUNT_STEPS.length] : 0;
    store.config.settings.loopCount = next;
    overlay.syncLoopVisuals();
    overlay.showToast(next === 0 ? t("toast_loop_count_inf") : t("toast_loop_count_n").replace("{n}", String(next)));
    patchSettings({ loopCount: next }, api).catch(() => {});
  }

  const overlay = createOverlayRenderer({
    store,
    getPlayerContainer: () => adapter.getPlayerContainer(),
    getNativeCaptionElement: adapter.getNativeCaptionElement,
    patchAppearance: (patch) => patchAppearance(patch, api),
    t,
    onWordClick: (word, rect, sentence) => dictPopup.handleWordClick(word, rect, sentence),
    onSelectLoopWord: (wordIdx) => {
      const pickEnd = store.playback.loopPickMode === "end" || (!store.playback.loopPickMode && store.playback.loopRange?.pendingEnd);
      handleMarkLoopBoundary(pickEnd ? "end" : "start", wordIdx);
    },
    onToggleLoopRangeBtn: () => {
      if (store.playback.loopPickMode || store.playback.loopRange?.pendingEnd) {
        cancelLoopPickMode();
      } else if (store.playback.loopCurrent) {
        playbackSync.setLoopCurrent(false);
        if (store.dubbing.enabled) dubbing.reset(false);
        notifyPopup({ type: MSG.LT_POPUP_LOOP, loopCurrent: false });
        overlay.showToast(t("toast_loop_off"));
      } else {
        store.playback.loopPickMode = "start";
        overlay.syncLoopVisuals();
        overlay.showToast(t("toast_loop_pick_start"));
      }
    },
    onCycleLoopCount: cycleLoopCount
  });

  const playerToggle = createPlayerToggle({
    store,
    adapter,
    t,
    onToggle: () => {
      requestEnabledState(!store.config.enabled).then((result) => {
        overlay.showToast(result.error || t(result.enabled ? "toast_sub_on" : "toast_sub_off"));
      });
    }
  });

  const dubbing = createDubbingEngine({
    store, sendBgMessage, notify: notifyPopup, isAdPlaying: adapter.isAdPlaying,
    warn: key => overlay.showToast(t(key)),
    translate: index => batchOrchestrator.maybeTranslateNextWindow(index)
  });

  const batchOrchestrator = createBatchOrchestrator({
    onTranslationsReady: () => {
      const prevSlots = store.track.speakerPlan.map(p => p.slot);
      const plan = store.refreshSpeakerPlan();
      const nextSlots = plan.map(p => p.slot);
      const slotsChanged = nextSlots.length !== prevSlots.length || nextSlots.some((s, k) => s !== prevSlots[k]);
      if (slotsChanged) {
        notifyPopup({ type: MSG.LT_POPUP_SPEAKERS, speakerSlots: nextSlots });
        dubbing.onPlanRefreshed();
      } else {
        dubbing.wake();
      }
    },
    getVideoTitle: () => {
      const metaTitle = adapter.getVideoMusicMeta?.(store.playback.videoEl, store.track.currentVideoId)?.title;
      if (metaTitle) return metaTitle;
      return (typeof document !== "undefined" ? document.title : "")
        .replace(/\s*[-–—|]\s*(?:YouTube|bilibili).*$/i, "")
        .trim();
    },
    store,
    sendBgMessage,
    t,
    setStatus,
    onUpdateOverlayTranslation: (sub) => overlay.updateTranslationOnly(sub),
    onNotifyPopup: notifyPopup,
    onEmptySubtitlesRetranslate: (forceRefresh) => adapter.onEmptySubtitlesRetranslate?.(forceRefresh)
  });

  const playbackSync = createPlaybackSync({
    store,
    getVideoElement: () => adapter.getVideoElement(),
    allowEmptySubtitleJumpFallback: () => !!adapter.allowEmptySubtitleJumpFallback,
    onRenderOverlay: (sub) => overlay.render(sub || store.asr.preview),
    onUpdateWordGlow: (ms) => overlay.updateWordGlow(ms),
    onNotifyPopup: notifyPopup,
    onMaybeTranslateNextWindow: (idx, dir) => {
      if (!resumingTrack) batchOrchestrator.maybeTranslateNextWindow(idx, dir);
    },
    onTranslateFromIndex: (idx, opts) => batchOrchestrator.translateAllSubtitles(store.track.currentLang, idx, opts),
    onLoopStateChange: () => overlay.syncLoopVisuals()
  });

  const whisper = createWhisperCapturer({
    store,
    sendBgMessage,
    getVideoElement: () => adapter.getVideoElement(),
    ensureOverlayUI: () => ensureOverlayUI(),
    setStatus,
    t,
    commitTrack,
    onPreview: sub => {
      if (store.playback.activeIndex === -1) overlay.render(sub);
    },
    onCheckSubtitleTick: () => playbackSync.startSyncTimer(),
    onNotifyPopup: notifyPopup
  });

  const lyrics = createLyricsController({
    onTimelineShifted: () => dubbing.reset(false),
    store,
    sendBgMessage,
    getSavedOffsets: () => getLyricsOffsets(api),
    saveOffset: (vid, off) => setLyricsOffset(vid, off, api),
    getVideoMusicMeta: () => adapter.getVideoMusicMeta(store.playback.videoEl, store.track.currentVideoId),
    getVideoElement: () => adapter.getVideoElement(),
    commitTrack,
    hideOverlay: () => overlay.hide(),
    setStatus,
    t,
    onCheckSubtitleTick: () => playbackSync.checkSubtitleTick(),
    onNotifyPopup: notifyPopup
  });

  const shortcuts = createShortcutController({
    store,
    isWatchPage: () => adapter.isWatchPage(),
    onJump: (offset) => playbackSync.jumpSubtitle(offset),
    onReplay: () => playbackSync.replayOrToggle(),
    onSetLoop: val => {
      playbackSync.setLoopCurrent(val);
      if (store.dubbing.enabled) dubbing.reset(false);
    },
    onMarkLoopStart: () => handleMarkLoopBoundary("start", overlay.getFocusedWordIndex()),
    onMarkLoopEnd: () => handleMarkLoopBoundary("end", overlay.getFocusedWordIndex()),
    onCancelLoopPick: cancelLoopPickMode,
    onShowToast: (msg) => overlay.showToast(msg),
    onNotifyPopup: notifyPopup,
    t
  });

  function ensureOverlayUI() {
    if (!document.body) return;
    playerToggle.ensure();
    if (!store.canProcess()) return;
    overlay.ensureOverlayHost();
    dictPopup.ensurePopupHost();
    if (store.asr.aiAsrActive && store.playback.videoEl !== adapter.getVideoElement()) whisper.stop();
    playbackSync.bindVideoEvents();
    dubbing.attach(store.playback.videoEl);
  }

  function notifyTrack() {
    const { tracks, subtitles, isLrclibActive, lrcOffsetMs } = store.track;
    const currentTrackIndex = store.getPopupTrackIndex();
    const speakerSlots = store.refreshSpeakerPlan().map(p => p.slot);
    notifyPopup({
      type: MSG.LT_POPUP_FULL_REFRESH, tracks, currentTrackIndex, subtitles, speakerSlots,
      activeIndex: store.playback.activeIndex, isLrclibActive, lrcOffsetMs
    });
  }

  let resumingTrack = false;
  function resumeTrack() {
    if (!store.canProcess()) return;
    // Binding the video can immediately emit the first tick. Only resumeTrack
    // starts the initial window. Later ticks advance it as playback moves.
    resumingTrack = true;
    try {
      ensureOverlayUI();
      playbackSync.checkSubtitleTick();
    } finally {
      resumingTrack = false;
    }
    if (!store.track.subtitles.length) {
      adapter.onEnabledWithoutSubtitles?.();
      return;
    }
    if (!store.translation.isTranslating) batchOrchestrator.translateAllSubtitles(store.track.currentLang);
    if (store.playback.videoEl && !store.playback.videoEl.paused) playbackSync.startSyncTimer();
  }

  function commitTrack(selection, subs, options = {}) {
    if (!store.isCurrent(selection) || (!subs.length && selection.source !== "asr")) return false;
    if (store.asr.aiAsrActive && selection.source !== "asr") whisper.stop();
    playbackSync.stopSyncTimer();
    overlay.hide();
    dictPopup.hide();
    store.setSubtitles(subs, { ...options, selection });
    if (store.dubbing.enabled) {
      if (selection.source === "asr") dubbing.enable(false);
      else dubbing.reset();
    }
    setStatus("");
    notifyTrack();
    if (selection.source !== "asr") resumeTrack();
    return true;
  }

  // At document_start the player can signal captions before storage responds.
  // Keep only the latest event of each supported type until processing is enabled.
  const queued = new Map();
  function syncVideo() {
    const videoId = adapter.getVideoId();
    if (videoId === store.track.currentVideoId) return false;
    queued.clear();
    if (store.dubbing.enabled) dubbing.detach();
    whisper.stop();
    playbackSync.unbindVideoEvents();
    store.resetTrackState({ clearVideoEl: true });
    store.track.currentVideoId = videoId;
    adapter.resetForNavigation?.();
    overlay.hide();
    dictPopup.hide();
    setStatus("");
    notifyTrack();
    return true;
  }

  let toggleId = 0;
  async function requestEnabledState(enabled) {
    const id = ++toggleId;
    if (!enabled) setEnabledState(false);
    try {
      const saved = await patchSettings({ enabled: !!enabled }, api);
      // The storage event may have already applied this transition.
      if (id === toggleId && store.config.enabled !== saved.enabled) setEnabledState(saved.enabled);
      return { success: true, enabled: store.config.enabled };
    } catch (err) {
      notifyPopup({ type: MSG.LT_ENABLED_STATE, enabled: store.config.enabled });
      return { success: false, error: t(saveErrorKey(err)) };
    }
  }

  function setEnabledState(val) {
    store.setEnabled(val);
    adapter.setEnabled?.(store.config.enabled);
    if (!store.canProcess()) {
      store.track.pending = null;
      if (store.dubbing.enabled) dubbing.enable(false);
      store.cancelActiveTranslation();
      whisper.stop();
      playbackSync.unbindVideoEvents();
      const waiting = store.playback.loopResumeAt;
      store.clearLoopTimer();
      store.playback.activeIndex = -1;
      store.playback.pausedAtIndex = -1;
      if (waiting && store.playback.videoEl?.paused) store.playback.videoEl.play().catch(() => {});
      overlay.hide();
      dictPopup.hide();
      setStatus("");
      notifyPopup({ type: MSG.LT_POPUP_ACTIVE, activeIndex: -1 });
    } else {
      syncVideo();
      const before = store.track.selection;
      for (const data of queued.values()) adapter.handlePageMessage(data, adapterCtx);
      queued.clear();
      if (store.track.selection === before && adapter.isWatchPage()) resumeTrack();
    }
    playerToggle.update();
    notifyPopup({ type: MSG.LT_ENABLED_STATE, enabled: store.config.enabled });
  }

  function retranslateAll(forceRefresh = true) {
    adapter.clearSiteCache?.();
    if (store.dubbing.enabled) dubbing.reset();
    batchOrchestrator.retranslateAll(forceRefresh);
  }

  const adapterCtx = {
    store, sendBgMessage, ensureOverlayUI, commitTrack, notifyTrack, syncVideo,
    renderOverlay: (sub) => overlay.render(sub),
    updateOverlayTranslationOnly: (sub) => overlay.updateTranslationOnly(sub),
    ensurePlayerToggleButton: () => playerToggle.ensure(),
    isToggleMounted: () => playerToggle.isMounted(),
    isOverlayMounted: overlay.isMounted,
    setStatus, t
  };

  shortcuts.bind();

  let initialChanges = {};
  onStorageChanged((changes) => {
    if (changes.ltCacheRevision) {
      clearSpeechCache();
      if (store.dubbing.enabled) dubbing.reset();
      adapter.clearSiteCache?.();
    }
    if (!store.config.ready) {
      for (const key of ["ltSettings", "ltAppearance", "ltDubbing"]) {
        if (changes[key]) initialChanges[key] = changes[key].newValue;
      }
      return;
    }
    if (changes.ltDubbing) {
      const needed = store.workLayers().showTrans;
      dubbing.configure(changes.ltDubbing.newValue);
      if (needed && !store.workLayers().showTrans) store.cancelActiveTranslation();
    }
    const newSettings = changes.ltSettings?.newValue;
    const newAppearance = changes.ltAppearance?.newValue;
    if (!newSettings && !newAppearance) return;
    const { settings: oldS, appearance: oldA, enabled: wasEnabled } = store.config;
    if (newSettings) store.applyStoredSettings(newSettings);
    if (newAppearance) store.applyStoredAppearance(newAppearance, store.config.settings);
    const { settings: nextS, appearance: nextA } = store.config;
    if (store.asr.aiAsrActive && ["whisperMode", "whisperLang", "whisperLocalModel",
      "whisperLocalUrl", "provider", "allowCloudForLocal"].some(key => oldS[key] !== nextS[key])) whisper.stop();
    const enabling = !wasEnabled && nextS.enabled;
    if (wasEnabled && !nextS.enabled) setEnabledState(false);
    const phoneticChanged = oldA.showPhonetic !== nextA.showPhonetic || oldA.ipaAccent !== nextA.ipaAccent;
    const layersChanged = phoneticChanged || oldA.showTrans !== nextA.showTrans || oldA.showOrig !== nextA.showOrig;
    const refresh = needsRetranslate(oldS, nextS);
    const workChanged = phoneticChanged || oldA.showTrans !== nextA.showTrans;
    if (workChanged && !refresh) store.cancelActiveTranslation();
    if (phoneticChanged) {
      for (const sub of store.track.subtitles) {
        sub.phonetic = "";
        sub.phoneticChecked = false;
        sub.phoneticAttempts = 0;
      }
    }
    if (oldS.theme !== nextS.theme) dictPopup.applyTheme();
    if (newAppearance || oldS.theme !== nextS.theme) overlay.applyAppearance();
    if (oldS.loopCount !== nextS.loopCount) overlay.syncLoopVisuals();
    overlay.syncNativeCaptions();
    playerToggle.update();
    const merged = oldS.mergeShortSubs !== nextS.mergeShortSubs &&
      adapter.handleMergeShortSubsChange?.(nextS.mergeShortSubs, adapterCtx);
    if (!merged && refresh) retranslateAll(false);
    if (enabling) return setEnabledState(true);
    if (!store.canProcess() || merged) return;
    if (!refresh && layersChanged) {
      if (!store.canTranslate()) {
        setStatus("");
      } else if (store.track.subtitles.length && workChanged) {
        batchOrchestrator.translateAllSubtitles(store.track.currentLang);
      }
      adapter.onPhoneticToggle?.();
    }
    if (!refresh && !workChanged && oldS.slidingWindowTranslate && !nextS.slidingWindowTranslate) {
      batchOrchestrator.translateAllSubtitles(store.track.currentLang, null, { fullVideo: true });
    }
    if (newAppearance && store.playback.activeIndex !== -1) {
      overlay.render(store.track.subtitles[store.playback.activeIndex]);
    }
    if (oldA.glowMode !== nextA.glowMode && store.playback.videoEl && !store.playback.videoEl.paused) {
      playbackSync.stopSyncTimer();
      playbackSync.startSyncTimer();
    }
  }, api);

  function handleCommand(msg, sendResponse) {
    syncVideo();
    if (msg.type === MSG.GET_STATE) {
      if (msg.playerOnly && (!adapter.isWatchPage() || !adapter.getVideoElement())) return false;
      const snapshot = () => store.getPopupSnapshot({
        isWatchPage: adapter.isWatchPage(),
        site: adapter.id,
        videoTitle: adapter.getVideoMusicMeta(store.playback.videoEl, store.track.currentVideoId).title
      });
      if (msg.playerOnly && isSubframe) {
        sendBgMessage({ type: MSG.GET_FRAME_ID })
          .then(({ frameId }) => sendResponse({ ...snapshot(), frameId }))
          .catch(() => sendResponse(null));
        return true;
      }
      sendResponse(snapshot());
      return false;
    }

    if (!adapter.isWatchPage() || !adapter.getVideoElement()) {
      sendResponse({ success: false, disconnected: true, error: t("status_no_video") });
      return false;
    }
    if (msg.type === MSG.TOGGLE_STATE && msg.key === "enabled") {
      requestEnabledState(msg.value).then(sendResponse);
      return true;
    }
    if (msg.type === MSG.LOAD_CUSTOM_SUBS) {
      const parsed = parseSrtOrVtt(msg.rawText || "", { mergeShortSubs: store.config.settings.mergeShortSubs });
      if (!parsed.length) {
        sendResponse({ success: false, error: t("status_srt_invalid") });
        return false;
      }
      commitTrack(store.beginSelection("file"), parsed, { lang: msg.sourceLang || "auto" });
      sendResponse({ success: true, count: parsed.length });
      return false;
    }
    if (msg.type === MSG.DOWNLOAD_SUBS) {
      const result = requestExport(msg, document.title);
      if (!result.success && !result.needsConfirmation) result.error = t(result.stale ? "dl_stale" : "msg_no_sub");
      sendResponse(result);
      return false;
    }
    if (!store.canProcess()) {
      sendResponse({ success: false, error: t("toast_sub_off") });
      return false;
    }

    switch (msg.type) {
      case MSG.LOAD_LRCLIB:
        lyrics.loadLrclibForCurrentVideo(msg.customQuery || "").then(sendResponse);
        return true;
      case MSG.SHIFT_SUB_OFFSET:
        lyrics.shiftOffsetBy(Number(msg.deltaMs) || 0, msg.reset, msg.automatic === true)
          .then(() => sendResponse({ success: true, lrcOffsetMs: store.track.lrcOffsetMs }))
          .catch((err) => sendResponse({ success: false, error: t(saveErrorKey(err)) }));
        return true;
      case MSG.TOGGLE_STATE:
        if (msg.key === "dubbing") {
          if (msg.value && (store.track.source === "asr" || !store.track.subtitles.length)) {
            sendResponse({ success: false, error: t(store.track.source === "asr" ? "dub_asr" : "dub_track") });
            return false;
          }
          const before = store.workLayers().showTrans;
          ensureOverlayUI();
          dubbing.enable(msg.value);
          if (before !== store.workLayers().showTrans) {
            store.cancelActiveTranslation();
            if (store.canTranslate()) batchOrchestrator.translateAllSubtitles(store.track.currentLang);
          }
          sendResponse({ success: true, dubbing: { ...store.dubbing } });
          return false;
        }
        if (msg.key === "autoPause") store.playback.autoPause = !!msg.value;
        else if (msg.key === "loopCurrent") playbackSync.setLoopCurrent(msg.value);
        else return false;
        if (store.dubbing.enabled) dubbing.reset(false);
        break;
      case MSG.TOGGLE_AI_ASR:
        if (store.asr.aiAsrActive || store.track.pending?.source === "asr") whisper.stop();
        else whisper.start();
        break;
      case MSG.JUMP_SUB:
        playbackSync.jumpSubtitle(msg.offset);
        break;
      case MSG.REPLAY_TOGGLE:
        playbackSync.replayOrToggle();
        break;
      case MSG.LOOP_MARK_BOUNDARY:
        handleMarkLoopBoundary(msg.which);
        break;
      case MSG.FOCUS_WORD: {
        const cue = store.track.subtitles[msg.index];
        if (!cue || msg.trackId !== store.track.selection?.id || !store.config.appearance.showOrig) {
          sendResponse({ success: false, error: t("ap_layer_orig") });
          return false;
        }
        const video = store.playback.videoEl;
        video.pause();
        video.currentTime = cue.startMs / 1000 + 0.01;
        playbackSync.checkSubtitleTick();
        overlay.focusFirstWord();
        break;
      }
      case MSG.SEEK_TO:
        playbackSync.seekToMs(msg.startMs);
        break;
      case MSG.SET_SPEAKER_SLOT: {
        if (!Number.isInteger(msg.index) || msg.index < 0 || msg.index >= store.track.subtitles.length) {
          sendResponse({ success: false, error: t("msg_no_sub") });
          return false;
        }
        const updated = store.setSpeakerOverride(msg.index, msg.slot);
        dubbing.onSpeakersUpdated(msg.index);
        notifyPopup({ type: MSG.LT_POPUP_SPEAKERS, speakerSlots: updated.speakerSlots });
        sendResponse({ success: true, ...updated });
        return false;
      }
      case MSG.SELECT_TRACK: {
        const track = store.track.tracks[msg.index];
        if (!track || !Number.isInteger(msg.index)) {
          sendResponse({ success: false, error: t("status_no_sub_found") });
          return false;
        }
        setStatus(t("msg_loading_sub"));
        adapter.selectTrack(track, adapterCtx);
        break;
      }
      case MSG.TRANSLATE_FULL_VIDEO:
        batchOrchestrator.translateAllSubtitles(store.track.currentLang, 0, { fullVideo: true, explicit: true });
        break;
      case MSG.RETRANSLATE:
        retranslateAll(true);
        break;
      default:
        return false;
    }
    sendResponse({ success: true });
    return false;
  }

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return false;
    if (!store.config.ready) {
      if (msg.playerOnly && (!adapter.isWatchPage() || !adapter.getVideoElement())) return false;
      initialized.then(() => handleCommand(msg, sendResponse));
      return true;
    }
    return handleCommand(msg, sendResponse);
  });

  const pageTypes = new Set([WINDOW_MSG.LT_CAPTIONS_DATA, WINDOW_MSG.LT_TIMEDTEXT_DATA,
    WINDOW_MSG.DT_BILI_TRACKS, WINDOW_MSG.DT_BILI_JSON, WINDOW_MSG.DT_BILI_RESOURCE_URL]);
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== TARGET_ORIGIN) return;
    const data = event.data;
    if (!data || !pageTypes.has(data.type)) return;
    syncVideo();
    if (!adapter.isWatchPage() || (data.videoId && data.videoId !== store.track.currentVideoId)) return;
    if (!store.canProcess()) {
      queued.set(data.type, data);
      return;
    }
    adapter.handlePageMessage(data, adapterCtx);
  });

  const initialized = getStorageKeys(["ltSettings", "ltAppearance", "ltDubbing"], api, { strict: true })
    .then((res) => {
      const { ltSettings, ltAppearance, ltDubbing } = { ...res, ...initialChanges };
      dubbing.configure(ltDubbing);
      initialChanges = null;
      store.applyStoredSettings(ltSettings, { initFlags: true });
      store.applyStoredAppearance(ltAppearance, ltSettings);
      if (ltAppearance?.appearanceVersion !== 3) migrateGlowV2(api).catch(() => {});
      setEnabledState(store.config.enabled);
    })
    .catch(() => {
      store.config.ready = true;
      setEnabledState(false);
      setStatus(t("status_conn_err"), true);
    });

  window.addEventListener("pagehide", () => { if (store.dubbing.enabled) dubbing.enable(false); });
  adapter.startLifecycle(adapterCtx);
})();
