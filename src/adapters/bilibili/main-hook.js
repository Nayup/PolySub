import { isBiliWatchLocation, postToPage } from "../base.js";

function isBiliPlayerInfoUrl(url) {
  if (typeof url !== "string") return false;
  return url.includes("/x/player/wbi/v2") || url.includes("/x/player/v2");
}

export function createBilibiliMainHook() {
  const capturedBiliUrls = new Set();
  const getVideoId = () => location.pathname + location.search;
  let captureId = 0;
  const lastDelivered = { tracks: 0, subtitles: 0 };
  let scanFrom = 0;

  function scanBiliResources() {
    if (!isBiliWatchLocation()) return;
    try {
      const entries = performance.getEntriesByType("resource");
      for (const entry of entries) {
        if (entry.startTime < scanFrom) continue;
        const name = entry.name || "";
        if (
          name.toLowerCase().includes("subtitle") &&
          !isBiliPlayerInfoUrl(name) &&
          !/\.(png|svg|jpg|jpeg|webp|css|js|mp4|m4s|woff2?)(\?|$)/i.test(name) &&
          !capturedBiliUrls.has(name)
        ) {
          capturedBiliUrls.add(name);
          postToPage({ type: "DT_BILI_RESOURCE_URL", url: name, videoId: getVideoId() });
        }
      }
    } catch {}
  }

  function runBiliBurstScan() {
    if (!isBiliWatchLocation()) return;
    scanBiliResources();
    setTimeout(scanBiliResources, 300);
    setTimeout(scanBiliResources, 850);
    setTimeout(scanBiliResources, 1600);
  }

  return {
    id: "bilibili",
    matches: (loc) => (loc.hostname || "").includes("bilibili.com"),
    isEmbedFrame: (loc) => (loc.hostname || "").startsWith("player."),
    isSubRequest(url) {
      if (typeof url !== "string") return false;
      const u = url.toLowerCase();
      return (
        isBiliPlayerInfoUrl(url) ||
        (u.includes("subtitle") && !/\.(png|svg|jpg|jpeg|webp|css|js|mp4|m4s|woff2?)(\?|$)/.test(u))
      );
    },
    captureContext: () => ({ videoId: getVideoId(), id: ++captureId }),
    handleCapturedJson(url, data, { videoId, id }) {
      if (videoId !== getVideoId()) return;
      if (isBiliPlayerInfoUrl(url)) {
        const rawSubs = data?.data?.subtitle?.subtitles;
        if (Array.isArray(rawSubs) && id > lastDelivered.tracks) {
          lastDelivered.tracks = id;
          const tracks = rawSubs
            .filter((s) => s && s.subtitle_url)
            .map((s) => ({
              languageCode: s.lan || "zh-CN",
              name: s.lan_doc || s.lan || "Bilibili Subtitle",
              url: s.subtitle_url.startsWith("//") ? "https:" + s.subtitle_url : s.subtitle_url,
              isAuto: Boolean(s.ai_status) || String(s.lan || "").startsWith("ai-")
            }));
          postToPage({
            type: "DT_BILI_TRACKS", videoId,
            bvid: data?.data?.bvid || "",
            cid: data?.data?.cid || "",
            tracks
          });
        }
        return;
      }
      if (data && Array.isArray(data.body) && data.body.length > 0 && id > lastDelivered.subtitles) {
        lastDelivered.subtitles = id;
        const normalizedUrl = url.startsWith("//") ? "https:" + url : url;
        capturedBiliUrls.add(normalizedUrl);
        postToPage({ type: "DT_BILI_JSON", videoId, url: normalizedUrl, data });
      }
    },
    init() {
      const TARGET_ORIGIN = window.location.origin;
      runBiliBurstScan();
      setInterval(() => {
        if (document.hidden || !isBiliWatchLocation()) return;
        scanBiliResources();
      }, 2500);

      window.addEventListener("message", (event) => {
        if (event.source !== window || event.origin !== TARGET_ORIGIN) return;
        if (event.data?.type === "DT_BILI_RESCAN") {
          if (event.data.clearCache) {
            capturedBiliUrls.clear();
            scanFrom = performance.now();
          }
          runBiliBurstScan();
        }
      });
    }
  };
}
