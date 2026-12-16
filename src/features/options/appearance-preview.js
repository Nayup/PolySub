import { hexToRgbStr, mergeAppearance } from "../../core/constants.js";
import { applyEffectClasses, getGlowEffect } from "../../effects/registry.js";
import { applyRafWaveTransforms, applyWordStateClasses, clearWordTransforms } from "../../effects/animator.js";
import { createScrollablePicker } from "../ui-shared/scrollable-picker.js";

const PV_LINE_ANIM_CLASSES = ["lt-anim-slide", "lt-anim-fade", "lt-anim-cascade", "lt-anim-expand"];

export function createAppearancePreview({ store, patchAppearance, resetAppearance, showToast, t }) {
  const apMode = document.getElementById("ap-mode");
  const apOrigSize = document.getElementById("ap-orig-size");
  const apTransSize = document.getElementById("ap-trans-size");
  const apOrigColor = document.getElementById("ap-orig-color");
  const apTransColor = document.getElementById("ap-trans-color");
  const apOpacity = document.getElementById("ap-opacity");
  const apBottom = document.getElementById("ap-bottom");
  const apMaxWidth = document.getElementById("ap-max-width");
  const apGlowMode = document.getElementById("ap-glow-mode");
  const apGlowSpeed = document.getElementById("ap-glow-speed");
  const apGlowColor = document.getElementById("ap-glow-color");
  const apBoxStyle = document.getElementById("ap-box-style");
  const apLineAnim = document.getElementById("ap-line-anim");
  const glowSwatches = document.querySelectorAll(".glow-swatch");

  const pvBox = document.getElementById("preview-overlay");
  const pvOrig = document.getElementById("pv-orig");
  const pvTrans = document.getElementById("pv-trans");
  if (pvBox) pvBox.classList.add("dt-fx-surface");

  const glowPicker = createScrollablePicker(apGlowMode, { smartOpenUp: true });

  const previewWords =
    "Learning a new language opens up a whole new world of culture, stories, and connections.".split(" ");
  pvOrig.textContent = "";
  const pvWordSpans = previewWords.map((w, i) => {
    if (i > 0) pvOrig.appendChild(document.createTextNode(" "));
    const sp = document.createElement("span");
    sp.className = "lt-word";
    sp.textContent = w;
    sp.dataset.text = w;
    sp.style.setProperty("--lt-i", String(i));
    pvOrig.appendChild(sp);
    return sp;
  });

  let pvStep = 0;
  let pvStepStartAt = 0;
  let pvRafId = null;
  let pvResumeTimer = null;
  let pvLineDemoTimer = null;

  function replayPreviewLineAnim() {
    const mode = store.appearance.lineTransition || "none";
    pvBox.classList.remove(...PV_LINE_ANIM_CLASSES);
    if (mode === "none") return;
    pvBox.classList.remove("pv-paused");
    requestAnimationFrame(() => {
      if (!document.hidden && (store.appearance.lineTransition || "none") === mode) {
        pvBox.classList.add(`lt-anim-${mode}`);
      }
    });
  }

  function tickPreview() {
    pvRafId = null;
    const gm = store.appearance.glowMode || "none";
    const on = gm !== "none" && store.activeTabId === "appearance" && !document.hidden;

    if (!on) {
      if (gm === "none") {
        pvWordSpans.forEach((s) => {
          s.classList.remove("lt-dim", "lt-sung", "lt-now", "lt-near1", "lt-near2");
          s.style.removeProperty("--lt-p");
        });
        pvStep = 0;
      }
      return;
    }

    const now = performance.now();
    const stepMs = 340 / Math.max(0.5, parseFloat(store.appearance.glowSpeed) || 1.0);
    if (pvStepStartAt === 0 || now - pvStepStartAt >= stepMs) {
      if (pvStepStartAt !== 0) {
        pvStep = (pvStep + 1) % pvWordSpans.length;
        if (pvStep === 0 && (store.appearance.lineTransition || "none") !== "none") {
          replayPreviewLineAnim();
        }
      }
      pvStepStartAt = now;
      applyWordStateClasses(pvWordSpans, pvStep, gm);
    }

    if (gm === "karaoke" && pvWordSpans[pvStep]) {
      const pct = Math.max(0, Math.min(100, ((now - pvStepStartAt) / stepMs) * 100));
      pvWordSpans[pvStep].style.setProperty("--lt-p", `${pct.toFixed(1)}%`);
    }

    if (getGlowEffect(gm).usesRafMath) {
      const frac = Math.max(0, Math.min(1, (now - pvStepStartAt) / stepMs));
      applyRafWaveTransforms(pvWordSpans, pvStep, pvStep + frac, gm, store.appearance.glowSpeed, now);
    }
    pvRafId = requestAnimationFrame(tickPreview);
  }

  function syncPreviewLoopState(delayResume = false) {
    if (pvResumeTimer !== null) {
      clearTimeout(pvResumeTimer);
      pvResumeTimer = null;
    }
    if (pvLineDemoTimer !== null) {
      clearInterval(pvLineDemoTimer);
      pvLineDemoTimer = null;
    }
    const gm = store.appearance.glowMode || "none";
    const lineAnim = store.appearance.lineTransition || "none";
    const tabVisible = store.activeTabId === "appearance" && !document.hidden;
    const shouldRun = gm !== "none" && tabVisible;
    if (!shouldRun) {
      if (pvRafId !== null) {
        cancelAnimationFrame(pvRafId);
        pvRafId = null;
      }
      if (gm === "none") {
        pvWordSpans.forEach((s) => {
          s.classList.remove("lt-dim", "lt-sung", "lt-now", "lt-near1", "lt-near2");
          s.style.removeProperty("--lt-p");
          s.style.removeProperty("transform");
        });
        pvStep = 0;
        pvStepStartAt = 0;
      }
      if (tabVisible && lineAnim !== "none") {
        pvBox.classList.remove("pv-paused");
        pvLineDemoTimer = setInterval(replayPreviewLineAnim, 2400);
      } else {
        pvBox.classList.add("pv-paused");
      }
      return;
    }

    const resumeNow = () => {
      pvResumeTimer = null;
      if (document.hidden || store.activeTabId !== "appearance") return;
      pvBox.classList.remove("pv-paused");
      pvStepStartAt = performance.now();
      if (pvRafId === null) pvRafId = requestAnimationFrame(tickPreview);
    };

    if (delayResume) {
      pvBox.classList.add("pv-paused");
      pvResumeTimer = setTimeout(resumeNow, 220);
    } else {
      resumeNow();
    }
  }

  function renderPreview() {
    const a = store.appearance;
    document.getElementById("ap-orig-size-val").textContent = `${a.origSize}px`;
    document.getElementById("ap-trans-size-val").textContent = `${a.transSize}px`;
    document.getElementById("ap-opacity-val").textContent = `${a.bgOpacity}%`;
    document.getElementById("ap-bottom-val").textContent = `${a.bottomOffset}px`;
    document.getElementById("ap-width-val").textContent = `${a.maxWidth || 92}%`;
    const spVal = document.getElementById("ap-glow-speed-val");
    const spd = Math.max(0.5, Math.min(3.0, parseFloat(a.glowSpeed) || 1.0));
    if (spVal) spVal.textContent = `${spd.toFixed(1)}x`;
    pvBox.style.maxWidth = `${a.maxWidth || 92}%`;

    const op = a.bgOpacity / 100;
    pvBox.style.setProperty("--lt-op", String(op));
    pvBox.style.setProperty("--lt-orig-color", a.origColor || "#eef3fb");
    pvBox.style.setProperty("--lt-trans-color", a.transColor || "#ecd08b");
    pvBox.style.background = `rgba(14, 20, 36, ${op})`;
    pvBox.style.border = op > 0.08 ? `1px solid rgba(216, 180, 103, ${Math.min(0.48, op * 0.55)})` : "none";
    pvBox.style.bottom = `${Math.min(130, Math.max(10, Math.round(a.bottomOffset * 0.65)))}px`;

    pvOrig.style.fontSize = `${a.origSize}px`;
    pvOrig.style.color = a.origColor;
    pvOrig.style.display = a.displayMode === "trans" ? "none" : "block";

    pvTrans.style.fontSize = `${a.transSize}px`;
    pvTrans.style.color = a.transColor;
    pvTrans.style.display = a.displayMode === "orig" ? "none" : "block";

    const gm = a.glowMode || "none";
    applyEffectClasses(pvBox, a);
    if (!getGlowEffect(gm).usesRafMath) {
      clearWordTransforms(pvWordSpans);
    }

    pvBox.style.setProperty("--lt-spd", spd.toFixed(2));
    pvBox.style.setProperty("--lt-wave-dur", `${(2.8 / spd).toFixed(2)}s`);
    const gc = a.glowColor || "#7ef7d6";
    pvBox.style.setProperty("--lt-glow-color", gc);
    pvBox.style.setProperty("--lt-glow-rgb", hexToRgbStr(gc));
    glowSwatches.forEach((sw) => sw.classList.toggle("active", (sw.dataset.color || "").toLowerCase() === gc.toLowerCase()));
    syncPreviewLoopState();
  }

  function fill() {
    const a = store.appearance;
    apMode.value = a.displayMode || "both";
    apOrigSize.value = a.origSize || 22;
    apTransSize.value = a.transSize || 16;
    apOrigColor.value = a.origColor || "#eef3fb";
    apTransColor.value = a.transColor || "#ecd08b";
    apOpacity.value = a.bgOpacity ?? 82;
    apBottom.value = a.bottomOffset ?? 58;
    if (apMaxWidth) apMaxWidth.value = a.maxWidth || 92;
    if (apGlowMode) apGlowMode.value = a.glowMode === "spotify" ? "lyric" : a.glowMode || "none";
    if (apGlowSpeed) apGlowSpeed.value = a.glowSpeed || 1.0;
    if (apGlowColor) apGlowColor.value = a.glowColor || "#7ef7d6";
    if (apBoxStyle) apBoxStyle.value = a.boxStyle || "solid";
    if (apLineAnim) apLineAnim.value = a.lineTransition || "none";
    glowPicker.sync();
    renderPreview();
  }

  function onAppearanceChange(ev) {
    const resetPos = ev && ev.target === apBottom;
    const appearancePatch = {
      ...(resetPos ? { posX: null, posY: null } : {}),
      displayMode: apMode.value,
      origSize: parseInt(apOrigSize.value, 10),
      transSize: parseInt(apTransSize.value, 10),
      origColor: apOrigColor.value,
      transColor: apTransColor.value,
      bgOpacity: parseInt(apOpacity.value, 10),
      bottomOffset: parseInt(apBottom.value, 10),
      maxWidth: apMaxWidth ? parseInt(apMaxWidth.value, 10) : 92,
      glowMode: apGlowMode ? apGlowMode.value : "none",
      glowSpeed: apGlowSpeed ? parseFloat(apGlowSpeed.value) : 1.0,
      glowColor: apGlowColor ? apGlowColor.value : "#7ef7d6",
      boxStyle: apBoxStyle ? apBoxStyle.value : "solid",
      lineTransition: apLineAnim ? apLineAnim.value : "none",
      glowV2Migrated: true
    };
    store.appearance = { ...store.appearance, ...appearancePatch };
    renderPreview();
    if (ev && ev.target === apLineAnim && store.appearance.lineTransition !== "none") {
      replayPreviewLineAnim();
    }
    patchAppearance(appearancePatch).catch(() => {});
  }

  glowSwatches.forEach((sw) =>
    sw.addEventListener("click", () => {
      if (apGlowColor && sw.dataset.color) {
        apGlowColor.value = sw.dataset.color;
        onAppearanceChange();
      }
    })
  );

  [
    apMode,
    apOrigSize,
    apTransSize,
    apOrigColor,
    apTransColor,
    apOpacity,
    apBottom,
    apMaxWidth,
    apGlowMode,
    apGlowSpeed,
    apGlowColor,
    apBoxStyle,
    apLineAnim
  ].forEach((el) => {
    if (!el) return;
    el.addEventListener("input", onAppearanceChange);
    el.addEventListener("change", onAppearanceChange);
  });

  document.getElementById("ap-reset-pos")?.addEventListener("click", () => {
    store.appearance = { ...store.appearance, posX: null, posY: null };
    patchAppearance({ posX: null, posY: null }).catch(() => {});
    showToast(t("toast_pos_reset"));
  });

  document.getElementById("ap-reset")?.addEventListener("click", () => {
    store.appearance = mergeAppearance(null);
    fill();
    resetAppearance().catch(() => {});
    showToast();
  });

  document.addEventListener("visibilitychange", () => syncPreviewLoopState(!document.hidden));

  return { fill, syncPreviewLoopState, glowPicker };
}
