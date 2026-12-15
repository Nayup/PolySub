(function () {
  const api = typeof browser !== "undefined" ? browser : chrome;
  const Shared = globalThis.DuazShared || {};
  const {
    DEFAULT_SETTINGS,
    DEFAULT_APPEARANCE,
    OPTIONAL_PROVIDER_ORIGINS,
    getRequiredOriginsForProvider,
    mergeSettings,
    mergeAppearance,
    matchShortcutKey
  } = Shared;

  const urlParams = new URLSearchParams(window.location.search);
  const isFloatingMode = urlParams.get("floating") === "1";
  const initialTabIdParam = parseInt(urlParams.get("tabId") || "", 10);
  if (isFloatingMode) document.documentElement.classList.add("lt-floating");

  let settings = mergeSettings(DEFAULT_SETTINGS);
  let appearance = mergeAppearance(DEFAULT_APPEARANCE);
  let activeTabId = Number.isFinite(initialTabIdParam) && initialTabIdParam > 0 ? initialTabIdParam : null;
  let currentSite = "other";
  let subSearchQuery = "";
  let renderWindowStart = 0;
  let renderWindowEnd = 120;

  function getSiteEmptyKeys() {
    if (currentSite === "youtube") return { opt: "opt_not_yt_only", msg: "msg_open_yt_only" };
    if (currentSite === "bilibili") return { opt: "opt_not_bili", msg: "msg_open_bili" };
    return { opt: "opt_not_yt", msg: "msg_open_yt" };
  }

  let pageState = {
    isWatchPage: false,
    enabled: true,
    autoPause: false,
    loopCurrent: false,
    aiAsrActive: false,
    isLrclibActive: false,
    lrcOffsetMs: 0,
    videoTitle: "",
    tracks: [],
    currentTrackIndex: 0,
    subtitles: [],
    activeIndex: -1
  };

  const btnEnable = document.getElementById("btn-enable");
  const btnAutoPause = document.getElementById("btn-autopause");
  const btnLoop = document.getElementById("btn-loop");
  const btnPopout = document.getElementById("btn-popout");
  if (btnPopout) {
    if (isFloatingMode) {
      btnPopout.style.display = "none";
    } else {
      btnPopout.addEventListener("click", async () => {
        const targetUrl = api.runtime.getURL(`popup.html?floating=1&tabId=${activeTabId || ""}`);
        try {
          if (api.windows?.create) {
            await api.windows.create({ url: targetUrl, type: "popup", width: 455, height: 680 });
            window.close();
            return;
          }
        } catch {}
        window.open(targetUrl, "DuazTubeFloating", "width=455,height=680,resizable=yes");
        window.close();
      });
    }
  }
  const btnPrev = document.getElementById("btn-prev");
  const btnReplay = document.getElementById("btn-replay");
  const btnNext = document.getElementById("btn-next");
  const trackSelect = document.getElementById("track-select");
  const btnLyrics = document.getElementById("btn-lyrics");
  const lyricsPanel = document.getElementById("lyrics-panel");
  const lrcQuery = document.getElementById("lrc-query");
  const btnLrcSearch = document.getElementById("btn-lrc-search");
  const valLrcOffset = document.getElementById("val-lrc-offset");
  const btnOffM1000 = document.getElementById("btn-off-m1000");
  const btnOffM500 = document.getElementById("btn-off-m500");
  const btnOffReset = document.getElementById("btn-off-reset");
  const btnOffP500 = document.getElementById("btn-off-p500");
  const btnOffP1000 = document.getElementById("btn-off-p1000");
  const btnAiAsr = document.getElementById("btn-ai-asr");
  const btnOpenSrt = document.getElementById("btn-open-srt");
  const translatorSelect = document.getElementById("translator-select");
  const targetLangSelect = document.getElementById("target-lang-select");
  const btnAppearance = document.getElementById("btn-appearance");
  const btnGear = document.getElementById("btn-gear");
  const btnDownload = document.getElementById("btn-download");
  const downloadPanel = document.getElementById("download-panel");
  const dlFormat = document.getElementById("dl-format");
  const btnTranslateFull = document.getElementById("btn-translate-full");
  const btnDoDownload = document.getElementById("btn-do-download");
  const btnRetranslate = document.getElementById("btn-retranslate");
  const appearancePanel = document.getElementById("appearance-panel");
  const btnResetAppearance = document.getElementById("btn-reset-appearance");
  const btnResetPos = document.getElementById("btn-reset-pos");
  const statusBanner = document.getElementById("status-banner");
  const subSearchBar = document.getElementById("sub-search-bar");
  const subSearchInput = document.getElementById("sub-search-input");
  const subList = document.getElementById("sub-list");

  const appDisplayMode = document.getElementById("app-display-mode");
  const appOrigSize = document.getElementById("app-orig-size");
  const appTransSize = document.getElementById("app-trans-size");
  const appOrigColor = document.getElementById("app-orig-color");
  const appTransColor = document.getElementById("app-trans-color");
  const appBgOpacity = document.getElementById("app-bg-opacity");
  const appBottom = document.getElementById("app-bottom");
  const appMaxWidth = document.getElementById("app-max-width");
  const appGlowMode = document.getElementById("app-glow-mode");
  const appGlowSpeed = document.getElementById("app-glow-speed");
  const appGlowColor = document.getElementById("app-glow-color");
  const appBoxStyle = document.getElementById("app-box-style");
  const appLineAnim = document.getElementById("app-line-anim");

  const valOrigSize = document.getElementById("val-orig-size");
  const valTransSize = document.getElementById("val-trans-size");
  const valBgOpacity = document.getElementById("val-bg-opacity");
  const valBottom = document.getElementById("val-bottom");
  const valMaxWidth = document.getElementById("val-max-width");
  const valGlowSpeed = document.getElementById("val-glow-speed");

  function createScrollablePicker(selectEl) {
    if (!selectEl || !selectEl.parentNode) return { sync: () => {}, close: () => {} };
    selectEl.classList.add("dt-native-select-hidden");

    const wrap = document.createElement("div");
    wrap.className = "dt-picker";
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "dt-picker-trigger";
    const labelSpan = document.createElement("span");
    labelSpan.className = "dt-picker-label";
    const caret = document.createElement("span");
    caret.className = "dt-picker-caret";
    caret.textContent = "▾";
    trigger.append(labelSpan, caret);

    const menu = document.createElement("div");
    menu.className = "dt-picker-menu";
    wrap.append(trigger, menu);
    selectEl.parentNode.insertBefore(wrap, selectEl.nextSibling);

    function close() {
      wrap.classList.remove("open");
    }

    function sync() {
      const opts = Array.from(selectEl.options);
      const curVal = selectEl.value;
      const curOpt = opts.find((o) => o.value === curVal) || opts[0];
      labelSpan.textContent = curOpt ? curOpt.textContent : "";
      menu.textContent = "";
      opts.forEach((opt) => {
        const item = document.createElement("button");
        item.type = "button";
        const isActive = opt.value === curVal;
        item.className = "dt-picker-item" + (isActive ? " active" : "");
        const txt = document.createElement("span");
        txt.textContent = opt.textContent;
        item.appendChild(txt);
        if (isActive) {
          const ck = document.createElement("span");
          ck.className = "dt-picker-check";
          ck.textContent = "✓";
          item.appendChild(ck);
        }
        item.addEventListener("click", (e) => {
          e.stopPropagation();
          selectEl.value = opt.value;
          sync();
          close();
          selectEl.dispatchEvent(new Event("change", { bubbles: true }));
        });
        menu.appendChild(item);
      });
    }

    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = !wrap.classList.contains("open");
      if (willOpen) {
        sync();
        wrap.classList.add("open");
        requestAnimationFrame(() => {
          menu.scrollIntoView({ block: "nearest" });
          menu.querySelector(".dt-picker-item.active")?.scrollIntoView({ block: "nearest" });
        });
      } else {
        close();
      }
    });

    document.addEventListener("click", (e) => {
      if (!wrap.contains(e.target)) close();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close();
    });

    sync();
    return { sync, close };
  }

  const glowPicker = createScrollablePicker(appGlowMode);

  function t(key) {
    return window.dtT(settings.uiLang, key);
  }

  async function requestOriginsIfNeeded(origins) {
    if (!origins || origins.length === 0 || !api.permissions?.request) return true;
    try {
      const granted = await api.permissions.request({ origins });
      if (!granted) showStatus(t("perm_denied_hint"), true);
      return !!granted;
    } catch {
      return true;
    }
  }

  async function sendToTab(msg) {
    if (!activeTabId) return null;
    try {
      const topRes = await api.tabs.sendMessage(activeTabId, msg, { frameId: 0 });
      if (topRes && (msg.type !== "GET_STATE" || topRes.isWatchPage)) {
        return topRes;
      }
      // Fallback for embedded player iframes if top frame is not a watch page
      try {
        const anyRes = await api.tabs.sendMessage(activeTabId, msg);
        if (anyRes && (msg.type !== "GET_STATE" || anyRes.isWatchPage)) return anyRes;
      } catch {}
      return topRes || null;
    } catch {
      try {
        return await api.tabs.sendMessage(activeTabId, msg);
      } catch {
        return null;
      }
    }
  }

  function showStatus(msg, isError = false) {
    if (!msg) {
      statusBanner.style.display = "none";
      return;
    }
    statusBanner.textContent = msg;
    statusBanner.className = isError ? "lt-status-error" : "lt-status-info";
    statusBanner.style.display = "block";
  }

  function updateOffsetDisplay(ms) {
    const sec = (Number(ms) || 0) / 1000;
    if (valLrcOffset) valLrcOffset.textContent = (sec > 0 ? "+" : "") + sec.toFixed(1) + "s";
  }

  function fillAppearanceInputs() {
    appDisplayMode.value = appearance.displayMode || "both";
    appOrigSize.value = appearance.origSize || 22;
    appTransSize.value = appearance.transSize || 16;
    appOrigColor.value = appearance.origColor || "#eef3fb";
    appTransColor.value = appearance.transColor || "#ecd08b";
    appBgOpacity.value = appearance.bgOpacity ?? 82;
    appBottom.value = appearance.bottomOffset ?? 58;
    appMaxWidth.value = appearance.maxWidth || 92;
    appGlowMode.value = appearance.glowMode === "spotify" ? "lyric" : appearance.glowMode || "none";
    appGlowSpeed.value = appearance.glowSpeed || 1.0;
    if (appGlowColor) appGlowColor.value = appearance.glowColor || "#7ef7d6";
    if (appBoxStyle) appBoxStyle.value = appearance.boxStyle || "solid";
    if (appLineAnim) appLineAnim.value = appearance.lineTransition || "none";

    valOrigSize.textContent = appearance.origSize + "px";
    valTransSize.textContent = appearance.transSize + "px";
    valBgOpacity.textContent = (appearance.bgOpacity ?? 82) + "%";
    valBottom.textContent = (appearance.bottomOffset ?? 58) + "px";
    valMaxWidth.textContent = (appearance.maxWidth || 92) + "%";
    valGlowSpeed.textContent = Number(appearance.glowSpeed || 1.0).toFixed(1) + "x";
    glowPicker.sync();
  }

  function readAndBroadcastAppearance(ev) {
    const resetPos = ev && ev.target === appBottom;
    appearance = {
      ...appearance,
      ...(resetPos ? { posX: null, posY: null } : {}),
      displayMode: appDisplayMode.value,
      origSize: parseInt(appOrigSize.value, 10),
      transSize: parseInt(appTransSize.value, 10),
      origColor: appOrigColor.value,
      transColor: appTransColor.value,
      bgOpacity: parseInt(appBgOpacity.value, 10),
      bottomOffset: parseInt(appBottom.value, 10),
      maxWidth: parseInt(appMaxWidth.value, 10),
      glowMode: appGlowMode.value,
      glowSpeed: parseFloat(appGlowSpeed.value),
      glowColor: appGlowColor ? appGlowColor.value : "#7ef7d6",
      boxStyle: appBoxStyle ? appBoxStyle.value : "solid",
      lineTransition: appLineAnim ? appLineAnim.value : "none",
      glowV2Migrated: true
    };
    valOrigSize.textContent = appearance.origSize + "px";
    valTransSize.textContent = appearance.transSize + "px";
    valBgOpacity.textContent = appearance.bgOpacity + "%";
    valBottom.textContent = appearance.bottomOffset + "px";
    valMaxWidth.textContent = appearance.maxWidth + "%";
    valGlowSpeed.textContent = appearance.glowSpeed.toFixed(1) + "x";

    api.storage.local.set({ ltAppearance: appearance });
  }

  [appDisplayMode, appOrigSize, appTransSize, appOrigColor, appTransColor, appBgOpacity, appBottom, appMaxWidth, appGlowMode, appGlowSpeed, appGlowColor, appBoxStyle, appLineAnim].forEach((el) => {
    if (!el) return;
    el.addEventListener("input", readAndBroadcastAppearance);
    el.addEventListener("change", readAndBroadcastAppearance);
  });

  if (btnResetPos) {
    btnResetPos.addEventListener("click", () => {
      appearance = { ...appearance, posX: null, posY: null };
      api.storage.local.set({ ltAppearance: appearance });
    });
  }

  btnResetAppearance.addEventListener("click", () => {
    appearance = mergeAppearance(null);
    fillAppearanceInputs();
    api.storage.local.set({ ltAppearance: appearance });
  });

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  }

  function renderToggleButtons() {
    btnEnable.textContent = pageState.enabled ? t("btn_on") : t("btn_off");
    btnEnable.classList.toggle("active", pageState.enabled);
    btnAutoPause.classList.toggle("active", pageState.autoPause);
    btnLoop.classList.toggle("active", pageState.loopCurrent);
    if (btnAiAsr) btnAiAsr.classList.toggle("active", !!pageState.aiAsrActive);
    if (btnLyrics) btnLyrics.classList.toggle("active", !!pageState.isLrclibActive || lyricsPanel?.style.display === "block");
  }

  function renderTracks() {
    trackSelect.textContent = "";
    if (!pageState.tracks || pageState.tracks.length === 0) {
      const opt = document.createElement("option");
      opt.textContent = pageState.isWatchPage ? t("opt_no_sub") : t(getSiteEmptyKeys().opt);
      trackSelect.appendChild(opt);
      trackSelect.disabled = true;
      return;
    }
    trackSelect.disabled = false;
    pageState.tracks.forEach((tr, i) => {
      const opt = document.createElement("option");
      opt.value = i;
      opt.textContent = tr.name;
      trackSelect.appendChild(opt);
    });
    trackSelect.value = pageState.currentTrackIndex;
  }

  function createSubRowEl(sub, index) {
    const item = document.createElement("div");
    item.className = "lt-sub-item" + (index === pageState.activeIndex ? " active" : "");
    item.dataset.index = index;

    const timeSpan = document.createElement("span");
    timeSpan.className = "lt-sub-time";
    timeSpan.textContent = formatTime(sub.startMs / 1000);

    const contentDiv = document.createElement("div");
    const origP = document.createElement("div");
    origP.className = "lt-sub-orig";
    origP.textContent = sub.text;
    contentDiv.appendChild(origP);

    if (sub.phonetic) {
      const phonP = document.createElement("div");
      phonP.className = "lt-sub-phon";
      phonP.textContent = sub.phonetic;
      contentDiv.appendChild(phonP);
    }

    const transP = document.createElement("div");
    transP.className = "lt-sub-trans";
    transP.textContent = sub.trans || (sub.transSkipped ? "" : "...");
    contentDiv.appendChild(transP);

    item.append(timeSpan, contentDiv);
    item.addEventListener("click", () => sendToTab({ type: "SEEK_TO", startMs: sub.startMs }));
    return item;
  }

  // Windowed subtitle rendering so 2,000+ subtitle videos open instantaneously without lag
  function renderSubtitles(resetWindow = true) {
    subList.textContent = "";
    if (!pageState.isWatchPage) {
      if (subSearchBar) subSearchBar.style.display = "none";
      const div = document.createElement("div");
      div.className = "lt-empty";
      div.textContent = t(getSiteEmptyKeys().msg);
      subList.appendChild(div);
      return;
    }
    const allSubs = pageState.subtitles || [];
    if (allSubs.length === 0) {
      if (subSearchBar) subSearchBar.style.display = "none";
      const div = document.createElement("div");
      div.className = "lt-empty";
      div.textContent = pageState.tracks.length > 0 ? t("msg_loading_sub") : t("msg_no_sub");
      subList.appendChild(div);
      return;
    }

    if (subSearchBar) subSearchBar.style.display = "block";
    const q = subSearchQuery.trim().toLowerCase();
    const frag = document.createDocumentFragment();

    if (q) {
      let matched = 0;
      for (let i = 0; i < allSubs.length; i++) {
        const s = allSubs[i];
        if (
          (s.text && s.text.toLowerCase().includes(q)) ||
          (s.trans && s.trans.toLowerCase().includes(q)) ||
          (s.phonetic && s.phonetic.toLowerCase().includes(q))
        ) {
          frag.appendChild(createSubRowEl(s, i));
          if (++matched >= 200) break;
        }
      }
      if (matched === 0) {
        const empty = document.createElement("div");
        empty.className = "lt-empty";
        empty.textContent = t("sub_search_empty");
        frag.appendChild(empty);
      }
      subList.appendChild(frag);
      return;
    }

    const total = allSubs.length;
    if (resetWindow) {
      const center = pageState.activeIndex >= 0 ? pageState.activeIndex : 0;
      renderWindowStart = Math.max(0, center - 40);
      renderWindowEnd = Math.min(total, Math.max(120, center + 80));
    }

    if (renderWindowStart > 0) {
      const prevBtn = document.createElement("button");
      prevBtn.className = "lt-secondary-btn lt-load-more";
      prevBtn.textContent = `▲ +${Math.min(80, renderWindowStart)}`;
      prevBtn.addEventListener("click", () => {
        renderWindowStart = Math.max(0, renderWindowStart - 80);
        renderSubtitles(false);
      });
      frag.appendChild(prevBtn);
    }

    for (let i = renderWindowStart; i < renderWindowEnd; i++) {
      frag.appendChild(createSubRowEl(allSubs[i], i));
    }

    if (renderWindowEnd < total) {
      const nextBtn = document.createElement("button");
      nextBtn.className = "lt-secondary-btn lt-load-more";
      nextBtn.textContent = `▼ +${Math.min(80, total - renderWindowEnd)} (${total - renderWindowEnd})`;
      nextBtn.addEventListener("click", () => {
        renderWindowEnd = Math.min(total, renderWindowEnd + 80);
        renderSubtitles(false);
      });
      frag.appendChild(nextBtn);
    }

    subList.appendChild(frag);
    if (resetWindow && pageState.activeIndex !== -1) {
      subList.querySelector(`.lt-sub-item[data-index="${pageState.activeIndex}"]`)?.scrollIntoView({ behavior: "instant", block: "center" });
    }
  }

  function highlightActive(idx) {
    pageState.activeIndex = idx;
    if (idx !== -1 && !subSearchQuery && (idx < renderWindowStart || idx >= renderWindowEnd)) {
      renderSubtitles(true);
      return;
    }
    subList.querySelector(".lt-sub-item.active")?.classList.remove("active");
    if (idx !== -1) {
      const el = subList.querySelector(`.lt-sub-item[data-index="${idx}"]`);
      if (el) {
        el.classList.add("active");
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
  }

  if (subSearchInput) {
    subSearchInput.addEventListener("input", () => {
      subSearchQuery = subSearchInput.value;
      renderSubtitles(false);
    });
  }

  function closeAllPanelsExcept(keepPanel) {
    if (lyricsPanel && keepPanel !== lyricsPanel) lyricsPanel.style.display = "none";
    if (appearancePanel && keepPanel !== appearancePanel) {
      appearancePanel.style.display = "none";
      btnAppearance.classList.remove("active");
    }
    if (downloadPanel && keepPanel !== downloadPanel) {
      downloadPanel.style.display = "none";
      btnDownload.classList.remove("active");
    }
  }

  async function triggerLrclibFetch(customQuery = "") {
    if (!pageState.isWatchPage) {
      showStatus(t(getSiteEmptyKeys().msg), true);
      return;
    }
    if (btnLrcSearch) btnLrcSearch.disabled = true;
    showStatus(t("status_lrc_searching"), false);
    const res = await sendToTab({ type: "LOAD_LRCLIB", customQuery });
    if (btnLrcSearch) btnLrcSearch.disabled = false;
    if (res?.success) {
      pageState.isLrclibActive = true;
      pageState.lrcOffsetMs = res.lrcOffsetMs || 0;
      updateOffsetDisplay(pageState.lrcOffsetMs);
      if (lrcQuery && !customQuery && res.artistName && res.trackName) {
        lrcQuery.value = `${res.artistName} - ${res.trackName}`;
      }
      renderToggleButtons();
    } else if (res?.error) {
      showStatus(res.error, true);
    }
  }

  if (btnLyrics && lyricsPanel) {
    btnLyrics.addEventListener("click", () => {
      const show = lyricsPanel.style.display === "none";
      closeAllPanelsExcept(show ? lyricsPanel : null);
      lyricsPanel.style.display = show ? "block" : "none";
      if (show) {
        if (lrcQuery && !lrcQuery.value && pageState.videoTitle) lrcQuery.value = pageState.videoTitle;
        updateOffsetDisplay(pageState.lrcOffsetMs || 0);
        // Request optional lyrics host permissions directly in click gesture before fetching
        requestOriginsIfNeeded(OPTIONAL_PROVIDER_ORIGINS?.lyrics || []).then(() => {
          if (!pageState.isLrclibActive && pageState.isWatchPage) triggerLrclibFetch("");
        });
      }
      renderToggleButtons();
    });
  }

  if (btnLrcSearch && lrcQuery) {
    btnLrcSearch.addEventListener("click", () => {
      requestOriginsIfNeeded(OPTIONAL_PROVIDER_ORIGINS?.lyrics || []).then(() => {
        triggerLrclibFetch(lrcQuery.value.trim());
      });
    });
    lrcQuery.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        requestOriginsIfNeeded(OPTIONAL_PROVIDER_ORIGINS?.lyrics || []).then(() => {
          triggerLrclibFetch(lrcQuery.value.trim());
        });
      }
    });
  }

  async function shiftOffset(deltaMs, reset = false) {
    const res = await sendToTab({ type: "SHIFT_SUB_OFFSET", deltaMs, reset });
    if (res?.success) {
      pageState.lrcOffsetMs = res.lrcOffsetMs || 0;
      updateOffsetDisplay(pageState.lrcOffsetMs);
    }
  }

  if (btnOffM1000) btnOffM1000.addEventListener("click", () => shiftOffset(-1000));
  if (btnOffM500) btnOffM500.addEventListener("click", () => shiftOffset(-500));
  if (btnOffReset) btnOffReset.addEventListener("click", () => shiftOffset(0, true));
  if (btnOffP500) btnOffP500.addEventListener("click", () => shiftOffset(500));
  if (btnOffP1000) btnOffP1000.addEventListener("click", () => shiftOffset(1000));

  btnEnable.addEventListener("click", () => {
    pageState.enabled = !pageState.enabled;
    renderToggleButtons();
    sendToTab({ type: "TOGGLE_STATE", key: "enabled", value: pageState.enabled });
  });
  btnAutoPause.addEventListener("click", () => {
    pageState.autoPause = !pageState.autoPause;
    renderToggleButtons();
    sendToTab({ type: "TOGGLE_STATE", key: "autoPause", value: pageState.autoPause });
  });
  btnLoop.addEventListener("click", () => {
    pageState.loopCurrent = !pageState.loopCurrent;
    renderToggleButtons();
    sendToTab({ type: "TOGGLE_STATE", key: "loopCurrent", value: pageState.loopCurrent });
  });
  btnPrev.addEventListener("click", () => sendToTab({ type: "JUMP_SUB", offset: -1 }));
  btnReplay.addEventListener("click", () => sendToTab({ type: "REPLAY_TOGGLE" }));
  btnNext.addEventListener("click", () => sendToTab({ type: "JUMP_SUB", offset: 1 }));

  window.addEventListener("keydown", (e) => {
    if (!pageState.isWatchPage || !pageState.enabled || !settings.enableShortcuts) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const tag = document.activeElement?.tagName?.toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const sc = settings.shortcuts || {};
    if (matchShortcutKey(e, sc.prev)) {
      e.preventDefault();
      sendToTab({ type: "JUMP_SUB", offset: -1 });
    } else if (matchShortcutKey(e, sc.next)) {
      e.preventDefault();
      sendToTab({ type: "JUMP_SUB", offset: 1 });
    } else if (matchShortcutKey(e, sc.replay)) {
      e.preventDefault();
      sendToTab({ type: "REPLAY_TOGGLE" });
    } else if (matchShortcutKey(e, sc.loop)) {
      e.preventDefault();
      pageState.loopCurrent = !pageState.loopCurrent;
      renderToggleButtons();
      sendToTab({ type: "TOGGLE_STATE", key: "loopCurrent", value: pageState.loopCurrent });
    }
  });

  trackSelect.addEventListener("change", () => {
    pageState.currentTrackIndex = parseInt(trackSelect.value, 10);
    pageState.isLrclibActive = false;
    pageState.lrcOffsetMs = 0;
    updateOffsetDisplay(0);
    renderToggleButtons();
    sendToTab({ type: "SELECT_TRACK", index: pageState.currentTrackIndex });
  });

  if (btnAiAsr) {
    btnAiAsr.addEventListener("click", () => {
      const origins = getRequiredOriginsForProvider("whisper", settings);
      requestOriginsIfNeeded(origins).then(() => sendToTab({ type: "TOGGLE_AI_ASR" }));
    });
  }

  if (btnOpenSrt) {
    btnOpenSrt.addEventListener("click", () => {
      api.tabs.create({ url: api.runtime.getURL("options.html#srt") });
      window.close();
    });
  }

  translatorSelect.addEventListener("change", () => {
    const nextProvider = translatorSelect.value;
    const origins = getRequiredOriginsForProvider(nextProvider, settings);
    requestOriginsIfNeeded(origins).then(() => {
      settings.provider = nextProvider;
      // Only write to storage — content.js storage.onChanged handles retranslation once (no duplicate call!)
      api.storage.local.set({ ltSettings: settings });
      const needsKey =
        (settings.provider === "gemini" && !settings.geminiKey) ||
        (settings.provider === "groq" && !settings.groqKey);
      if (needsKey) {
        api.runtime.openOptionsPage();
        window.close();
      }
    });
  });

  if (targetLangSelect) {
    targetLangSelect.addEventListener("change", () => {
      settings.targetLang = targetLangSelect.value;
      api.storage.local.set({ ltSettings: settings });
    });
  }

  btnAppearance.addEventListener("click", () => {
    const show = appearancePanel.style.display === "none";
    closeAllPanelsExcept(show ? appearancePanel : null);
    appearancePanel.style.display = show ? "block" : "none";
    btnAppearance.classList.toggle("active", show);
    renderToggleButtons();
  });

  if (btnDownload) {
    btnDownload.addEventListener("click", () => {
      const show = downloadPanel.style.display === "none";
      closeAllPanelsExcept(show ? downloadPanel : null);
      downloadPanel.style.display = show ? "block" : "none";
      btnDownload.classList.toggle("active", show);
      renderToggleButtons();
    });
  }

  if (btnTranslateFull) {
    btnTranslateFull.addEventListener("click", () => {
      sendToTab({ type: "TRANSLATE_FULL_VIDEO" });
    });
  }

  if (btnDoDownload) {
    btnDoDownload.addEventListener("click", async () => {
      if (!pageState.subtitles || pageState.subtitles.length === 0) {
        showStatus(t("msg_no_sub"), true);
        return;
      }
      const res = await sendToTab({ type: "DOWNLOAD_SUBS", format: dlFormat.value });
      if (res?.success) {
        downloadPanel.style.display = "none";
        btnDownload.classList.remove("active");
      }
    });
  }

  btnGear.addEventListener("click", () => {
    api.runtime.openOptionsPage();
    if (!isFloatingMode) window.close();
  });

  btnRetranslate.addEventListener("click", () => sendToTab({ type: "RETRANSLATE" }));

  api.runtime.onMessage.addListener((msg, sender) => {
    if (!msg || typeof msg !== "object") return;
    if (isFloatingMode && sender?.tab?.id && activeTabId && sender.tab.id !== activeTabId) return;
    if (msg.type === "LT_ENABLED_STATE") {
      pageState.enabled = !!msg.enabled;
      renderToggleButtons();
    } else if (msg.type === "LT_ASR_STATE") {
      pageState.aiAsrActive = msg.active;
      renderToggleButtons();
    } else if (msg.type === "LT_POPUP_ACTIVE") {
      highlightActive(msg.activeIndex);
    } else if (msg.type === "LT_POPUP_LOOP") {
      pageState.loopCurrent = !!msg.loopCurrent;
      renderToggleButtons();
    } else if (msg.type === "LT_POPUP_PATCH_INDICES") {
      const indices = msg.indices || [];
      (msg.translations || []).forEach((tr, k) => {
        const subIdx = indices[k];
        if (subIdx === undefined) return;
        const ph = msg.phonetics?.[k] || "";
        if (pageState.subtitles[subIdx]) {
          pageState.subtitles[subIdx].trans = tr;
          if (ph) pageState.subtitles[subIdx].phonetic = ph;
        }
        const rowEl = subList.querySelector(`.lt-sub-item[data-index="${subIdx}"]`);
        if (rowEl) {
          const node = rowEl.querySelector(".lt-sub-trans");
          if (node) node.textContent = tr || "";
          if (ph) {
            let phNode = rowEl.querySelector(".lt-sub-phon");
            if (!phNode) {
              phNode = document.createElement("div");
              phNode.className = "lt-sub-phon";
              if (node && node.parentNode) node.parentNode.insertBefore(phNode, node);
            }
            phNode.textContent = ph;
          }
        }
      });
    } else if (msg.type === "LT_POPUP_SYNC") {
      pageState.subtitles = msg.subtitles || [];
      pageState.activeIndex = msg.activeIndex ?? -1;
      renderSubtitles(true);
    } else if (msg.type === "LT_POPUP_STATUS") {
      showStatus(msg.statusMsg, msg.statusIsError);
    } else if (msg.type === "LT_POPUP_FULL_REFRESH") {
      pageState.tracks = msg.tracks || [];
      pageState.currentTrackIndex = msg.currentTrackIndex || 0;
      pageState.subtitles = msg.subtitles || [];
      pageState.activeIndex = -1;
      renderTracks();
      renderSubtitles(true);
    }
  });

  async function resolveAndConnectTab(preferredTabId = null) {
    let targetTab = null;
    if (preferredTabId) {
      try {
        targetTab = await api.tabs.get(preferredTabId);
      } catch {
        targetTab = null;
      }
    }
    if (!targetTab && !isFloatingMode) {
      const tabs = await api.tabs.query({ active: true, currentWindow: true });
      targetTab = tabs[0] || null;
    }
    if (!targetTab) {
      try {
        const videoTabs = await api.tabs.query({ url: ["*://*.youtube.com/*", "*://*.bilibili.com/*"] });
        targetTab = videoTabs.find((tb) => tb.active) || videoTabs[0] || null;
      } catch {}
    }

    activeTabId = targetTab?.id || null;
    const tabUrl = targetTab?.url || "";
    if (tabUrl.includes("youtube.com")) currentSite = "youtube";
    else if (tabUrl.includes("bilibili.com")) currentSite = "bilibili";
    else currentSite = "other";

    const remote = await sendToTab({ type: "GET_STATE" });
    if (remote) {
      pageState = remote;
      if (remote.site) currentSite = remote.site;
      if (lrcQuery && remote.videoTitle) lrcQuery.value = remote.videoTitle;
      updateOffsetDisplay(remote.lrcOffsetMs || 0);
      showStatus(remote.statusMsg, remote.statusIsError);
    } else {
      pageState.isWatchPage = false;
      pageState.subtitles = [];
      pageState.tracks = [];
      pageState.activeIndex = -1;
    }

    renderToggleButtons();
    renderTracks();
    renderSubtitles(true);
  }

  if (isFloatingMode && api.tabs?.onActivated) {
    api.tabs.onActivated.addListener(async ({ tabId }) => {
      if (!tabId) return;
      try {
        const tb = await api.tabs.get(tabId);
        const u = tb?.url || "";
        if (u.includes("youtube.com") || u.includes("bilibili.com")) {
          resolveAndConnectTab(tabId);
        }
      } catch {}
    });
  }

  (async function init() {
    const stored = await api.storage.local.get(["ltSettings", "ltAppearance"]);
    settings = mergeSettings(stored?.ltSettings);
    appearance = mergeAppearance(stored?.ltAppearance);
    if (stored?.ltAppearance && !stored.ltAppearance.glowV2Migrated) {
      api.storage.local.set({ ltAppearance: appearance });
    }

    window.applyDtI18n(settings.uiLang || "vi");
    translatorSelect.value = settings.provider;
    if (targetLangSelect) targetLangSelect.value = settings.targetLang || "vi";
    fillAppearanceInputs();

    await resolveAndConnectTab(activeTabId);
  })();
})();
