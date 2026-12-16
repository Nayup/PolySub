import { extractYtVideoIdFromLocation, postToPage } from "../base.js";

export function createYoutubeMainHook() {
  let lastVideoId = null;
  let capturedForVideo = null;
  let ytExtractToken = 0;
  let ytExtractTimer = null;
  let ytCcFallbackTimer = null;

  function getYtPlayer() {
    return (
      document.getElementById("movie_player") ||
      document.getElementById("shorts-player") ||
      document.querySelector(".html5-video-player")
    );
  }

  function triggerPlayerCaptions(track) {
    const player = getYtPlayer();
    if (!player) return;
    const expectedVid = extractYtVideoIdFromLocation();
    try {
      if (typeof player.loadModule === "function") player.loadModule("captions");
      if (track && typeof player.setOption === "function") {
        player.setOption("captions", "track", { languageCode: track.languageCode, vssId: track.vssId });
      }
    } catch {}

    if (ytCcFallbackTimer) clearTimeout(ytCcFallbackTimer);
    ytCcFallbackTimer = setTimeout(() => {
      ytCcFallbackTimer = null;
      if (capturedForVideo === expectedVid || extractYtVideoIdFromLocation() !== expectedVid) return;
      const ccBtn = player.querySelector(".ytp-subtitles-button") || document.querySelector(".ytp-subtitles-button");
      if (ccBtn && ccBtn.getAttribute("aria-pressed") === "false") {
        ccBtn.click();
      } else if (ccBtn && capturedForVideo !== expectedVid) {
        try {
          if (track && typeof player.setOption === "function") {
            player.setOption("captions", "track", { languageCode: track.languageCode, vssId: track.vssId });
          } else {
            ccBtn.click();
            setTimeout(() => {
              if (extractYtVideoIdFromLocation() === expectedVid && capturedForVideo !== expectedVid) ccBtn.click();
            }, 140);
          }
        } catch {}
      }
    }, 450);
  }

  function scheduleYtExtract(force = false, delayMs = 0) {
    const token = ++ytExtractToken;
    if (ytExtractTimer) {
      clearTimeout(ytExtractTimer);
      ytExtractTimer = null;
    }
    if (force) lastVideoId = null;

    function attempt(tryNum) {
      if (token !== ytExtractToken) return;
      const currentVideoId = extractYtVideoIdFromLocation();
      if (!currentVideoId) return;

      const player = getYtPlayer();
      if (!player || typeof player.getPlayerResponse !== "function") {
        if (tryNum < 20) ytExtractTimer = setTimeout(() => attempt(tryNum + 1), 350);
        return;
      }

      let playerResponse = null;
      try {
        playerResponse = player.getPlayerResponse();
      } catch {}

      if (playerResponse?.videoDetails?.videoId !== currentVideoId) {
        if (tryNum < 20) ytExtractTimer = setTimeout(() => attempt(tryNum + 1), 350);
        return;
      }

      if (currentVideoId === lastVideoId) return;
      lastVideoId = currentVideoId;
      capturedForVideo = null;

      const captionRenderer = playerResponse?.captions?.playerCaptionsTracklistRenderer;
      const tracks = captionRenderer?.captionTracks || [];
      const defaultIdx = Number.isInteger(captionRenderer?.audioTracks?.[0]?.defaultCaptionTrackIndex)
        ? captionRenderer.audioTracks[0].defaultCaptionTrackIndex
        : -1;
      const mappedTracks = tracks.map((t, idx) => ({
        languageCode: t.languageCode,
        vssId: t.vssId,
        name: t.name?.simpleText || t.name?.runs?.map((r) => r.text).join("") || t.languageCode,
        baseUrl: t.baseUrl,
        isAuto: t.kind === "asr",
        isDefault: idx === defaultIdx
      }));

      postToPage({ type: "LT_CAPTIONS_DATA", videoId: currentVideoId, tracks: mappedTracks });
      if (mappedTracks.length > 0) {
        const preferred =
          mappedTracks.find((t) => t.isDefault && !t.isAuto) ||
          mappedTracks.find((t) => t.isDefault) ||
          mappedTracks.find((t) => /^en\b/i.test(t.languageCode || "") && !t.isAuto) ||
          mappedTracks.find((t) => !t.isAuto) ||
          mappedTracks[0];
        triggerPlayerCaptions(preferred);
      }
    }

    if (delayMs > 0) {
      ytExtractTimer = setTimeout(() => attempt(0), delayMs);
    } else {
      attempt(0);
    }
  }

  return {
    id: "youtube",
    matches: (loc) => (loc.hostname || "").includes("youtube.com"),
    isEmbedFrame: (loc) => (loc.pathname || "").startsWith("/embed/"),
    isSubRequest: (url) => typeof url === "string" && url.includes("/api/timedtext"),
    handleCapturedJson(url, data) {
      try {
        const u = new URL(url, window.location.origin);
        const vid = u.searchParams.get("v") || extractYtVideoIdFromLocation();
        const lang = u.searchParams.get("lang") || "";
        const tlang = u.searchParams.get("tlang") || "";
        if (!tlang && Array.isArray(data?.events)) {
          capturedForVideo = vid;
          if (ytCcFallbackTimer) {
            clearTimeout(ytCcFallbackTimer);
            ytCcFallbackTimer = null;
          }
          postToPage({ type: "LT_TIMEDTEXT_DATA", videoId: vid, lang, data });
        }
      } catch {}
    },
    init() {
      const TARGET_ORIGIN = window.location.origin;
      let lastObservedUrl = location.href;
      const onYtNav = () => {
        const vid = extractYtVideoIdFromLocation();
        if (!vid) {
          ytExtractToken++;
          lastVideoId = null;
          capturedForVideo = null;
          return;
        }
        if (vid !== lastVideoId) {
          capturedForVideo = null;
          scheduleYtExtract(false, 250);
        }
      };

      window.addEventListener("yt-navigate-finish", onYtNav);
      window.addEventListener("yt-page-data-updated", onYtNav);
      window.addEventListener("popstate", onYtNav);

      setInterval(() => {
        if (document.hidden) return;
        if (location.href !== lastObservedUrl) {
          lastObservedUrl = location.href;
          onYtNav();
        }
      }, 600);

      window.addEventListener("message", (event) => {
        if (event.source !== window || event.origin !== TARGET_ORIGIN) return;
        if (event.data?.type === "LT_SELECT_TRACK") {
          capturedForVideo = null;
          triggerPlayerCaptions(event.data.track);
        }
      });

      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => scheduleYtExtract(false, 100));
      } else {
        scheduleYtExtract(false, 100);
      }
    }
  };
}
