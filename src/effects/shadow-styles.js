import EFFECTS_CSS from "./effects.css";

export const SHADOW_OVERLAY_CSS = `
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
    --lt-phonetic-size: 15px;
    --lt-trans-size: 16px;
    --lt-orig-color: #eef3fb;
    --lt-phonetic-color: #9de8d4;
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
  #lt-overlay.lt-no-anim, #lt-overlay.lt-no-anim *,
  .lt-no-anim, .lt-no-anim * {
    animation: none !important;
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
    --lt-orig-color: var(--lt-phonetic-color);
    max-width: 100%;
    overflow-wrap: break-word;
    font-size: var(--lt-phonetic-size);
    color: var(--lt-phonetic-color);
    line-height: 1.32;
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
  .lt-overlay-phonetic .lt-word {
    cursor: default;
  }
  .lt-overlay-orig .lt-word:focus-visible { outline: 2px solid #67e8c4; outline-offset: 2px; }
  .lt-overlay-orig .lt-word:hover {
    background-color: rgba(var(--lt-glow-rgb), 0.24);
    color: var(--lt-glow-color) !important;
    text-shadow: 0 0 10px rgba(var(--lt-glow-rgb), 0.75), 0 2px 5px rgba(0, 0, 0, 0.9) !important;
  }
  ${EFFECTS_CSS}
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

export const SHADOW_POPUP_CSS = `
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
  .lt-close-btn { color: #b8c4db; }
  .lt-close-btn:hover {
    background: rgba(255, 92, 92, 0.22);
    border-color: rgba(255, 120, 120, 0.55);
    color: #ff99a8;
  }
  .lt-popup-status-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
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
  .lt-popup-examples {
    border-top: 1px solid rgba(103, 232, 196, 0.24);
    margin-top: 8px;
    padding-top: 7px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .lt-popup-ex-title {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.4px;
    text-transform: uppercase;
    color: #67e8c4;
  }
  .lt-popup-ex-item {
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 7px;
    padding: 5px 8px;
  }
  .lt-popup-ex-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 6px;
  }
  .lt-popup-ex-orig {
    font-size: 12.5px;
    color: #eef3fb;
    line-height: 1.4;
  }
  .lt-popup-ex-mark {
    background: rgba(103, 232, 196, 0.22);
    color: #8bf7d9;
    padding: 0 2px;
    border-radius: 3px;
    font-weight: 600;
  }
  .lt-popup-ex-trans {
    font-size: 12px;
    color: #d9c082;
    line-height: 1.38;
    margin-top: 2px;
  }
  .lt-popup-ex-speak {
    flex-shrink: 0;
    background: rgba(216, 180, 103, 0.12);
    border: 1px solid rgba(216, 180, 103, 0.3);
    color: #eef3fb;
    cursor: pointer;
    font-size: 11px;
    padding: 1px 5px;
    border-radius: 5px;
    line-height: 1.4;
  }
  .lt-popup-ex-speak:hover {
    background: rgba(103, 232, 196, 0.24);
  }
`;
