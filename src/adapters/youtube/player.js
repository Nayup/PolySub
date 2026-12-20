export function isShortsPage() {
  return location.pathname.startsWith("/shorts/");
}

// Both the page hook (caption tracks) and the content script (media clock
// and overlay) must resolve the same player, including while it is paused.
export function getYoutubePlayer() {
  if (isShortsPage()) {
    const reel = document.querySelector("ytd-reel-video-renderer[is-active]");
    if (reel) return reel.querySelector("#shorts-player, .html5-video-player") || reel;

    // Newer Shorts layouts omit is-active and keep a hidden watch player
    // mounted. Never borrow that player's video while the Short is loading.
    const shorts = document.getElementById("shorts-player");
    if (shorts) return shorts;
    const player = document.querySelector("ytd-reel-video-renderer .html5-video-player") ||
      document.getElementById("movie_player");
    return player?.getClientRects().length ? player : null;
  }
  return (
    document.getElementById("movie_player") ||
    document.getElementById("shorts-player") ||
    document.querySelector(".html5-video-player")
  );
}
