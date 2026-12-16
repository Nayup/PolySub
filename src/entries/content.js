import { getApi } from "../platform/api.js";
import { MSG } from "../core/messages.js";
import { parseSrtOrVtt } from "../core/parsers/srt-vtt.js";
import { dtT } from "../i18n/index.js";
import {
  appendSavedWord,
  getLyricsOffsets,
  getStorageKeys,
  migrateGlowV2,
  onStorageChanged,
  patchAppearance,
  patchSettings,
  setLyricsOffset
} from "../platform/storage.js";
import { resolveContentAdapter } from "../adapters/content-registry.js";
import { createContentStore, needsRetranslate } from "../features/overlay/content-store.js";
import { exportSubtitles } from "../features/overlay/subtitle-exporter.js";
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
  const store = createContentStore({ defaultLang: adapter.defaultLang });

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
      const p = api.runtime.sendMessage(payload);
      if (p && typeof p.catch === "function") p.catch(() => {});
    } catch {}
  }

  function setStatus(msg, isError = false) {
    store.setStatus(msg, isError);
    notifyPopup({ type: MSG.LT_POPUP_STATUS, statusMsg: msg, statusIsError: isError });
  }

  // Feature instances (unidirectional wiring)
  const dictPopup = createDictPopup({
    store,
    sendBgMessage,
    appendSavedWord: (entry) => appendSavedWord(entry, api).catch(() => null),
    defaultSiteLang: adapter.defaultLang,
    t,
    onEnsureOverlay: () => ensureOverlayUI()
  });

  const overlay = createOverlayRenderer({
    store,
    getPlayerContainer: () => adapter.getPlayerContainer(),
    patchAppearance: (patch) => patchAppearance(patch, api),
    t,
    onWordClick: (word, rect, sentence) => dictPopup.handleWordClick(word, rect, sentence)
  });

  const playerToggle = createPlayerToggle({
    store,
    adapter,
    t,
    onToggle: () => {
      setEnabledState(!store.config.enabled, true);
      overlay.showToast(store.config.enabled ? t("toast_sub_on") : t("toast_sub_off"));
    }
  });

  const batchOrchestrator = createBatchOrchestrator({
    store,
    sendBgMessage,
    t,
    setStatus,
    onUpdateOverlayTranslation: (sub) => overlay.updateTranslationOnly(sub),
    onNotifyPopup: notifyPopup,
    onEmptySubtitlesRetranslate: () =>
      typeof adapter.onEmptySubtitlesRetranslate === "function" ? adapter.onEmptySubtitlesRetranslate() : false
  });

  const playbackSync = createPlaybackSync({
    store,
    getVideoElement: () => adapter.getVideoElement(),
    allowEmptySubtitleJumpFallback: () => !!adapter.allowEmptySubtitleJumpFallback,
    onRenderOverlay: (sub) => overlay.render(sub),
    onUpdateWordGlow: (ms) => overlay.updateWordGlow(ms),
    onNotifyPopup: notifyPopup,
    onMaybeTranslateNextWindow: (idx, dir) => batchOrchestrator.maybeTranslateNextWindow(idx, dir),
    onTranslateFromIndex: (idx, opts) => batchOrchestrator.translateAllSubtitles(store.track.currentLang, idx, opts)
  });

  const whisper = createWhisperCapturer({
    store,
    sendBgMessage,
    getVideoElement: () => adapter.getVideoElement(),
    ensureOverlayUI: () => ensureOverlayUI(),
    setStatus,
    t,
    onRenderOverlay: (sub) => overlay.render(sub),
    onNotifyPopup: notifyPopup
  });

  const lyrics = createLyricsController({
    store,
    sendBgMessage,
    getSavedOffsets: () => getLyricsOffsets(api),
    saveOffset: (vid, off) => setLyricsOffset(vid, off, api),
    getVideoMusicMeta: () => adapter.getVideoMusicMeta(store.playback.videoEl, store.track.currentVideoId),
    getVideoElement: () => adapter.getVideoElement(),
    stopAiAsr: () => whisper.stop(),
    ensureOverlayUI: () => ensureOverlayUI(),
    setStatus,
    t,
    onCheckSubtitleTick: () => playbackSync.checkSubtitleTick(),
    onNotifyPopup: notifyPopup,
    onTranslateAll: (lang) => batchOrchestrator.translateAllSubtitles(lang)
  });

  const shortcuts = createShortcutController({
    store,
    isWatchPage: () => adapter.isWatchPage(),
    onJump: (offset) => playbackSync.jumpSubtitle(offset),
    onReplay: () => playbackSync.replayOrToggle(),
    onSetLoop: (val) => playbackSync.setLoopCurrent(val),
    onShowToast: (msg) => overlay.showToast(msg),
    onNotifyPopup: notifyPopup,
    t
  });

  function ensureOverlayUI() {
    if (!document.body) return;
    overlay.ensureOverlayHost();
    dictPopup.ensurePopupHost();
    document.body.classList.toggle("lt-hide-yt-subs", store.config.enabled && store.config.settings.autoHideYtSubs);
    playbackSync.bindVideoEvents();
    playerToggle.ensure();
  }

  function setEnabledState(val, persist = true) {
    store.setEnabled(val);
    if (persist) {
      patchSettings({ enabled: store.config.enabled }, api).catch(() => {});
    }

    if (!store.config.enabled) {
      if (store.playback.loopResumeAt) {
        store.clearLoopTimer();
        if (store.playback.videoEl?.paused) store.playback.videoEl.play().catch(() => {});
      }
      overlay.hide();
      dictPopup.hide();
    } else {
      ensureOverlayUI();
      if (store.track.subtitles.length > 0) {
        playbackSync.checkSubtitleTick();
        if (store.playback.activeIndex !== -1) {
          overlay.render(store.track.subtitles[store.playback.activeIndex]);
        }
      } else if (typeof adapter.onEnabledWithoutSubtitles === "function") {
        adapter.onEnabledWithoutSubtitles();
      }
    }
    document.body?.classList.toggle("lt-hide-yt-subs", store.config.enabled && store.config.settings.autoHideYtSubs);
    playerToggle.update();
    notifyPopup({ type: MSG.LT_ENABLED_STATE, enabled: store.config.enabled });
  }

  function retranslateAll(forceRefresh = true) {
    if (typeof adapter.clearSiteCache === "function") adapter.clearSiteCache();
    batchOrchestrator.retranslateAll(forceRefresh);
  }

  const adapterCtx = {
    store,
    sendBgMessage,
    stopAiAsr: () => whisper.stop(),
    stopSyncTimer: () => playbackSync.stopSyncTimer(),
    ensureOverlayUI,
    renderOverlay: (sub) => overlay.render(sub),
    updateOverlayTranslationOnly: (sub) => overlay.updateTranslationOnly(sub),
    hideOverlay: () => overlay.hide(),
    ensurePlayerToggleButton: () => playerToggle.ensure(),
    isToggleMounted: () => playerToggle.isMounted(),
    setStatus,
    t,
    notifyPopup,
    checkSubtitleTick: () => playbackSync.checkSubtitleTick(),
    translateAll: (lang) => batchOrchestrator.translateAllSubtitles(lang),
    retranslateAll
  };

  // --- SYNCHRONOUS REGISTRATION AT document_start ---
  shortcuts.bind();

  onStorageChanged((changes) => {
    if (changes.ltAppearance?.newValue) {
      const prevAp = store.config.appearance;
      const { prevGlow, prevPhonetic, prevIpaAccent, next } = store.applyStoredAppearance(changes.ltAppearance.newValue);
      overlay.applyAppearance();
      const needsDomRebuild =
        prevAp.showOrig !== next.showOrig ||
        prevPhonetic !== next.showPhonetic ||
        prevAp.showTrans !== next.showTrans ||
        prevGlow !== next.glowMode ||
        prevAp.glowSpeed !== next.glowSpeed ||
        prevAp.lineTransition !== next.lineTransition;
      if (needsDomRebuild && store.playback.activeIndex !== -1) {
        overlay.render(store.track.subtitles[store.playback.activeIndex]);
      }
      if (prevGlow !== next.glowMode && store.playback.videoEl && !store.playback.videoEl.paused) {
        playbackSync.stopSyncTimer();
        playbackSync.startSyncTimer();
      }
      const phoneticToggled = prevPhonetic !== next.showPhonetic;
      const accentChanged = prevIpaAccent !== (next.ipaAccent || "auto");
      if (accentChanged && next.showPhonetic && store.track.subtitles.length > 0) {
        store.track.subtitles.forEach((s) => {
          s.phonetic = "";
          s.phoneticChecked = false;
        });
        if (store.playback.activeIndex !== -1) {
          overlay.updateTranslationOnly(store.track.subtitles[store.playback.activeIndex]);
        }
        batchOrchestrator.translateAllSubtitles(store.track.currentLang, null, {
          fullVideo: !store.config.settings.slidingWindowTranslate,
          forceRefresh: false
        });
      } else if (phoneticToggled || (accentChanged && next.showPhonetic)) {
        if (!prevPhonetic && next.showPhonetic && store.track.subtitles.length > 0) {
          batchOrchestrator.translateAllSubtitles(store.track.currentLang, null, {
            fullVideo: !store.config.settings.slidingWindowTranslate,
            forceRefresh: false
          });
        } else if (typeof adapter.onPhoneticToggle === "function") {
          adapter.onPhoneticToggle(adapterCtx);
        }
      }
    }
    if (changes.ltSettings?.newValue) {
      const { prev: oldS, next: newS } = store.applyStoredSettings(changes.ltSettings.newValue);
      if (typeof newS.enabled === "boolean" && newS.enabled !== store.config.enabled) {
        setEnabledState(newS.enabled, false);
      }
      document.body?.classList.toggle("lt-hide-yt-subs", store.config.enabled && newS.autoHideYtSubs);
      playerToggle.update();

      if (
        oldS.mergeShortSubs !== newS.mergeShortSubs &&
        typeof adapter.handleMergeShortSubsChange === "function" &&
        adapter.handleMergeShortSubsChange(newS.mergeShortSubs, adapterCtx)
      ) {
        return;
      }
      if (needsRetranslate(oldS, newS) && store.track.subtitles.length > 0) {
        retranslateAll(false);
      } else if (oldS.slidingWindowTranslate && !newS.slidingWindowTranslate && store.track.subtitles.length > 0) {
        batchOrchestrator.translateAllSubtitles(store.track.currentLang, null, { fullVideo: true });
      }
    }
  }, api);

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return false;
    if (isSubframe && !adapter.isWatchPage()) return false;

    if (msg.type === MSG.GET_STATE) {
      const meta = adapter.getVideoMusicMeta(store.playback.videoEl, store.track.currentVideoId);
      sendResponse(
        store.getPopupSnapshot({
          isWatchPage: adapter.isWatchPage(),
          site: adapter.id,
          videoTitle: meta.title
        })
      );
      return false;
    }

    if (msg.type === MSG.LOAD_LRCLIB) {
      lyrics.loadLrclibForCurrentVideo(msg.customQuery || "").then(sendResponse);
      return true;
    }

    if (msg.type === MSG.SHIFT_SUB_OFFSET) {
      const nextOffset = msg.reset ? 0 : store.track.lrcOffsetMs + (Number(msg.deltaMs) || 0);
      lyrics.applySubOffset(nextOffset);
      sendResponse({ success: true, lrcOffsetMs: store.track.lrcOffsetMs });
      return false;
    }

    if (msg.type === MSG.TOGGLE_STATE) {
      if (msg.key === "enabled") setEnabledState(msg.value, true);
      else if (msg.key === "autoPause") store.playback.autoPause = !!msg.value;
      else if (msg.key === "loopCurrent") playbackSync.setLoopCurrent(msg.value);
      return false;
    }

    if (msg.type === MSG.TOGGLE_AI_ASR) {
      if (store.asr.aiAsrActive) whisper.stop();
      else whisper.start();
      return false;
    }

    if (msg.type === MSG.LOAD_CUSTOM_SUBS) {
      whisper.stop();
      store.cancelActiveTranslation();
      ensureOverlayUI();
      const parsed = parseSrtOrVtt(msg.rawText || "");
      if (parsed.length === 0) {
        sendResponse({ success: false, error: t("status_srt_invalid") });
        return false;
      }
      store.setSubtitles(parsed, {
        lang: msg.sourceLang || "auto",
        isLrclib: false,
        offsetMs: 0
      });
      notifyPopup({ type: MSG.LT_POPUP_SYNC, subtitles: store.track.subtitles, activeIndex: -1 });
      playbackSync.checkSubtitleTick();
      batchOrchestrator.translateAllSubtitles(store.track.currentLang);
      sendResponse({ success: true, count: parsed.length });
      return false;
    }

    if (msg.type === MSG.JUMP_SUB) {
      playbackSync.jumpSubtitle(msg.offset);
      return false;
    }
    if (msg.type === MSG.REPLAY_TOGGLE) {
      playbackSync.replayOrToggle();
      return false;
    }
    if (msg.type === MSG.SEEK_TO) {
      playbackSync.seekToMs(msg.startMs);
      return false;
    }
    if (msg.type === MSG.SELECT_TRACK) {
      whisper.stop();
      store.cancelActiveTranslation();
      store.track.isLrclibActive = false;
      store.track.lrcOffsetMs = 0;
      store.track.currentTrackIndex = msg.index;
      const track = store.track.tracks[msg.index];
      setStatus(t("msg_loading_sub"), false);
      adapter.selectTrack(track, adapterCtx);
      return false;
    }
    if (msg.type === MSG.DOWNLOAD_SUBS) {
      sendResponse({ success: exportSubtitles(store.track.subtitles, msg.format || "srt_dual") });
      return false;
    }
    if (msg.type === MSG.TRANSLATE_FULL_VIDEO) {
      batchOrchestrator.translateAllSubtitles(store.track.currentLang, 0, { fullVideo: true, forceRefresh: false });
      return false;
    }
    if (msg.type === MSG.RETRANSLATE) {
      retranslateAll(true);
      return false;
    }
    return false;
  });

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== TARGET_ORIGIN) return;
    if (!event.data || typeof event.data !== "object") return;
    adapter.handlePageMessage(event.data, adapterCtx);
  });

  // Load initial settings & appearance asynchronously
  getStorageKeys(["ltSettings", "ltAppearance"], api)
    .then((res) => {
      if (res?.ltSettings) {
        store.applyStoredSettings(res.ltSettings, { initFlags: true });
      }
      let glowChanged = false;
      if (res?.ltAppearance) {
        const { prevGlow, next } = store.applyStoredAppearance(res.ltAppearance, res?.ltSettings);
        glowChanged = prevGlow !== next.glowMode;
        if (!res.ltAppearance.glowV2Migrated) migrateGlowV2(api).catch(() => {});
        overlay.applyAppearance();
      } else {
        const { prevGlow, next } = store.applyStoredAppearance(null, res?.ltSettings);
        glowChanged = prevGlow !== next.glowMode;
        migrateGlowV2(api).catch(() => {});
      }
      if (store.playback.activeIndex !== -1 && store.track.subtitles[store.playback.activeIndex]) {
        overlay.render(store.track.subtitles[store.playback.activeIndex]);
      }
      if (glowChanged && store.playback.videoEl && !store.playback.videoEl.paused) {
        playbackSync.stopSyncTimer();
        playbackSync.startSyncTimer();
      }
      document.body?.classList.toggle("lt-hide-yt-subs", store.config.enabled && store.config.settings.autoHideYtSubs);
      playerToggle.update();
    })
    .catch(() => {});

  adapter.startLifecycle(adapterCtx);
})();
