(function () {
  const IS_BILI = location.hostname.includes("bilibili.com");
  const IS_YT = location.hostname.includes("youtube.com");
  const IS_SUBFRAME = window !== window.top;
  const IS_EMBED_FRAME =
    (IS_YT && location.pathname.startsWith("/embed/")) ||
    (IS_BILI && location.hostname.startsWith("player."));
  if (IS_SUBFRAME && !IS_EMBED_FRAME) return;

  const TARGET_ORIGIN = window.location.origin;

  let lastVideoId = null;
  let capturedForVideo = null;
  let ytExtractToken = 0;
  let ytExtractTimer = null;
  let ytCcFallbackTimer = null;
  const capturedBiliUrls = new Set();

  function postSafe(payload) {
    try {
      window.postMessage(payload, TARGET_ORIGIN);
    } catch {}
  }

  function isBiliPlayerInfoUrl(url) {
    if (typeof url !== "string") return false;
    return url.includes("/x/player/wbi/v2") || url.includes("/x/player/v2");
  }

  function isSubRequest(url) {
    if (typeof url !== "string") return false;
    if (IS_YT) return url.includes("/api/timedtext");
    if (IS_BILI) {
      const u = url.toLowerCase();
      return (
        isBiliPlayerInfoUrl(url) ||
        (u.includes("subtitle") && !/\.(png|svg|jpg|jpeg|webp|css|js|mp4|m4s|woff2?)(\?|$)/.test(u))
      );
    }
    return false;
  }

  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    this._ltIsSub = isSubRequest(url);
    this._ltUrl = this._ltIsSub ? url : "";
    return origOpen.apply(this, arguments);
  };

  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    if (this._ltIsSub) {
      this.addEventListener("load", function () {
        try {
          if (this.responseText && this.responseText.trim().startsWith("{")) {
            handleCapturedJson(this._ltUrl, JSON.parse(this.responseText));
          }
        } catch {}
      });
    }
    return origSend.apply(this, arguments);
  };

  const origFetch = window.fetch;
  window.fetch = function (...args) {
    const url = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
    if (!isSubRequest(url)) {
      return origFetch.apply(this, args);
    }
    return origFetch.apply(this, args).then(async (response) => {
      try {
        const text = await response.clone().text();
        if (text && text.trim().startsWith("{")) {
          handleCapturedJson(url, JSON.parse(text));
        }
      } catch {}
      return response;
    });
  };

  function handleCapturedJson(url, data) {
    if (IS_YT) {
      try {
        const u = new URL(url, window.location.origin);
        const vid = u.searchParams.get("v") || getYtVideoId();
        const lang = u.searchParams.get("lang") || "";
        const tlang = u.searchParams.get("tlang") || "";
        if (!tlang && Array.isArray(data?.events)) {
          capturedForVideo = vid;
          if (ytCcFallbackTimer) {
            clearTimeout(ytCcFallbackTimer);
            ytCcFallbackTimer = null;
          }
          postSafe({ type: "LT_TIMEDTEXT_DATA", videoId: vid, lang, data });
        }
      } catch {}
    } else if (IS_BILI) {
      if (isBiliPlayerInfoUrl(url)) {
        const rawSubs = data?.data?.subtitle?.subtitles;
        if (Array.isArray(rawSubs)) {
          const tracks = rawSubs
            .filter((s) => s && s.subtitle_url)
            .map((s) => ({
              languageCode: s.lan || "zh-CN",
              name: s.lan_doc || s.lan || "Bilibili Subtitle",
              url: s.subtitle_url.startsWith("//") ? "https:" + s.subtitle_url : s.subtitle_url,
              isAuto: Boolean(s.ai_status) || String(s.lan || "").startsWith("ai-")
            }));
          postSafe({
            type: "DT_BILI_TRACKS",
            bvid: data?.data?.bvid || "",
            cid: data?.data?.cid || "",
            tracks
          });
        }
        return;
      }
      if (data && Array.isArray(data.body) && data.body.length > 0) {
        const normalizedUrl = url.startsWith("//") ? "https:" + url : url;
        capturedBiliUrls.add(normalizedUrl);
        postSafe({ type: "DT_BILI_JSON", url: normalizedUrl, data });
      }
    }
  }

  // --- YOUTUBE (WATCH + SHORTS + LIVE + EMBED) ---
  function getYtVideoId() {
    const path = window.location.pathname;
    if (path === "/watch") {
      return new URLSearchParams(window.location.search).get("v");
    }
    const m = path.match(/^\/(?:shorts|live|embed)\/([a-zA-Z0-9_-]{11})/);
    return m ? m[1] : null;
  }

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
    const expectedVid = getYtVideoId();
    try {
      if (typeof player.loadModule === "function") player.loadModule("captions");
      if (track && typeof player.setOption === "function") {
        player.setOption("captions", "track", { languageCode: track.languageCode, vssId: track.vssId });
      }
    } catch {}

    if (ytCcFallbackTimer) clearTimeout(ytCcFallbackTimer);
    ytCcFallbackTimer = setTimeout(() => {
      ytCcFallbackTimer = null;
      if (capturedForVideo === expectedVid || getYtVideoId() !== expectedVid) return;
      const ccBtn = player.querySelector(".ytp-subtitles-button") || document.querySelector(".ytp-subtitles-button");
      if (ccBtn && ccBtn.getAttribute("aria-pressed") === "false") {
        ccBtn.click();
      } else if (ccBtn && capturedForVideo !== expectedVid) {
        // Re-assert track once without racing multiple retries
        try {
          if (track && typeof player.setOption === "function") {
            player.setOption("captions", "track", { languageCode: track.languageCode, vssId: track.vssId });
          } else {
            ccBtn.click();
            setTimeout(() => {
              if (getYtVideoId() === expectedVid && capturedForVideo !== expectedVid) ccBtn.click();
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
      const currentVideoId = getYtVideoId();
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

      const tracks = playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
      const mappedTracks = tracks.map((t) => ({
        languageCode: t.languageCode,
        vssId: t.vssId,
        name: t.name?.simpleText || t.name?.runs?.map((r) => r.text).join("") || t.languageCode,
        baseUrl: t.baseUrl,
        isAuto: t.kind === "asr"
      }));

      postSafe({ type: "LT_CAPTIONS_DATA", videoId: currentVideoId, tracks: mappedTracks });
      if (mappedTracks.length > 0) {
        triggerPlayerCaptions(mappedTracks.find((t) => !t.isAuto) || mappedTracks[0]);
      }
    }

    if (delayMs > 0) {
      ytExtractTimer = setTimeout(() => attempt(0), delayMs);
    } else {
      attempt(0);
    }
  }

  // --- BILIBILI ---
  function isBiliWatchPage() {
    return /\/(video|bangumi\/play|list|festival|medialist|watchlater|cheese\/play)\//.test(location.pathname) ||
      location.hostname.startsWith("player.");
  }

  function scanBiliResources() {
    if (!IS_BILI || !isBiliWatchPage()) return;
    try {
      const entries = performance.getEntriesByType("resource");
      for (const entry of entries) {
        const name = entry.name || "";
        if (
          name.toLowerCase().includes("subtitle") &&
          !isBiliPlayerInfoUrl(name) &&
          !/\.(png|svg|jpg|jpeg|webp|css|js|mp4|m4s|woff2?)(\?|$)/i.test(name) &&
          !capturedBiliUrls.has(name)
        ) {
          capturedBiliUrls.add(name);
          postSafe({ type: "DT_BILI_RESOURCE_URL", url: name });
        }
      }
    } catch {}
  }

  if (IS_YT) {
    let lastObservedUrl = location.href;
    const onYtNav = () => {
      const vid = getYtVideoId();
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

    // Lightweight URL watcher for YouTube Shorts vertical scroll where yt-navigate-finish may lag
    setInterval(() => {
      if (location.href !== lastObservedUrl) {
        lastObservedUrl = location.href;
        onYtNav();
      }
    }, 600);

    window.addEventListener("message", (event) => {
      if (event.source !== window) return;
      if (event.data?.type === "LT_REQUEST_CAPTIONS") {
        scheduleYtExtract(true, 0);
      } else if (event.data?.type === "LT_SELECT_TRACK") {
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

  if (IS_BILI) {
    let biliScanCount = 0;
    function runBiliBurstScan() {
      if (!isBiliWatchPage()) return;
      scanBiliResources();
      setTimeout(scanBiliResources, 300);
      setTimeout(scanBiliResources, 850);
      setTimeout(scanBiliResources, 1600);
    }

    runBiliBurstScan();
    setInterval(() => {
      if (!isBiliWatchPage()) return;
      // Keep periodic scan lightweight (every 2.5s only on watch pages)
      if (++biliScanCount % 1 === 0) scanBiliResources();
    }, 2500);

    window.addEventListener("message", (event) => {
      if (event.source !== window) return;
      if (event.data?.type === "DT_BILI_RESCAN") {
        if (event.data.clearCache) capturedBiliUrls.clear();
        runBiliBurstScan();
      }
    });
  }
})();
