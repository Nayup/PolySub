// Only lower the player's volume while we still own the last value we wrote.
// A pause, failure or detach always releases it synchronously, even in a hidden tab.
export function createAudioMix(video, settings, onMute) {
  let base = video.volume;
  let expected = base;
  let muted = video.muted;
  let ramp, hold, owned = false, overridden = false;
  const matches = () => Math.abs(video.volume - expected) < 0.0001;

  function cancel() {
    clearTimeout(ramp);
    clearTimeout(hold);
  }

  function observe() {
    if (!matches()) {
      cancel();
      owned = false;
      overridden = true;
      expected = base = video.volume;
    }
    if (muted !== video.muted) {
      muted = video.muted;
      onMute(muted);
    }
  }

  function write(value) {
    expected = Math.min(1, Math.max(0, value));
    video.volume = expected;
  }

  function fade(ratio, duration) {
    observe();
    clearTimeout(ramp);
    const start = video.volume;
    const target = base * ratio;
    owned = true;
    const begin = performance.now();
    function step() {
      if (!matches()) return observe();
      const progress = Math.min(1, (performance.now() - begin) / duration);
      write(start + (target - start) * progress);
      if (progress < 1) ramp = setTimeout(step, 20);
      else owned = ratio !== 1;
    }
    step();
  }

  function restore() {
    cancel();
    if (owned && matches()) write(base);
    else base = expected = video.volume;
    owned = false;
  }

  function start() {
    overridden = false;
    clearTimeout(hold);
    const cfg = settings();
    fade(cfg.mode === "replace" ? 0 : cfg.duck / 100, 110);
  }

  function finish() {
    const cfg = settings();
    if (overridden || (!owned && cfg.mode !== "custom")) return;
    if (cfg.mode === "replace") return;
    hold = setTimeout(() => {
      if ((owned || cfg.mode === "custom") && matches()) fade(cfg.mode === "custom" ? cfg.idle / 100 : 1, 320);
    }, cfg.gapMs);
  }

  video.addEventListener("volumechange", observe);
  return {
    start, finish, restore,
    get silent() { return video.muted || base === 0; },
    destroy() { video.removeEventListener("volumechange", observe); restore(); }
  };
}
