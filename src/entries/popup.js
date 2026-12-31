import { mountTooltips } from "../features/ui-shared/tooltips.js";
import { icon, mountIcons } from "../features/ui-shared/icons.js";
import { saveErrorKey } from "../core/save-feedback.js";
import { ensureOriginsPermission } from "../platform/permissions.js";
import { getApi } from "../platform/api.js";
import {
  getRequiredOriginsForProvider, providerConfig,
  mergeAppearance,
  mergeSettings
} from "../core/constants.js";
import { MSG } from "../core/messages.js";
import { matchShortcutKey } from "../core/shortcuts.js";
import { applyDtI18n, dtT } from "../i18n/index.js";
import {
  getStorageKeys,
  migrateGlowV2,
  onStorageChanged,
  patchAppearance,
  patchSettings,
  resetAppearance
} from "../platform/storage.js";
import { createPopupStore } from "../features/popup/popup-store.js";
import { createPlayerConnection } from "../features/popup/player-connection.js";
import { createSubtitleListView } from "../features/popup/subtitle-list-view.js";
import { populateProviders } from "../features/ui-shared/settings-fields.js";
import { createDubbingPanel } from "../features/popup/dubbing-panel.js";
import { createPanelsController } from "../features/popup/panels-controller.js";

(function initPopup() {
  mountIcons();
  mountTooltips();
  const api = getApi();
  const urlParams = new URLSearchParams(window.location.search);
  const isFloatingMode = urlParams.get("floating") === "1";
  const initialTabIdParam = parseInt(urlParams.get("tabId") || "", 10);
  if (isFloatingMode) document.documentElement.classList.add("lt-floating");

  const store = createPopupStore({ initialTabId: initialTabIdParam, isFloatingMode });

  const els = {
    btnEnable: document.getElementById("btn-enable"),
    btnAutoPause: document.getElementById("btn-autopause"),
    btnLoop: document.getElementById("btn-loop"),
    loopCountSelect: document.getElementById("loop-count-select"),
    btnPopout: document.getElementById("btn-popout"),
    btnPrev: document.getElementById("btn-prev"),
    btnReplay: document.getElementById("btn-replay"),
    btnNext: document.getElementById("btn-next"),
    trackSelect: document.getElementById("track-select"),
    btnDubbing: document.getElementById("btn-dubbing"),
    dubbingPanel: document.getElementById("dubbing-panel"),
    btnLyrics: document.getElementById("btn-lyrics"),
    lyricsPanel: document.getElementById("lyrics-panel"),
    lrcQuery: document.getElementById("lrc-query"),
    btnLrcSearch: document.getElementById("btn-lrc-search"),
    valLrcOffset: document.getElementById("val-lrc-offset"),
    btnOffM1000: document.getElementById("btn-off-m1000"),
    btnOffM500: document.getElementById("btn-off-m500"),
    btnOffReset: document.getElementById("btn-off-reset"),
    btnOffAuto: document.getElementById("btn-off-auto"),
    btnOffP500: document.getElementById("btn-off-p500"),
    btnOffP1000: document.getElementById("btn-off-p1000"),
    btnAiAsr: document.getElementById("btn-ai-asr"),
    btnOpenSrt: document.getElementById("btn-open-srt"),
    translatorSelect: document.getElementById("translator-select"),
    targetLangSelect: document.getElementById("target-lang-select"),
    btnAppearance: document.getElementById("btn-appearance"),
    btnGear: document.getElementById("btn-gear"),
    btnDownload: document.getElementById("btn-download"),
    downloadPanel: document.getElementById("download-panel"),
    dlFormat: document.getElementById("dl-format"),
    dlProgress: document.getElementById("dl-progress"),
    dlReview: document.getElementById("dl-review"),
    btnPartial: document.getElementById("btn-download-partial"),
    btnTranslateFull: document.getElementById("btn-translate-full"),
    btnDoDownload: document.getElementById("btn-do-download"),
    btnRetranslate: document.getElementById("btn-retranslate"),
    appearancePanel: document.getElementById("appearance-panel"),
    btnResetAppearance: document.getElementById("btn-reset-appearance"),
    btnResetPos: document.getElementById("btn-reset-pos"),
    statusBanner: document.getElementById("status-banner"),
    subSearchBar: document.getElementById("sub-search-bar"),
    subSearchInput: document.getElementById("sub-search-input"),
    subList: document.getElementById("sub-list"),
    appShowOrig: document.getElementById("app-show-orig"),
    appShowPhonetic: document.getElementById("app-show-phonetic"),
    appShowTrans: document.getElementById("app-show-trans"),
    appIpaAccent: document.getElementById("app-ipa-accent"),
    appOrigSize: document.getElementById("app-orig-size"),
    appPhoneticSize: document.getElementById("app-phonetic-size"),
    appTransSize: document.getElementById("app-trans-size"),
    appOrigColor: document.getElementById("app-orig-color"),
    appPhoneticColor: document.getElementById("app-phonetic-color"),
    appTransColor: document.getElementById("app-trans-color"),
    appBgOpacity: document.getElementById("app-bg-opacity"),
    appBottom: document.getElementById("app-bottom"),
    appMaxWidth: document.getElementById("app-max-width"),
    appGlowMode: document.getElementById("app-glow-mode"),
    appGlowSpeed: document.getElementById("app-glow-speed"),
    appGlowColor: document.getElementById("app-glow-color"),
    appBoxStyle: document.getElementById("app-box-style"),
    appLineAnim: document.getElementById("app-line-anim"),
    valOrigSize: document.getElementById("val-orig-size"),
    valPhoneticSize: document.getElementById("val-phonetic-size"),
    valTransSize: document.getElementById("val-trans-size"),
    valBgOpacity: document.getElementById("val-bg-opacity"),
    valBottom: document.getElementById("val-bottom"),
    valMaxWidth: document.getElementById("val-max-width"),
    valGlowSpeed: document.getElementById("val-glow-speed")
  };

  populateProviders(els.translatorSelect);
  function syncProvider() {
    document.body.classList.toggle("theme-classic", store.state.settings.theme === "classic");
    els.translatorSelect.value = store.state.settings.provider;
    els.translatorSelect.title = t("tr_" + store.state.settings.provider);
  }

  function t(key) {
    return dtT(store.state.settings.uiLang, key);
  }

  function showStatus(msg, isError = false) {
    if (!msg) {
      els.statusBanner.style.display = "none";
      return;
    }
    els.statusBanner.textContent = msg;
    els.statusBanner.className = isError ? "lt-status-error" : "lt-status-info";
    els.statusBanner.style.display = "block";
  }

  function requestOriginsIfNeeded(origins) {
    return ensureOriginsPermission(origins, api, (key) => showStatus(t(key), true));
  }

  const player = createPlayerConnection(api.tabs, store.state);

  async function sendToTab(msg) {
    const tabId = store.state.activeTabId;
    const result = await player.send(msg);
    if (tabId && tabId === store.state.activeTabId && (!result || result.disconnected)) {
      await resolveAndConnectTab(tabId, true);
      showStatus(t("status_conn_err"), true);
    } else if (result?.success === false && result.error) {
      showStatus(result.error, true);
    }
    if (msg.type === MSG.FOCUS_WORD && result?.success) {
      const tab = await api.tabs.update(tabId, { active: true });
      if (tab.windowId != null) await api.windows.update(tab.windowId, { focused: true });
      if (!isFloatingMode) window.close();
    }
    return result;
  }

  function renderPlaybackButton() {
    const { isPlaying } = store.state.pageState;
    const key = isPlaying ? "btn_pause" : "btn_play";
    if (els.btnReplay.dataset.i18nTitle !== key) {
      els.btnReplay.dataset.i18nTitle = key;
      els.btnReplay.replaceChildren(icon(isPlaying ? "pauseBars" : "play"));
    }
    els.btnReplay.setAttribute("aria-label", t(key));
  }

  let subListView = null;
  const dubbingPanel = createDubbingPanel({
    store, api, t, sendToTab, requestOriginsIfNeeded, showStatus, floating: isFloatingMode,
    onConfigChange: () => subListView?.redraw()
  });

  function syncLoopCountSelect() {
    if (!els.loopCountSelect) return;
    const count = Math.max(0, Math.floor(Number(store.state.settings.loopCount) || 0));
    const val = String(count);
    if (!Array.from(els.loopCountSelect.options).some((opt) => opt.value === val)) {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = `${count}×`;
      els.loopCountSelect.appendChild(opt);
    }
    els.loopCountSelect.value = val;
    els.loopCountSelect.classList.toggle("active", count > 0);
  }

  function renderToggleButtons() {
    dubbingPanel.render();
    const ps = store.state.pageState;
    if (!ps.isWatchPage) ps.enabled = store.state.settings.enabled !== false;
    for (const [button, state] of [[els.btnEnable, ps.enabled], [els.btnLoop, ps.loopCurrent],
      [els.btnAutoPause, ps.autoPause], [els.btnAiAsr, ps.aiAsrActive]]) {
      button?.setAttribute("aria-pressed", String(!!state));
    }
    for (const control of [els.btnEnable, els.btnLoop, els.btnAutoPause, els.btnPrev, els.btnReplay,
      els.btnNext, els.btnAiAsr, els.btnRetranslate]) {
      control.disabled = !ps.isWatchPage;
    }
    els.btnEnable.setAttribute("aria-label", t(ps.enabled ? "player_btn_on" : "player_btn_off"));
    renderPlaybackButton();
    els.btnEnable.textContent = ps.enabled ? t("btn_on") : t("btn_off");
    els.btnEnable.classList.toggle("active", ps.enabled);
    els.btnAutoPause.classList.toggle("active", ps.autoPause);
    els.btnLoop.classList.toggle("active", ps.loopCurrent);
    if (els.btnAiAsr) els.btnAiAsr.classList.toggle("active", !!ps.aiAsrActive);
    if (els.btnLyrics) {
      els.btnLyrics.classList.toggle("active", !!ps.isLrclibActive || !els.lyricsPanel.hidden);
    }
  }

  function renderTracks() {
    const ps = store.state.pageState;
    els.trackSelect.textContent = "";
    if (!ps.tracks || ps.tracks.length === 0) {
      const opt = document.createElement("option");
      const trackLabel = ps.isLrclibActive ? "lrc_panel_title" : ps.aiAsrActive ? "btn_ai_sub" :
        ps.subtitles?.length ? "active_track" : "opt_no_sub";
      opt.textContent = ps.isWatchPage ? t(trackLabel) : t(store.getSiteEmptyKeys().opt);
      els.trackSelect.appendChild(opt);
      els.trackSelect.disabled = true;
      return;
    }
    els.trackSelect.disabled = false;
    ps.tracks.forEach((tr, i) => {
      const opt = document.createElement("option");
      opt.value = i;
      opt.textContent = tr.name;
      els.trackSelect.appendChild(opt);
    });
    els.trackSelect.value = ps.currentTrackIndex;
  }

  subListView = createSubtitleListView({
    store,
    subList: els.subList,
    subSearchBar: els.subSearchBar,
    subSearchInput: els.subSearchInput,
    sendToTab,
    t
  });

  const panels = createPanelsController({
    store,
    els,
    patchAppearance: (p) => patchAppearance(p, api),
    resetAppearance: () => resetAppearance(api),
    sendToTab,
    requestOriginsIfNeeded,
    lyricsOrigins: (customQuery) => getRequiredOriginsForProvider("lyrics", {
      enableSponsorBlock: store.state.settings.enableSponsorBlock, customQuery
    }),
    showStatus,
    renderToggleButtons,
    onAppearanceUpdated: () => subListView.render(false),
    t
  });

  // Popout button
  if (els.btnPopout) {
    if (isFloatingMode) {
      els.btnPopout.style.display = "none";
    } else {
      els.btnPopout.addEventListener("click", async () => {
        const targetUrl = api.runtime.getURL(`popup.html?floating=1&tabId=${store.state.activeTabId || ""}`);
        try {
          if (api.windows?.create) {
            await api.windows.create({ url: targetUrl, type: "popup", width: 455, height: 680 });
            window.close();
            return;
          }
        } catch {}
        window.open(targetUrl, "PolySubFloating", "width=455,height=680,resizable=yes");
        window.close();
      });
    }
  }

  els.btnEnable.addEventListener("click", () => {
    store.state.pageState.enabled = !store.state.pageState.enabled;
    renderToggleButtons();
    sendToTab({ type: MSG.TOGGLE_STATE, key: "enabled", value: store.state.pageState.enabled });
  });
  els.btnAutoPause.addEventListener("click", () => {
    store.state.pageState.autoPause = !store.state.pageState.autoPause;
    renderToggleButtons();
    sendToTab({ type: MSG.TOGGLE_STATE, key: "autoPause", value: store.state.pageState.autoPause });
  });
  els.btnLoop.addEventListener("click", () => {
    store.state.pageState.loopCurrent = !store.state.pageState.loopCurrent;
    renderToggleButtons();
    sendToTab({ type: MSG.TOGGLE_STATE, key: "loopCurrent", value: store.state.pageState.loopCurrent });
  });
  els.loopCountSelect?.addEventListener("change", async () => {
    const nextCount = Math.max(0, Math.min(99, parseInt(els.loopCountSelect.value, 10) || 0));
    try {
      const next = await patchSettings({ loopCount: nextCount }, api);
      if (next) store.state.settings = mergeSettings(next);
      syncLoopCountSelect();
    } catch (err) {
      syncLoopCountSelect();
      showStatus(t(saveErrorKey(err)), true);
    }
  });
  els.btnPrev.addEventListener("click", () => sendToTab({ type: MSG.JUMP_SUB, offset: -1 }));
  els.btnReplay.addEventListener("click", () => sendToTab({ type: MSG.REPLAY_TOGGLE }));
  els.btnNext.addEventListener("click", () => sendToTab({ type: MSG.JUMP_SUB, offset: 1 }));

  window.addEventListener("keydown", (e) => {
    const ps = store.state.pageState;
    if (!ps.isWatchPage || !ps.enabled || !store.state.settings.enableShortcuts) return;
    if (e.isComposing || e.keyCode === 229 || e.ctrlKey || e.altKey || e.metaKey) return;
    const tag = document.activeElement?.tagName?.toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const sc = store.state.settings.shortcuts || {};
    if (matchShortcutKey(e, sc.prev)) {
      e.preventDefault();
      sendToTab({ type: MSG.JUMP_SUB, offset: -1 });
    } else if (matchShortcutKey(e, sc.next)) {
      e.preventDefault();
      sendToTab({ type: MSG.JUMP_SUB, offset: 1 });
    } else if (matchShortcutKey(e, sc.replay)) {
      e.preventDefault();
      sendToTab({ type: MSG.REPLAY_TOGGLE });
    } else if (matchShortcutKey(e, sc.loop)) {
      e.preventDefault();
      ps.loopCurrent = !ps.loopCurrent;
      renderToggleButtons();
      sendToTab({ type: MSG.TOGGLE_STATE, key: "loopCurrent", value: ps.loopCurrent });
    } else if (matchShortcutKey(e, sc.loopStart)) {
      e.preventDefault();
      sendToTab({ type: MSG.LOOP_MARK_BOUNDARY, which: "start" });
    } else if (matchShortcutKey(e, sc.loopEnd)) {
      e.preventDefault();
      sendToTab({ type: MSG.LOOP_MARK_BOUNDARY, which: "end" });
    }
  });

  els.trackSelect.addEventListener("change", () => {
    const index = parseInt(els.trackSelect.value, 10);
    sendToTab({ type: MSG.SELECT_TRACK, index }).then((res) => {
      if (!res?.success) renderTracks();
    });
  });

  if (els.btnAiAsr) {
    els.btnAiAsr.addEventListener("click", async () => {
      const origins = getRequiredOriginsForProvider("whisper", store.state.settings);
      if (store.state.pageState.aiAsrActive || await requestOriginsIfNeeded(origins)) {
        sendToTab({ type: MSG.TOGGLE_AI_ASR });
      }
    });
  }

  if (els.btnOpenSrt) {
    els.btnOpenSrt.addEventListener("click", () => {
      api.tabs.create({ url: api.runtime.getURL("options.html#srt") });
      window.close();
    });
  }

  els.translatorSelect.addEventListener("change", () => {
    const nextProvider = els.translatorSelect.value;
    const origins = getRequiredOriginsForProvider(nextProvider, store.state.settings);
    requestOriginsIfNeeded(origins).then(async (allowed) => {
      if (els.translatorSelect.value !== nextProvider) return;
      if (!allowed) {
        els.translatorSelect.value = store.state.settings.provider;
        return;
      }
      try {
        const next = await patchSettings({ provider: nextProvider }, api);
        if (next) store.state.settings = mergeSettings(next);
      } catch (err) {
        els.translatorSelect.value = store.state.settings.provider;
        showStatus(t(saveErrorKey(err)), true);
        return;
      }
      const key = providerConfig(store.state.settings.provider)?.keyField;
      if (key && !store.state.settings[key]) {
        api.runtime.openOptionsPage();
        window.close();
      }
    });
  });

  if (els.targetLangSelect) {
    els.targetLangSelect.addEventListener("change", async () => {
      const nextLang = els.targetLangSelect.value;
      try {
        const next = await patchSettings({ targetLang: nextLang }, api);
        if (next) store.state.settings = mergeSettings(next);
      } catch (err) {
        els.targetLangSelect.value = store.state.settings.targetLang;
        showStatus(t(saveErrorKey(err)), true);
      }
    });
  }

  document.getElementById("btn-vocab").addEventListener("click", () => {
    api.tabs.create({ url: api.runtime.getURL("options.html#vocab") });
    if (!isFloatingMode) window.close();
  });

  els.btnGear.addEventListener("click", () => {
    api.runtime.openOptionsPage();
    if (!isFloatingMode) window.close();
  });

  els.btnRetranslate.addEventListener("click", () => sendToTab({ type: MSG.RETRANSLATE }));

  onStorageChanged((changes) => {
    if (changes.ltDubbing) dubbingPanel.fill(changes.ltDubbing.newValue);
    if (changes.ltSettings?.newValue) {
      const prevUiLang = store.state.settings.uiLang;
      store.state.settings = mergeSettings(changes.ltSettings.newValue);
      if (store.state.settings.uiLang !== prevUiLang) {
        applyDtI18n(store.state.settings.uiLang || "vi");
        panels.glowPicker.sync();
        renderToggleButtons();
        renderTracks();
        subListView.redraw();
      } else if (!store.state.pageState.isWatchPage) {
        renderToggleButtons();
      }
      syncProvider();
      syncLoopCountSelect();
      if (els.targetLangSelect) els.targetLangSelect.value = store.state.settings.targetLang || "vi";
      dubbingPanel.render();
    }
    if (changes.ltAppearance?.newValue) {
      const previous = store.state.appearance;
      const next = mergeAppearance(changes.ltAppearance.newValue);
      store.state.appearance = next;
      if (!next.showPhonetic || previous.ipaAccent !== next.ipaAccent) {
        for (const sub of store.state.pageState.subtitles) sub.phonetic = "";
      }
      subListView.redraw();
      panels.fillAppearanceInputs();
    }
  }, api);

  api.runtime.onMessage.addListener((msg, sender) => {
    if (!msg || typeof msg !== "object") return;
    if (store.state.activeFrameId === null || !store.isMessageFromActiveTab(sender)) return;
    const ps = store.state.pageState;

    if (msg.type === MSG.LT_POPUP_FULL_REFRESH) ps.trackId = msg.trackId;
    if (msg.trackId != null && msg.trackId !== ps.trackId &&
        [MSG.LT_POPUP_PATCH_INDICES, MSG.LT_POPUP_SYNC, MSG.LT_POPUP_ACTIVE].includes(msg.type)) return;
    if (msg.type === MSG.LT_DUBBING_STATE) {
      ps.dubbing = msg.dubbing;
      dubbingPanel.render();
    } else if (msg.type === MSG.LT_POPUP_SPEAKERS) {
      ps.speakerSlots = msg.speakerSlots || [];
      if (store.state.dubbingConfig?.speakerMode && store.state.dubbingConfig.speakerMode !== "off") subListView.redraw();
    } else if (msg.type === MSG.LT_ENABLED_STATE) {
      ps.enabled = !!msg.enabled;
      renderToggleButtons();
    } else if (msg.type === MSG.LT_ASR_STATE) {
      ps.aiAsrActive = msg.active;
      renderToggleButtons();
      renderTracks();
    } else if (msg.type === MSG.LT_POPUP_ACTIVE) {
      subListView.highlightActive(msg.activeIndex);
    } else if (msg.type === MSG.LT_POPUP_PLAYBACK) {
      ps.isPlaying = msg.isPlaying;
      renderPlaybackButton();
    } else if (msg.type === MSG.LT_POPUP_LOOP) {
      ps.loopCurrent = !!msg.loopCurrent;
      renderToggleButtons();
    } else if (msg.type === MSG.LT_POPUP_PATCH_INDICES) {
      subListView.patchIndices(msg.indices || [], msg.translations || [], msg.phonetics || [], msg.skipped, msg.failed);
      panels.updateDownloadProgress();
    } else if (msg.type === MSG.LT_POPUP_SYNC) {
      if (msg.append) {
        if (msg.offset !== ps.subtitles.length) {
          resolveAndConnectTab(store.state.activeTabId, true);
          return;
        }
        ps.subtitles.push(...msg.append);
      } else ps.subtitles = msg.subtitles || [];
      if (!ps.tracks?.length) renderTracks();
      dubbingPanel.render();
      panels.updateDownloadProgress(true);
      ps.activeIndex = msg.activeIndex ?? -1;
      subListView.render(true);
    } else if (msg.type === MSG.LT_POPUP_STATUS) {
      showStatus(msg.statusMsg, msg.statusIsError);
    } else if (msg.type === MSG.LT_POPUP_FULL_REFRESH) {
      ps.tracks = msg.tracks || [];
      ps.currentTrackIndex = msg.currentTrackIndex || 0;
      ps.subtitles = msg.subtitles || [];
      ps.speakerSlots = msg.speakerSlots || [];
      panels.updateDownloadProgress(true);
      ps.activeIndex = msg.activeIndex ?? -1;
      ps.isLrclibActive = !!msg.isLrclibActive;
      ps.lrcOffsetMs = msg.lrcOffsetMs || 0;
      panels.updateOffsetDisplay(ps.lrcOffsetMs);
      renderToggleButtons();
      renderTracks();
      subListView.render(true);
    }
  });

  let connectionId = 0;
  async function resolveAndConnectTab(preferredTabId = null, pinned = false) {
    const id = ++connectionId;
    let targetTab = null;
    if (preferredTabId) {
      try {
        targetTab = await api.tabs.get(preferredTabId);
      } catch {
        targetTab = null;
      }
    }
    if (!targetTab && !pinned && !isFloatingMode) {
      const tabs = await api.tabs.query({ active: true, currentWindow: true });
      targetTab = tabs[0] || null;
    }
    if (!targetTab && !pinned) {
      try {
        const videoTabs = await api.tabs.query({ url: ["*://*.youtube.com/*", "*://*.bilibili.com/*"] });
        targetTab = videoTabs.find((tb) => tb.active) || videoTabs[0] || null;
      } catch {}
    }

    if (id !== connectionId) return;
    store.state.activeTabId = targetTab?.id || null;
    const tabUrl = targetTab?.url || "";
    if (tabUrl.includes("youtube.com")) store.state.currentSite = "youtube";
    else if (tabUrl.includes("bilibili.com")) store.state.currentSite = "bilibili";
    else store.state.currentSite = "other";

    const remote = await player.discover(store.state.activeTabId);
    if (id !== connectionId) return;
    if (remote) {
      store.state.pageState = remote;
      if (remote.site) store.state.currentSite = remote.site;
      if (els.lrcQuery && remote.videoTitle) els.lrcQuery.value = remote.videoTitle;
      panels.updateOffsetDisplay(remote.lrcOffsetMs || 0);
      showStatus(remote.statusMsg, remote.statusIsError);
    } else {
      showStatus("");
      store.state.pageState.isWatchPage = false;
      store.state.pageState.isPlaying = false;
      store.state.pageState.aiAsrActive = false;
      store.state.pageState.isLrclibActive = false;
      store.state.pageState.loopCurrent = false;
      store.state.pageState.autoPause = false;
      store.state.pageState.subtitles = [];
      store.state.pageState.speakerSlots = [];
      store.state.pageState.tracks = [];
      store.state.pageState.activeIndex = -1;
    }

    panels.updateDownloadProgress(true);
    renderToggleButtons();
    renderTracks();
    subListView.render(true);
  }

  if (isFloatingMode && api.tabs?.onActivated) {
    // A tab opened from the welcome screen can be activated before its URL
    // or video exists. Reuse discovery when navigation finishes or focus returns.
    const supported = url => /^https?:\/\/(?:[^/]+\.)?(?:youtube|bilibili)\.com\//i.test(url || "");
    api.tabs.onActivated.addListener(async ({ tabId }) => {
      try {
        const tab = await api.tabs.get(tabId);
        if (tab.active && supported(tab.url)) resolveAndConnectTab(tabId);
      } catch {}
    });
    api.tabs.onUpdated?.addListener((tabId, change, tab) => {
      if (change.status !== "complete" && !change.url) return;
      if (tabId === store.state.activeTabId || (tab.active && supported(tab.url))) {
        resolveAndConnectTab(tabId, true);
      }
    });
    api.tabs.onRemoved?.addListener(tabId => {
      if (tabId === store.state.activeTabId) resolveAndConnectTab(null, true);
    });
    window.addEventListener("focus", () => {
      if (!store.state.pageState.isWatchPage) resolveAndConnectTab(store.state.activeTabId);
    });
  }

  (async function init() {
    const stored = await getStorageKeys(["ltSettings", "ltAppearance", "ltDubbing"], api);
    store.state.settings = mergeSettings(stored?.ltSettings);
    dubbingPanel.fill(stored.ltDubbing);
    store.state.appearance = mergeAppearance(stored?.ltAppearance);
    if (
      stored?.ltSettings &&
      typeof stored.ltSettings.showPhonetic === "boolean" &&
      typeof stored?.ltAppearance?.showPhonetic !== "boolean"
    ) {
      store.state.appearance.showPhonetic = stored.ltSettings.showPhonetic;
    }
    if (stored?.ltAppearance?.appearanceVersion !== 3) {
      migrateGlowV2(api).catch(() => {});
    }

    applyDtI18n(store.state.settings.uiLang || "vi");
    syncProvider();
    syncLoopCountSelect();
    if (els.targetLangSelect) els.targetLangSelect.value = store.state.settings.targetLang || "vi";
    panels.fillAppearanceInputs();

    await resolveAndConnectTab(store.state.activeTabId);
  })();
})();
