import TOKENS from "../features/ui-shared/tokens.css";
import OVERLAY from "./overlay.css";
import LOOKUP from "./lookup.css";
import EFFECTS_CSS from "./effects.css";

const shared = `
  :host {
    all: initial;
    display: block !important;
    inset: 0 !important;
    width: 100% !important;
    height: 100% !important;
    pointer-events: none !important;
  }
  ${TOKENS}
  .ps-theme {
    font: 14px/1.45 var(--font);
    color: var(--text);
    scrollbar-width: thin;
    scrollbar-color: var(--edge) transparent;
    overflow-wrap: anywhere;
  }
  *, *::before, *::after { box-sizing: border-box; }
  ::selection { color: var(--ink); background-color: var(--accent); }
  button {
    font: inherit;
    border: 1px solid transparent;
    border-radius: var(--small);
    color: var(--secondary);
    background: transparent;
    cursor: pointer;
    display: inline-flex;
    justify-content: center;
    align-items: center;
    padding: 0;
    min-width: 32px;
    min-height: 32px;
    transition: background-color var(--fast), color var(--fast);
  }
  button:hover:enabled { background: var(--raised); color: var(--accent); }
  button:active:enabled { border-color: var(--accent); }
  button:disabled { cursor: default; }
  button:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation: none !important; transition: none !important; }
  }
`;

export const SHADOW_OVERLAY_CSS = shared + OVERLAY + EFFECTS_CSS;
export const SHADOW_POPUP_CSS = shared + LOOKUP;
