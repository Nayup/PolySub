import { saveErrorKey } from "../../core/save-feedback.js";
import { deriveDisplayMode, mergeAppearance } from "../../core/constants.js";
import { MSG } from "../../core/messages.js";
import { createScrollablePicker } from "../ui-shared/scrollable-picker.js";

export function createPanelsController({
  store,
  els,
  patchAppearance,
  resetAppearance,
  sendToTab,
  requestOriginsIfNeeded,
  lyricsOrigins,
  showStatus,
  renderToggleButtons,
  onAppearanceUpdated,
  t
}) {
  const glowPicker = createScrollablePicker(els.appGlowMode, { smartOpenUp: false });

  function updateOffsetDisplay(ms) {
    const sec = (Number(ms) || 0) / 1000;
    if (els.valLrcOffset) els.valLrcOffset.textContent = (sec > 0 ? "+" : "") + sec.toFixed(1) + "s";
  }

  function fillAppearanceInputs() {
    const a = store.state.appearance;
    if (els.appShowOrig) els.appShowOrig.checked = a.showOrig !== false;
    if (els.appShowPhonetic) els.appShowPhonetic.checked = !!a.showPhonetic;
    if (els.appShowTrans) els.appShowTrans.checked = a.showTrans !== false;
    if (els.appIpaAccent) els.appIpaAccent.value = a.ipaAccent || "auto";
    els.appOrigSize.value = a.origSize || 22;
    if (els.appPhoneticSize) els.appPhoneticSize.value = a.phoneticSize || 15;
    els.appTransSize.value = a.transSize || 16;
    els.appOrigColor.value = a.origColor || "#eef3fb";
    if (els.appPhoneticColor) els.appPhoneticColor.value = a.phoneticColor || "#9de8d4";
    els.appTransColor.value = a.transColor || "#ecd08b";
    els.appBgOpacity.value = a.bgOpacity ?? 82;
    els.appBottom.value = a.bottomOffset ?? 58;
    els.appMaxWidth.value = a.maxWidth || 92;
    els.appGlowMode.value = a.glowMode === "spotify" ? "lyric" : a.glowMode || "none";
    els.appGlowSpeed.value = a.glowSpeed || 1.0;
    if (els.appGlowColor) els.appGlowColor.value = a.glowColor || "#7ef7d6";
    if (els.appBoxStyle) els.appBoxStyle.value = a.boxStyle || "solid";
    if (els.appLineAnim) els.appLineAnim.value = a.lineTransition || "none";

    els.valOrigSize.textContent = a.origSize + "px";
    if (els.valPhoneticSize) els.valPhoneticSize.textContent = (a.phoneticSize || 15) + "px";
    els.valTransSize.textContent = a.transSize + "px";
    els.valBgOpacity.textContent = (a.bgOpacity ?? 82) + "%";
    els.valBottom.textContent = (a.bottomOffset ?? 58) + "px";
    els.valMaxWidth.textContent = (a.maxWidth || 92) + "%";
    els.valGlowSpeed.textContent = Number(a.glowSpeed || 1.0).toFixed(1) + "x";
    glowPicker.sync();
  }

  function readAndBroadcastAppearance(ev) {
    // Prevent hiding all 3 subtitle layers simultaneously
    if (
      els.appShowOrig &&
      els.appShowPhonetic &&
      els.appShowTrans &&
      !els.appShowOrig.checked &&
      !els.appShowPhonetic.checked &&
      !els.appShowTrans.checked &&
      ev?.target &&
      ev.target.type === "checkbox"
    ) {
      ev.target.checked = true;
    }

    const prevPhonetic = !!store.state.appearance.showPhonetic;
    const showOrig = els.appShowOrig ? els.appShowOrig.checked : true;
    const showPhonetic = els.appShowPhonetic ? els.appShowPhonetic.checked : false;
    const showTrans = els.appShowTrans ? els.appShowTrans.checked : true;
    const resetPos = ev && ev.target === els.appBottom;
    const appearancePatch = {
      ...(resetPos ? { posX: null, posY: null } : {}),
      displayMode: deriveDisplayMode(showOrig, showTrans),
      showOrig,
      showPhonetic,
      showTrans,
      ipaAccent: els.appIpaAccent ? els.appIpaAccent.value : "auto",
      origSize: parseInt(els.appOrigSize.value, 10),
      phoneticSize: els.appPhoneticSize ? parseInt(els.appPhoneticSize.value, 10) : 15,
      transSize: parseInt(els.appTransSize.value, 10),
      origColor: els.appOrigColor.value,
      phoneticColor: els.appPhoneticColor ? els.appPhoneticColor.value : "#9de8d4",
      transColor: els.appTransColor.value,
      bgOpacity: parseInt(els.appBgOpacity.value, 10),
      bottomOffset: parseInt(els.appBottom.value, 10),
      maxWidth: parseInt(els.appMaxWidth.value, 10),
      glowMode: els.appGlowMode.value,
      glowSpeed: parseFloat(els.appGlowSpeed.value),
      glowColor: els.appGlowColor ? els.appGlowColor.value : "#7ef7d6",
      boxStyle: els.appBoxStyle ? els.appBoxStyle.value : "solid",
      lineTransition: els.appLineAnim ? els.appLineAnim.value : "none",
      glowV2Migrated: true
    };
    store.state.appearance = { ...store.state.appearance, ...appearancePatch };
    els.valOrigSize.textContent = store.state.appearance.origSize + "px";
    if (els.valPhoneticSize) els.valPhoneticSize.textContent = store.state.appearance.phoneticSize + "px";
    els.valTransSize.textContent = store.state.appearance.transSize + "px";
    els.valBgOpacity.textContent = store.state.appearance.bgOpacity + "%";
    els.valBottom.textContent = store.state.appearance.bottomOffset + "px";
    els.valMaxWidth.textContent = store.state.appearance.maxWidth + "%";
    els.valGlowSpeed.textContent = store.state.appearance.glowSpeed.toFixed(1) + "x";

    patchAppearance(appearancePatch).catch((err) => showStatus(t(saveErrorKey(err)), true));
    if (prevPhonetic !== showPhonetic && typeof onAppearanceUpdated === "function") {
      onAppearanceUpdated();
    }
  }

  function closeAllPanelsExcept(keepPanel) {
    if (els.lyricsPanel && keepPanel !== els.lyricsPanel) els.lyricsPanel.style.display = "none";
    if (els.appearancePanel && keepPanel !== els.appearancePanel) {
      els.appearancePanel.style.display = "none";
      els.btnAppearance.classList.remove("active");
    }
    if (els.downloadPanel && keepPanel !== els.downloadPanel) {
      els.downloadPanel.style.display = "none";
      els.btnDownload.classList.remove("active");
    }
  }

  async function triggerLrclibFetch(customQuery = "") {
    if (!store.state.pageState.isWatchPage) {
      showStatus(t(store.getSiteEmptyKeys().msg), true);
      return;
    }
    if (els.btnLrcSearch?.disabled || !await requestOriginsIfNeeded(lyricsOrigins(customQuery))) return;
    if (els.btnLrcSearch) els.btnLrcSearch.disabled = true;
    showStatus(t("status_lrc_searching"), false);
    const res = await sendToTab({ type: MSG.LOAD_LRCLIB, customQuery });
    if (els.btnLrcSearch) els.btnLrcSearch.disabled = false;
    if (res?.success) {
      store.state.pageState.isLrclibActive = true;
      store.state.pageState.lrcOffsetMs = res.lrcOffsetMs || 0;
      updateOffsetDisplay(store.state.pageState.lrcOffsetMs);
      if (els.lrcQuery && !customQuery && res.artistName && res.trackName) {
        els.lrcQuery.value = `${res.artistName} - ${res.trackName}`;
      }
      renderToggleButtons();
    } else if (res?.error) {
      showStatus(res.error, true);
    }
  }

  async function shiftOffset(deltaMs, reset = false) {
    const res = await sendToTab({ type: MSG.SHIFT_SUB_OFFSET, deltaMs, reset });
    if (res?.success) {
      store.state.pageState.lrcOffsetMs = res.lrcOffsetMs || 0;
      updateOffsetDisplay(store.state.pageState.lrcOffsetMs);
    }
  }

  [
    els.appShowOrig,
    els.appShowPhonetic,
    els.appShowTrans,
    els.appIpaAccent,
    els.appOrigSize,
    els.appPhoneticSize,
    els.appTransSize,
    els.appOrigColor,
    els.appPhoneticColor,
    els.appTransColor,
    els.appBgOpacity,
    els.appBottom,
    els.appMaxWidth,
    els.appGlowMode,
    els.appGlowSpeed,
    els.appGlowColor,
    els.appBoxStyle,
    els.appLineAnim
  ].forEach((el) => {
    if (!el) return;
    if (el.type !== "checkbox") el.addEventListener("input", readAndBroadcastAppearance);
    el.addEventListener("change", readAndBroadcastAppearance);
  });

  if (els.btnResetPos) {
    els.btnResetPos.addEventListener("click", () => {
      patchAppearance({ posX: null, posY: null }).catch((err) => showStatus(t(saveErrorKey(err)), true));
    });
  }

  els.btnResetAppearance.addEventListener("click", () => {
    resetAppearance().then((saved) => {
      store.state.appearance = mergeAppearance(saved);
      fillAppearanceInputs();
      onAppearanceUpdated?.();
    }).catch((err) => showStatus(t(saveErrorKey(err)), true));
  });

  if (els.btnLyrics && els.lyricsPanel) {
    els.btnLyrics.addEventListener("click", () => {
      const show = els.lyricsPanel.style.display === "none";
      closeAllPanelsExcept(show ? els.lyricsPanel : null);
      els.lyricsPanel.style.display = show ? "block" : "none";
      if (show) {
        if (els.lrcQuery && !els.lrcQuery.value && store.state.pageState.videoTitle) {
          els.lrcQuery.value = store.state.pageState.videoTitle;
        }
        updateOffsetDisplay(store.state.pageState.lrcOffsetMs || 0);
        if (!store.state.pageState.isLrclibActive && store.state.pageState.isWatchPage) triggerLrclibFetch("");
      }
      renderToggleButtons();
    });
  }

  if (els.btnLrcSearch && els.lrcQuery) {
    els.btnLrcSearch.addEventListener("click", () => {
      triggerLrclibFetch(els.lrcQuery.value.trim());
    });
    els.lrcQuery.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        triggerLrclibFetch(els.lrcQuery.value.trim());
      }
    });
  }

  if (els.btnOffM1000) els.btnOffM1000.addEventListener("click", () => shiftOffset(-1000));
  if (els.btnOffM500) els.btnOffM500.addEventListener("click", () => shiftOffset(-500));
  if (els.btnOffReset) els.btnOffReset.addEventListener("click", () => shiftOffset(0, true));
  if (els.btnOffP500) els.btnOffP500.addEventListener("click", () => shiftOffset(500));
  if (els.btnOffP1000) els.btnOffP1000.addEventListener("click", () => shiftOffset(1000));

  els.btnAppearance.addEventListener("click", () => {
    const show = els.appearancePanel.style.display === "none";
    closeAllPanelsExcept(show ? els.appearancePanel : null);
    els.appearancePanel.style.display = show ? "block" : "none";
    els.btnAppearance.classList.toggle("active", show);
    renderToggleButtons();
  });

  if (els.btnDownload) {
    els.btnDownload.addEventListener("click", () => {
      const show = els.downloadPanel.style.display === "none";
      closeAllPanelsExcept(show ? els.downloadPanel : null);
      els.downloadPanel.style.display = show ? "block" : "none";
      els.btnDownload.classList.toggle("active", show);
      renderToggleButtons();
    });
  }

  if (els.btnTranslateFull) {
    els.btnTranslateFull.addEventListener("click", () => sendToTab({ type: MSG.TRANSLATE_FULL_VIDEO }));
  }

  if (els.btnDoDownload) {
    els.btnDoDownload.addEventListener("click", async () => {
      if (!store.state.pageState.subtitles || store.state.pageState.subtitles.length === 0) {
        showStatus(t("msg_no_sub"), true);
        return;
      }
      const res = await sendToTab({ type: MSG.DOWNLOAD_SUBS, format: els.dlFormat.value });
      if (res?.success) {
        els.downloadPanel.style.display = "none";
        els.btnDownload.classList.remove("active");
      }
    });
  }

  return {
    glowPicker,
    fillAppearanceInputs,
    updateOffsetDisplay
  };
}
