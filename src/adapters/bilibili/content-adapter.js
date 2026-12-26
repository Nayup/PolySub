import { maskSpeakerMarkers } from "../../core/parsers/speaker-markers.js";
import { MSG, WINDOW_MSG } from "../../core/messages.js";
import { needsPhoneticRomanization } from "../../core/language.js";
import { parseBiliSubtitleJson } from "../../core/parsers/bilibili.js";
import { buildTranslationCacheKey, isAllowedBiliSubUrl } from "../../core/translator-utils.js";
import { isBiliWatchLocation, postToPage } from "../base.js";

export function createBilibiliContentAdapter() {
  let biliObservedWrap = null;
  let biliDomObserver = null;
  const getVideoId = () => isWatchPage() ? location.pathname + location.search : null;
  let lastBiliDomText = "";
  const biliFetchedUrls = new Set();
  let cacheRevision = 0;
  const biliDomCache = new Map();
  let runtimeCtx = null;

  function isWatchPage() {
    return isBiliWatchLocation();
  }

  function getPlayerContainer() {
    return (
      document.querySelector(".bpx-player-video-area") ||
      document.querySelector(".bilibili-player-video-area") ||
      document.querySelector(".bpx-player-container")
    );
  }

  function getVideoElement() {
    return document.querySelector(".bpx-player-video-wrap video, .bilibili-player-video video, video");
  }

  function getToggleMountPoint() {
    const container =
      document.querySelector(".bpx-player-control-bottom-right") ||
      document.querySelector(".squirtle-controller-wrap-right") ||
      document.querySelector(".bilibili-player-video-control-bottom-right");
    if (!container) return null;

    let anchor =
      container.querySelector(".bpx-player-ctrl-subtitle") ||
      container.querySelector('[aria-label*="字幕"]') ||
      container.querySelector(".bpx-player-ctrl-volume") ||
      container.querySelector(".bpx-player-ctrl-setting") ||
      container.querySelector(".squirtle-subtitle-wrap") ||
      container.querySelector(".squirtle-volume-wrap");
    while (anchor && anchor.parentNode && anchor.parentNode !== container) {
      anchor = anchor.parentNode;
    }
    return { container, anchor };
  }

  function getVideoMusicMeta(videoEl, currentVideoId) {
    const titleEl = document.querySelector("h1.video-title") || document.querySelector(".video-title");
    const title = (titleEl?.textContent || document.title || "")
      .replace(/^\(\d+\)\s*/, "")
      .replace(/_哔哩哔哩_bilibili$/i, "")
      .trim();
    const chEl = document.querySelector(".up-name");
    const channel = (chEl?.textContent || "").trim();
    const v = videoEl || getVideoElement();
    const duration = v && Number.isFinite(v.duration) ? Math.round(v.duration) : 0;
    const videoId = currentVideoId || location.pathname;
    return { videoId, title, channel, duration };
  }

  let lastBiliJsonData = null;
  let lastBiliTrackLang = "zh-CN";

  function loadBiliJsonData(jsonData, trackLang, ctx, request) {
    const { store, commitTrack } = ctx;
    if (!store.canProcess() || !store.isCurrent(request)) return false;
    lastBiliJsonData = jsonData;
    lastBiliTrackLang = trackLang || "zh-CN";
    // The final language is inferred below. Reuse only the worker cache after detection.
    const parsed = parseBiliSubtitleJson(jsonData, null, { mergeShortSubs: store.config.settings.mergeShortSubs });
    if (parsed.length === 0) return false;

    if (store.track.tracks.length === 0) {
      store.track.tracks = [{ languageCode: trackLang || "zh-CN", name: "Bilibili Subtitle", isAuto: false }];
      store.track.currentTrackIndex = 0;
    }
    const activeTrack = store.track.tracks[request.index];
    let resolvedLang = trackLang || activeTrack?.languageCode || "auto";
    // Detect actual subtitle script so English videos on Bilibili never get stuck under default "zh-CN"
    const sampleLines = parsed.slice(0, 12).map((s) => s.text);
    const hasAnyNonLatin = sampleLines.some((line) => needsPhoneticRomanization(line, "auto"));
    const latinLines = sampleLines.filter((line) => /[A-Za-z]/.test(line)).length;
    if (!hasAnyNonLatin && latinLines >= Math.max(1, Math.ceil(sampleLines.length * 0.5)) && resolvedLang.toLowerCase().startsWith("zh")) {
      resolvedLang = "auto";
    }

    return commitTrack(request, parsed, { lang: resolvedLang });
  }

  function readBiliSubFromDom() {
    if (!biliObservedWrap) return "";
    let nodes = biliObservedWrap.querySelectorAll(
      ".bili-subtitle-x-subtitle-panel-major-group .bili-subtitle-x-subtitle-panel-text"
    );
    if (!nodes.length) {
      nodes = biliObservedWrap.querySelectorAll(
        ".bili-subtitle-x-subtitle-panel-text, .bpx-player-subtitle-panel-text, .bilibili-player-video-subtitle-item-text"
      );
    }
    return Array.from(nodes).map((el) => maskSpeakerMarkers(el.textContent).replace(/\s+/g, " ").trim()).filter(Boolean).join(" ");
  }

  function handleBiliDomTextChange(forceRefresh = false) {
    if (!runtimeCtx) return;
    const { store, ensureOverlayUI, renderOverlay, updateOverlayTranslationOnly, sendBgMessage } = runtimeCtx;
    if (!store.canProcess() || getVideoId() !== store.track.currentVideoId ||
        store.track.subtitles.length || store.asr.aiAsrActive) return;
    const text = readBiliSubFromDom();
    if (text === lastBiliDomText) return;
    lastBiliDomText = text;

    if (!text) {
      renderOverlay(null);
      return;
    }

    ensureOverlayUI();
    const needPhonetic = store.isPhoneticEnabled();
    const ipaAccent = store.config.appearance.ipaAccent || "auto";
    const { settings, appearance } = store.config;
    const needTranslation = appearance.showTrans !== false;
    const lineSourceLang =
      !needsPhoneticRomanization(text, "auto") && /[A-Za-z]/.test(text) && (store.track.currentLang || "").toLowerCase().startsWith("zh")
        ? "auto"
        : store.track.currentLang || "auto";
    const cacheKey = (needTranslation ? "tr:" : "ph:") + buildTranslationCacheKey(
      settings.provider, settings, lineSourceLang, settings.targetLang, text, needPhonetic, ipaAccent
    );
    const revision = cacheRevision;
    const cached = biliDomCache.get(cacheKey);
    if (cached) {
      renderOverlay({ startMs: 0, endMs: 4000, text, trans: cached.trans || "", phonetic: cached.phonetic || "" });
      return;
    }
    renderOverlay({ startMs: 0, endMs: 4000, text, trans: "", phonetic: "" });

    if (!store.canTranslate()) return;
    const runId = store.translation.translateRunId;

    sendBgMessage({
      type: MSG.TRANSLATE_BATCH,
      texts: [text],
      sourceLang: lineSourceLang,
      targetLang: settings.targetLang || "vi",
      needTranslation, needPhonetic, forceRefresh,
      ipaAccent
    })
      .then((res) => {
        if (!store.canTranslate() || store.translation.translateRunId !== runId ||
            store.track.subtitles.length || getVideoId() !== store.track.currentVideoId) return;
        const tr = res?.translations?.[0] || "";
        const ph = res?.phonetics?.[0] || "";
        if (res?.success && (tr || ph)) {
          const complete = (!needTranslation || tr || res.skipped?.[0]) &&
            (!needPhonetic || ph || res.phoneticStatus?.[0] === "unsupported");
          if (revision === cacheRevision && complete && !res.fallbackUsed) {
            if (biliDomCache.size >= 500) biliDomCache.delete(biliDomCache.keys().next().value);
            biliDomCache.set(cacheKey, { trans: tr, phonetic: ph });
          }
          if (lastBiliDomText === text) {
            updateOverlayTranslationOnly({
              text,
              trans: tr,
              phonetic: ph
            });
          }
        }
      })
      .catch(() => {});
  }

  function resetForNavigation() {
    biliDomObserver?.disconnect();
    biliObservedWrap = null;
    lastBiliDomText = "";
    lastBiliJsonData = null;
    biliFetchedUrls.clear();
    biliDomCache.clear();
    if (isWatchPage()) postToPage({ type: WINDOW_MSG.DT_BILI_RESCAN, clearCache: true });
  }

  async function selectTrack(track, ctx, manual = true) {
    const { store, sendBgMessage, setStatus, t, notifyTrack } = ctx;
    if (!store.canProcess() || !track?.url || !isAllowedBiliSubUrl(track.url)) {
      if (manual) setStatus(t("status_no_sub_found"), true);
      return;
    }
    if (!manual && (store.hasManualSelection() || store.track.subtitles.length || biliFetchedUrls.has(track.url))) return;
    biliFetchedUrls.add(track.url);
    const index = Math.max(0, store.track.tracks.indexOf(track));
    const request = store.beginSelection("bilibili", index, manual);
    try {
      const res = await sendBgMessage({ type: MSG.FETCH_BILI_SUB_URL, url: track.url });
      if (!store.canProcess() || !store.isCurrent(request)) return;
      if (res?.success && loadBiliJsonData(res.data, track.languageCode, ctx, request)) return;
      throw new Error(res?.error || t("status_no_sub_found"));
    } catch (err) {
      if (!store.canProcess() || !store.isCurrent(request)) return;
      store.track.pending = null;
      biliFetchedUrls.delete(track.url);
      if (manual) {
        setStatus(err.message || t("status_conn_err"), true);
        notifyTrack();
      }
    }
  }

  function handlePageMessage(data, ctx) {
    const { store, notifyTrack } = ctx;
    if (!isWatchPage() || !store.canProcess() || (data.videoId && data.videoId !== getVideoId())) return false;
    if (data.type === WINDOW_MSG.DT_BILI_TRACKS) {
      if (store.hasManualSelection() && store.track.tracks.length) return true;
      const tracks = Array.isArray(data.tracks)
        ? data.tracks.slice(0, 100).filter((tr) => tr && typeof tr === "object" && (!tr.url || isAllowedBiliSubUrl(tr.url)))
        : [];
      if (!tracks.length) return true;
      store.track.tracks = tracks;
      if (!store.hasManualSelection()) {
        const prefIdx = Math.max(0, tracks.findIndex((tr) => !tr.isAuto));
        store.track.currentTrackIndex = prefIdx;
        selectTrack(tracks[prefIdx], ctx, false);
      }
      notifyTrack();
      return true;
    }

    if (store.hasManualSelection()) return true;
    if (data.type === WINDOW_MSG.DT_BILI_JSON) {
      if (!Array.isArray(data.data?.body) || !data.data.body.length || data.data.body.length > 20000) return true;
      const matchedIdx = store.track.tracks.findIndex((tr) => tr.url && tr.url === data.url);
      const idx = matchedIdx < 0 ? Math.max(0, store.track.currentTrackIndex) : matchedIdx;
      const request = store.beginSelection("bilibili", idx, false);
      if (loadBiliJsonData(data.data, store.track.tracks[idx]?.languageCode, ctx, request)) {
        if (typeof data.url === "string") biliFetchedUrls.add(data.url);
      } else {
        store.track.pending = null;
      }
      return true;
    }

    if (data.type === WINDOW_MSG.DT_BILI_RESOURCE_URL) {
      const track = store.track.tracks.find((tr) => tr.url === data.url);
      if (track || !store.track.tracks.length) selectTrack(track || { url: data.url }, ctx, false);
      return true;
    }
    return false;
  }

  function onEnabledWithoutSubtitles() {
    if (!runtimeCtx) return;
    const { track } = runtimeCtx.store;
    if (!track.pending) selectTrack(track.tracks[track.currentTrackIndex], runtimeCtx, false);
    lastBiliDomText = "";
    handleBiliDomTextChange();
  }

  function onPhoneticToggle() {
    if (!runtimeCtx) return;
    if (runtimeCtx.store.track.subtitles.length === 0) {
      lastBiliDomText = "";
      handleBiliDomTextChange();
    }
  }

  function onEmptySubtitlesRetranslate(forceRefresh) {
    biliDomCache.clear();
    lastBiliDomText = "";
    handleBiliDomTextChange(forceRefresh);
    return true;
  }

  function handleMergeShortSubsChange(merge, ctx) {
    const { store, commitTrack } = ctx;
    if (store.track.source !== "bilibili" || !lastBiliJsonData || store.track.pending) return false;
    const parsed = parseBiliSubtitleJson(lastBiliJsonData, null, { mergeShortSubs: merge });
    if (!parsed.length) return false;
    return commitTrack(store.track.selection, parsed, { lang: store.track.currentLang || lastBiliTrackLang });
  }

  function clearSiteCache() {
    cacheRevision++;
    biliDomCache.clear();
  }

  function startLifecycle(ctx) {
    runtimeCtx = ctx;
    const { store, ensureOverlayUI, renderOverlay, syncVideo } = ctx;

    const tickBiliObserver = () => {
      if (document.hidden) return;
      syncVideo();
      if (!isWatchPage()) return;
      ensureOverlayUI();
      if (!store.canProcess() || store.track.subtitles.length > 0) return;

      const wrap =
        document.querySelector(".bpx-player-subtitle-wrap") ||
        document.querySelector(".bili-subtitle-x-subtitle-panel") ||
        document.querySelector(".bilibili-player-video-subtitle");

      if (!wrap) {
        if (biliObservedWrap) {
          biliObservedWrap = null;
          if (biliDomObserver) biliDomObserver.disconnect();
          lastBiliDomText = "";
          renderOverlay(null);
        }
        return;
      }

      if (wrap !== biliObservedWrap) {
        biliObservedWrap = wrap;
        if (biliDomObserver) biliDomObserver.disconnect();
        biliDomObserver = new MutationObserver(() => handleBiliDomTextChange());
        biliDomObserver.observe(wrap, { childList: true, subtree: true, characterData: true });
        handleBiliDomTextChange();
      }
    };

    window.addEventListener("popstate", tickBiliObserver);
    setInterval(tickBiliObserver, 800);
  }

  return {
    id: "bilibili",
    defaultLang: "zh-CN",
    allowEmptySubtitleJumpFallback: true,
    toggleButtonConfig: {
      tagName: "div",
      className: "bpx-player-ctrl-btn lt-player-toggle-btn",
      btnCss:
        "position:relative;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:30px;height:26px;margin:0 6px;cursor:pointer;background:transparent;border:none;padding:0;vertical-align:middle;z-index:20;",
      imgCss:
        "width:20px;height:20px;border-radius:5px;object-fit:contain;pointer-events:none;display:block;transition:opacity 0.15s ease,filter 0.15s ease;",
      slashSize: "22",
      barCss:
        "position:absolute;bottom:0px;left:50%;transform:translateX(-50%);width:16px;height:2px;border-radius:2px;background:#ecd08b;pointer-events:none;transition:opacity 0.15s ease;"
    },
    matches: (loc) => (loc.hostname || "").includes("bilibili.com"),
    isEmbedFrame: (loc) => (loc.hostname || "").startsWith("player."),
    isWatchPage,
    getPlayerContainer,
    getNativeCaptionElement: () => readBiliSubFromDom() ? biliObservedWrap : null,
    getVideoElement,
    getVideoId,
    resetForNavigation,
    setEnabled: (enabled) => {
      if (!enabled) biliFetchedUrls.clear();
    },
    getToggleMountPoint,
    getVideoMusicMeta,
    selectTrack,
    handlePageMessage,
    handleMergeShortSubsChange,
    onEnabledWithoutSubtitles,
    onPhoneticToggle,
    onEmptySubtitlesRetranslate,
    clearSiteCache,
    startLifecycle
  };
}
