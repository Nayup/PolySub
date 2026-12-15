(function () {
  const api = typeof browser !== "undefined" ? browser : chrome;
  const Shared = globalThis.DuazShared || {};
  const {
    DEFAULT_SETTINGS,
    DEFAULT_APPEARANCE,
    PROVIDER_LABELS,
    LANG_LABELS,
    OPTIONAL_PROVIDER_ORIGINS,
    getRequiredOriginsForProvider,
    mergeSettings,
    mergeAppearance,
    stripSecretSettings,
    sanitizeImportedBackup
  } = Shared;

  let settings = mergeSettings(DEFAULT_SETTINGS);
  let appearance = mergeAppearance(DEFAULT_APPEARANCE);
  let activeTabId = "overview";
  let pvDirty = false;
  let prDirty = false;
  let vocabSearchQuery = "";

  const toastEl = document.getElementById("toast");
  let toastHideTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg || window.dtT(settings.uiLang, "toast_saved");
    toastEl.classList.add("show");
    if (toastHideTimer) clearTimeout(toastHideTimer);
    toastHideTimer = setTimeout(() => toastEl.classList.remove("show"), 2200);
  }

  function t(key) {
    return window.dtT(settings.uiLang, key);
  }

  async function requestOriginsIfNeeded(origins) {
    if (!origins || origins.length === 0 || !api.permissions?.request) return true;
    try {
      const granted = await api.permissions.request({ origins });
      if (!granted) showToast(t("perm_denied_hint"));
      return !!granted;
    } catch {
      return true;
    }
  }

  const navItems = document.querySelectorAll(".nav-item");
  const sections = document.querySelectorAll(".tab-section");

  function switchTab(tabId) {
    activeTabId = tabId;
    navItems.forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
    sections.forEach((s) => s.classList.toggle("active", s.id === `tab-${tabId}`));
    if (tabId === "srt") refreshSrtTargetTabs();
    syncPreviewLoopState();
  }

  navItems.forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));
  document.getElementById("pill-provider").addEventListener("click", () => switchTab("providers"));

  // Deep settings search: searches BOTH sidebar tab names AND individual setting rows / provider cards
  document.getElementById("nav-search").addEventListener("input", (e) => {
    const q = e.target.value.trim().toLowerCase();
    document.querySelectorAll(".search-hit").forEach((el) => el.classList.remove("search-hit"));

    if (!q) {
      navItems.forEach((btn) => (btn.style.display = "flex"));
      return;
    }

    const matchedTabs = new Set();
    sections.forEach((sec) => {
      const tabId = sec.id.replace(/^tab-/, "");
      let tabHasMatch = false;
      sec.querySelectorAll(".setting-row, .provider-card").forEach((row) => {
        if (row.textContent.toLowerCase().includes(q)) {
          row.classList.add("search-hit");
          tabHasMatch = true;
        }
      });
      if (tabHasMatch) matchedTabs.add(tabId);
    });

    navItems.forEach((btn) => {
      const tabId = btn.dataset.tab;
      const labelHit = btn.textContent.toLowerCase().includes(q);
      if (labelHit) matchedTabs.add(tabId);
      btn.style.display = labelHit || matchedTabs.has(tabId) ? "flex" : "none";
    });

    if (matchedTabs.size > 0 && !matchedTabs.has(activeTabId)) {
      switchTab([...matchedTabs][0]);
    }
  });

  function applyTheme() {
    document.body.className = settings.theme === "classic" ? "theme-classic" : "theme-starlight";
  }

  function updateShortcutCard() {
    const sc = settings.shortcuts || {};
    const p = document.getElementById("kbd-prev");
    const r = document.getElementById("kbd-replay");
    const l = document.getElementById("kbd-loop");
    const n = document.getElementById("kbd-next");
    if (p) p.textContent = (sc.prev || "A").toUpperCase();
    if (r) r.textContent = (sc.replay || "S").toUpperCase();
    if (l) l.textContent = (sc.loop || "R").toUpperCase();
    if (n) n.textContent = (sc.next || "D").toUpperCase();
  }

  function updateOverviewBanner() {
    document.getElementById("ov-provider-name").textContent = PROVIDER_LABELS[settings.provider] || settings.provider;
    document.getElementById("ov-lang-name").textContent = `AutoDetect → ${LANG_LABELS[settings.targetLang] || settings.targetLang}`;
    updateShortcutCard();
  }

  const optUiLang = document.getElementById("opt-ui-lang");
  const optTargetLang = document.getElementById("opt-target-lang");
  const optTheme = document.getElementById("opt-theme");
  const optHideYt = document.getElementById("opt-hide-yt");
  const optMergeShort = document.getElementById("opt-merge-short");
  const optSlidingWindow = document.getElementById("opt-sliding-window");
  const optFallbackProvider = document.getElementById("opt-fallback-provider");
  const optShowPhonetic = document.getElementById("opt-show-phonetic");
  const optSponsorBlock = document.getElementById("opt-sponsorblock");
  const optEnableShortcuts = document.getElementById("opt-enable-shortcuts");
  const scKeyPrev = document.getElementById("sc-key-prev");
  const scKeyReplay = document.getElementById("sc-key-replay");
  const scKeyNext = document.getElementById("sc-key-next");
  const scKeyLoop = document.getElementById("sc-key-loop");
  const optAutoPause = document.getElementById("opt-auto-pause");
  const optLoopDelay = document.getElementById("opt-loop-delay");

  function saveSettings(msg) {
    api.storage.local.set({ ltSettings: settings });
    window.applyDtI18n(settings.uiLang);
    if (typeof glowPicker !== "undefined") glowPicker.sync();
    updateOverviewBanner();
    applyTheme();
    showToast(msg);
  }

  function onGeneralSettingChange() {
    const prevSb = settings.enableSponsorBlock;
    const nextSb = optSponsorBlock.value === "true";
    const nextFb = optFallbackProvider.value;

    const originsToRequest = [];
    if (!prevSb && nextSb) originsToRequest.push(...(OPTIONAL_PROVIDER_ORIGINS?.sponsorblock || []));
    if (nextFb === "microsoft") originsToRequest.push(...(OPTIONAL_PROVIDER_ORIGINS?.microsoft || []));

    const commit = () => {
      settings.uiLang = optUiLang.value;
      settings.targetLang = optTargetLang.value;
      settings.theme = optTheme.value;
      settings.autoHideYtSubs = optHideYt.value === "true";
      settings.mergeShortSubs = optMergeShort.value === "true";
      settings.slidingWindowTranslate = optSlidingWindow.value === "true";
      settings.fallbackProvider = nextFb;
      settings.showPhonetic = optShowPhonetic.value === "true";
      settings.enableSponsorBlock = nextSb;
      settings.enableShortcuts = optEnableShortcuts.value === "true";
      settings.shortcuts = {
        prev: (scKeyPrev.value.trim() || "a").toLowerCase(),
        replay: (scKeyReplay.value.trim() || "s").toLowerCase(),
        next: (scKeyNext.value.trim() || "d").toLowerCase(),
        loop: (scKeyLoop.value.trim() || "r").toLowerCase()
      };
      settings.defaultAutoPause = optAutoPause.value === "true";
      settings.loopDelayMs = Number(optLoopDelay.value);
      saveSettings();
      renderVocab();
    };

    if (originsToRequest.length > 0) {
      requestOriginsIfNeeded(originsToRequest).then(commit);
    } else {
      commit();
    }
  }

  [
    optUiLang,
    optTargetLang,
    optTheme,
    optHideYt,
    optMergeShort,
    optSlidingWindow,
    optFallbackProvider,
    optShowPhonetic,
    optSponsorBlock,
    optEnableShortcuts,
    optAutoPause,
    optLoopDelay
  ].forEach((el) => {
    if (el) el.addEventListener("change", onGeneralSettingChange);
  });

  [scKeyPrev, scKeyReplay, scKeyNext, scKeyLoop].forEach((el) => {
    if (el) el.addEventListener("change", onGeneralSettingChange);
  });

  document.getElementById("btn-sc-preset-unikey")?.addEventListener("click", () => {
    scKeyPrev.value = "[";
    scKeyReplay.value = "\\";
    scKeyNext.value = "]";
    scKeyLoop.value = "'";
    onGeneralSettingChange();
  });

  document.getElementById("btn-sc-preset-default")?.addEventListener("click", () => {
    scKeyPrev.value = "A";
    scKeyReplay.value = "S";
    scKeyNext.value = "D";
    scKeyLoop.value = "R";
    onGeneralSettingChange();
  });

  // --- APPEARANCE & SMART PREVIEW rAF ---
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
      wrap.classList.remove("open", "open-up");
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
        const rect = trigger.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        wrap.classList.toggle("open-up", spaceBelow < 260 && rect.top > spaceBelow);
        wrap.classList.add("open");
        requestAnimationFrame(() => {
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

  const glowPicker = createScrollablePicker(apGlowMode);

  function hexToRgbStr(hex) {
    const h = String(hex || "#7ef7d6").replace("#", "").trim();
    const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    const n = parseInt(full, 16);
    if (Number.isNaN(n)) return "126, 247, 214";
    return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  }

  const pvBox = document.getElementById("preview-overlay");
  const pvOrig = document.getElementById("pv-orig");
  const pvTrans = document.getElementById("pv-trans");

  function renderPreview() {
    document.getElementById("ap-orig-size-val").textContent = `${appearance.origSize}px`;
    document.getElementById("ap-trans-size-val").textContent = `${appearance.transSize}px`;
    document.getElementById("ap-opacity-val").textContent = `${appearance.bgOpacity}%`;
    document.getElementById("ap-bottom-val").textContent = `${appearance.bottomOffset}px`;
    document.getElementById("ap-width-val").textContent = `${appearance.maxWidth || 92}%`;
    const spVal = document.getElementById("ap-glow-speed-val");
    const spd = Math.max(0.5, Math.min(3.0, parseFloat(appearance.glowSpeed) || 1.0));
    if (spVal) spVal.textContent = `${spd.toFixed(1)}x`;
    pvBox.style.maxWidth = `${appearance.maxWidth || 92}%`;

    const op = appearance.bgOpacity / 100;
    pvBox.style.setProperty("--pv-op", String(op));
    pvBox.style.background = `rgba(14, 20, 36, ${op})`;
    pvBox.style.border = op > 0.08 ? `1px solid rgba(216, 180, 103, ${Math.min(0.48, op * 0.55)})` : "none";
    pvBox.style.bottom = `${Math.min(130, Math.max(10, Math.round(appearance.bottomOffset * 0.65)))}px`;

    pvOrig.style.fontSize = `${appearance.origSize}px`;
    pvOrig.style.color = appearance.origColor;
    pvOrig.style.display = appearance.displayMode === "trans" ? "none" : "block";

    pvTrans.style.fontSize = `${appearance.transSize}px`;
    pvTrans.style.color = appearance.transColor;
    pvTrans.style.display = appearance.displayMode === "orig" ? "none" : "block";

    const gm = appearance.glowMode || "none";
    const isClassicGlow = gm === "lyric" || gm === "spotify" || gm === "wave";
    pvBox.classList.toggle("pv-glow-on", isClassicGlow);
    pvBox.classList.toggle("pv-glow-wave", gm === "wave");
    pvBox.classList.toggle("pv-fx-karaoke", gm === "karaoke");
    pvBox.classList.toggle("pv-fx-pop", gm === "pop");
    pvBox.classList.toggle("pv-fx-pill", gm === "pill");
    pvBox.classList.toggle("pv-fx-underline", gm === "underline");
    pvBox.classList.toggle("pv-fx-spotlight", gm === "spotlight");
    pvBox.classList.toggle("pv-fx-aurora", gm === "aurora");
    pvBox.classList.toggle("pv-fx-ripple", gm === "ripple");
    pvBox.classList.toggle("pv-fx-ribbon", gm === "ribbon");
    pvBox.classList.toggle("pv-fx-equalizer", gm === "equalizer");
    pvBox.classList.toggle("pv-fx-jelly", gm === "jelly");
    pvBox.classList.toggle("pv-fx-starlight", gm === "starlight");
    pvBox.classList.toggle("pv-fx-pulsewave", gm === "pulsewave");
    pvBox.classList.toggle("pv-fx-bass", gm === "bass");
    pvBox.classList.toggle("pv-box-glass", (appearance.boxStyle || "solid") === "glass");
    pvBox.classList.toggle("pv-box-cinema", (appearance.boxStyle || "solid") === "cinema");

    if (gm !== "ripple" && gm !== "ribbon" && gm !== "starlight" && typeof pvWordSpans !== "undefined") {
      pvWordSpans.forEach((s) => s.style.removeProperty("transform"));
    }

    pvBox.style.setProperty("--pv-spd", spd.toFixed(2));
    pvBox.style.setProperty("--pv-wave-dur", `${(2.8 / spd).toFixed(2)}s`);
    const gc = appearance.glowColor || "#7ef7d6";
    pvBox.style.setProperty("--pv-glow-color", gc);
    pvBox.style.setProperty("--pv-glow-rgb", hexToRgbStr(gc));
    glowSwatches.forEach((sw) => sw.classList.toggle("active", (sw.dataset.color || "").toLowerCase() === gc.toLowerCase()));
    syncPreviewLoopState();
  }

  function fillAppearance() {
    apMode.value = appearance.displayMode || "both";
    apOrigSize.value = appearance.origSize || 22;
    apTransSize.value = appearance.transSize || 16;
    apOrigColor.value = appearance.origColor || "#eef3fb";
    apTransColor.value = appearance.transColor || "#ecd08b";
    apOpacity.value = appearance.bgOpacity ?? 82;
    apBottom.value = appearance.bottomOffset ?? 58;
    if (apMaxWidth) apMaxWidth.value = appearance.maxWidth || 92;
    if (apGlowMode) apGlowMode.value = appearance.glowMode === "spotify" ? "lyric" : appearance.glowMode || "none";
    if (apGlowSpeed) apGlowSpeed.value = appearance.glowSpeed || 1.0;
    if (apGlowColor) apGlowColor.value = appearance.glowColor || "#7ef7d6";
    if (apBoxStyle) apBoxStyle.value = appearance.boxStyle || "solid";
    if (apLineAnim) apLineAnim.value = appearance.lineTransition || "none";
    glowPicker.sync();
    renderPreview();
  }

  function onAppearanceChange(ev) {
    const resetPos = ev && ev.target === apBottom;
    appearance = {
      ...appearance,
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
    renderPreview();
    if (ev && ev.target === apLineAnim && appearance.lineTransition !== "none") {
      replayPreviewLineAnim();
    }
    api.storage.local.set({ ltAppearance: appearance });
  }

  glowSwatches.forEach((sw) =>
    sw.addEventListener("click", () => {
      if (apGlowColor && sw.dataset.color) {
        apGlowColor.value = sw.dataset.color;
        onAppearanceChange();
      }
    })
  );
  [apMode, apOrigSize, apTransSize, apOrigColor, apTransColor, apOpacity, apBottom, apMaxWidth, apGlowMode, apGlowSpeed, apGlowColor, apBoxStyle, apLineAnim].forEach((el) => {
    if (!el) return;
    el.addEventListener("input", onAppearanceChange);
    el.addEventListener("change", onAppearanceChange);
  });

  document.getElementById("ap-reset-pos")?.addEventListener("click", () => {
    appearance = { ...appearance, posX: null, posY: null };
    api.storage.local.set({ ltAppearance: appearance });
    showToast(t("toast_pos_reset"));
  });

  document.getElementById("ap-reset").addEventListener("click", () => {
    appearance = mergeAppearance(null);
    fillAppearance();
    api.storage.local.set({ ltAppearance: appearance });
    showToast();
  });

  // --- PROVIDERS & UNSAVED INDICATOR ---
  const pvProvider = document.getElementById("pv-provider");
  const pvMymemoryEmail = document.getElementById("pv-mymemory-email");
  const pvGeminiKey = document.getElementById("pv-gemini-key");
  const pvGeminiModel = document.getElementById("pv-gemini-model");
  const pvGroqKey = document.getElementById("pv-groq-key");
  const pvGroqModel = document.getElementById("pv-groq-model");
  const pvOllamaUrl = document.getElementById("pv-ollama-url");
  const pvOllamaModel = document.getElementById("pv-ollama-model");
  const pvCustomUrl = document.getElementById("pv-custom-url");
  const pvCustomKey = document.getElementById("pv-custom-key");
  const pvCustomModel = document.getElementById("pv-custom-model");
  const pvWhisperMode = document.getElementById("pv-whisper-mode");
  const pvWhisperLang = document.getElementById("pv-whisper-lang");
  const pvWhisperUrl = document.getElementById("pv-whisper-url");
  const pvUnsavedBadge = document.getElementById("pv-unsaved-badge");
  const prUnsavedBadge = document.getElementById("pr-unsaved-badge");

  function setPvDirty(val) {
    pvDirty = !!val;
    if (pvUnsavedBadge) pvUnsavedBadge.style.display = pvDirty ? "inline-block" : "none";
  }

  function setPrDirty(val) {
    prDirty = !!val;
    if (prUnsavedBadge) prUnsavedBadge.style.display = prDirty ? "inline-block" : "none";
  }

  [
    pvProvider,
    pvMymemoryEmail,
    pvGeminiKey,
    pvGeminiModel,
    pvGroqKey,
    pvGroqModel,
    pvOllamaUrl,
    pvOllamaModel,
    pvCustomUrl,
    pvCustomKey,
    pvCustomModel,
    pvWhisperMode,
    pvWhisperLang,
    pvWhisperUrl
  ].forEach((el) => {
    if (!el) return;
    el.addEventListener("input", () => setPvDirty(true));
    el.addEventListener("change", () => setPvDirty(true));
  });

  function collectProviders() {
    settings.provider = pvProvider.value;
    settings.mymemoryEmail = pvMymemoryEmail ? pvMymemoryEmail.value.trim() : "";
    settings.geminiKey = pvGeminiKey.value.trim();
    settings.geminiModel = pvGeminiModel.value.trim() || "gemini-2.5-flash";
    settings.groqKey = pvGroqKey.value.trim();
    settings.groqModel = pvGroqModel.value.trim() || "llama-3.3-70b-versatile";
    settings.ollamaUrl = pvOllamaUrl.value.trim() || "http://localhost:11434";
    settings.ollamaModel = pvOllamaModel.value.trim() || "qwen2.5:7b";
    settings.customUrl = pvCustomUrl.value.trim();
    settings.customKey = pvCustomKey.value.trim();
    settings.customModel = pvCustomModel.value.trim();
    if (pvWhisperMode) settings.whisperMode = pvWhisperMode.value;
    if (pvWhisperLang) settings.whisperLang = pvWhisperLang.value;
    if (pvWhisperUrl) settings.whisperLocalUrl = pvWhisperUrl.value.trim();
  }

  document.getElementById("btn-save-providers").addEventListener("click", () => {
    collectProviders();
    const origins = Array.from(
      new Set([
        ...getRequiredOriginsForProvider(settings.provider, settings),
        ...getRequiredOriginsForProvider("whisper", settings)
      ])
    );
    requestOriginsIfNeeded(origins).then(() => {
      setPvDirty(false);
      saveSettings();
    });
  });

  document.getElementById("btn-test-provider").addEventListener("click", () => {
    collectProviders();
    const origins = getRequiredOriginsForProvider(settings.provider, settings);
    const resEl = document.getElementById("test-result");
    resEl.style.color = "var(--accent)";
    resEl.textContent = "...";
    requestOriginsIfNeeded(origins).then(() => {
      api.runtime.sendMessage(
        { type: "TEST_TRANSLATE", texts: ["I've got to get away and let you go"], settings },
        (res) => {
          if (res?.success) {
            const fb = res.fallbackUsed ? ` (${t("status_fallback")}: ${res.fallbackUsed})` : "";
            resEl.textContent = `✔ "${res.translations[0]}"${fb}`;
          } else {
            resEl.style.color = "#ff8fa3";
            resEl.textContent = `✘ ${res?.error || "Error"}`;
          }
        }
      );
    });
  });

  document.getElementById("btn-clear-cache")?.addEventListener("click", () => {
    api.runtime.sendMessage({ type: "CLEAR_CACHE" }, (res) => {
      if (res?.success) showToast(t("toast_cache_cleared"));
    });
  });

  const prCustomPrompt = document.getElementById("pr-custom-prompt");
  prCustomPrompt.addEventListener("input", () => setPrDirty(true));
  document.getElementById("btn-save-prompt").addEventListener("click", () => {
    settings.customPrompt = prCustomPrompt.value.trim();
    setPrDirty(false);
    saveSettings();
  });
  document.getElementById("btn-reset-prompt").addEventListener("click", () => {
    settings.customPrompt = "";
    prCustomPrompt.value = "";
    setPrDirty(false);
    saveSettings();
  });

  // --- VOCABULARY (SEARCH + COUNT + CONFIRM CLEAR + LANG TTS + TIMESTAMP JUMP) ---
  const vocabSearchEl = document.getElementById("vocab-search");
  if (vocabSearchEl) {
    vocabSearchEl.addEventListener("input", () => {
      vocabSearchQuery = vocabSearchEl.value.trim().toLowerCase();
      renderVocab();
    });
  }

  function buildTimestampUrl(rawUrl, timeSec) {
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return "";
    try {
      const u = new URL(rawUrl);
      if (typeof timeSec === "number" && timeSec > 0) {
        u.searchParams.set("t", String(Math.floor(timeSec)));
      }
      return u.toString();
    } catch {
      return rawUrl;
    }
  }

  async function renderVocab() {
    const container = document.getElementById("vocab-list");
    const countEl = document.getElementById("vocab-count");
    const res = await api.storage.local.get("ltSavedWords");
    const list = Array.isArray(res?.ltSavedWords) ? res.ltSavedWords : [];
    const filtered = vocabSearchQuery
      ? list.filter(
          (x) =>
            (x.word || "").toLowerCase().includes(vocabSearchQuery) ||
            (x.meaning || "").toLowerCase().includes(vocabSearchQuery) ||
            (x.sentence || "").toLowerCase().includes(vocabSearchQuery)
        )
      : list;

    if (countEl) countEl.textContent = `${filtered.length} ${t("vb_count_suffix")}`;
    container.textContent = "";

    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "provider-card";
      empty.textContent = t("vb_empty");
      container.appendChild(empty);
      return;
    }

    filtered.forEach((item) => {
      const card = document.createElement("div");
      card.className = "vocab-item";
      const left = document.createElement("div");
      const top = document.createElement("div");
      const w = document.createElement("span");
      w.className = "vocab-word";
      w.textContent = item.word;
      top.appendChild(w);
      if (item.phonetic) {
        const ph = document.createElement("span");
        ph.className = "vocab-phon";
        ph.textContent = `/${item.phonetic}/`;
        top.appendChild(ph);
      }
      const mean = document.createElement("div");
      mean.className = "vocab-mean";
      mean.textContent = item.meaning;
      left.append(top, mean);
      if (item.sentence) {
        const sent = document.createElement("div");
        sent.className = "vocab-sent";
        sent.textContent = `"${item.sentence}"`;
        left.appendChild(sent);
      }
      const jumpHref = buildTimestampUrl(item.videoUrl, item.timeSec);
      if (jumpHref) {
        const link = document.createElement("a");
        link.className = "vocab-link";
        link.href = jumpHref;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = t("vb_jump_video");
        left.appendChild(link);
      }

      const btns = document.createElement("div");
      btns.className = "vocab-btns";
      const speak = document.createElement("button");
      speak.className = "pill-btn";
      speak.textContent = "🔊";
      speak.addEventListener("click", () => {
        const utter = new SpeechSynthesisUtterance(item.word);
        if (item.lang) utter.lang = item.lang;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utter);
      });
      const del = document.createElement("button");
      del.className = "pill-btn danger";
      del.textContent = "✕";
      del.addEventListener("click", async () => {
        const realIdx = list.indexOf(item);
        if (realIdx !== -1) {
          list.splice(realIdx, 1);
          await api.storage.local.set({ ltSavedWords: list });
          renderVocab();
        }
      });
      btns.append(speak, del);
      card.append(left, btns);
      container.appendChild(card);
    });
  }

  document.getElementById("btn-clear-vocab").addEventListener("click", async () => {
    if (!window.confirm(t("vb_confirm_clear"))) return;
    await api.storage.local.set({ ltSavedWords: [] });
    renderVocab();
  });

  document.getElementById("btn-export-csv").addEventListener("click", async () => {
    const res = await api.storage.local.get("ltSavedWords");
    const list = res?.ltSavedWords || [];
    const csvRows = ["Word,Phonetic,Meaning,Sentence,Language,VideoURL"];
    list.forEach((x) => {
      const esc = (s) => `"${String(s || "").replace(/"/g, '""')}"`;
      csvRows.push([esc(x.word), esc(x.phonetic), esc(x.meaning), esc(x.sentence), esc(x.lang), esc(x.videoUrl)].join(","));
    });
    downloadFile("duaztube-vocab.csv", "\uFEFF" + csvRows.join("\n"), "text/csv;charset=utf-8");
  });

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  // --- SAFE BACKUP / RESTORE ---
  const bkIncludeKeys = document.getElementById("bk-include-keys");

  async function exportAllJson() {
    const all = await api.storage.local.get(["ltSettings", "ltAppearance", "ltSavedWords"]);
    const includeKeys = !!bkIncludeKeys?.checked;
    const payload = {
      ltSettings: includeKeys ? all.ltSettings : stripSecretSettings(all.ltSettings),
      ltAppearance: all.ltAppearance,
      ltSavedWords: all.ltSavedWords
    };
    downloadFile("duaztube-backup.json", JSON.stringify(payload, null, 2), "application/json");
  }

  const fileInput = document.getElementById("file-import");
  fileInput.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    fileInput.value = "";
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      const sanitized = sanitizeImportedBackup(raw);
      await api.storage.local.set(sanitized);
      await loadAll();
      showToast();
    } catch {
      showToast(t("bk_invalid_json"));
    }
  });

  document.getElementById("btn-quick-export").addEventListener("click", exportAllJson);
  document.getElementById("btn-export-json").addEventListener("click", exportAllJson);
  document.getElementById("btn-quick-import").addEventListener("click", () => fileInput.click());
  document.getElementById("btn-import-json").addEventListener("click", () => fileInput.click());

  // --- SRT / VTT IMPORT WITH TARGET TAB SELECTOR ---
  const srtFileInput = document.getElementById("srt-file-input");
  const srtRawText = document.getElementById("srt-raw-text");
  const srtSrcLang = document.getElementById("srt-src-lang");
  const srtTargetTab = document.getElementById("srt-target-tab");
  const srtStatus = document.getElementById("srt-status");

  const VIDEO_TAB_URL_PATTERNS = [
    "*://*.youtube.com/watch*",
    "*://*.youtube.com/shorts/*",
    "*://*.youtube.com/live/*",
    "*://*.bilibili.com/video/*",
    "*://*.bilibili.com/bangumi/play/*",
    "*://*.bilibili.com/list/*",
    "*://*.bilibili.com/festival/*",
    "*://*.bilibili.com/medialist/*",
    "*://*.bilibili.com/watchlater/*",
    "*://*.bilibili.com/cheese/play/*"
  ];

  async function refreshSrtTargetTabs() {
    if (!srtTargetTab) return;
    srtTargetTab.textContent = "";
    try {
      const tabs = await api.tabs.query({ url: VIDEO_TAB_URL_PATTERNS });
      if (!tabs || tabs.length === 0) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = t("srt_no_tabs");
        srtTargetTab.appendChild(opt);
        return;
      }
      tabs.forEach((tab) => {
        const opt = document.createElement("option");
        opt.value = String(tab.id);
        opt.textContent = (tab.title || tab.url || `Tab #${tab.id}`).slice(0, 90);
        srtTargetTab.appendChild(opt);
      });
    } catch {}
  }

  document.getElementById("btn-refresh-srt-tabs")?.addEventListener("click", refreshSrtTargetTabs);

  if (srtFileInput) {
    srtFileInput.addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (f) srtRawText.value = await f.text();
    });
  }

  const btnApplySrt = document.getElementById("btn-apply-srt");
  if (btnApplySrt) {
    btnApplySrt.addEventListener("click", async () => {
      const rawText = srtRawText.value.trim();
      if (!rawText) {
        srtStatus.style.color = "#ff8fa3";
        srtStatus.textContent = t("status_srt_invalid");
        return;
      }
      let targetTabId = Number(srtTargetTab?.value || 0);
      if (!targetTabId) {
        await refreshSrtTargetTabs();
        targetTabId = Number(srtTargetTab?.value || 0);
      }
      if (!targetTabId) {
        srtStatus.style.color = "#ff8fa3";
        srtStatus.textContent = t("srt_no_tabs");
        return;
      }
      try {
        const res = await api.tabs.sendMessage(
          targetTabId,
          {
            type: "LOAD_CUSTOM_SUBS",
            rawText,
            sourceLang: srtSrcLang.value
          },
          { frameId: 0 }
        );
        if (res?.success) {
          srtStatus.style.color = "var(--accent)";
          srtStatus.textContent = `✔ Loaded ${res.count} lines!`;
        } else {
          srtStatus.style.color = "#ff8fa3";
          srtStatus.textContent = res?.error || "Error";
        }
      } catch {
        srtStatus.style.color = "#ff8fa3";
        srtStatus.textContent = t("status_conn_err");
      }
    });
  }

  // --- PREVIEW LYRIC GLOW LOOP (ONLY RUNS WHEN TAB-APPEARANCE IS VISIBLE & GLOW IS ON) ---
  const previewWords = "Learning a new language opens up a whole new world of culture, stories, and connections.".split(" ");
  pvOrig.textContent = "";
  const pvWordSpans = previewWords.map((w, i) => {
    if (i > 0) pvOrig.appendChild(document.createTextNode(" "));
    const sp = document.createElement("span");
    sp.className = "pv-word";
    sp.textContent = w;
    sp.dataset.text = w;
    sp.style.setProperty("--pv-i", String(i));
    pvOrig.appendChild(sp);
    return sp;
  });
  let pvStep = 0;
  let pvStepStartAt = 0;
  let pvRafId = null;
  let pvResumeTimer = null;
  let pvLineDemoTimer = null;

  const PV_LINE_ANIM_CLASSES = ["pv-anim-slide", "pv-anim-fade", "pv-anim-cascade", "pv-anim-expand"];

  function replayPreviewLineAnim() {
    const mode = appearance.lineTransition || "none";
    pvBox.classList.remove(...PV_LINE_ANIM_CLASSES);
    if (mode === "none") return;
    pvBox.classList.remove("pv-paused");
    requestAnimationFrame(() => {
      if (!document.hidden && (appearance.lineTransition || "none") === mode) {
        pvBox.classList.add(`pv-anim-${mode}`);
      }
    });
  }

  function tickPreview() {
    pvRafId = null;
    const gm = appearance.glowMode || "none";
    const on = gm !== "none" && activeTabId === "appearance" && !document.hidden;

    if (!on) {
      if (gm === "none") {
        pvWordSpans.forEach((s) => {
          s.classList.remove("pv-dim", "pv-sung", "pv-now", "pv-near1", "pv-near2");
          s.style.removeProperty("--pv-p");
        });
        pvStep = 0;
      }
      return;
    }

    const now = performance.now();
    const stepMs = 340 / Math.max(0.5, parseFloat(appearance.glowSpeed) || 1.0);
    if (pvStepStartAt === 0 || now - pvStepStartAt >= stepMs) {
      if (pvStepStartAt !== 0) {
        pvStep = (pvStep + 1) % pvWordSpans.length;
        if (pvStep === 0 && (appearance.lineTransition || "none") !== "none") {
          replayPreviewLineAnim();
        }
      }
      pvStepStartAt = now;
      const usesWaveNeighbors =
        gm === "ripple" ||
        gm === "ribbon" ||
        gm === "equalizer" ||
        gm === "jelly" ||
        gm === "starlight" ||
        gm === "pulsewave";
      pvWordSpans.forEach((s, i) => {
        const dist = Math.abs(i - pvStep);
        s.classList.toggle("pv-sung", i < pvStep);
        s.classList.toggle("pv-now", i === pvStep);
        s.classList.toggle("pv-dim", i > pvStep);
        s.classList.toggle("pv-near1", usesWaveNeighbors && dist === 1);
        s.classList.toggle("pv-near2", usesWaveNeighbors && dist === 2);
        if (i !== pvStep) s.style.removeProperty("--pv-p");
      });
    }

    if (gm === "karaoke" && pvWordSpans[pvStep]) {
      const pct = Math.max(0, Math.min(100, ((now - pvStepStartAt) / stepMs) * 100));
      pvWordSpans[pvStep].style.setProperty("--pv-p", `${pct.toFixed(1)}%`);
    }

    if (gm === "ripple" || gm === "ribbon" || gm === "starlight") {
      const spd = Math.max(0.5, Math.min(3.0, parseFloat(appearance.glowSpeed) || 1.0));
      const tSec = now * 0.001 * spd;
      const frac = Math.max(0, Math.min(1, (now - pvStepStartAt) / stepMs));
      const floatPos = pvStep + frac;
      pvWordSpans.forEach((s, i) => {
        const dist = i - floatPos;
        const crest = -4.8 * Math.exp(-0.55 * dist * dist);
        if (gm === "ripple") {
          const y = Math.sin(tSec * 3.1 - i * 0.62) * 3.8 + crest;
          s.style.transform = `translate(0px, ${y.toFixed(2)}px)`;
        } else if (gm === "ribbon") {
          const phase = tSec * 2.7 - i * 0.56;
          const y = Math.sin(phase) * 4.4 + crest * 0.9;
          const x = Math.cos(phase) * 2.1;
          const rot = Math.cos(phase) * 3.4;
          s.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${rot.toFixed(2)}deg)`;
        } else {
          const phase = tSec * 2.2 - i * 0.68;
          const x = Math.sin(phase) * 2.4;
          const y = Math.sin(phase * 2) * 2.4 + crest * 0.45;
          s.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
        }
      });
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
    const gm = appearance.glowMode || "none";
    const lineAnim = appearance.lineTransition || "none";
    const tabVisible = activeTabId === "appearance" && !document.hidden;
    const shouldRun = gm !== "none" && tabVisible;
    if (!shouldRun) {
      if (pvRafId !== null) {
        cancelAnimationFrame(pvRafId);
        pvRafId = null;
      }
      if (gm === "none") {
        pvWordSpans.forEach((s) => {
          s.classList.remove("pv-dim", "pv-sung", "pv-now", "pv-near1", "pv-near2");
          s.style.removeProperty("--pv-p");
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
      if (document.hidden || activeTabId !== "appearance") return;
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

  document.addEventListener("visibilitychange", () => syncPreviewLoopState(!document.hidden));

  async function loadAll() {
    const stored = await api.storage.local.get(["ltSettings", "ltAppearance"]);
    settings = mergeSettings(stored?.ltSettings);
    appearance = mergeAppearance(stored?.ltAppearance);
    if (stored?.ltAppearance && !stored.ltAppearance.glowV2Migrated) {
      api.storage.local.set({ ltAppearance: appearance });
    }

    optUiLang.value = settings.uiLang || "vi";
    optTargetLang.value = settings.targetLang;
    optTheme.value = settings.theme;
    optHideYt.value = String(settings.autoHideYtSubs);
    optMergeShort.value = String(settings.mergeShortSubs);
    if (optSlidingWindow) optSlidingWindow.value = String(settings.slidingWindowTranslate);
    if (optFallbackProvider) optFallbackProvider.value = settings.fallbackProvider || "auto";
    if (optShowPhonetic) optShowPhonetic.value = String(!!settings.showPhonetic);
    if (optSponsorBlock) optSponsorBlock.value = String(!!settings.enableSponsorBlock);
    if (optEnableShortcuts) optEnableShortcuts.value = String(settings.enableShortcuts !== false);
    if (scKeyPrev) scKeyPrev.value = (settings.shortcuts?.prev || "a").toUpperCase();
    if (scKeyReplay) scKeyReplay.value = (settings.shortcuts?.replay || "s").toUpperCase();
    if (scKeyNext) scKeyNext.value = (settings.shortcuts?.next || "d").toUpperCase();
    if (scKeyLoop) scKeyLoop.value = (settings.shortcuts?.loop || "r").toUpperCase();
    optAutoPause.value = String(settings.defaultAutoPause);
    optLoopDelay.value = String(settings.loopDelayMs ?? 1000);

    pvProvider.value = settings.provider;
    if (pvMymemoryEmail) pvMymemoryEmail.value = settings.mymemoryEmail || "";
    pvGeminiKey.value = settings.geminiKey;
    pvGeminiModel.value = settings.geminiModel;
    pvGroqKey.value = settings.groqKey;
    pvGroqModel.value = settings.groqModel;
    pvOllamaUrl.value = settings.ollamaUrl;
    pvOllamaModel.value = settings.ollamaModel;
    pvCustomUrl.value = settings.customUrl;
    pvCustomKey.value = settings.customKey;
    pvCustomModel.value = settings.customModel;
    if (pvWhisperMode) pvWhisperMode.value = settings.whisperMode || "groq";
    if (pvWhisperLang) pvWhisperLang.value = settings.whisperLang || "auto";
    if (pvWhisperUrl) pvWhisperUrl.value = settings.whisperLocalUrl || "http://localhost:8000/v1/audio/transcriptions";
    prCustomPrompt.value = settings.customPrompt || "";

    setPvDirty(false);
    setPrDirty(false);
    window.applyDtI18n(settings.uiLang || "vi");
    applyTheme();
    updateOverviewBanner();
    fillAppearance();
    renderVocab();
    refreshSrtTargetTabs();
  }

  if (window.location.hash === "#srt") switchTab("srt");
  loadAll();
})();
