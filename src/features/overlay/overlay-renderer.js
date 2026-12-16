import { hexToRgbStr } from "../../core/constants.js";
import { countSyllables, tokenizeSubtitleText } from "../../core/parsers/tokenizer.js";
import { mapRealWordStartsToTokens } from "../../core/parsers/timing.js";
import { SHADOW_OVERLAY_CSS } from "../../effects/shadow-styles.js";
import { applyEffectClasses, getGlowEffect } from "../../effects/registry.js";
import {
  applyRafWaveTransforms,
  applyWordStateClasses,
  clearWordTransforms,
  computeKaraokeProgress
} from "../../effects/animator.js";

export function createOverlayRenderer({
  store,
  getPlayerContainer,
  patchAppearance,
  t,
  onWordClick
}) {
  let overlayHost = null;
  let overlayShadow = null;
  let overlayStageEl = null;
  let overlayEl = null;
  let playerToastEl = null;
  let toastTimer = null;
  let activeWordEls = [];
  let lastGlowWordIdx = -2;
  let activeUsesRealTiming = false;
  let suppressNextWordClick = false;

  document.addEventListener("visibilitychange", () => {
    if (overlayEl) overlayEl.classList.toggle("lt-tab-hidden", !!document.hidden);
  });

  function showToast(msg) {
    if (!playerToastEl || !msg) return;
    playerToastEl.textContent = msg;
    playerToastEl.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      playerToastEl?.classList.remove("show");
    }, 1500);
  }

  function hide() {
    if (overlayEl) overlayEl.style.display = "none";
  }

  function applyAppearance() {
    if (!overlayEl) return;
    const a = store.config.appearance;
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
    applyEffectClasses(overlayEl, a);

    if (!getGlowEffect(gm).usesRafMath) {
      clearWordTransforms(activeWordEls);
    }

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
      store.config.appearance.posX = null;
      store.config.appearance.posY = null;
      applyAppearance();
      patchAppearance({ posX: null, posY: null }).catch(() => {});
      showToast(t("toast_pos_reset"));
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
        store.config.appearance.posX = Math.round(pctX * 10) / 10;
        store.config.appearance.posY = Math.round(pctY * 10) / 10;
        applyAppearance();
      };

      const onUp = () => {
        if (!dragging) return;
        dragging = false;
        overlayEl.classList.remove("lt-dragging");
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        patchAppearance({
          posX: store.config.appearance.posX,
          posY: store.config.appearance.posY
        }).catch(() => {});
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });
  }

  function ensureOverlayHost() {
    if (!document.body) return;

    if (!overlayHost) {
      overlayHost = document.createElement("div");
      overlayHost.id = "polysub-overlay-host";
      overlayShadow = overlayHost.attachShadow({ mode: "open" });

      const styleTag = document.createElement("style");
      styleTag.textContent = SHADOW_OVERLAY_CSS;
      overlayShadow.appendChild(styleTag);

      overlayStageEl = document.createElement("div");
      overlayStageEl.id = "lt-overlay-stage";

      overlayEl = document.createElement("div");
      overlayEl.id = "lt-overlay";
      overlayEl.className = "dt-fx-surface";
      overlayEl.style.display = "none";

      overlayEl.addEventListener("mouseup", () => {
        setTimeout(() => {
          const sel =
            (typeof overlayShadow.getSelection === "function" ? overlayShadow.getSelection() : null) ||
            window.getSelection();
          const selected = (sel ? sel.toString() : "").replace(/\s+/g, " ").trim();
          if (selected.length >= 2 && (selected.includes(" ") || selected.length >= 3)) {
            const anchorNode = sel?.anchorNode;
            const focusNode = sel?.focusNode;
            if (anchorNode && focusNode && anchorNode !== focusNode && sel.rangeCount > 0) {
              suppressNextWordClick = true;
              setTimeout(() => {
                suppressNextWordClick = false;
              }, 120);
              const rect = sel.getRangeAt(0).getBoundingClientRect();
              const activeSub = store.track.subtitles[store.playback.activeIndex];
              onWordClick(selected, rect, activeSub?.text || selected);
            }
          }
        }, 10);
      });

      overlayStageEl.appendChild(overlayEl);

      playerToastEl = document.createElement("div");
      playerToastEl.id = "lt-player-toast";

      overlayShadow.append(overlayStageEl, playerToastEl);
    }
    applyAppearance();

    const playerContainer = getPlayerContainer();
    if (playerContainer && !playerContainer.contains(overlayHost)) {
      playerContainer.appendChild(overlayHost);
    }
  }

  function updateWordGlow(currentMs) {
    const gm = store.config.appearance.glowMode || "none";
    if (gm === "none" || activeWordEls.length === 0) return;

    const leadMs = activeUsesRealTiming && !store.track.isLrclibActive ? 90 : 45;
    const targetMs = currentMs + leadMs;
    let activeWordIdx = -1;
    for (let i = 0; i < activeWordEls.length; i++) {
      if (targetMs >= activeWordEls[i].startMs) activeWordIdx = i;
      else break;
    }

    if (activeWordIdx !== lastGlowWordIdx) {
      lastGlowWordIdx = activeWordIdx;
      applyWordStateClasses(activeWordEls, activeWordIdx, gm);
    }

    if (gm === "karaoke" && activeWordIdx >= 0) {
      const cur = activeWordEls[activeWordIdx];
      const pct = computeKaraokeProgress(targetMs, cur.startMs, cur.endMs);
      cur.el.style.setProperty("--lt-p", `${pct.toFixed(1)}%`);
    }

    if (getGlowEffect(gm).usesRafMath && !document.hidden) {
      let floatPos = activeWordIdx;
      if (activeWordIdx >= 0) {
        const cur = activeWordEls[activeWordIdx];
        const dur = Math.max(120, (cur.endMs || cur.startMs + 350) - cur.startMs);
        floatPos = activeWordIdx + Math.max(0, Math.min(1, (targetMs - cur.startMs) / dur));
      }
      applyRafWaveTransforms(
        activeWordEls,
        activeWordIdx,
        floatPos,
        gm,
        store.config.appearance.glowSpeed,
        performance.now()
      );
    }
  }

  function updateTranslationOnly(sub) {
    if (!overlayEl || !sub || !store.config.enabled) return;
    const mode = store.config.appearance.displayMode || "both";
    if (mode === "orig" && !store.config.settings.showPhonetic) return;
    if (mode === "trans" || overlayEl.style.display === "none") {
      render(sub);
      return;
    }

    let phonLine = overlayEl.querySelector(".lt-overlay-phonetic");
    if (store.config.settings.showPhonetic && sub.phonetic) {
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

  function render(sub) {
    if (!overlayEl) return;
    overlayEl.textContent = "";
    activeWordEls = [];
    lastGlowWordIdx = -2;

    if (!sub || !sub.text || !store.config.enabled) {
      overlayEl.style.display = "none";
      return;
    }

    const mode = store.config.appearance.displayMode || "both";
    const showOrig = mode === "both" || mode === "orig";
    const showPhonetic = showOrig && !!store.config.settings.showPhonetic && !!sub.phonetic;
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
      const tokens = tokenizeSubtitleText(sub.text, store.track.currentLang);
      const wordTokens = tokens.filter((tk) => !tk.isSpace);
      const weights = wordTokens.map((tk) => (tk.isCjk ? tk.text.length * 1.15 : countSyllables(tk.text) + 0.15));
      const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;
      const cjkCount = wordTokens.filter((tk) => tk.isCjk).reduce((acc, tk) => acc + tk.text.length, 0);
      const latinSyllables = wordTokens.filter((tk) => !tk.isCjk).reduce((acc, tk) => acc + countSyllables(tk.text), 0);
      const latinWords = wordTokens.filter((tk) => !tk.isCjk).length;
      const spd = Math.max(0.5, Math.min(3.0, parseFloat(store.config.appearance.glowSpeed) || 1.0));
      const mappedRealStarts = mapRealWordStartsToTokens(sub.words, wordTokens);
      const useRealTiming = Array.isArray(mappedRealStarts);
      activeUsesRealTiming = useRealTiming;

      const rawDur = Math.max(250, sub.endMs - sub.startMs);
      const estSpeechMs = Math.max(700, cjkCount * 340 + latinSyllables * 320 + latinWords * 55);
      const maxAllowedDur = store.track.isLrclibActive
        ? Math.min(rawDur * 0.86, estSpeechMs * 1.15)
        : Math.min(rawDur * 0.84, estSpeechMs);
      const spanMs = Math.max(220, maxAllowedDur / spd);

      let accWeight = 0;
      let wordIdx = 0;
      const useGlow = (store.config.appearance.glowMode || "none") !== "none";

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
            onWordClick(tk.text, wordSpan.getBoundingClientRect(), sub.text);
          });
          frag.appendChild(wordSpan);
          activeWordEls.push({ el: wordSpan, startMs: wordStartMs, endMs: sub.endMs });
        }
      });
      for (let i = 0; i < activeWordEls.length; i++) {
        const nextStart =
          i + 1 < activeWordEls.length ? activeWordEls[i + 1].startMs : Math.min(sub.endMs, sub.startMs + spanMs);
        activeWordEls[i].endMs = Math.max(activeWordEls[i].startMs + 120, nextStart);
      }
      origLine.appendChild(frag);
      overlayEl.appendChild(origLine);
      if (store.playback.videoEl) updateWordGlow(store.playback.videoEl.currentTime * 1000);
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

  return {
    ensureOverlayHost,
    applyAppearance,
    render,
    updateTranslationOnly,
    updateWordGlow,
    showToast,
    hide
  };
}
