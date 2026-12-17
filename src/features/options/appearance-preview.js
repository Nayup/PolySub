import { saveErrorKey } from "../../core/save-feedback.js";
import { deriveDisplayMode, hexToRgbStr, mergeAppearance } from "../../core/constants.js";
import { tokenizeSubtitleText } from "../../core/parsers/tokenizer.js";
import { applyEffectClasses, getGlowEffect } from "../../effects/registry.js";
import { applyRafWaveTransforms, applyWordStateClasses, clearWordTransforms } from "../../effects/animator.js";
import { createScrollablePicker } from "../ui-shared/scrollable-picker.js";

const PV_LINE_ANIM_CLASSES = ["lt-anim-slide", "lt-anim-fade", "lt-anim-cascade", "lt-anim-expand"];
const PV_SAMPLE_EN = {
  orig: "Learning a new language opens up a whole new world of culture, stories, and connections.",
  lang: "en",
  phonetic: "",
  trans: "Học một ngôn ngữ mới sẽ mở ra cả một thế giới mới đầy văn hóa, câu chuyện và kết nối."
};
const PV_SAMPLE_ZH = {
  orig: "学习一门新语言能打开全新的文化与故事世界。",
  lang: "zh-CN",
  phonetic: "Xuéxí yīmén xīn yǔyán néng dǎkāi quánxīn de wénhuà yǔ gùshì shìjiè.",
  trans: "Học một ngôn ngữ mới sẽ mở ra cả một thế giới văn hóa và câu chuyện mới."
};

