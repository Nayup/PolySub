import { icon } from "../ui-shared/icons.js";
import { saveErrorKey } from "../../core/save-feedback.js";
import { hexToRgbStr } from "../../core/constants.js";
import { tokenizeSubtitleText } from "../../core/parsers/tokenizer.js";
import { buildWordTimeline } from "../../core/parsers/timing.js";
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
  getNativeCaptionElement,
  patchAppearance,
  t,
  onWordClick,
  onSelectLoopWord,
  onToggleLoopRangeBtn,
  onCycleLoopCount
}) {
  let nativeObserver = null;
  let overlayHost = null;
  let overlayShadow = null;
  let overlayStageEl = null;
  let overlayEl = null;
  let toolsEl = null;
  let dragHandleEl = null;
  let lookupBtnEl = null;
  let linesEl = null;
  let loopRangeBtnEl = null;
  let loopCountBtnEl = null;
  let playerToastEl = null;
  let toastTimer = null;
  let currentRenderedSub = null;
  let activeWordEls = [];
  let activePhoneticWordEls = [];
  const motion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
  const KARAOKE_FRAME_MS = 13.5;
  let lastWaveAt = -Infinity;
  let lastKaraokeAt = -Infinity;
  motion?.addEventListener("change", () => {
    clearWordTransforms(activeWordEls);
    clearWordTransforms(activePhoneticWordEls);
  });
  let lastGlowWordIdx = -2;
  let lastPhoneticGlowWordIdx = -2;
  let activeTimeline = [];
  let suppressNextWordClick = false;

  let suppressAnimTimer = null;

  function suppressEntryAnimBriefly() {
    if (!overlayEl) return;
    overlayEl.classList.add("lt-no-anim");
    if (suppressAnimTimer) clearTimeout(suppressAnimTimer);
    suppressAnimTimer = setTimeout(() => {
      suppressAnimTimer = null;
      overlayEl?.classList.remove("lt-no-anim");
    }, 120);
  }

  document.addEventListener("visibilitychange", () => {
    if (!overlayEl) return;
    if (document.hidden) {
      overlayEl.classList.add("lt-tab-hidden");
    } else {
      suppressEntryAnimBriefly();
      overlayEl.classList.remove("lt-tab-hidden");
      if (store.playback.videoEl && (activeWordEls.length > 0 || activePhoneticWordEls.length > 0)) {
        updateWordGlow(store.playback.videoEl.currentTime * 1000);
      }
    }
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

  function syncNativeCaptions() {
    const fullscreen = document.fullscreenElement;
    const visible = store.canProcess() && overlayHost?.isConnected && overlayEl?.style.display === "flex" &&
      (!fullscreen || fullscreen.contains(overlayHost));
    document.body?.classList.toggle("lt-hide-yt-subs", !!visible && store.config.settings.autoHideYtSubs);
  }

  document.addEventListener("fullscreenchange", syncNativeCaptions);

  function hide() {
    render(null);
  }

  function applyAppearance() {
    if (!overlayEl) return;
    const a = store.config.appearance;
    overlayEl.classList.toggle("theme-classic", store.config.settings.theme === "classic");
    playerToastEl.classList.toggle("theme-classic", store.config.settings.theme === "classic");
    const opacity = Math.max(0, Math.min(1, (a.bgOpacity ?? 82) / 100));
    const maxW = Math.max(40, Math.min(98, Number(a.maxWidth) || 92));

    overlayEl.style.setProperty("--lt-orig-size", (a.origSize || 22) + "px");
    overlayEl.style.setProperty("--lt-phonetic-size", (a.phoneticSize || 15) + "px");
    overlayEl.style.setProperty("--lt-trans-size", (a.transSize || 16) + "px");
    overlayEl.style.setProperty("--lt-orig-color", a.origColor || "#eef3fb");
    overlayEl.style.setProperty("--lt-phonetic-color", a.phoneticColor || "#9de8d4");
    overlayEl.style.setProperty("--lt-trans-color", a.transColor || "#ecd08b");
    overlayEl.style.setProperty("--lt-max-width", maxW + "%");
    overlayEl.style.maxWidth = maxW + "%";
    overlayEl.style.setProperty("--lt-op", String(opacity));
    overlayEl.style.boxShadow = opacity > 0.08 ? "0 6px 20px rgba(5, 8, 18, 0.5)" : "none";

    if (overlayStageEl) {
      overlayStageEl.style.setProperty("--lt-bottom", (a.bottomOffset ?? 58) + "px");
      if (typeof a.posX === "number" && typeof a.posY === "number") {
        overlayStageEl.classList.add("lt-custom-pos");
        overlayStageEl.style.setProperty("--lt-pos-x", `${Math.max(8, Math.min(92, a.posX))}cqw`);
        overlayStageEl.style.setProperty("--lt-pos-y", `${Math.max(8, Math.min(92, a.posY))}cqh`);
      } else {
        overlayStageEl.classList.remove("lt-custom-pos");
        overlayStageEl.style.setProperty("--lt-pos-x", "50cqw");
        overlayStageEl.style.setProperty("--lt-pos-y", "85cqh");
      }
    }

    const gm = a.glowMode || "none";
    applyEffectClasses(overlayEl, a);

    if (!getGlowEffect(gm).usesRafMath) {
      clearWordTransforms(activeWordEls);
      clearWordTransforms(activePhoneticWordEls);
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
      patchAppearance({ posX: null, posY: null })
        .then(() => showToast(t("toast_pos_reset")))
        .catch((err) => showToast(t(saveErrorKey(err))));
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
        window.removeEventListener("pointercancel", onUp);
        patchAppearance({
          posX: store.config.appearance.posX,
          posY: store.config.appearance.posY
        }).catch((err) => showToast(t(saveErrorKey(err))));
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    });
  }

  function syncToolLabels() {
    if (dragHandleEl) {
      const dragHint = t("overlay_drag_hint");
      if (dragHandleEl.title !== dragHint) dragHandleEl.title = dragHint;
    }
    if (lookupBtnEl) {
      const lookupHint = t("lookup_line");
      if (lookupBtnEl.title !== lookupHint) {
        lookupBtnEl.title = lookupHint;
        lookupBtnEl.setAttribute("aria-label", lookupHint);
      }
    }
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
      overlayEl.className = "dt-fx-surface ps-theme";
      overlayEl.style.display = "none";

      toolsEl = document.createElement("div");
      toolsEl.className = "lt-study-tools";

      dragHandleEl = document.createElement("div");
      dragHandleEl.className = "lt-drag-handle";
      dragHandleEl.append(icon("move"));
      attachOverlayDrag(dragHandleEl);

      lookupBtnEl = document.createElement("button");
      lookupBtnEl.type = "button";
      lookupBtnEl.className = "lt-lookup-line";
      lookupBtnEl.append(icon("translate"));
      lookupBtnEl.addEventListener("click", (event) => {
        event.stopPropagation();
        const text = currentRenderedSub?.text;
        if (text && overlayEl) {
          onWordClick(text, overlayEl.getBoundingClientRect(), text);
        }
      });

      loopRangeBtnEl = document.createElement("button");
      loopRangeBtnEl.type = "button";
      loopRangeBtnEl.className = "lt-loop-range-btn";
      loopRangeBtnEl.append(icon("repeat"));
      loopRangeBtnEl.addEventListener("click", (event) => {
        event.stopPropagation();
        onToggleLoopRangeBtn?.();
      });

      loopCountBtnEl = document.createElement("button");
      loopCountBtnEl.type = "button";
      loopCountBtnEl.className = "lt-loop-count-btn";
      loopCountBtnEl.addEventListener("click", (event) => {
        event.stopPropagation();
        onCycleLoopCount?.();
      });

      toolsEl.append(dragHandleEl, lookupBtnEl, loopRangeBtnEl, loopCountBtnEl);

      linesEl = document.createElement("div");
      linesEl.className = "lt-lines";
      overlayEl.append(toolsEl, linesEl);

      overlayEl.addEventListener("mouseup", event => {
        if (event.target.closest(".lt-study-tools")) return;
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
      playerToastEl.className = "ps-theme";
      playerToastEl.setAttribute("role", "status");

      overlayShadow.append(overlayStageEl, playerToastEl);
    }
    syncToolLabels();
    applyAppearance();

    const playerContainer = getPlayerContainer();
    if (playerContainer && !playerContainer.contains(overlayHost)) {
      playerContainer.appendChild(overlayHost);
    }
    syncNativeCaptions();
  }

  function updateWordListGlow(wordEls, prevIdx, targetMs, gm, nowMs, allowKaraokeTick) {
    if (wordEls.length === 0) return prevIdx;
    let activeWordIdx = -1;
    for (let i = 0; i < wordEls.length; i++) {
      if (targetMs >= wordEls[i].startMs) activeWordIdx = i;
      else break;
    }

    const wordChanged = activeWordIdx !== prevIdx;
    if (wordChanged) {
      if (prevIdx >= 0 && wordEls[prevIdx]) wordEls[prevIdx].lastPct = "";
      applyWordStateClasses(wordEls, activeWordIdx, gm);
    }

    if (gm === "karaoke" && activeWordIdx >= 0 && (wordChanged || allowKaraokeTick)) {
      const cur = wordEls[activeWordIdx];
      const pct = computeKaraokeProgress(targetMs, cur.startMs, cur.endMs);
      const pctStr = `${pct.toFixed(1)}%`;
      if (cur.lastPct !== pctStr) {
        cur.lastPct = pctStr;
        cur.el.style.setProperty("--lt-p", pctStr);
      }
    }

    if (nowMs != null && getGlowEffect(gm).usesRafMath) {
      let floatPos = activeWordIdx;
      if (activeWordIdx >= 0) {
        const cur = wordEls[activeWordIdx];
        const dur = Math.max(1, cur.endMs - cur.startMs);
        floatPos = activeWordIdx + Math.max(0, Math.min(1, (targetMs - cur.startMs) / dur));
      }
      applyRafWaveTransforms(
        wordEls,
        activeWordIdx,
        floatPos,
        gm,
        store.config.appearance.glowSpeed,
        nowMs
      );
    }
    return activeWordIdx;
  }

  function updateWordGlow(currentMs) {
    const gm = store.config.appearance.glowMode || "none";
    if (store.asr.preview && store.playback.activeIndex === -1) return;
    if (gm === "none" || (activeWordEls.length === 0 && activePhoneticWordEls.length === 0)) return;

    // Sample decorative movement independently of word boundaries and karaoke (~60 FPS cap).
    const now = performance.now();
    const wave = getGlowEffect(gm).usesRafMath && !document.hidden && !motion?.matches;
    const nowMs = wave && (now - lastWaveAt >= 40 || lastGlowWordIdx === -2) ? now : null;
    if (nowMs != null) lastWaveAt = nowMs;

    const allowKaraokeTick =
      gm === "karaoke" &&
      (now - lastKaraokeAt >= KARAOKE_FRAME_MS || lastGlowWordIdx === -2 || Boolean(store.playback.videoEl?.paused));
    if (allowKaraokeTick) lastKaraokeAt = now;

    lastGlowWordIdx = updateWordListGlow(activeWordEls, lastGlowWordIdx, currentMs, gm, nowMs, allowKaraokeTick);
    lastPhoneticGlowWordIdx = updateWordListGlow(activePhoneticWordEls, lastPhoneticGlowWordIdx, currentMs, gm, nowMs, allowKaraokeTick);
  }

  function populatePhoneticLine(phonLine, sub) {
    phonLine.textContent = "";
    activePhoneticWordEls = [];
    lastPhoneticGlowWordIdx = -2;

    const rawText = String(sub?.phonetic || "");
    if (!rawText) return;

    const useGlow = sub.lag == null && (store.config.appearance.glowMode || "none") !== "none";
    const isSlashedIpa = rawText.length >= 2 && rawText.startsWith("/") && rawText.endsWith("/");
    const inner = isSlashedIpa ? rawText.slice(1, -1) : rawText;

    const parts = inner.match(/(\s+|\S+)/g) || [];
    const wordParts = parts.filter((p) => !/^\s+$/.test(p));
    if (wordParts.length === 0) {
      phonLine.textContent = rawText;
      return;
    }

    // IPA and romanization follow the original timeline even when its row is hidden.
    const refTimeline = activeTimeline;
    const phoneticStart = (i) => {
      if (!refTimeline.length) return 0;
      if (i === wordParts.length) return refTimeline[refTimeline.length - 1].endMs;
      const pos = i * refTimeline.length / wordParts.length;
      const ref = refTimeline[Math.floor(pos)];
      if (wordParts.length <= refTimeline.length) return ref.startMs;
      return ref.startMs + Math.round((pos % 1) * (ref.endMs - ref.startMs));
    };

    const frag = document.createDocumentFragment();
    if (isSlashedIpa) frag.appendChild(document.createTextNode("/"));

    let pIdx = 0;

    for (const part of parts) {
      if (/^\s+$/.test(part)) {
        frag.appendChild(document.createTextNode(part));
        continue;
      }

      const sp = document.createElement("span");
      sp.className = useGlow ? "lt-word lt-phonetic-word lt-dim" : "lt-word lt-phonetic-word";
      sp.textContent = part;
      sp.dataset.text = part;
      sp.style.setProperty("--lt-i", String(pIdx));
      frag.appendChild(sp);
      activePhoneticWordEls.push({ el: sp, startMs: phoneticStart(pIdx), endMs: phoneticStart(pIdx + 1) });
      pIdx++;
    }

    if (isSlashedIpa) frag.appendChild(document.createTextNode("/"));

    phonLine.appendChild(frag);
  }

  function updateTranslationOnly(sub) {
    if (!overlayEl || !sub || !store.canProcess()) return;
    const a = store.config.appearance;
    const wantOrig = a.showOrig !== false;
    const wantPhonetic = !!a.showPhonetic;
    const wantTrans = a.showTrans !== false;

    if (!wantPhonetic && !wantTrans) return;
    if (!wantOrig || !linesEl || overlayEl.style.display === "none") {
      render(sub);
      return;
    }

    let phonLine = overlayEl.querySelector(".lt-overlay-phonetic");
    if (wantPhonetic && sub.phonetic) {
      if (!phonLine) {
        phonLine = document.createElement("div");
        phonLine.className = "lt-overlay-phonetic lt-no-anim";
        const origLine = overlayEl.querySelector(".lt-overlay-orig");
        if (origLine && origLine.nextSibling) linesEl.insertBefore(phonLine, origLine.nextSibling);
        else linesEl.appendChild(phonLine);
      }
      if (phonLine.textContent !== sub.phonetic || activePhoneticWordEls.length === 0) {
        populatePhoneticLine(phonLine, sub);
        if (store.playback.videoEl) updateWordGlow(store.playback.videoEl.currentTime * 1000);
      }
    } else if (phonLine) {
      phonLine.remove();
      activePhoneticWordEls = [];
      lastPhoneticGlowWordIdx = -2;
    }

    let transLine = overlayEl.querySelector(".lt-overlay-trans");
    if (wantTrans && sub.trans) {
      if (!transLine) {
        transLine = document.createElement("div");
        transLine.className = "lt-overlay-trans lt-no-anim";
        linesEl.appendChild(transLine);
      }
      transLine.textContent = sub.trans;
    } else if (transLine) {
      transLine.remove();
    }
  }

  function useNativeFallback(sub) {
    // Check the player's own visibility after undoing our CSS for the previous cue.
    document.body?.classList.remove("lt-hide-yt-subs");
    const native = getNativeCaptionElement();
    const visible = () => native?.isConnected && native.innerText.trim() &&
      (native.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ?? native.getClientRects().length > 0);
    if (!visible()) return false;

    // Native CC may end earlier than a merged cue or disappear while paused.
    nativeObserver = new MutationObserver(() => {
      if (!visible()) render(sub);
    });
    nativeObserver.observe(native, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ["class", "style", "hidden"]
    });
    nativeObserver.observe(native.parentNode, { childList: true });
    return true;
  }

  function syncLoopVisuals() {
    if (!overlayEl) return;
    const pb = store.playback;
    const range = pb.loopRange;
    const activeIdx = pb.activeIndex;
    const isPicking = !!pb.loopPickMode;
    const isLooping = !!pb.loopCurrent;
    const isActive = isLooping || isPicking || !!range?.pendingEnd;

    overlayEl.classList.toggle("lt-loop-active", isActive);
    overlayEl.classList.toggle("lt-loop-picking", isPicking);

    if (loopRangeBtnEl) {
      loopRangeBtnEl.classList.toggle("active", isActive);
      const labelKey = isPicking
        ? (pb.loopPickMode === "end" ? "loop_pick_end_hint" : "loop_pick_start_hint")
        : (isLooping ? "loop_range_clear_hint" : "loop_range_btn_hint");
      loopRangeBtnEl.title = t(labelKey);
      loopRangeBtnEl.setAttribute("aria-label", loopRangeBtnEl.title);
      loopRangeBtnEl.setAttribute("aria-pressed", String(isActive));
    }

    if (loopCountBtnEl) {
      const maxCount = Math.max(0, Math.floor(Number(store.config.settings.loopCount) || 0));
      if (isLooping && maxCount > 0) {
        const currentPass = Math.min(maxCount, Math.max(1, pb.loopIteration + 1));
        loopCountBtnEl.textContent = `${currentPass}/${maxCount}`;
      } else {
        loopCountBtnEl.textContent = maxCount > 0 ? `${maxCount}×` : "∞";
      }
      loopCountBtnEl.classList.toggle("active", maxCount > 0 || isLooping);
      loopCountBtnEl.title = t("loop_count_cycle_hint");
      loopCountBtnEl.setAttribute("aria-label", loopCountBtnEl.title);
    }

    let markStart = -1;
    let markEnd = -1;

    if (range?.isWordRange && activeIdx >= 0) {
      if (range.pendingEnd) {
        if (activeIdx === range.startSubIndex && Number.isInteger(range.startWordIdx)) {
          markStart = range.startWordIdx;
        }
      } else {
        if (activeIdx === range.startSubIndex && Number.isInteger(range.startWordIdx)) {
          markStart = range.startWordIdx;
        }
        if (activeIdx === range.endSubIndex && Number.isInteger(range.endWordIdx)) {
          markEnd = range.endWordIdx;
        }
      }
    }

    for (let i = 0; i < activeWordEls.length; i++) {
      const el = activeWordEls[i].el;
      el.classList.toggle("lt-word-loop-start", i === markStart);
      el.classList.toggle("lt-word-loop-end", i === markEnd);
    }
  }

  function getFocusedWordIndex() {
    const focused = overlayShadow?.activeElement;
    if (!focused) return -1;
    return activeWordEls.findIndex((w) => w.el === focused);
  }

  function render(sub) {
    nativeObserver?.disconnect();
    nativeObserver = null;
    currentRenderedSub = sub || null;
    if (!overlayEl || !linesEl) return syncNativeCaptions();
    linesEl.textContent = "";
    activeWordEls = [];
    activePhoneticWordEls = [];
    lastGlowWordIdx = -2;
    lastPhoneticGlowWordIdx = -2;
    lastKaraokeAt = -Infinity;
    activeTimeline = [];

    if (!sub || !sub.text || !store.canProcess()) {
      toolsEl?.remove();
      overlayEl.style.display = "none";
      return syncNativeCaptions();
    }

    const a = store.config.appearance;
    const showPhonetic = !!a.showPhonetic && !!sub.phonetic;
    const showTrans = a.showTrans !== false && !!sub.trans;
    // Prefer native captions while the requested layer is unavailable.
    // For a user-supplied source the site's caption may be unrelated.
    const missingLayer = (a.showPhonetic || a.showTrans) && !showPhonetic && !showTrans;
    const showOrig = a.showOrig !== false || (missingLayer &&
      (["file", "lyrics", "asr"].includes(store.track.source) || !useNativeFallback(sub)));

    if (!showOrig && !showPhonetic && !showTrans) {
      toolsEl?.remove();
      overlayEl.style.display = "none";
      return syncNativeCaptions();
    }

    if (toolsEl && toolsEl.parentNode !== overlayEl) {
      overlayEl.prepend(toolsEl);
    }
    if (document.hidden) overlayEl.classList.add("lt-no-anim");
    if (overlayEl.style.display !== "flex") overlayEl.style.display = "flex";
    syncToolLabels();
    syncNativeCaptions();

    if (sub.lag != null) {
      const delay = document.createElement("small");
      delay.textContent = "Whisper · −" + (sub.lag / 1000).toFixed(1) + " s";
      linesEl.appendChild(delay);
    }
    const useGlow = sub.lag == null && (a.glowMode || "none") !== "none";
    const tokens = showOrig || (showPhonetic && useGlow) ? tokenizeSubtitleText(sub.text, store.track.currentLang) : [];
    if (useGlow) activeTimeline = buildWordTimeline(sub, tokens.filter((tk) => !tk.isSpace), a.glowSpeed);

    if (showOrig) {
      const origLine = document.createElement("div");
      origLine.className = "lt-overlay-orig";
      const frag = document.createDocumentFragment();
      let wordIdx = 0;
      tokens.forEach((tk) => {
        if (tk.isSpace) {
          frag.appendChild(document.createTextNode(tk.text));
        } else {
          const wordSpan = document.createElement("span");
          let cls = useGlow ? "lt-word lt-dim" : "lt-word";
          if (tk.isCjk) cls += " lt-word-cjk";
          wordSpan.className = cls;
          wordSpan.tabIndex = wordIdx ? -1 : 0;
          wordSpan.setAttribute("role", "button");
          wordSpan.textContent = tk.text;
          wordSpan.dataset.text = tk.text;
          wordSpan.style.setProperty("--lt-i", String(wordIdx));
          const currentWordIdx = wordIdx;
          wordSpan.addEventListener("click", (e) => {
            e.stopPropagation();
            if (suppressNextWordClick) return;
            if (store.playback.loopPickMode || e.shiftKey) {
              onSelectLoopWord?.(currentWordIdx);
              return;
            }
            onWordClick(tk.text, wordSpan.getBoundingClientRect(), sub.text);
          });
          frag.appendChild(wordSpan);
          activeWordEls.push({ el: wordSpan, ...activeTimeline[wordIdx] });
          wordIdx++;
        }
      });
      origLine.addEventListener("keydown", e => {
        if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
        const idx = activeWordEls.findIndex(w => w.el === e.target);
        if (idx < 0 || !["Enter", " ", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Enter" || e.key === " ") return e.target.click();
        const next = activeWordEls[idx + (e.key === "ArrowRight" ? 1 : -1)]?.el;
        if (!next) return;
        e.target.tabIndex = -1;
        next.tabIndex = 0;
        next.focus({ preventScroll: true });
      });
      origLine.appendChild(frag);
      linesEl.appendChild(origLine);
    }

    if (showPhonetic) {
      const phonLine = document.createElement("div");
      phonLine.className = "lt-overlay-phonetic";
      populatePhoneticLine(phonLine, sub);
      linesEl.appendChild(phonLine);
    }

    if (showTrans) {
      const transLine = document.createElement("div");
      transLine.className = "lt-overlay-trans";
      transLine.textContent = sub.trans;
      linesEl.appendChild(transLine);
    }

    syncLoopVisuals();

    if (store.playback.videoEl && (activeWordEls.length > 0 || activePhoneticWordEls.length > 0)) {
      updateWordGlow(store.playback.videoEl.currentTime * 1000);
    }
  }

  return {
    syncNativeCaptions,
    isMounted: () => !!overlayHost?.isConnected && overlayHost.parentNode === getPlayerContainer(),
    ensureOverlayHost,
    applyAppearance,
    render,
    updateTranslationOnly,
    syncLoopVisuals,
    getFocusedWordIndex,
    focusFirstWord: () => activeWordEls[0]?.el.focus({ preventScroll: true }),
    updateWordGlow,
    showToast,
    hide
  };
}
