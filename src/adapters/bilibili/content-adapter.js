import { MSG, WINDOW_MSG } from "../../core/messages.js";
import { needsPhoneticRomanization } from "../../core/language.js";
import { parseBiliSubtitleJson } from "../../core/parsers/bilibili.js";
import { isAllowedBiliSubUrl } from "../../core/translator-utils.js";
import { isBiliWatchLocation, postToPage } from "../base.js";

export function createBilibiliContentAdapter() {
  let biliObservedWrap = null;
  let biliDomObserver = null;
  let lastBiliUrl = typeof location !== "undefined" ? location.href : "";
  let lastBiliDomText = "";
  const biliFetchedUrls = new Set();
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

  function loadBiliJsonData(jsonData, trackLang, ctx) {
    const { store, ensureOverlayUI, notifyPopup, checkSubtitleTick, translateAll } = ctx;
    const parsed = parseBiliSubtitleJson(jsonData, biliDomCache);
    if (parsed.length === 0) return;

    store.cancelActiveTranslation();
    ensureOverlayUI();
    store.track.currentVideoId = location.pathname + location.search;

    if (store.track.tracks.length === 0) {
      store.track.tracks = [{ languageCode: trackLang || "zh-CN", name: "Bilibili Subtitle", isAuto: false }];
      store.track.currentTrackIndex = 0;
    }
    const activeTrack = store.track.tracks[store.track.currentTrackIndex];
    let resolvedLang = trackLang || activeTrack?.languageCode || "auto";
    // Detect actual subtitle script so English videos on Bilibili never get stuck under default "zh-CN"
    const sampleLines = parsed.slice(0, 12).map((s) => s.text);
    const hasAnyNonLatin = sampleLines.some((line) => needsPhoneticRomanization(line, "auto"));
    const latinLines = sampleLines.filter((line) => /[A-Za-z]/.test(line)).length;
    if (!hasAnyNonLatin && latinLines >= Math.max(1, Math.ceil(sampleLines.length * 0.5)) && resolvedLang.toLowerCase().startsWith("zh")) {
      resolvedLang = "auto";
    }

    store.setSubtitles(parsed, { lang: resolvedLang, isLrclib: false, offsetMs: 0 });

    notifyPopup({
      type: MSG.LT_POPUP_FULL_REFRESH,
      tracks: store.track.tracks,
      currentTrackIndex: store.track.currentTrackIndex,
      subtitles: store.track.subtitles,
      activeIndex: -1
    });

    checkSubtitleTick();
    translateAll(resolvedLang);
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
    return Array.from(nodes).map((el) => el.textContent.trim()).filter(Boolean).join(" ");
  }

  function handleBiliDomTextChange() {
    if (!runtimeCtx) return;
    const { store, ensureOverlayUI, renderOverlay, updateOverlayTranslationOnly, sendBgMessage } = runtimeCtx;
    if (store.track.subtitles.length > 0 || !store.config.enabled) return;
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
    const cacheKey = `${needPhonetic ? `p1:${ipaAccent}` : "p0"}::${text}`;
    const cached = biliDomCache.get(cacheKey);
    if (cached) {
      renderOverlay({ startMs: 0, endMs: 4000, text, trans: cached.trans || "", phonetic: cached.phonetic || "" });
      return;
    }
    renderOverlay({ startMs: 0, endMs: 4000, text, trans: "", phonetic: "" });

    const lineSourceLang =
      !needsPhoneticRomanization(text, "auto") && /[A-Za-z]/.test(text) && (store.track.currentLang || "").toLowerCase().startsWith("zh")
        ? "auto"
        : store.track.currentLang || "auto";

    sendBgMessage({
      type: MSG.TRANSLATE_BATCH,
      texts: [text],
      sourceLang: lineSourceLang,
      targetLang: store.config.settings.targetLang || "vi",
      needPhonetic,
      ipaAccent
    })
      .then((res) => {
        const tr = res?.translations?.[0] || "";
        const ph = res?.phonetics?.[0] || "";
        if (res?.success && (tr || ph)) {
          if (biliDomCache.size >= 500) biliDomCache.delete(biliDomCache.keys().next().value);
          biliDomCache.set(cacheKey, { trans: tr, phonetic: ph });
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

  function resetBiliForNavigation(ctx) {
    const { store, stopAiAsr, renderOverlay } = ctx;
    lastBiliUrl = location.href;
    store.cancelActiveTranslation();
    stopAiAsr();
    store.resetTrackState({ lang: "zh-CN" });
    lastBiliDomText = "";
    biliFetchedUrls.clear();
    biliDomCache.clear();
    renderOverlay(null);
    postToPage({ type: WINDOW_MSG.DT_BILI_RESCAN, clearCache: true });
  }

  function selectTrack(track, ctx) {
    const { sendBgMessage, setStatus, t } = ctx;
    if (!track?.url) return;
    sendBgMessage({ type: MSG.FETCH_BILI_SUB_URL, url: track.url })
      .then((res) => {
        if (res?.success && res.data) {
          loadBiliJsonData(res.data, track.languageCode || "zh-CN", ctx);
        } else {
          setStatus(res?.error || t("status_no_sub_found"), true);
        }
      })
      .catch((err) => setStatus(err?.message || t("status_conn_err"), true));
  }

  function handlePageMessage(data, ctx) {
    const { store, sendBgMessage, notifyPopup } = ctx;

    if (data.type === WINDOW_MSG.DT_BILI_TRACKS) {
      if (!isWatchPage()) return true;
      const tracks = Array.isArray(data.tracks)
        ? data.tracks.slice(0, 100).filter((tr) => tr && typeof tr === "object" && (!tr.url || isAllowedBiliSubUrl(tr.url)))
        : [];
      if (tracks.length === 0) return true;
      store.track.tracks = tracks;
      const prefIdx = tracks.findIndex((tr) => !tr.isAuto);
      store.track.currentTrackIndex = prefIdx !== -1 ? prefIdx : 0;
      notifyPopup({
        type: MSG.LT_POPUP_FULL_REFRESH,
        tracks: store.track.tracks,
        currentTrackIndex: store.track.currentTrackIndex,
        subtitles: store.track.subtitles,
        activeIndex: store.playback.activeIndex
      });

      const chosen = tracks[store.track.currentTrackIndex];
      if (chosen?.url && store.track.subtitles.length === 0 && !biliFetchedUrls.has(chosen.url)) {
        biliFetchedUrls.add(chosen.url);
        sendBgMessage({ type: MSG.FETCH_BILI_SUB_URL, url: chosen.url })
          .then((res) => {
            if (res?.success && res.data && store.track.subtitles.length === 0) {
              loadBiliJsonData(res.data, chosen.languageCode || "zh-CN", ctx);
            }
          })
          .catch(() => {});
      }
      return true;
    }

    if (data.type === WINDOW_MSG.DT_BILI_JSON) {
      if (!isWatchPage()) return true;
      if (!data.data || !Array.isArray(data.data.body) || data.data.body.length > 20000) return true;
      if (data.url && typeof data.url === "string") biliFetchedUrls.add(data.url);
      const matchedIdx = store.track.tracks.findIndex((tr) => tr.url && tr.url === data.url);
      if (matchedIdx !== -1) store.track.currentTrackIndex = matchedIdx;
      const lang = matchedIdx !== -1 ? store.track.tracks[matchedIdx].languageCode : null;
      loadBiliJsonData(data.data, lang, ctx);
      return true;
    }

    if (data.type === WINDOW_MSG.DT_BILI_RESOURCE_URL) {
      if (!isWatchPage()) return true;
      const u = data.url;
      if (!isAllowedBiliSubUrl(u) || biliFetchedUrls.has(u) || store.track.subtitles.length > 0) return true;
      biliFetchedUrls.add(u);
      sendBgMessage({ type: MSG.FETCH_BILI_SUB_URL, url: u })
        .then((res) => {
          if (res?.success && res.data && store.track.subtitles.length === 0) {
            loadBiliJsonData(res.data, null, ctx);
          }
        })
        .catch(() => {});
      return true;
    }

    return false;
  }

  function onEnabledWithoutSubtitles() {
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

  function onEmptySubtitlesRetranslate() {
    biliDomCache.clear();
    lastBiliDomText = "";
    handleBiliDomTextChange();
    return true;
  }

  function clearSiteCache() {
    biliDomCache.clear();
  }

  function startLifecycle(ctx) {
    runtimeCtx = ctx;
    const { store, ensureOverlayUI, renderOverlay, hideOverlay } = ctx;

    const tickBiliObserver = () => {
      if (document.hidden) return;
      if (location.href !== lastBiliUrl) {
        if (isWatchPage()) resetBiliForNavigation(ctx);
        else {
          lastBiliUrl = location.href;
          hideOverlay();
        }
      }
      if (!isWatchPage()) return;

      ensureOverlayUI();
      if (store.track.subtitles.length > 0) return;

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
        biliDomObserver = new MutationObserver(handleBiliDomTextChange);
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
    getVideoElement,
    getToggleMountPoint,
    getVideoMusicMeta,
    selectTrack,
    handlePageMessage,
    onEnabledWithoutSubtitles,
    onPhoneticToggle,
    onEmptySubtitlesRetranslate,
    clearSiteCache,
    startLifecycle
  };
}
