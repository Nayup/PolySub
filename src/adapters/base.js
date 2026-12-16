export function postToPage(payload, targetOrigin = window.location.origin) {
  try {
    window.postMessage(payload, targetOrigin);
  } catch {}
}

export function isValidYtVideoId(vid) {
  return typeof vid === "string" && /^[a-zA-Z0-9_-]{11}$/.test(vid);
}

export function extractYtVideoIdFromLocation(loc = window.location) {
  const path = loc.pathname || "";
  if (path === "/watch") {
    return new URLSearchParams(loc.search || "").get("v");
  }
  const m = path.match(/^\/(?:shorts|live|embed)\/([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}

export function isBiliWatchLocation(loc = window.location) {
  return (
    /\/(video|bangumi\/play|list|festival|medialist|watchlater|cheese\/play)\//.test(loc.pathname || "") ||
    (loc.hostname || "").startsWith("player.")
  );
}
