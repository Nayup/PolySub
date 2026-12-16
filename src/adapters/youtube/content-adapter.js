import { MSG, WINDOW_MSG } from "../../core/messages.js";
import { parseJson3Events } from "../../core/parsers/json3.js";
import { extractYtVideoIdFromLocation, isValidYtVideoId, postToPage } from "../base.js";

export function createYoutubeContentAdapter() {
  function isWatchPage() {
    return !!extractYtVideoIdFromLocation();
  }

  function getPlayerContainer() {
    if (location.pathname.startsWith("/shorts/")) {
      const activeReel = document.querySelector(
        "ytd-reel-video-renderer[is-active] #shorts-player, ytd-reel-video-renderer[is-active] .html5-video-player"
      );
      if (activeReel) return activeReel;
    }
    return (
      document.getElementById("movie_player") ||
      document.getElementById("shorts-player") ||
      document.querySelector(".html5-video-player")
    );
  }

  function getVideoElement() {
    if (location.pathname.startsWith("/shorts/")) {
      const activeVid = document.querySelector("ytd-reel-video-renderer[is-active] video");
      if (activeVid) return activeVid;
    }
    const player = getPlayerContainer();
    return (
      player?.querySelector("video.html5-main-video") ||
      player?.querySelector("video") ||
      document.querySelector("video.html5-main-video")
    );
  }

  function getToggleMountPoint() {
    const player = getPlayerContainer() || document;
    const anchor = player.querySelector(".ytp-subtitles-button");
    const container =
      anchor?.parentNode ||
      player.querySelector(".ytp-right-controls-left") ||
      player.querySelector(".ytp-right-controls");
    return container ? { container, anchor } : null;
  }

  function getVideoMusicMeta(videoEl, currentVideoId) {
    const titleEl =
      document.querySelector("h1.ytd-watch-metadata yt-formatted-string") ||
      document.querySelector("#title h1 yt-formatted-string") ||
      document.querySelector("ytd-reel-video-renderer[is-active] h2.title");
    const title = (titleEl?.textContent || document.title || "")
      .replace(/^\(\d+\)\s*/, "")
      .replace(/\s*-\s*YouTube$/i, "")
      .trim();

    const chEl =
      document.querySelector("#owner #channel-name a") ||
      document.querySelector("ytd-video-owner-renderer ytd-channel-name a") ||
      document.querySelector("ytd-reel-video-renderer[is-active] ytd-channel-name a");
    const channel = (chEl?.textContent || "").replace(/\s*-\s*Topic$/i, "").trim();

    const v = videoEl || getVideoElement();
    const duration = v && Number.isFinite(v.duration) ? Math.round(v.duration) : 0;
    const videoId = extractYtVideoIdFromLocation() || currentVideoId || "";
    return { videoId, title, channel, duration };
  }

  function selectTrack(track) {
    if (track) {
      postToPage({ type: WINDOW_MSG.LT_SELECT_TRACK, track });
    }
  }

  function handlePageMessage(data, ctx) {
    const { store, stopAiAsr, ensureOverlayUI, renderOverlay, setStatus, t, notifyPopup, checkSubtitleTick, translateAll } = ctx;

    if (data.type === WINDOW_MSG.LT_CAPTIONS_DATA) {
      if (!isWatchPage()) return true;
      const vid = data.videoId;
      const activeVid = extractYtVideoIdFromLocation();
      if (!isValidYtVideoId(vid) || (activeVid && vid !== activeVid)) return true;
      if (!Array.isArray(data.tracks) || data.tracks.length > 100) return true;

      stopAiAsr();
      store.cancelActiveTranslation();
      ensureOverlayUI();
      store.track.isLrclibActive = false;
      store.track.lrcOffsetMs = 0;
      store.track.currentVideoId = vid;
      store.track.tracks = data.tracks;
      store.track.subtitles = [];
      store.track.rawJson3 = null;
      store.playback.activeIndex = -1;
      renderOverlay(null);

      if (store.track.tracks.length === 0) {
        setStatus(t("status_yt_no_sub"), false);
      } else {
        const preferredIdx =
          store.track.tracks.findIndex((tr) => tr.isDefault && !tr.isAuto) !== -1
            ? store.track.tracks.findIndex((tr) => tr.isDefault && !tr.isAuto)
            : store.track.tracks.findIndex((tr) => tr.isDefault) !== -1
              ? store.track.tracks.findIndex((tr) => tr.isDefault)
              : store.track.tracks.findIndex((tr) => /^en\b/i.test(tr.languageCode || "") && !tr.isAuto) !== -1
                ? store.track.tracks.findIndex((tr) => /^en\b/i.test(tr.languageCode || "") && !tr.isAuto)
                : store.track.tracks.findIndex((tr) => !tr.isAuto);
        store.track.currentTrackIndex = preferredIdx !== -1 ? preferredIdx : 0;
        setStatus(t("msg_loading_sub"), false);
      }
      notifyPopup({
        type: MSG.LT_POPUP_FULL_REFRESH,
        tracks: store.track.tracks,
        currentTrackIndex: store.track.currentTrackIndex,
        subtitles: store.track.subtitles,
        activeIndex: -1
      });
      return true;
    }

    if (data.type === WINDOW_MSG.LT_TIMEDTEXT_DATA) {
      if (!isWatchPage()) return true;
      const activeVid = extractYtVideoIdFromLocation();
      if (
        data.videoId &&
        ((store.track.currentVideoId && data.videoId !== store.track.currentVideoId) ||
          (activeVid && data.videoId !== activeVid))
      ) {
        return true;
      }
      if (!data.data || !Array.isArray(data.data.events) || data.data.events.length > 20000) return true;

      stopAiAsr();
      store.cancelActiveTranslation();
      ensureOverlayUI();
      const parsed = parseJson3Events(data.data, store.config.settings.mergeShortSubs);
      store.setSubtitles(parsed, { isLrclib: false, offsetMs: 0, rawJson3: data.data });
      notifyPopup({ type: MSG.LT_POPUP_SYNC, subtitles: store.track.subtitles, activeIndex: -1 });

      if (store.track.subtitles.length > 0) {
        store.track.currentLang =
          typeof data.lang === "string" && data.lang ? data.lang.replace(/^ai-/i, "").trim() : "auto";
        checkSubtitleTick();
        translateAll(store.track.currentLang);
      } else {
        setStatus(t("status_no_sub_found"), false);
      }
      return true;
    }

    return false;
  }

  function handleMergeShortSubsChange(newMergeShortSubs, ctx) {
    const { store, retranslateAll } = ctx;
    if (!store.track.isLrclibActive && store.track.rawJson3) {
      store.cancelActiveTranslation();
      const parsed = parseJson3Events(store.track.rawJson3, newMergeShortSubs);
      store.setSubtitles(parsed, { isLrclib: false, offsetMs: 0 });
      retranslateAll(false);
      return true;
    }
    return false;
  }

  function startLifecycle(ctx) {
    const { store, stopAiAsr, stopSyncTimer, ensureOverlayUI, hideOverlay, ensurePlayerToggleButton, isToggleMounted } = ctx;
    let lastYtHref = location.href;

    const onYtNavigate = () => {
      stopAiAsr();
      store.cancelActiveTranslation();
      stopSyncTimer();
      store.track.isLrclibActive = false;
      store.track.lrcOffsetMs = 0;
      store.playback.videoEl = null;
      if (isWatchPage()) {
        setTimeout(() => {
          ensureOverlayUI();
        }, 450);
      } else {
        hideOverlay();
      }
    };

    window.addEventListener("yt-navigate-finish", onYtNavigate);
    setInterval(() => {
      if (document.hidden) return;
      if (location.href !== lastYtHref) {
        lastYtHref = location.href;
        onYtNavigate();
      }
      if (isWatchPage() && !isToggleMounted()) {
        ensurePlayerToggleButton();
      }
    }, 1000);
  }

  return {
    id: "youtube",
    defaultLang: "auto",
    allowEmptySubtitleJumpFallback: false,
    toggleButtonConfig: {
      tagName: "button",
      className: "ytp-button lt-player-toggle-btn",
      btnCss:
        "position:relative;display:inline-flex;align-items:center;justify-content:center;vertical-align:top;cursor:pointer;background:transparent;border:none;padding:0;",
      imgCss:
        "width:22px;height:22px;border-radius:5px;object-fit:contain;pointer-events:none;transition:opacity 0.15s ease,filter 0.15s ease;",
      slashSize: "24",
      barCss:
        "position:absolute;bottom:4px;left:50%;transform:translateX(-50%);width:18px;height:2.5px;border-radius:2px;background:#ecd08b;pointer-events:none;transition:opacity 0.15s ease;"
    },
    matches: (loc) => (loc.hostname || "").includes("youtube.com"),
    isEmbedFrame: (loc) => (loc.pathname || "").startsWith("/embed/"),
    isWatchPage,
    getPlayerContainer,
    getVideoElement,
    getToggleMountPoint,
    getVideoMusicMeta,
    selectTrack,
    handlePageMessage,
    handleMergeShortSubsChange,
    startLifecycle
  };
}
