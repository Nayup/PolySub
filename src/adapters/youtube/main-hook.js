import { extractYtVideoIdFromLocation, postToPage } from "../base.js";
import { getJson3CaptionText } from "../../core/parsers/json3.js";
import { fetchWatchTranscript, transcriptLocale } from "./transcript.js";

export function createYoutubeMainHook() {
  let enabled = false;
  let selection = null;
  let captureId = 0;
  let lastDelivered = 0;
  let lastVideoId = null;
  let capturedForVideo = null;
  let ytExtractToken = 0;
  let ytExtractTimer = null;
  let ytCcFallbackTimer = null;
  let availableTracks = [];
  let transcriptTimer = null;
  let transcriptRequest = null;

  function cancelTranscript() {
    clearTimeout(transcriptTimer);
    transcriptTimer = null;
    transcriptRequest?.abort();
    transcriptRequest = null;
  }

  function scheduleTranscript(videoId, track) {
    cancelTranscript();
    if (!track || location.pathname !== "/watch" || capturedForVideo === videoId) return;
    const requestId = selection?.id || 0;
    const multiple = availableTracks.length !== 1;
    // Never infer a language for an automatic multi-track selection.
    if (multiple && !requestId) return;
    const locale = multiple ? transcriptLocale(availableTracks, track) : "";
    const current = () => enabled && videoId === extractYtVideoIdFromLocation() &&
      requestId === (selection?.id || 0) && capturedForVideo !== videoId;

    let metadataRetries = 0;
    async function attempt() {
      transcriptTimer = null;
      if (!current()) return;
      const controller = new AbortController();
      transcriptRequest = controller;
      const timeout = setTimeout(() => controller.abort(), 7000);
      let events = [];
      try {
        if (!multiple || locale) events = await fetchWatchTranscript(videoId, controller.signal, locale);
      } catch {
        // Report an unavailable transcript only if this request is still active.
      } finally {
        clearTimeout(timeout);
      }
      if (transcriptRequest !== controller) return;
      transcriptRequest = null;
      if (!current()) return;
      // Retry only discovery of the page's transcript action, never a completed fetch.
      if (events === null && metadataRetries++ < 16) {
        transcriptTimer = setTimeout(attempt, 500);
        return;
      }
      events ??= [];
      if (events.some(getJson3CaptionText)) capturedForVideo = videoId;
      postToPage({
        type: "LT_TIMEDTEXT_DATA", videoId, lang: track.languageCode, isAuto: track.isAuto,
        requestId, fromTranscript: true, data: { events }
      });
    }
    transcriptTimer = setTimeout(attempt, 2500);
  }

  function getYtPlayer() {
    return (
      document.getElementById("movie_player") ||
      document.getElementById("shorts-player") ||
      document.querySelector(".html5-video-player")
    );
  }

  function setPlayerTrack(player, track) {
    // Player options use vss_id. Passing just the language can select the
    // creator track even when the user picked ASR in the same language.
    let option;
    try {
      const list = player.getOption?.("captions", "tracklist", { includeAsr: true });
      option = list?.find(t => t.languageCode === track.languageCode &&
        (t.kind === "asr") === !!track.isAuto && (!track.vssId || (t.vss_id || t.vssId) === track.vssId));
    } catch {}
    player.setOption("captions", "track", option || {
      languageCode: track.languageCode, vssId: track.vssId, vss_id: track.vssId, kind: track.isAuto ? "asr" : ""
    });
  }

  function triggerPlayerCaptions(track) {
    const player = getYtPlayer();
    if (!enabled || !player) return;
    const expectedVid = extractYtVideoIdFromLocation();
    scheduleTranscript(expectedVid, track);
    try {
      if (typeof player.loadModule === "function") player.loadModule("captions");
      if (track && typeof player.setOption === "function") {
        setPlayerTrack(player, track);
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
            setPlayerTrack(player, track);
          } else {
            ccBtn.click();
            setTimeout(() => {
              if (enabled && extractYtVideoIdFromLocation() === expectedVid && capturedForVideo !== expectedVid) ccBtn.click();
            }, 140);
          }
        } catch {}
      }
    }, 450);
  }

  function scheduleYtExtract(force = false, delayMs = 0) {
    if (!enabled) return;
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
      if (selection?.videoId !== currentVideoId) selection = null;
      if (capturedForVideo !== currentVideoId) capturedForVideo = null;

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

      availableTracks = mappedTracks;
      postToPage({ type: "LT_CAPTIONS_DATA", videoId: currentVideoId, tracks: mappedTracks });
      if (mappedTracks.length > 0) {
        const preferred =
          mappedTracks.find((t) => t.isDefault && !t.isAuto) ||
          mappedTracks.find((t) => t.isDefault) ||
          mappedTracks.find((t) => /^en\b/i.test(t.languageCode || "") && !t.isAuto) ||
          mappedTracks.find((t) => !t.isAuto) ||
          mappedTracks[0];
        triggerPlayerCaptions(selection?.track || preferred);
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
    captureContext() {
      const videoId = extractYtVideoIdFromLocation();
      return { videoId, captureId: ++captureId, requestId: selection?.videoId === videoId ? selection.id : 0 };
    },
    handleCapturedJson(url, data, context) {
      try {
        const u = new URL(url, window.location.origin);
        const vid = u.searchParams.get("v") || context.videoId;
        const currentRequest = selection?.videoId === vid ? selection.id : 0;
        if (vid !== extractYtVideoIdFromLocation() || context.requestId !== currentRequest ||
            context.captureId < lastDelivered) return;
        const lang = u.searchParams.get("lang") || "";
        const tlang = u.searchParams.get("tlang") || "";
        const isAuto = u.searchParams.get("kind") === "asr";
        const expected = selection?.videoId === vid ? selection.track : null;
        // Only a usable response for this selection supersedes an in-flight request.
        if (tlang || (expected && (expected.languageCode !== lang.replace(/^ai-/i, "") ||
            !!expected.isAuto !== isAuto))) return;
        if (!Array.isArray(data?.events) || data.events.length > 20000 ||
            !data.events.some(getJson3CaptionText)) return;

        lastDelivered = context.captureId;
        capturedForVideo = vid;
        cancelTranscript();
        if (ytCcFallbackTimer) {
          clearTimeout(ytCcFallbackTimer);
          ytCcFallbackTimer = null;
        }
        postToPage({ type: "LT_TIMEDTEXT_DATA", videoId: vid, lang, data,
          requestId: context.requestId, isAuto });
      } catch {}
    },
    init() {
      const TARGET_ORIGIN = window.location.origin;
      let lastObservedUrl = location.href;
      const onYtNav = () => {
        const vid = extractYtVideoIdFromLocation();
        if (selection?.videoId !== vid) selection = null;
        if (vid === lastVideoId) return;
        cancelTranscript();
        availableTracks = [];
        if (!vid) {
          ytExtractToken++;
          lastVideoId = null;
          capturedForVideo = null;
          return;
        }
        capturedForVideo = null;
        scheduleYtExtract(false, 250);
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
        if (event.data?.type === "LT_PLAYER_ENABLED") {
          enabled = !!event.data.enabled;
          if (!enabled) {
            cancelTranscript();
            ytExtractToken++;
            clearTimeout(ytExtractTimer);
            clearTimeout(ytCcFallbackTimer);
          } else if (document.readyState !== "loading") {
            scheduleYtExtract(!capturedForVideo, 100);
          }
        }
        if (enabled && event.data?.type === "LT_SELECT_TRACK") {
          selection = { videoId: extractYtVideoIdFromLocation(), id: event.data.requestId, track: event.data.track };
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
