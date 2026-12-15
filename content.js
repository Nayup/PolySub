(function () {
  const api = typeof browser !== "undefined" ? browser : chrome;
  const Shared = globalThis.DuazShared || {};
  const {
    DEFAULT_SETTINGS,
    DEFAULT_APPEARANCE,
    mergeSettings,
    mergeAppearance,
    stripSecretSettings,
    isSyntheticImeEvent,
    matchShortcutKey,
    countSyllables,
    tokenizeSubtitleText,
    parseJson3Events,
    parseLrc,
    parseSrtOrVtt,
    parseBiliSubtitleJson,
    findSubtitleIndex,
    findNearestSubtitleIndex,
    computeJumpTargetIndex,
    buildPendingBatches,
    formatSubtitlesExport
  } = Shared;

  const IS_BILI = location.hostname.includes("bilibili.com");
  const IS_YT = location.hostname.includes("youtube.com");
  const IS_SUBFRAME = window !== window.top;
  const IS_EMBED_FRAME =
    (IS_YT && location.pathname.startsWith("/embed/")) ||
    (IS_BILI && location.hostname.startsWith("player."));
  if (IS_SUBFRAME && !IS_EMBED_FRAME) return;

  const TARGET_ORIGIN = window.location.origin;

  function t(key) {
    return typeof window.dtT === "function" ? window.dtT(state.settings.uiLang || "vi", key) : key;
  }

  function storageGet(keys) {
    if (typeof browser !== "undefined" && browser.storage?.local?.get) {
      return browser.storage.local.get(keys);
    }
    return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
  }

  function storageSet(obj) {
    if (typeof browser !== "undefined" && browser.storage?.local?.set) {
      return browser.storage.local.set(obj);
    }
    return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
  }

  const state = {
    enabled: true,
    autoPause: false,
    loopCurrent: false,
    loopResumeAt: 0,
    loopResumeTimer: null,
    tracks: [],
    currentTrackIndex: 0,
    subtitles: [],
    rawJson3: null,
    activeIndex: -1,
    pausedAtIndex: -1,
    pendingSeek: null,
    videoEl: null,
    currentVideoId: null,
    currentLang: IS_BILI ? "zh-CN" : "auto",
    translateRunId: 0,
    isTranslating: false,
    inflightIndices: new Set(),
    lastErrorAt: 0,
    aiAsrActive: false,
    asrRunId: 0,
    isLrclibActive: false,
    lrcOffsetMs: 0,
    statusMsg: "",
    statusIsError: false,
    settings: mergeSettings(DEFAULT_SETTINGS),
    appearance: mergeAppearance(DEFAULT_APPEARANCE)
  };

  const SHADOW_OVERLAY_CSS = `
    :host {
      all: initial;
      display: block !important;
      position: absolute !important;
      inset: 0 !important;
      width: 100% !important;
      height: 100% !important;
      pointer-events: none !important;
      font-family: "Segoe UI", Roboto, Arial, sans-serif;
    }
    #lt-overlay-stage {
      --lt-bottom: 58px;
      --lt-pos-x: 50%;
      --lt-pos-y: 85%;
      position: absolute;
      left: 0;
      right: 0;
      bottom: var(--lt-bottom);
      width: 100%;
      box-sizing: border-box;
      display: flex;
      justify-content: center;
      pointer-events: none;
      transition: bottom 0.15s ease;
    }
    #lt-overlay-stage.lt-custom-pos {
      bottom: auto;
      top: var(--lt-pos-y);
      transform: translate(calc(var(--lt-pos-x) - 50%), -50%);
      transition: none;
    }
    #lt-overlay {
      --lt-orig-size: 22px;
      --lt-trans-size: 16px;
      --lt-orig-color: #eef3fb;
      --lt-trans-color: #ecd08b;
      --lt-max-width: 92%;
      --lt-bg: rgba(14, 20, 36, 0.82);
      --lt-border: rgba(216, 180, 103, 0.42);
      --lt-glow-color: #7ef7d6;
      --lt-glow-rgb: 126, 247, 214;
      position: relative;
      flex: 0 1 auto;
      width: fit-content;
      max-width: var(--lt-max-width);
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: 9px 20px;
      border-radius: 10px;
      background: var(--lt-bg);
      border: 1px solid var(--lt-border);
      box-shadow: 0 6px 22px rgba(5, 8, 18, 0.55);
      pointer-events: auto;
      user-select: text;
      -webkit-user-select: text;
      isolation: isolate;
      transform: translateZ(0);
    }
    #lt-overlay.lt-tab-hidden, #lt-overlay.lt-tab-hidden * {
      animation-play-state: paused !important;
      transition: none !important;
    }
    #lt-overlay.lt-dragging {
      user-select: none;
      -webkit-user-select: none;
      cursor: grabbing;
    }
    .lt-drag-handle {
      position: absolute;
      top: -10px;
      left: 50%;
      transform: translateX(-50%);
      padding: 1px 10px;
      border-radius: 8px;
      background: rgba(14, 20, 36, 0.92);
      border: 1px solid rgba(216, 180, 103, 0.45);
      color: #ecd08b;
      font-size: 10px;
      line-height: 14px;
      letter-spacing: 2px;
      cursor: grab;
      opacity: 0;
      transition: opacity 0.16s ease;
      user-select: none;
    }
    #lt-overlay:hover .lt-drag-handle,
    #lt-overlay.lt-dragging .lt-drag-handle {
      opacity: 0.92;
    }
    .lt-overlay-orig {
      max-width: 100%;
      overflow-wrap: break-word;
      font-size: var(--lt-orig-size);
      font-weight: 600;
      color: var(--lt-orig-color);
      line-height: 1.42;
      margin-bottom: 3px;
      text-shadow: 0 2px 6px rgba(0, 0, 0, 0.88);
    }
    .lt-overlay-phonetic {
      max-width: 100%;
      overflow-wrap: break-word;
      font-size: calc(var(--lt-trans-size) * 0.84);
      color: #9de8d4;
      line-height: 1.3;
      margin-bottom: 3px;
      letter-spacing: 0.2px;
      text-shadow: 0 1px 5px rgba(0, 0, 0, 0.9);
    }
    .lt-word {
      position: relative;
      top: 0;
      left: 0;
      cursor: pointer;
      padding: 1px 2px;
      border-radius: 5px;
      transition: color 0.1s ease-out, text-shadow 0.12s ease-out, background-color 0.12s ease, top 0.16s cubic-bezier(0.22, 1, 0.36, 1), left 0.16s ease-out;
    }
    .lt-word.lt-word-cjk {
      padding: 1px 1px;
    }
    .lt-word:hover {
      background-color: rgba(var(--lt-glow-rgb), 0.24);
      color: var(--lt-glow-color) !important;
      text-shadow: 0 0 10px rgba(var(--lt-glow-rgb), 0.75), 0 2px 5px rgba(0, 0, 0, 0.9) !important;
    }

    /* 1. Classic Lyric Glow & Wave (100% paint-only, zero child GPU layers) */
    #lt-overlay.lt-glow-on .lt-word.lt-dim {
      color: rgba(238, 243, 251, 0.44);
      color: color-mix(in srgb, var(--lt-orig-color) 44%, transparent);
      text-shadow: 0 1px 4px rgba(0, 0, 0, 0.85);
    }
    #lt-overlay.lt-glow-on .lt-word.lt-sung {
      color: var(--lt-orig-color);
      text-shadow: 0 0 8px rgba(255, 255, 255, 0.35), 0 0 14px rgba(var(--lt-glow-rgb), 0.38), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-glow-on .lt-word.lt-now {
      color: var(--lt-glow-color);
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 0.95), 0 0 18px rgba(var(--lt-glow-rgb), 0.78), 0 0 28px rgba(var(--lt-glow-rgb), 0.45), 0 2px 5px rgba(0, 0, 0, 0.9);
    }

    /* 2. Karaoke Sweep (smooth clip-path fill with unclipped neon glow, zero flicker) */
    #lt-overlay.lt-fx-karaoke .lt-word {
      display: inline-block;
      white-space: nowrap;
      color: rgba(238, 243, 251, 0.42);
      color: color-mix(in srgb, var(--lt-orig-color) 44%, transparent);
      text-shadow: 0 1px 4px rgba(0, 0, 0, 0.85);
      transition: none;
    }
    #lt-overlay.lt-fx-karaoke .lt-word::before {
      content: attr(data-text);
      position: absolute;
      left: 0;
      top: 0;
      padding: inherit;
      color: var(--lt-glow-color);
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 0.98), 0 0 18px rgba(var(--lt-glow-rgb), 0.78), 0 0 30px rgba(var(--lt-glow-rgb), 0.46), 0 2px 5px rgba(0, 0, 0, 0.9);
      pointer-events: none;
      visibility: hidden;
      clip-path: inset(0 100% 0 0);
    }
    #lt-overlay.lt-fx-karaoke .lt-word.lt-sung::before {
      visibility: visible;
      clip-path: none;
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 0.52), 0 0 16px rgba(var(--lt-glow-rgb), 0.28), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-karaoke .lt-word.lt-now::before {
      visibility: visible;
      clip-path: inset(-26px calc(100% - var(--lt-p, 0%)) -26px -26px);
    }

    /* 3. Pop / Float (paint-only relative top lift + luminous glow, zero GPU layer thrashing) */
    #lt-overlay.lt-fx-pop .lt-word {
      display: inline-block;
    }
    #lt-overlay.lt-fx-pop .lt-word.lt-dim {
      color: rgba(238, 243, 251, 0.5);
      color: color-mix(in srgb, var(--lt-orig-color) 52%, transparent);
      top: 0;
    }
    #lt-overlay.lt-fx-pop .lt-word.lt-sung {
      color: var(--lt-orig-color);
      top: 0;
      text-shadow: 0 0 7px rgba(255, 255, 255, 0.28), 0 0 14px rgba(var(--lt-glow-rgb), 0.36), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-pop .lt-word.lt-now {
      color: var(--lt-glow-color);
      top: -4px;
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 0.98), 0 0 18px rgba(var(--lt-glow-rgb), 0.78), 0 0 30px rgba(var(--lt-glow-rgb), 0.46), 0 4px 10px rgba(0, 0, 0, 0.9);
    }

    /* 4. Pill Highlight (CapCut / Shorts style with neon halo, zero horizontal shift) */
    #lt-overlay.lt-fx-pill .lt-word.lt-dim {
      color: rgba(238, 243, 251, 0.72);
      color: color-mix(in srgb, var(--lt-orig-color) 74%, transparent);
    }
    #lt-overlay.lt-fx-pill .lt-word.lt-sung {
      color: var(--lt-orig-color);
      text-shadow: 0 0 6px rgba(var(--lt-glow-rgb), 0.25), 0 2px 5px rgba(0, 0, 0, 0.88);
    }
    #lt-overlay.lt-fx-pill .lt-word.lt-now {
      color: #ffffff;
      background: rgba(var(--lt-glow-rgb), 0.32);
      box-shadow: 0 0 0 1px rgba(var(--lt-glow-rgb), 0.88), 0 0 14px rgba(var(--lt-glow-rgb), 0.62), 0 0 26px rgba(var(--lt-glow-rgb), 0.32);
      border-radius: 6px;
      padding: 1px 6px;
      margin: 0 -4px;
      text-shadow: 0 0 8px rgba(255, 255, 255, 0.75), 0 0 16px rgba(var(--lt-glow-rgb), 0.75), 0 1px 4px rgba(0, 0, 0, 0.88);
    }

    /* 5. Underline Glow (paint-only width bar + soft word glow, zero transform layer) */
    #lt-overlay.lt-fx-underline .lt-word {
      display: inline-block;
    }
    #lt-overlay.lt-fx-underline .lt-word::after {
      content: "";
      position: absolute;
      left: 2px;
      bottom: -2px;
      width: 0;
      height: 2.5px;
      border-radius: 2px;
      background: var(--lt-glow-color);
      box-shadow: 0 0 8px var(--lt-glow-color), 0 0 16px rgba(var(--lt-glow-rgb), 0.85), 0 0 26px rgba(var(--lt-glow-rgb), 0.45);
      transition: width 0.16s ease-out;
    }
    #lt-overlay.lt-fx-underline .lt-word.lt-dim {
      color: rgba(238, 243, 251, 0.68);
      color: color-mix(in srgb, var(--lt-orig-color) 70%, transparent);
    }
    #lt-overlay.lt-fx-underline .lt-word.lt-sung {
      color: var(--lt-orig-color);
      text-shadow: 0 0 6px rgba(var(--lt-glow-rgb), 0.28), 0 2px 5px rgba(0, 0, 0, 0.88);
    }
    #lt-overlay.lt-fx-underline .lt-word.lt-now {
      color: var(--lt-glow-color);
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 0.92), 0 0 18px rgba(var(--lt-glow-rgb), 0.68), 0 0 28px rgba(var(--lt-glow-rgb), 0.38), 0 2px 6px rgba(0, 0, 0, 0.92);
    }
    #lt-overlay.lt-fx-underline .lt-word.lt-now::after {
      width: calc(100% - 4px);
    }

    /* 6. Spotlight Blur (optical soft-focus via text-shadow, zero CSS filter GPU flicker) */
    #lt-overlay.lt-fx-spotlight .lt-word.lt-dim {
      color: transparent;
      text-shadow: 0 0 3.8px rgba(238, 243, 251, 0.5);
    }
    #lt-overlay.lt-fx-spotlight .lt-word.lt-sung {
      color: var(--lt-orig-color);
      text-shadow: 0 0 7px rgba(255, 255, 255, 0.28), 0 0 14px rgba(var(--lt-glow-rgb), 0.32), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-spotlight .lt-word.lt-now {
      color: var(--lt-glow-color);
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 0.98), 0 0 20px rgba(var(--lt-glow-rgb), 0.8), 0 0 34px rgba(var(--lt-glow-rgb), 0.5), 0 2px 6px rgba(0, 0, 0, 0.92);
    }

    /* 7. Aurora Gradient (smooth color+neon halo cycle, zero filter/drop-shadow flicker) */
    @keyframes ltAuroraColor {
      0%   { color: #7ef7d6; text-shadow: 0 0 8px rgba(126, 247, 214, 1), 0 0 18px rgba(126, 247, 214, 0.82), 0 0 32px rgba(126, 247, 214, 0.52), 0 2px 6px rgba(0, 0, 0, 0.9); }
      25%  { color: #ffd166; text-shadow: 0 0 8px rgba(255, 209, 102, 1), 0 0 18px rgba(255, 209, 102, 0.82), 0 0 32px rgba(255, 209, 102, 0.52), 0 2px 6px rgba(0, 0, 0, 0.9); }
      50%  { color: #ff7eb6; text-shadow: 0 0 8px rgba(255, 126, 182, 1), 0 0 18px rgba(255, 126, 182, 0.82), 0 0 32px rgba(255, 126, 182, 0.52), 0 2px 6px rgba(0, 0, 0, 0.9); }
      75%  { color: #60a5fa; text-shadow: 0 0 8px rgba(96, 165, 250, 1), 0 0 18px rgba(96, 165, 250, 0.82), 0 0 32px rgba(96, 165, 250, 0.52), 0 2px 6px rgba(0, 0, 0, 0.9); }
      100% { color: #7ef7d6; text-shadow: 0 0 8px rgba(126, 247, 214, 1), 0 0 18px rgba(126, 247, 214, 0.82), 0 0 32px rgba(126, 247, 214, 0.52), 0 2px 6px rgba(0, 0, 0, 0.9); }
    }
    #lt-overlay.lt-fx-aurora .lt-word.lt-dim {
      color: rgba(238, 243, 251, 0.46);
      color: color-mix(in srgb, var(--lt-orig-color) 46%, transparent);
    }
    #lt-overlay.lt-fx-aurora .lt-word.lt-sung {
      color: var(--lt-orig-color);
      text-shadow: 0 0 8px rgba(255, 255, 255, 0.34), 0 0 15px rgba(var(--lt-glow-rgb), 0.32), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-aurora .lt-word.lt-now {
      animation: ltAuroraColor 2.2s linear infinite;
    }

    /* 8. Ocean Wave / Ripple (60fps sub-pixel JS 2D sine + liquid Gaussian crest, zero GPU layer flicker) */
    #lt-overlay.lt-fx-ripple .lt-word {
      display: inline-block;
      transition: color 0.14s ease, text-shadow 0.16s ease;
    }
    #lt-overlay.lt-fx-ripple .lt-word.lt-dim {
      color: rgba(238, 243, 251, 0.48);
      color: color-mix(in srgb, var(--lt-orig-color) 48%, transparent);
    }
    #lt-overlay.lt-fx-ripple .lt-word.lt-sung {
      color: var(--lt-orig-color);
      text-shadow: 0 0 8px rgba(255, 255, 255, 0.3), 0 0 15px rgba(var(--lt-glow-rgb), 0.38), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-ripple .lt-word.lt-near1 {
      color: color-mix(in srgb, var(--lt-glow-color) 45%, var(--lt-orig-color));
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 0.58), 0 0 18px rgba(var(--lt-glow-rgb), 0.34), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-ripple .lt-word.lt-now {
      color: var(--lt-glow-color);
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 1), 0 0 18px rgba(var(--lt-glow-rgb), 0.84), 0 0 32px rgba(var(--lt-glow-rgb), 0.52), 0 4px 10px rgba(0, 0, 0, 0.9);
    }

    /* 9. Liquid Ribbon (60fps sub-pixel 2D silk S-curve + gentle tilt, zero GPU layer flicker) */
    #lt-overlay.lt-fx-ribbon .lt-word {
      display: inline-block;
      transition: color 0.14s ease, text-shadow 0.16s ease;
    }
    #lt-overlay.lt-fx-ribbon .lt-word.lt-dim {
      color: rgba(238, 243, 251, 0.45);
      color: color-mix(in srgb, var(--lt-orig-color) 46%, transparent);
    }
    #lt-overlay.lt-fx-ribbon .lt-word.lt-sung {
      color: var(--lt-orig-color);
      text-shadow: 0 0 7px rgba(255, 255, 255, 0.3), 0 0 14px rgba(var(--lt-glow-rgb), 0.34), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-ribbon .lt-word.lt-near2 {
      text-shadow: 0 0 7px rgba(var(--lt-glow-rgb), 0.35), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-ribbon .lt-word.lt-near1 {
      color: color-mix(in srgb, var(--lt-glow-color) 55%, var(--lt-orig-color));
      text-shadow: 0 0 9px rgba(var(--lt-glow-rgb), 0.65), 0 0 20px rgba(var(--lt-glow-rgb), 0.38), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-ribbon .lt-word.lt-now {
      color: var(--lt-glow-color);
      text-shadow: 0 0 8px rgba(255, 255, 255, 0.5), 0 0 16px rgba(var(--lt-glow-rgb), 0.95), 0 0 32px rgba(var(--lt-glow-rgb), 0.58), 0 4px 10px rgba(0, 0, 0, 0.9);
    }

    /* 10. Soundwave Equalizer (bell-curve crest right around active word + EQ glow bars) */
    #lt-overlay.lt-fx-equalizer .lt-word {
      display: inline-block;
      transition: top 0.16s cubic-bezier(0.22, 1, 0.36, 1), color 0.12s ease, text-shadow 0.14s ease;
    }
    #lt-overlay.lt-fx-equalizer .lt-word::after {
      content: "";
      position: absolute;
      left: 18%;
      right: 18%;
      bottom: -3px;
      height: 0;
      border-radius: 2px;
      background: var(--lt-glow-color);
      transition: height 0.16s ease-out, box-shadow 0.16s ease-out;
    }
    #lt-overlay.lt-fx-equalizer .lt-word.lt-dim {
      color: rgba(238, 243, 251, 0.5);
      color: color-mix(in srgb, var(--lt-orig-color) 52%, transparent);
      top: 0;
    }
    #lt-overlay.lt-fx-equalizer .lt-word.lt-sung {
      color: var(--lt-orig-color);
      top: 0;
      text-shadow: 0 0 6px rgba(var(--lt-glow-rgb), 0.28), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-equalizer .lt-word.lt-near2 {
      top: -1.4px;
      color: color-mix(in srgb, var(--lt-glow-color) 28%, var(--lt-orig-color));
      text-shadow: 0 0 7px rgba(var(--lt-glow-rgb), 0.38), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-equalizer .lt-word.lt-near1 {
      top: -3.4px;
      color: color-mix(in srgb, var(--lt-glow-color) 62%, var(--lt-orig-color));
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 0.68), 0 0 18px rgba(var(--lt-glow-rgb), 0.4), 0 2px 6px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-equalizer .lt-word.lt-near1::after {
      height: 2px;
      box-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 0.7);
    }
    #lt-overlay.lt-fx-equalizer .lt-word.lt-now {
      top: -6px;
      color: var(--lt-glow-color);
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 1), 0 0 20px rgba(var(--lt-glow-rgb), 0.85), 0 0 34px rgba(var(--lt-glow-rgb), 0.52), 0 5px 10px rgba(0, 0, 0, 0.92);
    }
    #lt-overlay.lt-fx-equalizer .lt-word.lt-now::after {
      height: 3px;
      left: 8%;
      right: 8%;
      box-shadow: 0 0 10px var(--lt-glow-color), 0 0 20px rgba(var(--lt-glow-rgb), 0.85);
    }

    /* 11. Jelly Bounce (elastic water-drop bounce on active word, paint-only top) */
    @keyframes ltJellyDrop {
      0%   { top: 0px; }
      28%  { top: -7.5px; }
      55%  { top: 1.5px; }
      78%  { top: -3px; }
      100% { top: -1.5px; }
    }
    #lt-overlay.lt-fx-jelly .lt-word {
      display: inline-block;
    }
    #lt-overlay.lt-fx-jelly .lt-word.lt-dim {
      color: rgba(238, 243, 251, 0.48);
      color: color-mix(in srgb, var(--lt-orig-color) 48%, transparent);
      top: 0;
    }
    #lt-overlay.lt-fx-jelly .lt-word.lt-sung {
      color: var(--lt-orig-color);
      top: 0;
      text-shadow: 0 0 7px rgba(255, 255, 255, 0.28), 0 0 14px rgba(var(--lt-glow-rgb), 0.34), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-jelly .lt-word.lt-near1 {
      top: -2px;
      color: color-mix(in srgb, var(--lt-glow-color) 42%, var(--lt-orig-color));
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 0.52), 0 0 16px rgba(var(--lt-glow-rgb), 0.28), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-jelly .lt-word.lt-now {
      color: var(--lt-glow-color);
      animation: ltJellyDrop 0.42s cubic-bezier(0.22, 1, 0.36, 1) forwards;
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 1), 0 0 18px rgba(var(--lt-glow-rgb), 0.85), 0 0 32px rgba(var(--lt-glow-rgb), 0.52), 0 4px 10px rgba(0, 0, 0, 0.9);
    }

    /* 12. Starlight Drift (60fps sub-pixel figure-8 float + twinkling halo, zero GPU layer flicker) */
    @keyframes ltStarTwinkle {
      0%, 100% { text-shadow: 0 0 7px #ffffff, 0 0 16px rgba(var(--lt-glow-rgb), 0.95), 0 0 30px rgba(var(--lt-glow-rgb), 0.52), 0 2px 5px rgba(0, 0, 0, 0.9); }
      50%      { text-shadow: 0 0 10px #fff6d6, 0 0 24px rgba(var(--lt-glow-rgb), 1), 0 0 40px rgba(236, 208, 139, 0.55), 0 2px 5px rgba(0, 0, 0, 0.9); }
    }
    #lt-overlay.lt-fx-starlight .lt-word {
      display: inline-block;
      transition: color 0.14s ease, text-shadow 0.16s ease;
    }
    #lt-overlay.lt-fx-starlight .lt-word.lt-dim {
      color: rgba(238, 243, 251, 0.45);
      color: color-mix(in srgb, var(--lt-orig-color) 46%, transparent);
    }
    #lt-overlay.lt-fx-starlight .lt-word.lt-sung {
      color: var(--lt-orig-color);
      text-shadow: 0 0 8px rgba(255, 255, 255, 0.36), 0 0 16px rgba(var(--lt-glow-rgb), 0.36), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-starlight .lt-word.lt-near1 {
      color: color-mix(in srgb, var(--lt-glow-color) 42%, var(--lt-orig-color));
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 0.56), 0 0 18px rgba(236, 208, 139, 0.28), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-starlight .lt-word.lt-now {
      color: #ffffff;
      animation: ltStarTwinkle 1.15s ease-in-out infinite;
    }

    /* 13. Neon Pulse Wave (stationary crisp text with a 5-word electric halo wave) */
    #lt-overlay.lt-fx-pulsewave .lt-word.lt-dim {
      color: rgba(238, 243, 251, 0.46);
      color: color-mix(in srgb, var(--lt-orig-color) 46%, transparent);
      text-shadow: 0 1px 4px rgba(0, 0, 0, 0.85);
    }
    #lt-overlay.lt-fx-pulsewave .lt-word.lt-sung {
      color: var(--lt-orig-color);
      text-shadow: 0 0 6px rgba(var(--lt-glow-rgb), 0.26), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-pulsewave .lt-word.lt-near2 {
      color: color-mix(in srgb, var(--lt-glow-color) 32%, var(--lt-orig-color));
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 0.42), 0 0 16px rgba(var(--lt-glow-rgb), 0.22), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-pulsewave .lt-word.lt-near1 {
      color: color-mix(in srgb, var(--lt-glow-color) 72%, var(--lt-orig-color));
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 0.82), 0 0 20px rgba(var(--lt-glow-rgb), 0.54), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-pulsewave .lt-word.lt-now {
      color: #ffffff;
      text-shadow: 0 0 6px #ffffff, 0 0 14px rgba(var(--lt-glow-rgb), 1), 0 0 28px rgba(var(--lt-glow-rgb), 0.88), 0 0 42px rgba(var(--lt-glow-rgb), 0.52), 0 2px 5px rgba(0, 0, 0, 0.9);
    }

    /* 14. Bass Impact (Rap / NCS punchy small-to-big slam + 2-beat shake, paint-only) */
    @keyframes ltBassSlam {
      0%   { font-size: 0.72em; top: 3px; left: 0; }
      20%  { font-size: 1.38em; top: -5px; left: -3px; }
      40%  { font-size: 1.28em; top: 1px;  left: 3px; }
      60%  { font-size: 1.24em; top: -3px; left: -1.5px; }
      80%  { font-size: 1.21em; top: 0px;  left: 1.5px; }
      100% { font-size: 1.18em; top: -2px; left: 0; }
    }
    #lt-overlay.lt-fx-bass .lt-overlay-orig {
      line-height: 1.62;
    }
    #lt-overlay.lt-fx-bass .lt-word {
      display: inline-block;
      transition: color 0.1s ease, text-shadow 0.12s ease, font-size 0.14s ease-out;
    }
    #lt-overlay.lt-fx-bass .lt-word.lt-dim {
      font-size: 0.78em;
      color: rgba(238, 243, 251, 0.36);
      color: color-mix(in srgb, var(--lt-orig-color) 36%, transparent);
    }
    #lt-overlay.lt-fx-bass .lt-word.lt-sung {
      font-size: 0.98em;
      color: var(--lt-orig-color);
      text-shadow: 0 0 8px rgba(var(--lt-glow-rgb), 0.38), 0 2px 5px rgba(0, 0, 0, 0.9);
    }
    #lt-overlay.lt-fx-bass .lt-word.lt-now {
      color: #ffffff;
      animation: ltBassSlam calc(0.32s / var(--lt-spd, 1)) cubic-bezier(0.2, 0.9, 0.3, 1) forwards;
      text-shadow: 0 0 6px #ffffff, 0 0 18px rgba(var(--lt-glow-rgb), 1), 0 0 36px rgba(var(--lt-glow-rgb), 0.85), 0 0 52px rgba(var(--lt-glow-rgb), 0.45), 0 3px 8px rgba(0, 0, 0, 0.92);
    }

    /* Translation shimmer for Lyric Glow + Wave (paint-only, zero background-clip flicker) */
    @keyframes ltTransWave {
      0%, 100% { color: var(--lt-trans-color); text-shadow: 0 2px 6px rgba(0, 0, 0, 0.88); }
      50%      { color: #fff6d6; text-shadow: 0 0 10px rgba(255, 246, 214, 0.65), 0 0 18px rgba(var(--lt-glow-rgb), 0.35), 0 2px 6px rgba(0, 0, 0, 0.88); }
    }
    #lt-overlay.lt-glow-wave .lt-overlay-trans {
      animation: ltTransWave var(--lt-wave-dur, 2.8s) ease-in-out infinite;
    }

    /* Container styles: Glassmorphism & Cinema Stroke */
    #lt-overlay.lt-box-glass {
      background: rgba(16, 24, 46, calc(var(--lt-op, 0.82) * 0.62)) !important;
      backdrop-filter: blur(14px) saturate(145%);
      -webkit-backdrop-filter: blur(14px) saturate(145%);
      border: 1px solid rgba(255, 255, 255, 0.22) !important;
      box-shadow: 0 8px 30px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.16) !important;
    }
    #lt-overlay.lt-box-cinema {
      background: transparent !important;
      border-color: transparent !important;
      box-shadow: none !important;
      padding: 4px 10px;
    }
    #lt-overlay.lt-box-cinema .lt-overlay-orig,
    #lt-overlay.lt-box-cinema .lt-overlay-phonetic,
    #lt-overlay.lt-box-cinema .lt-overlay-trans {
      -webkit-text-stroke: 0.65px rgba(0, 0, 0, 0.92);
      paint-order: stroke fill;
      text-shadow: 0 2px 4px #000, 0 0 10px rgba(0, 0, 0, 0.95), 0 0 2px #000;
    }

    /* Line transitions (100% paint-only, ZERO opacity/transform GPU layers, zero box wrap jump) */
    @keyframes ltLineSlideIn {
      from { top: 8px; }
    }
    @keyframes ltLineWordFade {
      from { color: transparent; text-shadow: 0 0 12px rgba(var(--lt-glow-rgb), 0.45); }
    }
    @keyframes ltLineTransFade {
      from { color: transparent; text-shadow: none; top: 4px; }
    }
    @keyframes ltLineCascadeWord {
      from { color: transparent; text-shadow: 0 0 10px rgba(var(--lt-glow-rgb), 0.55); top: 9px; }
    }
    @keyframes ltLineLetterExpand {
      from { letter-spacing: -1.6px; }
    }
    #lt-overlay.lt-anim-slide .lt-overlay-orig,
    #lt-overlay.lt-anim-slide .lt-overlay-phonetic,
    #lt-overlay.lt-anim-slide .lt-overlay-trans {
      position: relative;
      animation: ltLineSlideIn 0.22s cubic-bezier(0.22, 1, 0.36, 1) backwards;
    }
    #lt-overlay.lt-anim-fade .lt-word {
      animation: ltLineWordFade 0.36s ease-out backwards;
    }
    #lt-overlay.lt-anim-fade .lt-overlay-phonetic,
    #lt-overlay.lt-anim-fade .lt-overlay-trans {
      position: relative;
      animation: ltLineTransFade 0.38s ease-out 0.06s backwards;
    }
    #lt-overlay.lt-anim-cascade .lt-word {
      display: inline-block;
      animation: ltLineCascadeWord 0.28s cubic-bezier(0.22, 1, 0.36, 1) calc(min(var(--lt-i, 0), 16) * 0.032s) backwards;
    }
    #lt-overlay.lt-anim-cascade .lt-overlay-phonetic,
    #lt-overlay.lt-anim-cascade .lt-overlay-trans {
      position: relative;
      animation: ltLineTransFade 0.34s ease-out 0.1s backwards;
    }
    #lt-overlay.lt-anim-expand .lt-overlay-orig {
      animation: ltLineLetterExpand 0.38s cubic-bezier(0.22, 1, 0.36, 1) backwards;
    }
    #lt-overlay.lt-anim-expand .lt-word {
      animation: ltLineWordFade 0.36s ease-out backwards;
    }
    #lt-overlay.lt-anim-expand .lt-overlay-phonetic,
    #lt-overlay.lt-anim-expand .lt-overlay-trans {
      position: relative;
      animation: ltLineTransFade 0.38s ease-out 0.07s backwards;
    }
    .lt-overlay-trans {
      max-width: 100%;
      overflow-wrap: break-word;
      font-size: var(--lt-trans-size);
      color: var(--lt-trans-color);
      line-height: 1.35;
      text-shadow: 0 2px 6px rgba(0, 0, 0, 0.88);
    }
    #lt-player-toast {
      position: absolute;
      top: 18px;
      right: 18px;
      padding: 7px 13px;
      border-radius: 9px;
      background: rgba(14, 20, 36, 0.9);
      border: 1px solid rgba(103, 232, 196, 0.5);
      color: #eef3fb;
      font-size: 13px;
      font-weight: 600;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.5);
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.18s ease;
    }
    #lt-player-toast.show {
      opacity: 1;
    }
  `;

  const SHADOW_POPUP_CSS = `
    :host {
      all: initial;
      display: block !important;
      position: fixed !important;
      inset: 0 !important;
      width: 100% !important;
      height: 100% !important;
      pointer-events: none !important;
      font-family: "Segoe UI", Roboto, Arial, sans-serif;
    }
    #lt-dict-popup {
      position: fixed;
      min-width: 245px;
      max-width: 360px;
      background: linear-gradient(160deg, #131a2e 0%, #1a233d 100%);
      color: #eef3fb;
      border: 1px solid rgba(216, 180, 103, 0.55);
      border-radius: 12px;
      padding: 12px 14px;
      box-shadow: 0 10px 28px rgba(4, 7, 16, 0.72), 0 0 12px rgba(103, 232, 196, 0.12);
      font-size: 14px;
      line-height: 1.4;
      pointer-events: auto;
      box-sizing: border-box;
    }
    .lt-popup-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-size: 17px;
      color: #67e8c4;
      margin-bottom: 4px;
    }
    .lt-popup-actions { display: flex; gap: 5px; flex-shrink: 0; }
    .lt-speak-btn {
      background: rgba(216, 180, 103, 0.14);
      border: 1px solid rgba(216, 180, 103, 0.35);
      color: #eef3fb;
      cursor: pointer;
      font-size: 14px;
      padding: 2px 7px;
      border-radius: 6px;
    }
    .lt-speak-btn:hover { background: rgba(103, 232, 196, 0.22); }
    .lt-popup-phonetic { font-size: 12px; color: #a7b4cf; margin-bottom: 6px; }
    .lt-popup-meaning { font-size: 15px; font-weight: 600; color: #ecd08b; margin-bottom: 8px; }
    .lt-popup-ai {
      background: rgba(103, 232, 196, 0.1);
      border-left: 3px solid #67e8c4;
      padding: 6px 8px;
      border-radius: 4px;
      font-size: 12.5px;
      color: #daf8ef;
      margin-bottom: 8px;
      line-height: 1.45;
    }
    .lt-popup-dict {
      border-top: 1px solid rgba(216, 180, 103, 0.25);
      padding-top: 6px;
      font-size: 12.5px;
      color: #c8d2e6;
      line-height: 1.45;
    }
  `;

  function cancelActiveTranslation() {
    state.translateRunId++;
    state.isTranslating = false;
    state.inflightIndices.clear();
    state.pendingSeek = null;
  }

  function postToPage(payload) {
    try {
      window.postMessage(payload, TARGET_ORIGIN);
    } catch {}
  }

  storageGet(["ltSettings", "ltAppearance"]).then((res) => {
    if (res?.ltSettings) {
      state.settings = stripSecretSettings(mergeSettings(res.ltSettings));
      state.enabled = state.settings.enabled !== false;
      state.autoPause = !!state.settings.defaultAutoPause;
    }
    if (res?.ltAppearance) {
      const app = mergeAppearance(res.ltAppearance);
      if (!res.ltAppearance.glowV2Migrated) storageSet({ ltAppearance: app });
      state.appearance = app;
      applyAppearanceToOverlay();
    } else {
      const app = mergeAppearance(null);
      storageSet({ ltAppearance: app });
      state.appearance = app;
    }
    document.body?.classList.toggle("lt-hide-yt-subs", state.enabled && state.settings.autoHideYtSubs);
    updatePlayerToggleBtn();
  }).catch(() => {});

  function needsRetranslate(oldS, newS) {
    return (
      oldS.provider !== newS.provider ||
      oldS.targetLang !== newS.targetLang ||
      oldS.customPrompt !== newS.customPrompt ||
      oldS.geminiModel !== newS.geminiModel ||
      oldS.groqModel !== newS.groqModel ||
      oldS.ollamaModel !== newS.ollamaModel ||
      oldS.customModel !== newS.customModel ||
      oldS.customUrl !== newS.customUrl ||
      oldS.showPhonetic !== newS.showPhonetic
    );
  }

  api.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.ltAppearance?.newValue) {
      const prevGlow = state.appearance.glowMode;
      state.appearance = mergeAppearance(changes.ltAppearance.newValue);
      applyAppearanceToOverlay();
      if (state.activeIndex !== -1) renderOverlay(state.subtitles[state.activeIndex]);
      if (prevGlow !== state.appearance.glowMode && state.videoEl && !state.videoEl.paused) {
        stopSyncTimer();
        startSyncTimer();
      }
    }
    if (changes.ltSettings?.newValue) {
      const oldS = state.settings;
      const newS = stripSecretSettings(mergeSettings(changes.ltSettings.newValue));
      state.settings = newS;
      if (typeof newS.enabled === "boolean" && newS.enabled !== state.enabled) {
        setEnabledState(newS.enabled, false);
      }
      document.body?.classList.toggle("lt-hide-yt-subs", state.enabled && newS.autoHideYtSubs);
      updatePlayerToggleBtn();

      if (IS_YT && !state.isLrclibActive && oldS.mergeShortSubs !== newS.mergeShortSubs && state.rawJson3) {
        cancelActiveTranslation();
        state.subtitles = parseJson3Events(state.rawJson3, newS.mergeShortSubs);
        state.activeIndex = -1;
        state.pausedAtIndex = -1;
        retranslateAll(false);
      } else if (needsRetranslate(oldS, newS) && state.subtitles.length > 0) {
        retranslateAll(false);
      } else if (oldS.slidingWindowTranslate && !newS.slidingWindowTranslate && state.subtitles.length > 0) {
        translateAllSubtitles(state.currentLang, null, { fullVideo: true });
      }
    }
  });

  // --- DOM / SHADOW DOM / TIMERS ---
  let overlayHost = null, overlayShadow = null, overlayStageEl = null, overlayEl = null, playerToastEl = null, toastTimer = null;
  let popupHost = null, popupShadow = null, popupEl = null;
  let syncRafId = null, boundaryTimer = null;
  let activeWordEls = [], lastGlowWordIdx = -2, activeUsesRealTiming = false;
  let asrLoopTimer = null, currentRecorder = null, asrAudioStream = null;
  let playerToggleBtn = null, playerToggleImg = null, playerToggleSlash = null, playerToggleBar = null;
  let suppressNextWordClick = false;

  let biliObservedWrap = null, biliDomObserver = null, lastBiliUrl = location.href, lastBiliDomText = "";
  const biliFetchedUrls = new Set();
  const biliDomCache = new Map();

  function getYtVideoId() {
    const p = window.location.pathname;
    if (p === "/watch") return new URLSearchParams(window.location.search).get("v");
    const m = p.match(/^\/(?:shorts|live|embed)\/([a-zA-Z0-9_-]{11})/);
    return m ? m[1] : null;
  }

  function isWatchPage() {
    if (IS_YT) return !!getYtVideoId();
    if (IS_BILI) {
      return (
        /\/(video|bangumi\/play|list|festival|medialist|watchlater|cheese\/play)\//.test(location.pathname) ||
        location.hostname.startsWith("player.")
      );
    }
    return false;
  }

  function getPlayerContainer() {
    if (IS_YT) {
      if (location.pathname.startsWith("/shorts/")) {
        const activeReel = document.querySelector("ytd-reel-video-renderer[is-active] #shorts-player, ytd-reel-video-renderer[is-active] .html5-video-player");
        if (activeReel) return activeReel;
      }
      return (
        document.getElementById("movie_player") ||
        document.getElementById("shorts-player") ||
        document.querySelector(".html5-video-player")
      );
    }
    if (IS_BILI) {
      return (
        document.querySelector(".bpx-player-video-area") ||
        document.querySelector(".bilibili-player-video-area") ||
        document.querySelector(".bpx-player-container")
      );
    }
    return null;
  }

  function getVideoElement() {
    if (IS_YT) {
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
    if (IS_BILI) {
      return document.querySelector(".bpx-player-video-wrap video, .bilibili-player-video video, video");
    }
    return null;
  }

  function getVideoMusicMeta() {
    const titleEl =
      document.querySelector("h1.ytd-watch-metadata yt-formatted-string") ||
      document.querySelector("#title h1 yt-formatted-string") ||
      document.querySelector("ytd-reel-video-renderer[is-active] h2.title") ||
      document.querySelector("h1.video-title") ||
      document.querySelector(".video-title");
    const title = (titleEl?.textContent || document.title || "")
      .replace(/^\(\d+\)\s*/, "")
      .replace(/\s*-\s*YouTube$/i, "")
      .replace(/_哔哩哔哩_bilibili$/i, "")
      .trim();

    const chEl =
      document.querySelector("#owner #channel-name a") ||
      document.querySelector("ytd-video-owner-renderer ytd-channel-name a") ||
      document.querySelector("ytd-reel-video-renderer[is-active] ytd-channel-name a") ||
      document.querySelector(".up-name");
    const channel = (chEl?.textContent || "").replace(/\s*-\s*Topic$/i, "").trim();

    const v = state.videoEl || getVideoElement();
    const duration = v && Number.isFinite(v.duration) ? Math.round(v.duration) : 0;
    const videoId = IS_YT ? getYtVideoId() || state.currentVideoId || "" : state.currentVideoId || location.pathname;
    return { videoId, title, channel, duration };
  }

  function sendBgMessage(payload) {
    if (typeof browser !== "undefined" && browser.runtime?.sendMessage) {
      return browser.runtime.sendMessage(payload);
    }
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(payload, (res) => {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(res);
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  function notifyPopup(payload) {
    try {
      const p = api.runtime.sendMessage(payload);
      if (p && typeof p.catch === "function") p.catch(() => {});
    } catch {}
  }

  function setStatus(msg, isError = false) {
    state.statusMsg = msg;
    state.statusIsError = isError;
    if (isError) state.lastErrorAt = Date.now();
    notifyPopup({ type: "LT_POPUP_STATUS", statusMsg: msg, statusIsError: isError });
  }

  function showOverlayToast(msg) {
    if (!playerToastEl || !msg) return;
    playerToastEl.textContent = msg;
    playerToastEl.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      playerToastEl?.classList.remove("show");
    }, 1500);
  }

  // --- PLAYER CONTROL BAR TOGGLE BUTTON ---
  const PLAYER_ICON_DATA_URI = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAddSURBVGhD7dZrUFPZHQBwhHPPPUl4qduKCohKV1aLeQCyHRUrum13l84OC7VCckkIiCKgvGGB8QEJhJcPIBh8gORBSAwGX+Ouj/UByEpQCMqqy3Z2sIPrtN0PHddtt7l3Tuc6/eDcth/cnYm0k9/MnZv8/+f87zn33HsSLy8PDw8PDw+P/0Oh7ecDhWcd6qyHk+q66YFAbn7WEuscYEXvYO5S0+DjmKEpTE0/xoVf3Xuc9WgiV+dwAG77WSXCNPT7N83Dzp/Zx/FK+wjeODRGbxgcY7KmJnHezJdYMTk2IXXe3crt99qF6wc2h+lv3Qi33sXhlhG8tPum6xdX7tDxw+PMuoFxJmFknM6avONKf3Qfy754gJPHxm4mORzvcOu4XeBOq2DBwY+ty8yjONw2xg6cDu264XrLdssVf2uc+eXQOLNhaJyJGxxnUsbu0HKnw5UyNkqzk/jAeQ9L+q7YAtKP+3Lrug2p6AyGJXbsW30Rv9F0iV7cccMV1n3Tte7aKL35tpOOH3Yy7LHxlpNJGHXSyvt3XQlDn7lWW6/Q83UXMdzfh6H8yBJuXbcht59cBHJMz4jSsxgU2RlQ0k/Pa75Krzo3Sv/8/Ai98uxthj1WnbtNR14YpZfrL9NQZWG89vUyc2psGOwyfEdmdYdw67rNiwlkG76FRacxLDvDgGI7g+oGGN82B7Owe5gO6RlkFpsG6cXGQTrYPEzP7bhKe1f3MqDOxoAKCwY7u5+T2Z3B3LpuQ+YZFhN5vZgoPodhST+GlRcY35YRRqAdx34nvsALe5x4iX0Mh/RP4FDLZzjUMsygxtOMT40NE6X9mNhlwnCnMZRb122C9p7h8Xab5WSOuQ3kn/pW0OrE/sZp7Kub+It/+4TG78DttODuofRldkfHktOO75dfnsLze0awd1nvE5RjVPELTNSCIj2fW9dtUL4uCJR23icqulsF+YakQK2zYm7XlyX+mk+SYPHRE96Fx/7gnd/x0Du/oz7k6JWkFR9PVoRZHSWosCuZKDpuBruPPEQ5rQu5dd0mcI9VgMpO7gKV+gugrPMJyG//BBToPgVlXU9BWZcVFZ3II4qPFoCPui55Fx2b8crVXpyTp70BCo89haVdelR4NDeg5DVuo0jesICkDl/myduK+eVdqUSloR1WGg4JSrqSBUrdHpjWNgg3FF/lxxXk8Ys6ZD5VBh2oNDSj/CNJMKVODbaqriOpKohb123ItOZFUKnDMKcHA+rw5zyqRYsUrR1Qof2K3HESE4p2TGwux8SmcgzX7x4nN+S3wffLO0HS3hkfeQsGqRpMUprXt416JVq8kfRAEtraPAFl7ZiUajFUdmAiQ4ehQstA6jAD44sZsKGAYScCN5ZiuK4AE+w5vnACvV+ezNbglnU78TYdQEmaPPihZobcchBDqgXD9H9NYFMJAzYWMURcASZjczBcs/0JWpuzWyzeNvv+mfJTmubzE9X1KLH2O5hxHEN5K4bvsHe+DKOojOf8mMyGBWvz3uD2m3X4CXtXoKR6Iyk/guGvqjCKzjDxo+QruO1mPf8tdZv4vy7fxI17vApBbMZcJFYkIqEsFUkUKfP+26Owfq8PEso+ICXUf9wWBdWmcNh0Zgdfc+o3i5osiJv32mMVECr9h17Nlrnc1I9Crk5Zi6IzMRRK/4rEad8gSbqLL6a2cNsFRiQLkFiOoVC2jZvz01hioMb6DGisD2Fj3z9QrSmb2wbW6pcTB89iUG2ScHM/ChkpjUVRGdg3ilrLfociahqKZNcDY9JWIon8GpKkf86PkudGRCQThDDlGySmGpCYOhf4tjIUiaVBMGKLHeVrO4j2S9iv3vLbeWrDW157rASoNraBffodiYkWb599ehuqMcqAyvRnqDZdhw02J09l/rcb8YOQEmkskigwEklbkFCWz37mRyksSCSbIkXyfl60vJgXpcQ8CZUJV6f+kSdMzUQiaoYvoqqQRFoMI1OfB+46FALrrXbYbMeg6fQDQb0lznu/4R7YbzhWVVU1B6h6MKwxfQRqjM+g2tQN1b1NRHM/5mvMEdzxvDJ2BUgRhaFI9jUSU1O8KHmb/9sKMYpSYn9J6ovlhiLqKRLLuqAwdZoQpbzLE1LsJP6EJPIZJJTt87qPiYVN5uCARksYaDj1AKh7JkGN8Q7Y332Q7Q+qjX8jaoxF7BnWnFzGxtjHiVAZ3uOO55XBSOk6tCYbI7Es4eU4ksivo6j0r5EkbQBJ0p4Joqk4JJRiUiRNe9GPfWck6djfa6kfPNyfDpvsGNT2fgoa+v4Oa82NhMqoBfWnvocq0zBx6Dy7AmWEugeDWvMjUGedBHWWp7xG/U9evuYPwovN+CmSKLO5u0tQwjYeP1pRhKIVzbxo2So2hsTUdvYHK2BNZhgUK54goewaG2d3HbLR8jvY1H8AamxKNhZQ3+8LG2wVRG1PHqwxKpHKKERqgxTWWdJhY18tUXX8zZev51Y89uWOyZwOiE2L5Ob+J7CrFrw+jeTGPTw8PDw8PDj+CX8ZFYcM6OacAAAAAElFTkSuQmCC";

  function updatePlayerToggleBtn() {
    if (!playerToggleBtn) return;
    const on = !!state.enabled;
    playerToggleBtn.setAttribute("aria-pressed", on ? "true" : "false");
    playerToggleBtn.title = on ? t("player_btn_on") : t("player_btn_off");
    if (playerToggleImg) {
      playerToggleImg.style.opacity = on ? "1" : "0.42";
      playerToggleImg.style.filter = on ? "none" : "grayscale(100%)";
    }
    if (playerToggleSlash) playerToggleSlash.style.display = on ? "none" : "block";
    if (playerToggleBar) playerToggleBar.style.opacity = on ? "1" : "0";
  }

  function setEnabledState(val, persist = true) {
    state.enabled = !!val;
    state.settings.enabled = state.enabled;
    if (persist) {
      storageGet("ltSettings").then((res) => {
        const next = mergeSettings(res?.ltSettings);
        next.enabled = state.enabled;
        storageSet({ ltSettings: next });
      }).catch(() => {});
    }

    if (!state.enabled) {
      if (state.loopResumeAt) {
        state.loopResumeAt = 0;
        if (state.loopResumeTimer) clearTimeout(state.loopResumeTimer);
        state.loopResumeTimer = null;
        if (state.videoEl?.paused) state.videoEl.play().catch(() => {});
      }
      if (overlayEl) overlayEl.style.display = "none";
      if (popupEl) popupEl.style.display = "none";
    } else {
      ensureOverlayUI();
      if (state.subtitles.length > 0) {
        checkSubtitleTick();
        if (state.activeIndex !== -1) renderOverlay(state.subtitles[state.activeIndex]);
      } else if (IS_BILI) {
        lastBiliDomText = "";
        handleBiliDomTextChange();
      }
    }
    document.body?.classList.toggle("lt-hide-yt-subs", state.enabled && state.settings.autoHideYtSubs);
    updatePlayerToggleBtn();
    notifyPopup({ type: "LT_ENABLED_STATE", enabled: state.enabled });
  }

  function createPlayerToggleBtn() {
    const btn = document.createElement(IS_YT ? "button" : "div");
    if (IS_YT) {
      btn.type = "button";
    } else {
      btn.setAttribute("role", "button");
      btn.setAttribute("tabindex", "0");
    }
    btn.id = "lt-player-toggle-btn";
    btn.className = IS_YT ? "ytp-button lt-player-toggle-btn" : "bpx-player-ctrl-btn lt-player-toggle-btn";
    btn.style.cssText = IS_YT
      ? "position:relative;display:inline-flex;align-items:center;justify-content:center;vertical-align:top;cursor:pointer;background:transparent;border:none;padding:0;"
      : "position:relative;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:30px;height:26px;margin:0 6px;cursor:pointer;background:transparent;border:none;padding:0;vertical-align:middle;z-index:20;";

    const img = document.createElement("img");
    img.src = PLAYER_ICON_DATA_URI;
    img.alt = "DuazTube";
    img.draggable = false;
    img.style.cssText = IS_YT
      ? "width:22px;height:22px;border-radius:5px;object-fit:contain;pointer-events:none;transition:opacity 0.15s ease,filter 0.15s ease;"
      : "width:20px;height:20px;border-radius:5px;object-fit:contain;pointer-events:none;display:block;transition:opacity 0.15s ease,filter 0.15s ease;";

    const svgNS = "http://www.w3.org/2000/svg";
    const slashSvg = document.createElementNS(svgNS, "svg");
    slashSvg.setAttribute("viewBox", "0 0 24 24");
    slashSvg.setAttribute("width", IS_YT ? "24" : "22");
    slashSvg.setAttribute("height", IS_YT ? "24" : "22");
    slashSvg.style.cssText = "position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);pointer-events:none;display:none;";

    const slashLine = document.createElementNS(svgNS, "line");
    slashLine.setAttribute("x1", "4");
    slashLine.setAttribute("y1", "20");
    slashLine.setAttribute("x2", "20");
    slashLine.setAttribute("y2", "4");
    slashLine.setAttribute("stroke", "#ff5c5c");
    slashLine.setAttribute("stroke-width", "2.4");
    slashLine.setAttribute("stroke-linecap", "round");
    slashSvg.appendChild(slashLine);

    const bar = document.createElement("span");
    bar.style.cssText = IS_YT
      ? "position:absolute;bottom:4px;left:50%;transform:translateX(-50%);width:18px;height:2.5px;border-radius:2px;background:#ecd08b;pointer-events:none;transition:opacity 0.15s ease;"
      : "position:absolute;bottom:0px;left:50%;transform:translateX(-50%);width:16px;height:2px;border-radius:2px;background:#ecd08b;pointer-events:none;transition:opacity 0.15s ease;";

    btn.append(img, slashSvg, bar);
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      setEnabledState(!state.enabled, true);
      showOverlayToast(state.enabled ? t("toast_sub_on") : t("toast_sub_off"));
    });

    playerToggleImg = img;
    playerToggleSlash = slashSvg;
    playerToggleBar = bar;
    return btn;
  }

  function ensurePlayerToggleButton() {
    if (!isWatchPage()) return;

    let anchor = null;
    let container = null;
    if (IS_YT) {
      const player = getPlayerContainer() || document;
      anchor = player.querySelector(".ytp-subtitles-button");
      container = anchor?.parentNode || player.querySelector(".ytp-right-controls-left") || player.querySelector(".ytp-right-controls");
    } else if (IS_BILI) {
      container =
        document.querySelector(".bpx-player-control-bottom-right") ||
        document.querySelector(".squirtle-controller-wrap-right") ||
        document.querySelector(".bilibili-player-video-control-bottom-right");
      if (container) {
        anchor =
          container.querySelector(".bpx-player-ctrl-subtitle") ||
          container.querySelector('[aria-label*="字幕"]') ||
          container.querySelector(".bpx-player-ctrl-volume") ||
          container.querySelector(".bpx-player-ctrl-setting") ||
          container.querySelector(".squirtle-subtitle-wrap") ||
          container.querySelector(".squirtle-volume-wrap");
        while (anchor && anchor.parentNode && anchor.parentNode !== container) {
          anchor = anchor.parentNode;
        }
      }
    }
    if (!container) return;

    if (playerToggleBtn && playerToggleBtn.parentNode === container) {
      updatePlayerToggleBtn();
      return;
    }

    if (!playerToggleBtn) playerToggleBtn = createPlayerToggleBtn();
    if (anchor && anchor.parentNode === container) {
      container.insertBefore(playerToggleBtn, anchor);
    } else {
      container.prepend(playerToggleBtn);
    }
    updatePlayerToggleBtn();
  }

  function hexToRgbStr(hex) {
    const h = String(hex || "#7ef7d6").replace("#", "").trim();
    const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    const n = parseInt(full, 16);
    if (Number.isNaN(n)) return "126, 247, 214";
    return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  }

  function applyAppearanceToOverlay() {
    if (!overlayEl) return;
    const a = state.appearance;
    const opacity = Math.max(0, Math.min(1, (a.bgOpacity ?? 82) / 100));
    const maxW = Math.max(40, Math.min(98, Number(a.maxWidth) || 92));

    overlayEl.style.setProperty("--lt-orig-size", (a.origSize || 22) + "px");
    overlayEl.style.setProperty("--lt-trans-size", (a.transSize || 16) + "px");
    overlayEl.style.setProperty("--lt-orig-color", a.origColor || "#eef3fb");
    overlayEl.style.setProperty("--lt-trans-color", a.transColor || "#ecd08b");
    overlayEl.style.setProperty("--lt-max-width", maxW + "%");
    overlayEl.style.maxWidth = maxW + "%";
    overlayEl.style.setProperty("--lt-op", String(opacity));
    overlayEl.style.setProperty("--lt-bg", `rgba(14, 20, 36, ${opacity})`);
    overlayEl.style.setProperty(
      "--lt-border",
      opacity > 0.08 ? `rgba(216, 180, 103, ${Math.min(0.48, opacity * 0.55)})` : "transparent"
    );
    overlayEl.style.boxShadow = opacity > 0.08 ? "0 6px 20px rgba(5, 8, 18, 0.5)" : "none";

    if (overlayStageEl) {
      overlayStageEl.style.setProperty("--lt-bottom", (a.bottomOffset ?? 58) + "px");
      if (typeof a.posX === "number" && typeof a.posY === "number") {
        overlayStageEl.classList.add("lt-custom-pos");
        overlayStageEl.style.setProperty("--lt-pos-x", `${Math.max(8, Math.min(92, a.posX))}%`);
        overlayStageEl.style.setProperty("--lt-pos-y", `${Math.max(8, Math.min(92, a.posY))}%`);
      } else {
        overlayStageEl.classList.remove("lt-custom-pos");
        overlayStageEl.style.setProperty("--lt-pos-x", "50%");
        overlayStageEl.style.setProperty("--lt-pos-y", "85%");
      }
    }

    const gm = a.glowMode || "none";
    const isClassicGlow = gm === "lyric" || gm === "spotify" || gm === "wave";
    overlayEl.classList.toggle("lt-glow-on", isClassicGlow);
    overlayEl.classList.toggle("lt-glow-wave", gm === "wave");
    overlayEl.classList.toggle("lt-fx-karaoke", gm === "karaoke");
    overlayEl.classList.toggle("lt-fx-pop", gm === "pop");
    overlayEl.classList.toggle("lt-fx-pill", gm === "pill");
    overlayEl.classList.toggle("lt-fx-underline", gm === "underline");
    overlayEl.classList.toggle("lt-fx-spotlight", gm === "spotlight");
    overlayEl.classList.toggle("lt-fx-aurora", gm === "aurora");
    overlayEl.classList.toggle("lt-fx-ripple", gm === "ripple");
    overlayEl.classList.toggle("lt-fx-ribbon", gm === "ribbon");
    overlayEl.classList.toggle("lt-fx-equalizer", gm === "equalizer");
    overlayEl.classList.toggle("lt-fx-jelly", gm === "jelly");
    overlayEl.classList.toggle("lt-fx-starlight", gm === "starlight");
    overlayEl.classList.toggle("lt-fx-pulsewave", gm === "pulsewave");
    overlayEl.classList.toggle("lt-fx-bass", gm === "bass");

    if (gm !== "ripple" && gm !== "ribbon" && gm !== "starlight") {
      activeWordEls.forEach((w) => w.el.style.removeProperty("transform"));
    }

    const boxStyle = a.boxStyle || "solid";
    const lineAnim = a.lineTransition || "none";
    overlayEl.classList.toggle("lt-box-glass", boxStyle === "glass");
    overlayEl.classList.toggle("lt-box-cinema", boxStyle === "cinema");
    overlayEl.classList.toggle("lt-anim-slide", lineAnim === "slide");
    overlayEl.classList.toggle("lt-anim-fade", lineAnim === "fade");
    overlayEl.classList.toggle("lt-anim-cascade", lineAnim === "cascade");
    overlayEl.classList.toggle("lt-anim-expand", lineAnim === "expand");

    const spd = Math.max(0.5, Math.min(3.0, parseFloat(a.glowSpeed) || 1.0));
    overlayEl.style.setProperty("--lt-spd", spd.toFixed(2));
    overlayEl.style.setProperty("--lt-wave-dur", (2.8 / spd).toFixed(2) + "s");
    const glowHex = a.glowColor || "#7ef7d6";
    overlayEl.style.setProperty("--lt-glow-color", glowHex);
    overlayEl.style.setProperty("--lt-glow-rgb", hexToRgbStr(glowHex));
  }

  function attachOverlayDrag(handle) {
    let dragging = false;

    handle.addEventListener("dblclick", (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.appearance.posX = null;
      state.appearance.posY = null;
      applyAppearanceToOverlay();
      storageSet({ ltAppearance: state.appearance });
      showOverlayToast(t("toast_pos_reset"));
    });

    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const container = getPlayerContainer();
      if (!container || !overlayEl) return;
      dragging = true;
      overlayEl.classList.add("lt-dragging");
      handle.setPointerCapture?.(e.pointerId);

      const onMove = (ev) => {
        if (!dragging) return;
        const cRect = container.getBoundingClientRect();
        if (!cRect.width || !cRect.height) return;
        const pctX = Math.max(10, Math.min(90, ((ev.clientX - cRect.left) / cRect.width) * 100));
        const pctY = Math.max(10, Math.min(90, ((ev.clientY - cRect.top) / cRect.height) * 100));
        state.appearance.posX = Math.round(pctX * 10) / 10;
        state.appearance.posY = Math.round(pctY * 10) / 10;
        applyAppearanceToOverlay();
      };

      const onUp = () => {
        if (!dragging) return;
        dragging = false;
        overlayEl.classList.remove("lt-dragging");
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        storageSet({ ltAppearance: state.appearance });
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });
  }

  function mountPopupHostForFullscreen() {
    if (!popupHost || !document.body) return;
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    const targetParent = fsEl || document.body;
    if (popupHost.parentNode !== targetParent) {
      targetParent.appendChild(popupHost);
    }
  }

  document.addEventListener("fullscreenchange", mountPopupHostForFullscreen);
  document.addEventListener("webkitfullscreenchange", mountPopupHostForFullscreen);
  document.addEventListener("visibilitychange", () => {
    if (overlayEl) overlayEl.classList.toggle("lt-tab-hidden", !!document.hidden);
  });

  function ensureOverlayUI() {
    if (!document.body) return;

    if (!overlayHost) {
      overlayHost = document.createElement("div");
      overlayHost.id = "duaztube-overlay-host";
      overlayShadow = overlayHost.attachShadow({ mode: "open" });

      const styleTag = document.createElement("style");
      styleTag.textContent = SHADOW_OVERLAY_CSS;
      overlayShadow.appendChild(styleTag);

      overlayStageEl = document.createElement("div");
      overlayStageEl.id = "lt-overlay-stage";

      overlayEl = document.createElement("div");
      overlayEl.id = "lt-overlay";
      overlayEl.style.display = "none";

      // Support phrase selection lookup (dragging to highlight multi-word expressions)
      overlayEl.addEventListener("mouseup", (e) => {
        setTimeout(() => {
          const sel = (typeof overlayShadow.getSelection === "function" ? overlayShadow.getSelection() : null) || window.getSelection();
          const selected = (sel ? sel.toString() : "").replace(/\s+/g, " ").trim();
          if (selected.length >= 2 && (selected.includes(" ") || selected.length >= 3)) {
            // Only trigger phrase lookup if selection actually spans more than a single clicked word
            const anchorNode = sel?.anchorNode;
            const focusNode = sel?.focusNode;
            if (anchorNode && focusNode && anchorNode !== focusNode && sel.rangeCount > 0) {
              suppressNextWordClick = true;
              setTimeout(() => { suppressNextWordClick = false; }, 120);
              const rect = sel.getRangeAt(0).getBoundingClientRect();
              const activeSub = state.subtitles[state.activeIndex];
              handleWordClick(selected, rect, activeSub?.text || selected);
            }
          }
        }, 10);
      });

      overlayStageEl.appendChild(overlayEl);

      playerToastEl = document.createElement("div");
      playerToastEl.id = "lt-player-toast";

      overlayShadow.append(overlayStageEl, playerToastEl);
    }
    applyAppearanceToOverlay();

    const playerContainer = getPlayerContainer();
    if (playerContainer && !playerContainer.contains(overlayHost)) {
      playerContainer.appendChild(overlayHost);
    }

    if (!popupHost) {
      popupHost = document.createElement("div");
      popupHost.id = "duaztube-popup-host";
      popupShadow = popupHost.attachShadow({ mode: "open" });

      const pStyle = document.createElement("style");
      pStyle.textContent = SHADOW_POPUP_CSS;
      popupEl = document.createElement("div");
      popupEl.id = "lt-dict-popup";
      popupEl.style.display = "none";
      popupShadow.append(pStyle, popupEl);

      mountPopupHostForFullscreen();

      document.addEventListener("click", (e) => {
        if (!popupEl || popupEl.style.display === "none") return;
        const path = typeof e.composedPath === "function" ? e.composedPath() : [e.target];
        const clickedInsidePopup = path.includes(popupEl);
        const clickedWord = path.some((n) => n?.classList?.contains?.("lt-word"));
        if (!clickedInsidePopup && !clickedWord) {
          popupEl.style.display = "none";
        }
      });
    } else {
      mountPopupHostForFullscreen();
    }

    document.body.classList.toggle("lt-hide-yt-subs", state.enabled && state.settings.autoHideYtSubs);
    bindVideoEvents();
    ensurePlayerToggleButton();
  }

  function bindVideoEvents() {
    const v = getVideoElement();
    if (!v) return;
    if (state.videoEl !== v) state.videoEl = v;
    if (v.dataset.ltBound === "1") return;
    v.dataset.ltBound = "1";

    v.addEventListener("play", startSyncTimer);
    v.addEventListener("playing", () => {
      if (state.pendingSeek && !v.seeking) state.pendingSeek = null;
      startSyncTimer();
    });
    v.addEventListener("pause", stopSyncTimer);
    v.addEventListener("ended", stopSyncTimer);
    v.addEventListener("waiting", () => {
      if (boundaryTimer) {
        clearTimeout(boundaryTimer);
        boundaryTimer = null;
      }
    });
    v.addEventListener("ratechange", () => {
      if ((state.appearance.glowMode || "none") === "none") scheduleBoundaryTick();
    });
    v.addEventListener("seeked", onVideoSeeked);
    v.addEventListener("timeupdate", checkSubtitleTick);

    if (!v.paused) startSyncTimer();
  }

  function maybeTranslateNextWindow(currentIdx, direction = 1) {
    if (!state.settings.slidingWindowTranslate || state.aiAsrActive || state.isTranslating) return;
    if (Date.now() - state.lastErrorAt < 3500) return;
    const subs = state.subtitles;
    if (subs.length === 0 || currentIdx < 0) return;

    const lookBehindStart = Math.max(0, currentIdx - 6);
    const lookaheadEnd = Math.min(subs.length, currentIdx + 14);
    let needsMore = false;
    for (let i = lookBehindStart; i < lookaheadEnd; i++) {
      const s = subs[i];
      if (s && s.text && ((!s.trans && !s.transSkipped) || (state.settings.showPhonetic && !s.phonetic && !s.phoneticChecked))) {
        needsMore = true;
        break;
      }
    }
    if (needsMore) {
      translateAllSubtitles(state.currentLang, currentIdx, { fullVideo: false, direction });
    }
  }

  function onVideoSeeked() {
    if (state.videoEl && !state.videoEl.seeking) {
      state.pendingSeek = null;
    }
    checkSubtitleTick();
    if ((state.appearance.glowMode || "none") === "none") scheduleBoundaryTick();
    if (!state.videoEl || state.subtitles.length === 0 || state.aiAsrActive) return;
    if (Date.now() - state.lastErrorAt < 3000) return;
    const ms = state.videoEl.currentTime * 1000;
    const idx = findNearestSubtitleIndex(state.subtitles, ms, state.activeIndex);
    const sub = state.subtitles[idx];
    if (sub && !sub.trans && !sub.transSkipped) {
      if (!(state.isTranslating && state.inflightIndices.has(idx))) {
        translateAllSubtitles(state.currentLang, idx, { fullVideo: !state.settings.slidingWindowTranslate });
      }
    } else {
      maybeTranslateNextWindow(idx, 1);
    }
  }

  // Only run 60fps rAF when Lyric Glow is active; otherwise schedule an exact boundary timer to save CPU/battery
  function syncLoop() {
    if (!state.videoEl || state.videoEl.paused || state.videoEl.ended) {
      syncRafId = null;
      return;
    }
    checkSubtitleTick();
    syncRafId = requestAnimationFrame(syncLoop);
  }

  function scheduleBoundaryTick() {
    if (boundaryTimer) {
      clearTimeout(boundaryTimer);
      boundaryTimer = null;
    }
    if (!state.videoEl || state.videoEl.paused || state.videoEl.ended || !state.enabled || state.subtitles.length === 0) {
      return;
    }
    const rate = Math.max(0.25, state.videoEl.playbackRate || 1);
    const curMs = state.pendingSeek ? state.pendingSeek.targetMs : state.videoEl.currentTime * 1000;
    let nextTargetMs = null;

    const active = state.subtitles[state.activeIndex];
    if (active) {
      if (state.loopCurrent || state.autoPause) {
        nextTargetMs = active.endMs - 85;
      } else {
        nextTargetMs = active.endMs + 5;
      }
    } else {
      const nearIdx = findNearestSubtitleIndex(state.subtitles, curMs, -1);
      if (state.subtitles[nearIdx] && state.subtitles[nearIdx].startMs > curMs) {
        nextTargetMs = state.subtitles[nearIdx].startMs + 5;
      }
    }

    if (nextTargetMs !== null) {
      const waitMs = Math.max(16, Math.min(1000, Math.round((nextTargetMs - curMs) / rate)));
      boundaryTimer = setTimeout(() => {
        boundaryTimer = null;
        checkSubtitleTick();
        scheduleBoundaryTick();
      }, waitMs);
    }
  }

  function startSyncTimer() {
    const useGlow = (state.appearance.glowMode || "none") !== "none";
    checkSubtitleTick();
    if (useGlow) {
      if (syncRafId !== null) return;
      syncRafId = requestAnimationFrame(syncLoop);
    } else {
      scheduleBoundaryTick();
    }
  }

  function stopSyncTimer() {
    if (syncRafId !== null) {
      cancelAnimationFrame(syncRafId);
      syncRafId = null;
    }
    if (boundaryTimer) {
      clearTimeout(boundaryTimer);
      boundaryTimer = null;
    }
  }

  // --- PER-VIDEO OFFSET MEMORY & SYNCED LYRICS ---
  async function saveVideoOffset(videoId, offsetMs) {
    if (!videoId) return;
    try {
      const res = await storageGet("ltLyricsOffsets");
      const map = res && typeof res.ltLyricsOffsets === "object" && res.ltLyricsOffsets ? { ...res.ltLyricsOffsets } : {};
      if (offsetMs === 0) delete map[videoId];
      else map[videoId] = offsetMs;
      const keys = Object.keys(map);
      if (keys.length > 250) delete map[keys[0]];
      await storageSet({ ltLyricsOffsets: map });
    } catch {}
  }

  async function getSavedVideoOffset(videoId) {
    if (!videoId) return null;
    try {
      const res = await storageGet("ltLyricsOffsets");
      const map = res?.ltLyricsOffsets;
      if (map && typeof map[videoId] === "number") return map[videoId];
    } catch {}
    return null;
  }

  function applySubOffset(newOffsetMs, persist = true) {
    state.lrcOffsetMs = newOffsetMs;
    state.subtitles.forEach((s) => {
      if (s.origStartMs === undefined) s.origStartMs = s.startMs;
      if (s.origEndMs === undefined) s.origEndMs = s.endMs;
      s.startMs = Math.max(0, s.origStartMs + newOffsetMs);
      s.endMs = Math.max(s.startMs + 350, s.origEndMs + newOffsetMs);
      if (Array.isArray(s.origWords)) {
        s.words = s.origWords.map((w) => ({ text: w.text, startMs: Math.max(0, w.startMs + newOffsetMs) }));
      }
    });
    state.activeIndex = -1;
    state.pausedAtIndex = -1;
    state.pendingSeek = null;
    checkSubtitleTick();
    notifyPopup({ type: "LT_POPUP_SYNC", subtitles: state.subtitles, activeIndex: state.activeIndex });
    if (persist) {
      const meta = getVideoMusicMeta();
      saveVideoOffset(meta.videoId, newOffsetMs);
    }
  }

  async function loadLrclibForCurrentVideo(customQuery = "") {
    stopAiAsr();
    cancelActiveTranslation();
    ensureOverlayUI();
    const meta = getVideoMusicMeta();
    setStatus(t("status_lrc_searching"), false);

    try {
      const res = await sendBgMessage({
        type: "FETCH_LRCLIB_LYRICS",
        videoId: meta.videoId,
        title: meta.title,
        channel: meta.channel,
        duration: meta.duration,
        customQuery: customQuery || ""
      });

      if (!res?.success || (!res.syncedLyrics && !Array.isArray(res.structuredLines))) {
        const errMsg = res?.error || t("status_lrc_not_found");
        setStatus(errMsg, true);
        return { success: false, error: errMsg };
      }

      const v = state.videoEl || getVideoElement();
      const durMs = v && Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : 0;

      let parsed = [];
      if (Array.isArray(res.structuredLines) && res.structuredLines.length > 0) {
        parsed = res.structuredLines.map((l) => ({
          startMs: l.startMs,
          endMs: l.endMs,
          origStartMs: l.startMs,
          origEndMs: l.endMs,
          text: l.text,
          trans: "",
          phonetic: "",
          words: Array.isArray(l.words) ? l.words.map((w) => ({ ...w })) : null,
          origWords: Array.isArray(l.words) ? l.words.map((w) => ({ ...w })) : null
        }));
      } else {
        parsed = parseLrc(res.syncedLyrics, durMs);
      }

      if (parsed.length === 0) {
        setStatus(t("status_lrc_empty"), true);
        return { success: false, error: t("status_lrc_empty") };
      }

      state.isLrclibActive = true;
      state.lrcOffsetMs = 0;
      state.subtitles = parsed;
      state.activeIndex = -1;
      state.pausedAtIndex = -1;
      state.currentLang = "auto";
      if (!state.currentVideoId) state.currentVideoId = meta.videoId || location.href;

      const savedOffset = await getSavedVideoOffset(meta.videoId);
      let appliedOffset = 0;
      let offsetTag = "";
      if (savedOffset !== null && savedOffset !== 0) {
        appliedOffset = savedOffset;
        offsetTag = ` • Offset ${(savedOffset > 0 ? "+" : "") + (savedOffset / 1000).toFixed(1)}s`;
      } else if (state.settings.enableSponsorBlock && res.autoOffsetMs > 0) {
        appliedOffset = res.autoOffsetMs;
        offsetTag = ` • Auto Intro +${(res.autoOffsetMs / 1000).toFixed(1)}s`;
      }

      if (appliedOffset !== 0) {
        applySubOffset(appliedOffset, false);
      } else {
        notifyPopup({ type: "LT_POPUP_SYNC", subtitles: state.subtitles, activeIndex: -1 });
        checkSubtitleTick();
      }

      const srcLabel = res.source || "LRCLIB";
      const displayTitle = [res.artistName, res.trackName].filter(Boolean).join(" - ") || meta.title;
      setStatus(`🎵 [${srcLabel}] ${displayTitle}${offsetTag}`, false);
      translateAllSubtitles("auto");

      return {
        success: true,
        source: srcLabel,
        trackName: res.trackName,
        artistName: res.artistName,
        lrcOffsetMs: state.lrcOffsetMs,
        count: parsed.length
      };
    } catch (err) {
      const msg = err?.message || t("status_lrc_err");
      setStatus(msg, true);
      return { success: false, error: msg };
    }
  }

  // --- BILIBILI LOGIC (MULTI-TRACK + SPA CLEANUP + DOM FALLBACK) ---
  function loadBiliJsonData(jsonData, trackLang = null) {
    const parsed = parseBiliSubtitleJson(jsonData, biliDomCache);
    if (parsed.length === 0) return;

    cancelActiveTranslation();
    ensureOverlayUI();
    state.isLrclibActive = false;
    state.lrcOffsetMs = 0;
    state.currentVideoId = location.pathname + location.search;

    if (state.tracks.length === 0) {
      state.tracks = [{ languageCode: trackLang || "zh-CN", name: "Bilibili Subtitle", isAuto: false }];
      state.currentTrackIndex = 0;
    }
    const activeTrack = state.tracks[state.currentTrackIndex];
    const resolvedLang = trackLang || activeTrack?.languageCode || "zh-CN";

    state.subtitles = parsed;
    state.activeIndex = -1;
    state.pausedAtIndex = -1;
    state.currentLang = resolvedLang;

    notifyPopup({
      type: "LT_POPUP_FULL_REFRESH",
      tracks: state.tracks,
      currentTrackIndex: state.currentTrackIndex,
      subtitles: state.subtitles,
      activeIndex: -1
    });

    checkSubtitleTick();
    translateAllSubtitles(resolvedLang);
  }

  function readBiliSubFromDom() {
    if (!biliObservedWrap) return "";
    let nodes = biliObservedWrap.querySelectorAll(".bili-subtitle-x-subtitle-panel-major-group .bili-subtitle-x-subtitle-panel-text");
    if (!nodes.length) {
      nodes = biliObservedWrap.querySelectorAll(".bili-subtitle-x-subtitle-panel-text, .bpx-player-subtitle-panel-text, .bilibili-player-video-subtitle-item-text");
    }
    return Array.from(nodes).map((el) => el.textContent.trim()).filter(Boolean).join(" ");
  }

  async function handleBiliDomTextChange() {
    if (state.subtitles.length > 0 || !state.enabled) return;
    const text = readBiliSubFromDom();
    if (text === lastBiliDomText) return;
    lastBiliDomText = text;

    if (!text) {
      renderOverlay(null);
      return;
    }

    ensureOverlayUI();
    const cached = biliDomCache.get(text);
    if (cached) {
      renderOverlay({ startMs: 0, endMs: 4000, text, trans: cached, phonetic: "" });
      return;
    }
    renderOverlay({ startMs: 0, endMs: 4000, text, trans: "", phonetic: "" });

    sendBgMessage({
      type: "TRANSLATE_BATCH",
      texts: [text],
      sourceLang: state.currentLang || "auto",
      targetLang: state.settings.targetLang || "vi"
    }).then((res) => {
      if (res?.success && res.translations?.[0]) {
        biliDomCache.set(text, res.translations[0]);
        if (lastBiliDomText === text) {
          updateOverlayTranslationOnly({
            text,
            trans: res.translations[0],
            phonetic: res.phonetics?.[0] || ""
          });
        }
      }
    }).catch(() => {});
  }

  function resetBiliForNavigation() {
    lastBiliUrl = location.href;
    cancelActiveTranslation();
    stopAiAsr();
    state.isLrclibActive = false;
    state.lrcOffsetMs = 0;
    state.subtitles = [];
    state.tracks = [];
    state.currentTrackIndex = 0;
    state.activeIndex = -1;
    state.currentLang = "zh-CN";
    lastBiliDomText = "";
    biliFetchedUrls.clear();
    renderOverlay(null);
    postToPage({ type: "DT_BILI_RESCAN", clearCache: true });
  }

  function tickBiliObserver() {
    if (!IS_BILI) return;
    if (location.href !== lastBiliUrl) {
      if (isWatchPage()) resetBiliForNavigation();
      else {
        lastBiliUrl = location.href;
        if (overlayEl) overlayEl.style.display = "none";
      }
    }
    if (!isWatchPage()) return;

    ensureOverlayUI();
    if (state.subtitles.length > 0) return;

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
  }

  if (IS_BILI) {
    window.addEventListener("popstate", tickBiliObserver);
    setInterval(tickBiliObserver, 800);
  }

  // --- AI WHISPER REALTIME SPEECH-TO-TEXT (LEAK-FREE + BASE64 IPC) ---
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || "");
        const comma = res.indexOf(",");
        resolve(comma >= 0 ? res.slice(comma + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function stopAiAsr() {
    state.aiAsrActive = false;
    state.asrRunId++;
    if (asrLoopTimer) {
      clearTimeout(asrLoopTimer);
      asrLoopTimer = null;
    }
    if (currentRecorder && currentRecorder.state === "recording") {
      try {
        currentRecorder.stop();
      } catch {}
    }
    currentRecorder = null;
    if (asrAudioStream) {
      try {
        asrAudioStream.getTracks().forEach((tr) => tr.stop());
      } catch {}
      asrAudioStream = null;
    }
    setStatus("", false);
    notifyPopup({ type: "LT_ASR_STATE", active: false });
  }

  async function startAiAsr() {
    cancelActiveTranslation();
    state.isLrclibActive = false;
    ensureOverlayUI();
    const v = state.videoEl || getVideoElement();
    if (!v) {
      setStatus(t("status_no_video"), true);
      return;
    }

    try {
      const check = await sendBgMessage({ type: "CHECK_ASR_READY" });
      if (check && check.ready === false) {
        setStatus(check.error || "Missing Whisper API Key", true);
        return;
      }
    } catch {}

    let stream = null;
    try {
      stream = v.captureStream ? v.captureStream() : v.mozCaptureStream ? v.mozCaptureStream() : null;
    } catch {}

    if (!stream || stream.getAudioTracks().length === 0) {
      setStatus(t("status_asr_no_audio"), true);
      return;
    }

    const audioTrack = stream.getAudioTracks()[0];
    asrAudioStream = new MediaStream([audioTrack]);
    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : MediaRecorder.isTypeSupported("audio/ogg;codecs=opus")
        ? "audio/ogg;codecs=opus"
        : "";

    const myRunId = ++state.asrRunId;
    const myVideoId = state.currentVideoId;
    state.aiAsrActive = true;
    state.currentLang = state.settings.whisperLang || "auto";
    setStatus(t("status_asr_listening"), false);
    notifyPopup({ type: "LT_ASR_STATE", active: true });

    async function recordNextChunk() {
      if (!state.aiAsrActive || state.asrRunId !== myRunId) return;
      if (v.paused || v.ended) {
        asrLoopTimer = setTimeout(recordNextChunk, 600);
        return;
      }

      const chunkStartMs = Math.round(v.currentTime * 1000);
      const chunks = [];
      let rec;
      try {
        rec = mimeType ? new MediaRecorder(asrAudioStream, { mimeType }) : new MediaRecorder(asrAudioStream);
      } catch (e) {
        setStatus(`Whisper MediaRecorder: ${e.message}`, true);
        stopAiAsr();
        return;
      }

      currentRecorder = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = async () => {
        if (!state.aiAsrActive || state.asrRunId !== myRunId) return;
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        if (blob.size > 1500) {
          try {
            const audioBase64 = await blobToBase64(blob);
            const res = await sendBgMessage({
              type: "WHISPER_TRANSCRIBE",
              audioBase64,
              mimeType: blob.type
            });
            if (!state.aiAsrActive || state.asrRunId !== myRunId || state.currentVideoId !== myVideoId) return;
            if (!res?.success) {
              setStatus(`Whisper: ${res?.error || "Error"}`, true);
              stopAiAsr();
              return;
            }
            if (res.segments?.length > 0) {
              const newItems = res.segments.map((seg) => ({
                startMs: chunkStartMs + seg.startOffsetMs,
                endMs: chunkStartMs + Math.max(seg.endOffsetMs, seg.startOffsetMs + 1500),
                text: seg.text,
                trans: "",
                phonetic: ""
              }));
              let trRes = null;
              try {
                trRes = await sendBgMessage({
                  type: "TRANSLATE_BATCH",
                  texts: newItems.map((x) => x.text),
                  sourceLang: state.currentLang,
                  targetLang: state.settings.targetLang || "vi"
                });
              } catch {}
              if (!state.aiAsrActive || state.asrRunId !== myRunId) return;
              if (trRes?.success && Array.isArray(trRes.translations)) {
                newItems.forEach((item, idx) => {
                  item.trans = trRes.translations[idx] || "";
                  item.phonetic = trRes.phonetics?.[idx] || "";
                });
              }
              state.subtitles.push(...newItems);
              state.subtitles.sort((a, b) => a.startMs - b.startMs);
              renderOverlay(newItems[newItems.length - 1]);
              notifyPopup({ type: "LT_POPUP_SYNC", subtitles: state.subtitles, activeIndex: state.subtitles.length - 1 });
            }
          } catch (err) {
            if (!state.aiAsrActive || state.asrRunId !== myRunId) return;
            setStatus(`Whisper: ${err?.message || "Error"}`, true);
            stopAiAsr();
            return;
          }
        }
        if (state.aiAsrActive && state.asrRunId === myRunId) recordNextChunk();
      };

      rec.start();
      asrLoopTimer = setTimeout(() => {
        if (rec.state === "recording") rec.stop();
      }, 4800);
    }

    recordNextChunk();
  }

  // --- PLAYBACK TICK ---
  function checkSubtitleTick() {
    if (!state.videoEl || !state.enabled || state.subtitles.length === 0) return;

    const currentMs = state.videoEl.currentTime * 1000;

    // Prevent stale video currentTime from flashing old subtitle back while MSE seek is in progress
    if (state.pendingSeek) {
      const ps = state.pendingSeek;
      const targetSub = state.subtitles[ps.targetIdx];
      const arrived =
        targetSub &&
        !state.videoEl.seeking &&
        currentMs >= targetSub.startMs - 150 &&
        currentMs <= targetSub.endMs + 150;
      if (arrived || Date.now() >= ps.expiresAt) {
        state.pendingSeek = null;
      } else {
        updateWordGlow(ps.targetMs);
        return;
      }
    }

    const currentActive = state.subtitles[state.activeIndex];

    if (state.loopCurrent && currentActive && currentMs >= currentActive.endMs - 90) {
      if (!state.loopResumeAt) {
        const delayMs = Math.max(0, Number(state.settings.loopDelayMs) || 0);
        state.loopResumeAt = Date.now() + delayMs;
        if (!state.videoEl.paused) state.videoEl.pause();
        state.loopResumeTimer = setTimeout(() => {
          state.loopResumeTimer = null;
          checkSubtitleTick();
        }, delayMs);
      }
      if (Date.now() >= state.loopResumeAt) {
        state.videoEl.currentTime = currentActive.startMs / 1000 + 0.01;
        state.loopResumeAt = 0;
        if (state.loopResumeTimer) clearTimeout(state.loopResumeTimer);
        state.loopResumeTimer = null;
        state.videoEl.play().catch(() => {});
      }
      return;
    }
    state.loopResumeAt = 0;

    if (
      state.autoPause &&
      currentActive &&
      state.pausedAtIndex !== state.activeIndex &&
      currentMs >= currentActive.endMs - 90 &&
      !state.videoEl.paused
    ) {
      state.videoEl.pause();
      state.pausedAtIndex = state.activeIndex;
      return;
    }

    const idx = findSubtitleIndex(state.subtitles, currentMs, state.activeIndex);
    if (idx !== state.activeIndex) {
      // Bridge tiny inter-line gaps (<= 260ms, e.g. 10-20ms clamp gaps) so the box never blinks display:none for 1 frame!
      if (idx === -1 && state.activeIndex >= 0 && !state.videoEl.seeking) {
        const prevSub = state.subtitles[state.activeIndex];
        const nextSub = state.subtitles[state.activeIndex + 1];
        if (
          prevSub &&
          nextSub &&
          currentMs >= prevSub.endMs &&
          nextSub.startMs > currentMs &&
          nextSub.startMs - currentMs <= 260
        ) {
          updateWordGlow(currentMs);
          return;
        }
      }
      state.activeIndex = idx;
      if (!state.aiAsrActive || idx !== -1) {
        renderOverlay(idx !== -1 ? state.subtitles[idx] : null);
      }
      notifyPopup({ type: "LT_POPUP_ACTIVE", activeIndex: idx });
      if (idx !== -1) maybeTranslateNextWindow(idx);
      if ((state.appearance.glowMode || "none") === "none") scheduleBoundaryTick();
    }
    updateWordGlow(currentMs);
  }

  // --- TRANSLATION PIPELINE (SLIDING WINDOW + RESILIENT FALLBACK) ---
  function retranslateAll(forceRefresh = true) {
    biliDomCache.clear();
    state.lastErrorAt = 0;
    if (IS_BILI && state.subtitles.length === 0) {
      lastBiliDomText = "";
      handleBiliDomTextChange();
      return;
    }
    if (state.subtitles.length === 0) {
      cancelActiveTranslation();
      return;
    }
    state.subtitles.forEach((s) => {
      s.trans = "";
      s.phonetic = "";
      s.transSkipped = false;
      s.phoneticChecked = false;
    });
    if (state.activeIndex !== -1) updateOverlayTranslationOnly(state.subtitles[state.activeIndex]);
    notifyPopup({ type: "LT_POPUP_SYNC", subtitles: state.subtitles, activeIndex: state.activeIndex });
    const startIdx = state.videoEl ? findNearestSubtitleIndex(state.subtitles, state.videoEl.currentTime * 1000, state.activeIndex) : 0;
    translateAllSubtitles(state.currentLang, startIdx, {
      forceRefresh,
      fullVideo: !state.settings.slidingWindowTranslate
    });
  }

  async function translateAllSubtitles(sourceLang, startAt = null, options = {}) {
    const provider = state.settings.provider || "google";
    const isAI = ["gemini", "groq", "ollama", "custom"].includes(provider);
    const BATCH_SIZE = provider === "mymemory" ? 7 : isAI ? 14 : 15;
    const BATCH_DELAY = provider === "mymemory" ? 320 : isAI ? 450 : 140;
    const targetVideoId = state.currentVideoId;
    const runId = ++state.translateRunId;
    state.inflightIndices.clear();
    const tl = state.settings.targetLang || "vi";
    const fullVideo = options.fullVideo !== undefined ? !!options.fullVideo : !state.settings.slidingWindowTranslate;
    const forceRefresh = !!options.forceRefresh;

    const startIdx =
      startAt !== null && startAt !== undefined
        ? startAt
        : state.videoEl
          ? findNearestSubtitleIndex(state.subtitles, state.videoEl.currentTime * 1000, state.activeIndex)
          : 0;

    const batches = buildPendingBatches(state.subtitles, startIdx, BATCH_SIZE, {
      windowAhead: fullVideo ? Infinity : 32,
      windowBehind: fullVideo ? Infinity : 12,
      needPhonetic: !!state.settings.showPhonetic,
      direction: options.direction || 1
    });
    if (batches.length === 0) return;

    state.isTranslating = true;
    setStatus(`${t("status_translating")} (${provider.toUpperCase()})...`, false);

    let lastFallbackUsed = null;
    let consecutiveFailures = 0;

    async function runSingleBatch(indexList) {
      if (state.currentVideoId !== targetVideoId || state.translateRunId !== runId) return "cancelled";

      const validIndices = indexList.filter((idx) => state.subtitles[idx] && state.subtitles[idx].text);
      if (validIndices.length === 0) return "ok";

      validIndices.forEach((idx) => state.inflightIndices.add(idx));
      const texts = validIndices.map((idx) => state.subtitles[idx].text);

      let res;
      try {
        res = await sendBgMessage({
          type: "TRANSLATE_BATCH",
          texts,
          sourceLang,
          targetLang: tl,
          forceRefresh
        });
      } catch (err) {
        res = { success: false, error: err?.message || "Extension context invalidated" };
      } finally {
        if (state.translateRunId === runId) {
          validIndices.forEach((idx) => state.inflightIndices.delete(idx));
        }
      }

      if (state.currentVideoId !== targetVideoId || state.translateRunId !== runId) return "cancelled";

      if (!res?.success) {
        consecutiveFailures++;
        setStatus(`${t("status_translate_err")}: ${res?.error || "?"}`, true);
        // Stop after 2 consecutive hard failures instead of hanging or hammering dead API
        return consecutiveFailures >= 2 ? "abort" : "failed";
      }

      consecutiveFailures = 0;
      if (res.fallbackUsed && res.fallbackUsed !== lastFallbackUsed) {
        lastFallbackUsed = res.fallbackUsed;
        setStatus(`${provider.toUpperCase()} → ${t("status_fallback")} ${res.fallbackUsed.toUpperCase()}`, false);
      }

      if (Array.isArray(res.translations)) {
        let activeUpdated = false;
        res.translations.forEach((tr, k) => {
          const subIndex = validIndices[k];
          const sub = state.subtitles[subIndex];
          if (sub) {
            sub.trans = tr || "";
            if (res.skipped?.[k]) sub.transSkipped = true;
            if (res.phonetics?.[k]) sub.phonetic = res.phonetics[k];
            if (state.settings.showPhonetic) sub.phoneticChecked = true;
            if (subIndex === state.activeIndex) activeUpdated = true;
          }
        });
        if (activeUpdated && state.activeIndex !== -1) {
          updateOverlayTranslationOnly(state.subtitles[state.activeIndex]);
        }
        notifyPopup({
          type: "LT_POPUP_PATCH_INDICES",
          indices: validIndices,
          translations: res.translations,
          phonetics: res.phonetics || []
        });
      }
      return "ok";
    }

    // Only parallelize first 2 batches for non-AI, non-MyMemory providers to avoid AI RPM 429s
    if (!isAI && provider !== "mymemory" && batches.length >= 2) {
      const head = batches.splice(0, 2);
      const statuses = await Promise.all(head.map(runSingleBatch));
      if (statuses.includes("cancelled") || statuses.includes("abort")) {
        if (state.translateRunId === runId) state.isTranslating = false;
        return;
      }
    }

    for (const indexList of batches) {
      await new Promise((r) => setTimeout(r, BATCH_DELAY));
      const outcome = await runSingleBatch(indexList);
      if (outcome === "cancelled" || outcome === "abort") {
        if (state.translateRunId === runId) state.isTranslating = false;
        return;
      }
    }

    if (state.translateRunId === runId) {
      state.isTranslating = false;
      if (!state.statusIsError && !lastFallbackUsed) setStatus("", false);
    }
  }

  // --- RENDERING & WORD GLOW ---
  function updateWordGlow(currentMs) {
    const gm = state.appearance.glowMode || "none";
    if (gm === "none" || activeWordEls.length === 0) return;

    const leadMs = activeUsesRealTiming && !state.isLrclibActive ? 90 : 45;
    const targetMs = currentMs + leadMs;
    let activeWordIdx = -1;
    for (let i = 0; i < activeWordEls.length; i++) {
      if (targetMs >= activeWordEls[i].startMs) activeWordIdx = i;
      else break;
    }

    if (activeWordIdx !== lastGlowWordIdx) {
      lastGlowWordIdx = activeWordIdx;
      const usesWaveNeighbors =
        gm === "ripple" ||
        gm === "ribbon" ||
        gm === "equalizer" ||
        gm === "jelly" ||
        gm === "starlight" ||
        gm === "pulsewave";
      for (let i = 0; i < activeWordEls.length; i++) {
        const el = activeWordEls[i].el;
        const dist = activeWordIdx >= 0 ? Math.abs(i - activeWordIdx) : 99;
        el.classList.toggle("lt-near1", usesWaveNeighbors && dist === 1);
        el.classList.toggle("lt-near2", usesWaveNeighbors && dist === 2);
        if (i < activeWordIdx) {
          el.classList.remove("lt-dim", "lt-now");
          el.classList.add("lt-sung");
          if (gm === "karaoke") el.style.removeProperty("--lt-p");
        } else if (i === activeWordIdx) {
          el.classList.remove("lt-dim", "lt-sung");
          el.classList.add("lt-now");
        } else {
          el.classList.remove("lt-sung", "lt-now");
          el.classList.add("lt-dim");
          if (gm === "karaoke") el.style.removeProperty("--lt-p");
        }
      }
    }

    // Smooth per-frame left-to-right fill progress for Karaoke Sweep
    if (gm === "karaoke" && activeWordIdx >= 0) {
      const cur = activeWordEls[activeWordIdx];
      const dur = Math.max(120, (cur.endMs || cur.startMs + 350) - cur.startMs);
      const pct = Math.max(0, Math.min(100, ((targetMs - cur.startMs) / dur) * 100));
      cur.el.style.setProperty("--lt-p", `${pct.toFixed(1)}%`);
    }

    // Silky 60fps sub-pixel 2D wave motion (no CSS transform keyframes / no 3D / no will-change -> zero screen flicker!)
    if ((gm === "ripple" || gm === "ribbon" || gm === "starlight") && !document.hidden) {
      const spd = Math.max(0.5, Math.min(3.0, parseFloat(state.appearance.glowSpeed) || 1.0));
      const tSec = performance.now() * 0.001 * spd;
      let floatPos = activeWordIdx;
      if (activeWordIdx >= 0) {
        const cur = activeWordEls[activeWordIdx];
        const dur = Math.max(120, (cur.endMs || cur.startMs + 350) - cur.startMs);
        floatPos = activeWordIdx + Math.max(0, Math.min(1, (targetMs - cur.startMs) / dur));
      }
      for (let i = 0; i < activeWordEls.length; i++) {
        const el = activeWordEls[i].el;
        const dist = activeWordIdx >= 0 ? i - floatPos : 99;
        const crest = activeWordIdx >= 0 ? -4.8 * Math.exp(-0.55 * dist * dist) : 0;
        if (gm === "ripple") {
          const y = Math.sin(tSec * 3.1 - i * 0.62) * 3.8 + crest;
          el.style.transform = `translate(0px, ${y.toFixed(2)}px)`;
        } else if (gm === "ribbon") {
          const phase = tSec * 2.7 - i * 0.56;
          const y = Math.sin(phase) * 4.4 + crest * 0.9;
          const x = Math.cos(phase) * 2.1;
          const rot = Math.cos(phase) * 3.4;
          el.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${rot.toFixed(2)}deg)`;
        } else {
          const phase = tSec * 2.2 - i * 0.68;
          const x = Math.sin(phase) * 2.4;
          const y = Math.sin(phase * 2) * 2.4 + crest * 0.45;
          el.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
        }
      }
    }
  }

  function updateOverlayTranslationOnly(sub) {
    if (!overlayEl || !sub || !state.enabled) return;
    const mode = state.appearance.displayMode || "both";
    if (mode === "orig" && !state.settings.showPhonetic) return;
    if (mode === "trans" || overlayEl.style.display === "none") {
      renderOverlay(sub);
      return;
    }

    let phonLine = overlayEl.querySelector(".lt-overlay-phonetic");
    if (state.settings.showPhonetic && sub.phonetic) {
      if (!phonLine) {
        phonLine = document.createElement("div");
        phonLine.className = "lt-overlay-phonetic";
        const origLine = overlayEl.querySelector(".lt-overlay-orig");
        if (origLine && origLine.nextSibling) overlayEl.insertBefore(phonLine, origLine.nextSibling);
        else overlayEl.appendChild(phonLine);
      }
      phonLine.textContent = sub.phonetic;
    } else if (phonLine) {
      phonLine.remove();
    }

    if (mode === "orig") return;
    let transLine = overlayEl.querySelector(".lt-overlay-trans");
    if (sub.trans) {
      if (!transLine) {
        transLine = document.createElement("div");
        transLine.className = "lt-overlay-trans";
        overlayEl.appendChild(transLine);
      }
      transLine.textContent = sub.trans;
    } else if (transLine) {
      transLine.remove();
    }
  }

  function mapRealWordStartsToTokens(subWords, wordTokens) {
    if (!Array.isArray(subWords) || subWords.length === 0) return null;
    if (subWords.length === wordTokens.length) {
      return subWords.map((w) => w.startMs);
    }
    // Map character-timed CJK lyrics onto Intl.Segmenter word tokens!
    const totalSubChars = subWords.reduce((acc, w) => acc + String(w.text || "").length, 0);
    const totalTkChars = wordTokens.reduce((acc, tk) => acc + tk.text.length, 0);
    if (Math.abs(totalSubChars - totalTkChars) <= 2) {
      const charStarts = [];
      subWords.forEach((w) => {
        const len = Math.max(1, String(w.text || "").length);
        for (let c = 0; c < len; c++) charStarts.push(w.startMs);
      });
      const mapped = [];
      let pos = 0;
      for (const tk of wordTokens) {
        mapped.push(charStarts[Math.min(pos, charStarts.length - 1)]);
        pos += tk.text.length;
      }
      return mapped;
    }
    return null;
  }

  function renderOverlay(sub) {
    if (!overlayEl) return;
    overlayEl.textContent = "";
    activeWordEls = [];
    lastGlowWordIdx = -2;

    if (!sub || !sub.text || !state.enabled) {
      overlayEl.style.display = "none";
      return;
    }

    const mode = state.appearance.displayMode || "both";
    const showOrig = mode === "both" || mode === "orig";
    const showPhonetic = showOrig && !!state.settings.showPhonetic && !!sub.phonetic;
    const showTrans = (mode === "both" || mode === "trans") && !!sub.trans;

    if (!showOrig && !showTrans) {
      overlayEl.style.display = "none";
      return;
    }

    overlayEl.style.display = "flex";

    const dragHandle = document.createElement("div");
    dragHandle.className = "lt-drag-handle";
    dragHandle.textContent = "⋮⋮";
    dragHandle.title = t("overlay_drag_hint");
    attachOverlayDrag(dragHandle);
    overlayEl.appendChild(dragHandle);

    if (showOrig) {
      const origLine = document.createElement("div");
      origLine.className = "lt-overlay-orig";
      const frag = document.createDocumentFragment();
      const tokens = tokenizeSubtitleText(sub.text, state.currentLang);
      const wordTokens = tokens.filter((tk) => !tk.isSpace);
      const weights = wordTokens.map((tk) => (tk.isCjk ? tk.text.length * 1.15 : countSyllables(tk.text) + 0.15));
      const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;
      const cjkCount = wordTokens.filter((tk) => tk.isCjk).reduce((acc, tk) => acc + tk.text.length, 0);
      const latinSyllables = wordTokens.filter((tk) => !tk.isCjk).reduce((acc, tk) => acc + countSyllables(tk.text), 0);
      const latinWords = wordTokens.filter((tk) => !tk.isCjk).length;
      const spd = Math.max(0.5, Math.min(3.0, parseFloat(state.appearance.glowSpeed) || 1.0));
      const mappedRealStarts = mapRealWordStartsToTokens(sub.words, wordTokens);
      const useRealTiming = Array.isArray(mappedRealStarts);
      activeUsesRealTiming = useRealTiming;

      const rawDur = Math.max(250, sub.endMs - sub.startMs);
      const estSpeechMs = Math.max(700, cjkCount * 340 + latinSyllables * 320 + latinWords * 55);
      const maxAllowedDur = state.isLrclibActive
        ? Math.min(rawDur * 0.86, estSpeechMs * 1.15)
        : Math.min(rawDur * 0.84, estSpeechMs);
      const spanMs = Math.max(220, maxAllowedDur / spd);

      let accWeight = 0;
      let wordIdx = 0;
      const useGlow = (state.appearance.glowMode || "none") !== "none";

      tokens.forEach((tk) => {
        if (tk.isSpace) {
          frag.appendChild(document.createTextNode(tk.text));
        } else {
          let wordStartMs;
          if (useRealTiming) {
            const offset = Math.max(0, mappedRealStarts[wordIdx] - sub.startMs);
            wordStartMs = sub.startMs + Math.round(offset / spd);
          } else {
            wordStartMs = sub.startMs + Math.round((accWeight / totalWeight) * spanMs);
          }
          accWeight += weights[wordIdx] || 1;
          wordIdx++;

          const wordSpan = document.createElement("span");
          let cls = useGlow ? "lt-word lt-dim" : "lt-word";
          if (tk.isCjk) cls += " lt-word-cjk";
          wordSpan.className = cls;
          wordSpan.textContent = tk.text;
          wordSpan.dataset.text = tk.text;
          wordSpan.style.setProperty("--lt-i", String(wordIdx - 1));
          wordSpan.addEventListener("click", (e) => {
            e.stopPropagation();
            if (suppressNextWordClick) return;
            handleWordClick(tk.text, wordSpan.getBoundingClientRect(), sub.text);
          });
          frag.appendChild(wordSpan);
          activeWordEls.push({ el: wordSpan, startMs: wordStartMs, endMs: sub.endMs });
        }
      });
      for (let i = 0; i < activeWordEls.length; i++) {
        const nextStart = i + 1 < activeWordEls.length ? activeWordEls[i + 1].startMs : Math.min(sub.endMs, sub.startMs + spanMs);
        activeWordEls[i].endMs = Math.max(activeWordEls[i].startMs + 120, nextStart);
      }
      origLine.appendChild(frag);
      overlayEl.appendChild(origLine);
      if (state.videoEl) updateWordGlow(state.videoEl.currentTime * 1000);
    }

    if (showPhonetic) {
      const phonLine = document.createElement("div");
      phonLine.className = "lt-overlay-phonetic";
      phonLine.textContent = sub.phonetic;
      overlayEl.appendChild(phonLine);
    }

    if (showTrans) {
      const transLine = document.createElement("div");
      transLine.className = "lt-overlay-trans";
      transLine.textContent = sub.trans;
      overlayEl.appendChild(transLine);
    }
  }

  // --- WORD / PHRASE LOOKUP POPUP (FULLSCREEN + VIEWPORT CLAMPING) ---
  function positionPopupNearRect(rect) {
    if (!popupEl || !rect) return;
    mountPopupHostForFullscreen();
    popupEl.style.visibility = "hidden";
    popupEl.style.display = "block";
    const popRect = popupEl.getBoundingClientRect();
    const popW = popRect.width || 280;
    const popH = popRect.height || 140;
    const vw = window.innerWidth || document.documentElement.clientWidth || 1000;
    const vh = window.innerHeight || document.documentElement.clientHeight || 700;

    let left = rect.left + rect.width / 2 - popW / 2;
    left = Math.max(10, Math.min(vw - popW - 10, left));

    let top = rect.top - popH - 10;
    if (top < 10) {
      top = Math.min(vh - popH - 10, rect.bottom + 10);
    }
    top = Math.max(10, top);

    popupEl.style.left = `${Math.round(left)}px`;
    popupEl.style.top = `${Math.round(top)}px`;
    popupEl.style.visibility = "visible";
  }

  async function saveWordToStorage(entry) {
    const res = await storageGet("ltSavedWords");
    const list = Array.isArray(res?.ltSavedWords) ? res.ltSavedWords : [];
    if (!list.some((item) => item.word.toLowerCase() === entry.word.toLowerCase())) {
      list.unshift({ ...entry, savedAt: Date.now() });
      await storageSet({ ltSavedWords: list });
    }
  }

  function handleWordClick(rawWord, targetRect, contextSentence = "") {
    if (state.videoEl && !state.videoEl.paused) state.videoEl.pause();
    const cleanWord = String(rawWord || "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").trim();
    if (!cleanWord) return;

    ensureOverlayUI();
    popupEl.textContent = "...";
    positionPopupNearRect(targetRect);

    const currentTrack = state.tracks[state.currentTrackIndex];
    const sourceLang = state.isLrclibActive
      ? "auto"
      : currentTrack?.languageCode
        ? currentTrack.languageCode.replace(/^ai-/, "")
        : IS_BILI
          ? "zh-CN"
          : "auto";
    const tl = state.settings.targetLang || "vi";

    sendBgMessage({
      type: "TRANSLATE_WORD",
      text: cleanWord,
      contextSentence,
      sourceLang,
      targetLang: tl
    }).then((res) => {
      popupEl.textContent = "";
      if (!res || !res.success) {
        popupEl.textContent = t("status_word_err") + (res?.error ? ` (${res.error})` : ".");
        positionPopupNearRect(targetRect);
        return;
      }
      const header = document.createElement("div");
      header.className = "lt-popup-header";
      const wordTitle = document.createElement("strong");
      wordTitle.textContent = cleanWord;

      const actionBtns = document.createElement("div");
      actionBtns.className = "lt-popup-actions";

      const saveBtn = document.createElement("button");
      saveBtn.className = "lt-speak-btn";
      saveBtn.textContent = "☆";
      saveBtn.title = "Save";
      saveBtn.addEventListener("click", async () => {
        const speakLang = currentTrack?.languageCode?.replace(/^ai-/, "") || (IS_BILI ? "zh-CN" : sourceLang !== "auto" ? sourceLang : "en-US");
        await saveWordToStorage({
          word: cleanWord,
          meaning: res.translation,
          phonetic: res.phonetic || "",
          sentence: contextSentence || "",
          lang: speakLang,
          videoUrl: location.href,
          timeSec: state.videoEl ? Math.floor(state.videoEl.currentTime || 0) : null
        });
        saveBtn.textContent = "★";
        saveBtn.style.color = "#ecd08b";
      });

      const speakBtn = document.createElement("button");
      speakBtn.className = "lt-speak-btn";
      speakBtn.textContent = "🔊";
      speakBtn.addEventListener("click", () => {
        const utter = new SpeechSynthesisUtterance(cleanWord);
        const lang = currentTrack?.languageCode?.replace(/^ai-/, "") || (IS_BILI ? "zh-CN" : "en-US");
        utter.lang = lang;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utter);
      });

      actionBtns.append(saveBtn, speakBtn);
      header.append(wordTitle, actionBtns);
      popupEl.appendChild(header);

      if (res.phonetic) {
        const phon = document.createElement("div");
        phon.className = "lt-popup-phonetic";
        phon.textContent = `/${res.phonetic}/`;
        popupEl.appendChild(phon);
      }
      const mainMean = document.createElement("div");
      mainMean.className = "lt-popup-meaning";
      mainMean.textContent = res.translation;
      popupEl.appendChild(mainMean);

      if (res.aiContextNote) {
        const aiBox = document.createElement("div");
        aiBox.className = "lt-popup-ai";
        aiBox.textContent = `✦ ${res.aiContextNote}`;
        popupEl.appendChild(aiBox);
      }

      if (res.dictEntries?.length > 0) {
        const dictBox = document.createElement("div");
        dictBox.className = "lt-popup-dict";
        res.dictEntries.forEach((entry) => {
          const row = document.createElement("div");
          const pos = document.createElement("em");
          pos.textContent = `${entry.pos}: `;
          row.append(pos, document.createTextNode(entry.terms));
          dictBox.appendChild(row);
        });
        popupEl.appendChild(dictBox);
      }
      positionPopupNearRect(targetRect);
    }).catch((err) => {
      popupEl.textContent = `${t("status_conn_err")}: ${err?.message || ""}`;
      positionPopupNearRect(targetRect);
    });
  }

  // --- PLAYBACK NAVIGATION & SHORTCUTS (INSTANT 0ms OPTIMISTIC JUMP) ---
  function seekToSubtitleIndex(targetIdx, direction = 1) {
    const v = state.videoEl || getVideoElement();
    const targetSub = state.subtitles[targetIdx];
    if (!v || !targetSub) return;
    state.videoEl = v;
    state.loopResumeAt = 0;
    if (state.loopResumeTimer) clearTimeout(state.loopResumeTimer);
    state.loopResumeTimer = null;
    state.pausedAtIndex = -1;

    // 1. Update UI immediately (0ms) before MSE video finishes seeking
    state.activeIndex = targetIdx;
    const targetMs = targetSub.startMs + 10;
    state.pendingSeek = {
      targetIdx,
      targetMs,
      expiresAt: Date.now() + 900
    };
    renderOverlay(targetSub);
    notifyPopup({ type: "LT_POPUP_ACTIVE", activeIndex: targetIdx });

    // 2. Start translating immediately if target or nearby lines aren't translated yet
    if (!state.aiAsrActive && Date.now() - state.lastErrorAt >= 3000) {
      if (!targetSub.trans && !targetSub.transSkipped) {
        if (!(state.isTranslating && state.inflightIndices.has(targetIdx))) {
          translateAllSubtitles(state.currentLang, targetIdx, {
            fullVideo: !state.settings.slidingWindowTranslate,
            direction
          });
        }
      } else {
        maybeTranslateNextWindow(targetIdx, direction);
      }
    }

    // 3. Seek video and resume playback
    v.currentTime = targetMs / 1000;
    v.play().catch(() => {});
    if ((state.appearance.glowMode || "none") === "none") scheduleBoundaryTick();
  }

  function jumpSubtitle(offset) {
    const v = state.videoEl || getVideoElement();
    if (!v) return;
    state.videoEl = v;
    state.loopResumeAt = 0;
    if (state.loopResumeTimer) clearTimeout(state.loopResumeTimer);
    state.loopResumeTimer = null;

    if (state.subtitles.length === 0) {
      if (IS_BILI) {
        v.currentTime = Math.max(0, Math.min(v.duration || v.currentTime + offset * 3, v.currentTime + offset * 3));
      }
      return;
    }

    const currentMs = v.currentTime * 1000;
    const targetIdx = computeJumpTargetIndex(state.subtitles, state.activeIndex, currentMs, offset);
    if (targetIdx === -1 || !state.subtitles[targetIdx]) return;
    seekToSubtitleIndex(targetIdx, offset < 0 ? -1 : 1);
  }

  function replayOrToggle() {
    const v = state.videoEl || getVideoElement();
    if (!v) return;
    state.videoEl = v;
    if (v.paused) {
      if (state.activeIndex !== -1 && state.autoPause && state.subtitles[state.activeIndex]) {
        seekToSubtitleIndex(state.activeIndex, 1);
        return;
      }
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  }

  function setLoopCurrent(enabled) {
    const wasWaitingToRepeat = state.loopResumeAt > 0;
    state.loopCurrent = !!enabled;
    state.loopResumeAt = 0;
    if (state.loopResumeTimer) clearTimeout(state.loopResumeTimer);
    state.loopResumeTimer = null;
    if (wasWaitingToRepeat && state.videoEl?.paused) state.videoEl.play().catch(() => {});
  }

  function isEditableEventTarget(e) {
    const path = typeof e.composedPath === "function" ? e.composedPath() : [document.activeElement];
    for (const el of path) {
      if (!el || !el.tagName) continue;
      const tag = el.tagName.toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable) return true;
    }
    return false;
  }

  let lastRepeatShortcutAt = 0;
  let lastBackspaceAt = 0;
  let lastKeydownMatchedAt = 0;
  let syntheticBurstTimer = null;
  let pendingSyntheticAction = null;

  function resolveShortcutAction(e) {
    if (!state.enabled || !isWatchPage() || !state.settings.enableShortcuts) return null;
    if (e.ctrlKey || e.altKey || e.metaKey) return null;
    if (isEditableEventTarget(e)) return null;

    const sc = state.settings.shortcuts || {};
    if (matchShortcutKey(e, sc.prev)) return "prev";
    if (matchShortcutKey(e, sc.next)) return "next";
    if (matchShortcutKey(e, sc.replay)) return "replay";
    if (matchShortcutKey(e, sc.loop)) return "loop";
    return null;
  }

  function executeShortcutAction(action) {
    if (action === "prev") {
      jumpSubtitle(-1);
    } else if (action === "next") {
      jumpSubtitle(1);
    } else if (action === "replay") {
      replayOrToggle();
    } else if (action === "loop") {
      setLoopCurrent(!state.loopCurrent);
      showOverlayToast(state.loopCurrent ? t("toast_loop_on") : t("toast_loop_off"));
      notifyPopup({ type: "LT_POPUP_LOOP", loopCurrent: state.loopCurrent });
    }
  }

  function dispatchSyntheticAction(action) {
    const now = performance.now();
    // If UniKey/EVKey just sent Backspace + replacement chars (e.g. Backspace + a + s, or Backspace + d + d),
    // wait 18ms to take the LAST character in the OS burst so we execute the exact key pressed once.
    if (now - lastBackspaceAt < 45 || syntheticBurstTimer) {
      pendingSyntheticAction = action;
      if (syntheticBurstTimer) clearTimeout(syntheticBurstTimer);
      syntheticBurstTimer = setTimeout(() => {
        syntheticBurstTimer = null;
        const finalAct = pendingSyntheticAction;
        pendingSyntheticAction = null;
        if (finalAct) executeShortcutAction(finalAct);
      }, 18);
      return;
    }
    executeShortcutAction(action);
  }

  window.addEventListener(
    "keydown",
    (e) => {
      if (!state.enabled || !isWatchPage() || !state.settings.enableShortcuts) return;
      if (isEditableEventTarget(e)) return;

      if (e.key === "Backspace" || e.code === "Backspace") {
        lastBackspaceAt = performance.now();
        return;
      }

      const action = resolveShortcutAction(e);
      if (!action) return;

      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      const now = performance.now();
      lastKeydownMatchedAt = now;

      if (e.repeat) {
        if (now - lastRepeatShortcutAt < 140) return;
        lastRepeatShortcutAt = now;
      } else {
        lastRepeatShortcutAt = now;
      }

      if (isSyntheticImeEvent(e)) {
        dispatchSyntheticAction(action);
      } else {
        if (syntheticBurstTimer) {
          clearTimeout(syntheticBurstTimer);
          syntheticBurstTimer = null;
          pendingSyntheticAction = null;
        }
        executeShortcutAction(action);
      }
    },
    { capture: true }
  );

  // Fallback for Windows UniKey/EVKey SendInput(VK_PACKET) where keydown has key="Unidentified"/"Process"
  // and the actual Unicode character arrives on keypress; also blocks host keypress handlers.
  window.addEventListener(
    "keypress",
    (e) => {
      const action = resolveShortcutAction(e);
      if (!action) return;

      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      const now = performance.now();
      if (now - lastKeydownMatchedAt < 25) return;
      dispatchSyntheticAction(action);
    },
    { capture: true }
  );

  window.addEventListener(
    "keyup",
    (e) => {
      if (!resolveShortcutAction(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    },
    { capture: true }
  );

  function exportSubtitles(format) {
    if (!state.subtitles || state.subtitles.length === 0) return false;
    const baseName =
      (document.title || "DuazTube_Subtitles")
        .replace(/\s*-\s*YouTube$/i, "")
        .replace(/_哔哩哔哩_bilibili$/i, "")
        .replace(/[\\/:*?"<>|]/g, "_")
        .trim() || "DuazTube_Subtitles";

    const { content, ext } = formatSubtitlesExport(state.subtitles, format);
    if (!content) return false;

    const blob = new Blob(["\uFEFF" + content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = baseName + "." + ext;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  }

  // --- EXTENSION RUNTIME MESSAGES ---
  api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return false;
    if (IS_SUBFRAME && !isWatchPage()) return false;

    if (msg.type === "GET_STATE") {
      const meta = getVideoMusicMeta();
      sendResponse({
        isWatchPage: isWatchPage(),
        site: IS_BILI ? "bilibili" : IS_YT ? "youtube" : "other",
        enabled: state.enabled,
        autoPause: state.autoPause,
        loopCurrent: state.loopCurrent,
        aiAsrActive: state.aiAsrActive,
        isLrclibActive: state.isLrclibActive,
        lrcOffsetMs: state.lrcOffsetMs,
        videoTitle: meta.title,
        tracks: state.tracks,
        currentTrackIndex: state.currentTrackIndex,
        subtitles: state.subtitles,
        activeIndex: state.activeIndex,
        statusMsg: state.statusMsg,
        statusIsError: state.statusIsError
      });
      return false;
    }

    if (msg.type === "LOAD_LRCLIB") {
      loadLrclibForCurrentVideo(msg.customQuery || "").then(sendResponse);
      return true;
    }

    if (msg.type === "SHIFT_SUB_OFFSET") {
      const nextOffset = msg.reset ? 0 : state.lrcOffsetMs + (Number(msg.deltaMs) || 0);
      applySubOffset(nextOffset);
      sendResponse({ success: true, lrcOffsetMs: state.lrcOffsetMs });
      return false;
    }

    if (msg.type === "TOGGLE_STATE") {
      if (msg.key === "enabled") setEnabledState(msg.value, true);
      else if (msg.key === "autoPause") state.autoPause = !!msg.value;
      else if (msg.key === "loopCurrent") setLoopCurrent(msg.value);
      return false;
    }

    if (msg.type === "TOGGLE_AI_ASR") {
      if (state.aiAsrActive) stopAiAsr();
      else startAiAsr();
      return false;
    }

    if (msg.type === "LOAD_CUSTOM_SUBS") {
      stopAiAsr();
      cancelActiveTranslation();
      ensureOverlayUI();
      const parsed = parseSrtOrVtt(msg.rawText || "");
      if (parsed.length === 0) {
        sendResponse({ success: false, error: t("status_srt_invalid") });
        return false;
      }
      state.isLrclibActive = false;
      state.lrcOffsetMs = 0;
      state.subtitles = parsed;
      state.activeIndex = -1;
      state.pausedAtIndex = -1;
      state.currentLang = msg.sourceLang || (IS_BILI ? "zh-CN" : "auto");
      notifyPopup({ type: "LT_POPUP_SYNC", subtitles: state.subtitles, activeIndex: -1 });
      checkSubtitleTick();
      translateAllSubtitles(state.currentLang);
      sendResponse({ success: true, count: parsed.length });
      return false;
    }

    if (msg.type === "JUMP_SUB") {
      jumpSubtitle(msg.offset);
      return false;
    }
    if (msg.type === "REPLAY_TOGGLE") {
      replayOrToggle();
      return false;
    }
    if (msg.type === "SEEK_TO") {
      const idx = findSubtitleIndex(state.subtitles, (Number(msg.startMs) || 0) + 10, -1);
      if (idx !== -1) {
        seekToSubtitleIndex(idx, 1);
        return false;
      }
      const v = state.videoEl || getVideoElement();
      if (v) {
        state.videoEl = v;
        state.pausedAtIndex = -1;
        state.pendingSeek = null;
        v.currentTime = msg.startMs / 1000 + 0.01;
        v.play().catch(() => {});
        checkSubtitleTick();
      }
      return false;
    }
    if (msg.type === "SELECT_TRACK") {
      stopAiAsr();
      cancelActiveTranslation();
      state.isLrclibActive = false;
      state.lrcOffsetMs = 0;
      state.currentTrackIndex = msg.index;
      const track = state.tracks[msg.index];
      setStatus(t("msg_loading_sub"), false);
      if (IS_YT && track) {
        postToPage({ type: "LT_SELECT_TRACK", track });
      } else if (IS_BILI && track?.url) {
        sendBgMessage({ type: "FETCH_BILI_SUB_URL", url: track.url })
          .then((res) => {
            if (res?.success && res.data) {
              loadBiliJsonData(res.data, track.languageCode || "zh-CN");
            } else {
              setStatus(res?.error || t("status_no_sub_found"), true);
            }
          })
          .catch((err) => setStatus(err?.message || t("status_conn_err"), true));
      }
      return false;
    }
    if (msg.type === "APPEARANCE_UPDATED") {
      state.appearance = mergeAppearance(msg.appearance);
      applyAppearanceToOverlay();
      if (state.activeIndex !== -1) renderOverlay(state.subtitles[state.activeIndex]);
      return false;
    }
    if (msg.type === "DOWNLOAD_SUBS") {
      sendResponse({ success: exportSubtitles(msg.format || "srt_dual") });
      return false;
    }
    if (msg.type === "TRANSLATE_FULL_VIDEO") {
      translateAllSubtitles(state.currentLang, 0, { fullVideo: true, forceRefresh: false });
      return false;
    }
    if (msg.type === "RETRANSLATE") {
      retranslateAll(true);
      return false;
    }
    return false;
  });

  // --- MAIN-WORLD PAGE MESSAGES (STRICT SOURCE CHECK) ---
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;

    if (IS_YT && event.data?.type === "LT_CAPTIONS_DATA") {
      stopAiAsr();
      cancelActiveTranslation();
      ensureOverlayUI();
      state.isLrclibActive = false;
      state.lrcOffsetMs = 0;
      state.currentVideoId = event.data.videoId;
      state.tracks = event.data.tracks || [];
      state.subtitles = [];
      state.rawJson3 = null;
      state.activeIndex = -1;
      renderOverlay(null);

      if (state.tracks.length === 0) {
        setStatus(t("status_yt_no_sub"), false);
      } else {
        const preferredIdx = state.tracks.findIndex((t) => !t.isAuto);
        state.currentTrackIndex = preferredIdx !== -1 ? preferredIdx : 0;
        setStatus(t("msg_loading_sub"), false);
      }
      notifyPopup({
        type: "LT_POPUP_FULL_REFRESH",
        tracks: state.tracks,
        currentTrackIndex: state.currentTrackIndex,
        subtitles: state.subtitles,
        activeIndex: -1
      });
    }

    if (IS_YT && event.data?.type === "LT_TIMEDTEXT_DATA") {
      if (event.data.videoId && state.currentVideoId && event.data.videoId !== state.currentVideoId) return;
      stopAiAsr();
      cancelActiveTranslation();
      ensureOverlayUI();
      state.isLrclibActive = false;
      state.lrcOffsetMs = 0;
      state.rawJson3 = event.data.data;
      state.subtitles = parseJson3Events(event.data.data, state.settings.mergeShortSubs);
      state.activeIndex = -1;
      state.pausedAtIndex = -1;
      notifyPopup({ type: "LT_POPUP_SYNC", subtitles: state.subtitles, activeIndex: -1 });

      if (state.subtitles.length > 0) {
        state.currentLang = event.data.lang ? event.data.lang.split("-")[0] : "auto";
        checkSubtitleTick();
        translateAllSubtitles(state.currentLang);
      } else {
        setStatus(t("status_no_sub_found"), false);
      }
    }

    if (IS_BILI && event.data?.type === "DT_BILI_TRACKS") {
      const tracks = Array.isArray(event.data.tracks) ? event.data.tracks : [];
      if (tracks.length === 0) return;
      state.tracks = tracks;
      const prefIdx = tracks.findIndex((tr) => !tr.isAuto);
      state.currentTrackIndex = prefIdx !== -1 ? prefIdx : 0;
      notifyPopup({
        type: "LT_POPUP_FULL_REFRESH",
        tracks: state.tracks,
        currentTrackIndex: state.currentTrackIndex,
        subtitles: state.subtitles,
        activeIndex: state.activeIndex
      });

      const chosen = tracks[state.currentTrackIndex];
      if (chosen?.url && state.subtitles.length === 0 && !biliFetchedUrls.has(chosen.url)) {
        biliFetchedUrls.add(chosen.url);
        sendBgMessage({ type: "FETCH_BILI_SUB_URL", url: chosen.url })
          .then((res) => {
            if (res?.success && res.data && state.subtitles.length === 0) {
              loadBiliJsonData(res.data, chosen.languageCode || "zh-CN");
            }
          })
          .catch(() => {});
      }
    }

    if (IS_BILI && event.data?.type === "DT_BILI_JSON") {
      biliFetchedUrls.add(event.data.url);
      const matchedIdx = state.tracks.findIndex((tr) => tr.url && tr.url === event.data.url);
      if (matchedIdx !== -1) state.currentTrackIndex = matchedIdx;
      const lang = matchedIdx !== -1 ? state.tracks[matchedIdx].languageCode : null;
      loadBiliJsonData(event.data.data, lang);
    }

    if (IS_BILI && event.data?.type === "DT_BILI_RESOURCE_URL") {
      const u = event.data.url;
      if (!u || biliFetchedUrls.has(u) || state.subtitles.length > 0) return;
      biliFetchedUrls.add(u);
      sendBgMessage({ type: "FETCH_BILI_SUB_URL", url: u })
        .then((res) => {
          if (res?.success && res.data && state.subtitles.length === 0) {
            loadBiliJsonData(res.data);
          }
        })
        .catch(() => {});
    }
  });

  if (IS_YT) {
    let lastYtHref = location.href;
    const onYtNavigate = () => {
      stopAiAsr();
      cancelActiveTranslation();
      stopSyncTimer();
      state.isLrclibActive = false;
      state.lrcOffsetMs = 0;
      state.videoEl = null;
      if (isWatchPage()) {
        setTimeout(() => {
          ensureOverlayUI();
        }, 450);
      } else if (overlayEl) {
        overlayEl.style.display = "none";
      }
    };

    window.addEventListener("yt-navigate-finish", onYtNavigate);
    setInterval(() => {
      if (location.href !== lastYtHref) {
        lastYtHref = location.href;
        onYtNavigate();
      }
      if (isWatchPage() && (!playerToggleBtn || !document.contains(playerToggleBtn))) {
        ensurePlayerToggleButton();
      }
    }, 1000);
  }
})();
