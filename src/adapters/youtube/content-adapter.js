import { WINDOW_MSG } from "../../core/messages.js";
import { parseJson3Events } from "../../core/parsers/json3.js";
import { extractYtVideoIdFromLocation, isValidYtVideoId, postToPage } from "../base.js";
import { getYoutubePlayer as getPlayerContainer, isShortsPage } from "./player.js";

export function createYoutubeContentAdapter() {
  function isWatchPage() {
    return !!extractYtVideoIdFromLocation();
  }

  function getVideoElement() {
    const player = getPlayerContainer();
    return (
      player?.querySelector("video.html5-main-video") ||
      player?.querySelector("video") ||
      (isShortsPage() ? null : document.querySelector("video.html5-main-video"))
    );
  }

  function getToggleMountPoint() {
    const player = getPlayerContainer() || (isShortsPage() ? null : document);
    if (!player) return null;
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

  function selectTrack(track, { store, notifyTrack }) {
    const request = store.beginSelection("youtube", store.track.tracks.indexOf(track));
    postToPage({ type: WINDOW_MSG.LT_SELECT_TRACK, track, requestId: request.id });
    notifyTrack();
  }

  function handlePageMessage(data, ctx) {
    const { store, setStatus, t, notifyTrack, commitTrack } = ctx;
    const activeVid = extractYtVideoIdFromLocation();
    if (!activeVid || (data.videoId && data.videoId !== activeVid)) return false;

    if (data.type === WINDOW_MSG.LT_CAPTIONS_DATA) {
      if (!isValidYtVideoId(data.videoId) || !Array.isArray(data.tracks) || data.tracks.length > 100) return true;
      if (store.hasManualSelection() && store.track.tracks.length) return true;
      const tracks = data.tracks.filter((tr) => typeof tr?.languageCode === "string");
      store.track.tracks = tracks;
      if (!store.hasManualSelection()) {
        const preferred =
          tracks.find((tr) => tr.languageCode === store.track.currentLang) ||
          tracks.find((tr) => tr.isDefault && !tr.isAuto) ||
          tracks.find((tr) => tr.isDefault) ||
          tracks.find((tr) => /^en\b/i.test(tr.languageCode) && !tr.isAuto) ||
          tracks.find((tr) => !tr.isAuto);
        store.track.currentTrackIndex = Math.max(0, tracks.indexOf(preferred));
        if (store.track.selection) store.track.selection.index = store.track.currentTrackIndex;
        if (!store.track.subtitles.length) setStatus(t(tracks.length ? "msg_loading_sub" : "status_yt_no_sub"));
      }
      notifyTrack();
      return true;
    }

    if (data.type !== WINDOW_MSG.LT_TIMEDTEXT_DATA) return false;
    if (!Array.isArray(data.data?.events) || data.data.events.length > 20000) return true;
    if (data.fromTranscript && store.track.subtitles.length && !store.track.pending) return true;
    const lang = typeof data.lang === "string" && data.lang ? data.lang.replace(/^ai-/i, "").trim() : "auto";
    let selection = store.track.pending || store.track.selection;
    if (store.hasManualSelection()) {
      if (selection.source !== "youtube" || !store.isCurrent(selection)) return true;
      const expected = store.track.tracks[selection.index];
      if (!expected || expected.languageCode !== lang ||
        (data.requestId !== undefined && data.requestId !== selection.id) ||
        (data.isAuto !== undefined && !!expected.isAuto !== data.isAuto)) return true;
    } else {
      if (data.requestId) return true;
      const idx = store.track.tracks.findIndex((tr) => tr.languageCode === lang);
      selection = store.beginSelection("youtube", idx < 0 ? store.track.currentTrackIndex : idx, false);
    }
    const parsed = parseJson3Events(data.data, store.config.settings.mergeShortSubs, lang);
    if (!parsed.length) {
      // An empty response must not unlock English or discard a later native response.
      if (!selection.manual && store.track.pending === selection) store.track.pending = null;
      setStatus(t("status_no_sub_found"), selection.manual);
      notifyTrack();
      return true;
    }
    commitTrack(selection, parsed, { lang, rawJson3: data.data });
    return true;
  }

  function handleMergeShortSubsChange(merge, { store, commitTrack }) {
    const { source, rawJson3, selection, currentLang } = store.track;
    if (source !== "youtube" || !rawJson3 || store.track.pending) return false;
    return commitTrack(selection, parseJson3Events(rawJson3, merge, currentLang), { lang: currentLang, rawJson3 });
  }

  function startLifecycle(ctx) {
    const { syncVideo, ensureOverlayUI, ensurePlayerToggleButton, isToggleMounted } = ctx;
    const onNavigate = () => {
      syncVideo();
      if (isWatchPage()) ensureOverlayUI();
    };
    window.addEventListener("yt-navigate-finish", onNavigate);
    window.addEventListener("yt-page-data-updated", onNavigate);
    window.addEventListener("popstate", onNavigate);
    // A Short can mount its video after navigation or replace it in place.
    // Catch the first media event instead of waiting for the lifecycle poll.
    const onShortsMedia = ({ target }) => {
      if (!isShortsPage() || !ctx.store.canProcess() || target === ctx.store.playback.videoEl) return;
      if (target === getVideoElement()) onNavigate();
    };
    for (const type of ["loadedmetadata", "playing", "seeking"]) {
      document.addEventListener(type, onShortsMedia, true);
    }
    setInterval(() => {
      if (document.hidden) return;
      syncVideo();
      if (!isWatchPage()) return;
      if (!isToggleMounted()) ensurePlayerToggleButton();
      if (ctx.store.canProcess() && (ctx.store.playback.videoEl !== getVideoElement() || !ctx.isOverlayMounted())) {
        ensureOverlayUI();
      }
    }, 600);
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
    isAdPlaying: () => !!getPlayerContainer()?.matches?.(".ad-showing, .ad-interrupting"),
    getPlayerContainer,
    getNativeCaptionElement: () => getPlayerContainer()?.querySelector(".ytp-caption-window-container"),
    getVideoElement,
    getVideoId: extractYtVideoIdFromLocation,
    setEnabled: (enabled) => postToPage({ type: WINDOW_MSG.LT_PLAYER_ENABLED, enabled }),
    getToggleMountPoint,
    getVideoMusicMeta,
    selectTrack,
    handlePageMessage,
    handleMergeShortSubsChange,
    startLifecycle
  };
}
