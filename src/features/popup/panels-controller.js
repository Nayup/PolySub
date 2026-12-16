import { mergeAppearance } from "../../core/constants.js";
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
  t
}) {
  const glowPicker = createScrollablePicker(els.appGlowMode, { smartOpenUp: false });

  function updateOffsetDisplay(ms) {
    const sec = (Number(ms) || 0) / 1000;
    if (els.valLrcOffset) els.valLrcOffset.textContent = (sec > 0 ? "+" : "") + sec.toFixed(1) + "s";
  }

  function fillAppearanceInputs() {
    const a = store.state.appearance;
    els.appDisplayMode.value = a.displayMode || "both";
    els.appOrigSize.value = a.origSize || 22;
    els.appTransSize.value = a.transSize || 16;
    els.appOrigColor.value = a.origColor || "#eef3fb";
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
    els.valTransSize.textContent = a.transSize + "px";
    els.valBgOpacity.textContent = (a.bgOpacity ?? 82) + "%";
    els.valBottom.textContent = (a.bottomOffset ?? 58) + "px";
    els.valMaxWidth.textContent = (a.maxWidth || 92) + "%";
    els.valGlowSpeed.textContent = Number(a.glowSpeed || 1.0).toFixed(1) + "x";
    glowPicker.sync();
  }

  function readAndBroadcastAppearance(ev) {
    const resetPos = ev && ev.target === els.appBottom;
    const appearancePatch = {
      ...(resetPos ? { posX: null, posY: null } : {}),
      displayMode: els.appDisplayMode.value,
      origSize: parseInt(els.appOrigSize.value, 10),
      transSize: parseInt(els.appTransSize.value, 10),
      origColor: els.appOrigColor.value,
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
    els.valTransSize.textContent = store.state.appearance.transSize + "px";
    els.valBgOpacity.textContent = store.state.appearance.bgOpacity + "%";
    els.valBottom.textContent = store.state.appearance.bottomOffset + "px";
    els.valMaxWidth.textContent = store.state.appearance.maxWidth + "%";
    els.valGlowSpeed.textContent = store.state.appearance.glowSpeed.toFixed(1) + "x";

    patchAppearance(appearancePatch).catch(() => {});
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
    els.appDisplayMode,
    els.appOrigSize,
    els.appTransSize,
    els.appOrigColor,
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
    el.addEventListener("input", readAndBroadcastAppearance);
    el.addEventListener("change", readAndBroadcastAppearance);
  });

  if (els.btnResetPos) {
    els.btnResetPos.addEventListener("click", () => {
      store.state.appearance = { ...store.state.appearance, posX: null, posY: null };
      patchAppearance({ posX: null, posY: null }).catch(() => {});
    });
  }

  els.btnResetAppearance.addEventListener("click", () => {
    store.state.appearance = mergeAppearance(null);
    fillAppearanceInputs();
    resetAppearance().catch(() => {});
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
        requestOriginsIfNeeded(lyricsOrigins).then(() => {
          if (!store.state.pageState.isLrclibActive && store.state.pageState.isWatchPage) triggerLrclibFetch("");
        });
      }
      renderToggleButtons();
    });
  }

  if (els.btnLrcSearch && els.lrcQuery) {
    els.btnLrcSearch.addEventListener("click", () => {
      requestOriginsIfNeeded(lyricsOrigins).then(() => triggerLrclibFetch(els.lrcQuery.value.trim()));
    });
    els.lrcQuery.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        requestOriginsIfNeeded(lyricsOrigins).then(() => triggerLrclibFetch(els.lrcQuery.value.trim()));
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