export function createAppearancePreview({ store, patchAppearance, resetAppearance, showToast, t }) {
  const apShowOrig = document.getElementById("ap-show-orig");
  const apShowPhonetic = document.getElementById("ap-show-phonetic");
  const apShowTrans = document.getElementById("ap-show-trans");
  const apIpaAccent = document.getElementById("ap-ipa-accent");
  const apOrigSize = document.getElementById("ap-orig-size");
  const apPhoneticSize = document.getElementById("ap-phonetic-size");
  const apTransSize = document.getElementById("ap-trans-size");
  const apOrigColor = document.getElementById("ap-orig-color");
  const apPhoneticColor = document.getElementById("ap-phonetic-color");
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
  const pvPhonetic = document.getElementById("pv-phonetic");
  const pvTrans = document.getElementById("pv-trans");
  if (pvBox) pvBox.classList.add("dt-fx-surface");

  const glowPicker = createScrollablePicker(apGlowMode, { smartOpenUp: true });

  let pvWordSpans = [];
  let pvPhoneticSpans = [];
  let currentPreviewMode = "";
  let pvStep = 0;
  let pvStepStartAt = 0;
  let pvRafId = null;
  let pvResumeTimer = null;
  let pvLineDemoTimer = null;

  function setPreviewSample(usePhoneticSample) {
    const nextMode = usePhoneticSample ? "zh" : "en";
    if (currentPreviewMode === nextMode && pvWordSpans.length > 0) return;
    currentPreviewMode = nextMode;
    const sample = usePhoneticSample ? PV_SAMPLE_ZH : PV_SAMPLE_EN;

    pvOrig.textContent = "";
    const tokens = tokenizeSubtitleText(sample.orig, sample.lang);
    const spans = [];
    let wordIdx = 0;
    tokens.forEach((tk) => {
      if (tk.isSpace) {
        pvOrig.appendChild(document.createTextNode(tk.text));
      } else {
        const sp = document.createElement("span");
        sp.className = tk.isCjk ? "lt-word lt-word-cjk" : "lt-word";
        sp.textContent = tk.text;
        sp.dataset.text = tk.text;
        sp.style.setProperty("--lt-i", String(wordIdx++));
        pvOrig.appendChild(sp);
        spans.push(sp);
      }
    });
    pvWordSpans = spans;
    pvPhoneticSpans = [];
    pvStep = 0;
    pvStepStartAt = 0;
    if (pvPhonetic) {
      pvPhonetic.textContent = "";
      const pParts = String(sample.phonetic || "").match(/(\s+|\S+)/g) || [];
      let pIdx = 0;
      pParts.forEach((part) => {
        if (/^\s+$/.test(part)) {
          pvPhonetic.appendChild(document.createTextNode(part));
        } else {
          const sp = document.createElement("span");
          sp.className = "lt-word lt-phonetic-word";
          sp.textContent = part;
          sp.dataset.text = part;
          sp.style.setProperty("--lt-i", String(pIdx++));
          pvPhonetic.appendChild(sp);
          pvPhoneticSpans.push(sp);
        }
      });
    }
    if (pvTrans) pvTrans.textContent = sample.trans;
  }

  setPreviewSample(false);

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
        [...pvWordSpans, ...pvPhoneticSpans].forEach((s) => {
          s.classList.remove("lt-dim", "lt-sung", "lt-now", "lt-near1", "lt-near2");
          s.style.removeProperty("--lt-p");
        });
        pvStep = 0;
      }
      return;
    }

    const now = performance.now();
    const stepMs = 340 / Math.max(0.5, parseFloat(store.appearance.glowSpeed) || 1.0);
    const phonStep =
      pvPhoneticSpans.length > 0 && pvWordSpans.length > 0
        ? Math.min(pvPhoneticSpans.length - 1, Math.floor((pvStep * pvPhoneticSpans.length) / pvWordSpans.length))
        : -1;
    if (pvStepStartAt === 0 || now - pvStepStartAt >= stepMs) {
      if (pvStepStartAt !== 0) {
        pvStep = (pvStep + 1) % pvWordSpans.length;
        if (pvStep === 0 && (store.appearance.lineTransition || "none") !== "none") {
          replayPreviewLineAnim();
        }
      }
      pvStepStartAt = now;
      applyWordStateClasses(pvWordSpans, pvStep, gm);
      if (pvPhoneticSpans.length > 0) {
        const nextPhonStep = Math.min(
          pvPhoneticSpans.length - 1,
          Math.floor((pvStep * pvPhoneticSpans.length) / Math.max(1, pvWordSpans.length))
        );
        applyWordStateClasses(pvPhoneticSpans, nextPhonStep, gm);
      }
    }

    if (gm === "karaoke" && pvWordSpans[pvStep]) {
      const pct = Math.max(0, Math.min(100, ((now - pvStepStartAt) / stepMs) * 100));
      pvWordSpans[pvStep].style.setProperty("--lt-p", `${pct.toFixed(1)}%`);
      if (phonStep >= 0 && pvPhoneticSpans[phonStep]) {
        pvPhoneticSpans[phonStep].style.setProperty("--lt-p", `${pct.toFixed(1)}%`);
      }
    }

    if (getGlowEffect(gm).usesRafMath) {
      const frac = Math.max(0, Math.min(1, (now - pvStepStartAt) / stepMs));
      applyRafWaveTransforms(pvWordSpans, pvStep, pvStep + frac, gm, store.appearance.glowSpeed, now);
      if (pvPhoneticSpans.length > 0 && phonStep >= 0) {
        applyRafWaveTransforms(pvPhoneticSpans, phonStep, phonStep + frac, gm, store.appearance.glowSpeed, now);
      }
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
        [...pvWordSpans, ...pvPhoneticSpans].forEach((s) => {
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
    const showOrig = a.showOrig !== false;
    const showPhonetic = !!a.showPhonetic;
    const showTrans = a.showTrans !== false;

    setPreviewSample(showPhonetic);

    document.getElementById("ap-orig-size-val").textContent = `${a.origSize}px`;
    const phVal = document.getElementById("ap-phonetic-size-val");
    if (phVal) phVal.textContent = `${a.phoneticSize || 15}px`;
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
    pvBox.style.setProperty("--lt-phonetic-color", a.phoneticColor || "#9de8d4");
    pvBox.style.setProperty("--lt-trans-color", a.transColor || "#ecd08b");
    pvBox.style.background = `rgba(14, 20, 36, ${op})`;
    pvBox.style.border = op > 0.08 ? `1px solid rgba(216, 180, 103, ${Math.min(0.48, op * 0.55)})` : "none";
    pvBox.style.bottom = `${Math.min(130, Math.max(10, Math.round(a.bottomOffset * 0.65)))}px`;

    pvOrig.style.fontSize = `${a.origSize}px`;
    pvOrig.style.color = a.origColor;
    pvOrig.style.display = showOrig ? "block" : "none";

    if (pvPhonetic) {
      pvPhonetic.style.fontSize = `${a.phoneticSize || 15}px`;
      pvPhonetic.style.color = a.phoneticColor || "#9de8d4";
      pvPhonetic.style.display = showPhonetic ? "block" : "none";
    }

    pvTrans.style.fontSize = `${a.transSize}px`;
    pvTrans.style.color = a.transColor;
    pvTrans.style.display = showTrans ? "block" : "none";

    const gm = a.glowMode || "none";
    applyEffectClasses(pvBox, a);
    if (!getGlowEffect(gm).usesRafMath) {
      clearWordTransforms(pvWordSpans);
      clearWordTransforms(pvPhoneticSpans);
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
    if (apShowOrig) apShowOrig.checked = a.showOrig !== false;
    if (apShowPhonetic) apShowPhonetic.checked = !!a.showPhonetic;
    if (apShowTrans) apShowTrans.checked = a.showTrans !== false;
    if (apIpaAccent) apIpaAccent.value = a.ipaAccent || "auto";
    apOrigSize.value = a.origSize || 22;
    if (apPhoneticSize) apPhoneticSize.value = a.phoneticSize || 15;
    apTransSize.value = a.transSize || 16;
    apOrigColor.value = a.origColor || "#eef3fb";
    if (apPhoneticColor) apPhoneticColor.value = a.phoneticColor || "#9de8d4";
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
    // Prevent hiding all 3 subtitle layers simultaneously
    if (
      apShowOrig &&
      apShowPhonetic &&
      apShowTrans &&
      !apShowOrig.checked &&
      !apShowPhonetic.checked &&
      !apShowTrans.checked &&
      ev?.target &&
      ev.target.type === "checkbox"
    ) {
      ev.target.checked = true;
    }

    const showOrig = apShowOrig ? apShowOrig.checked : true;
    const showPhonetic = apShowPhonetic ? apShowPhonetic.checked : false;
    const showTrans = apShowTrans ? apShowTrans.checked : true;
    const resetPos = ev && ev.target === apBottom;
    const appearancePatch = {
      ...(resetPos ? { posX: null, posY: null } : {}),
      displayMode: deriveDisplayMode(showOrig, showTrans),
      showOrig,
      showPhonetic,
      showTrans,
      ipaAccent: apIpaAccent ? apIpaAccent.value : "auto",
      origSize: parseInt(apOrigSize.value, 10),
      phoneticSize: apPhoneticSize ? parseInt(apPhoneticSize.value, 10) : 15,
      transSize: parseInt(apTransSize.value, 10),
      origColor: apOrigColor.value,
      phoneticColor: apPhoneticColor ? apPhoneticColor.value : "#9de8d4",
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
    patchAppearance(appearancePatch).catch((err) => showToast(t(saveErrorKey(err))));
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
    apShowOrig,
    apShowPhonetic,
    apShowTrans,
    apIpaAccent,
    apOrigSize,
    apPhoneticSize,
    apTransSize,
    apOrigColor,
    apPhoneticColor,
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
    if (el.type !== "checkbox") el.addEventListener("input", onAppearanceChange);
    el.addEventListener("change", onAppearanceChange);
  });

  document.getElementById("ap-reset-pos")?.addEventListener("click", () => {
    patchAppearance({ posX: null, posY: null }).then(() => showToast(t("toast_pos_reset")))
      .catch((err) => showToast(t(saveErrorKey(err))));
  });

  document.getElementById("ap-reset")?.addEventListener("click", () => {
    resetAppearance().then((saved) => {
      store.appearance = mergeAppearance(saved);
      fill();
      showToast();
    }).catch((err) => showToast(t(saveErrorKey(err))));
  });

  document.addEventListener("visibilitychange", () => syncPreviewLoopState(!document.hidden));

  return { fill, syncPreviewLoopState, glowPicker };
}
