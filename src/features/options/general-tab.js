import { LANG_LABELS, OPTIONAL_PROVIDER_ORIGINS, PROVIDER_LABELS } from "../../core/constants.js";

export function createGeneralTab({ store, saveSettingsPatch, requestOriginsIfNeeded, onAfterGeneralSave }) {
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

  function applyTheme() {
    document.body.className = store.settings.theme === "classic" ? "theme-classic" : "theme-starlight";
  }

  function updateShortcutCard() {
    const sc = store.settings.shortcuts || {};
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
    const prov = document.getElementById("ov-provider-name");
    const lang = document.getElementById("ov-lang-name");
    if (prov) prov.textContent = PROVIDER_LABELS[store.settings.provider] || store.settings.provider;
    if (lang) lang.textContent = `AutoDetect → ${LANG_LABELS[store.settings.targetLang] || store.settings.targetLang}`;
    updateShortcutCard();
  }

  function fill() {
    const s = store.settings;
    optUiLang.value = s.uiLang || "vi";
    optTargetLang.value = s.targetLang;
    optTheme.value = s.theme;
    optHideYt.value = String(s.autoHideYtSubs);
    optMergeShort.value = String(s.mergeShortSubs);
    if (optSlidingWindow) optSlidingWindow.value = String(s.slidingWindowTranslate);
    if (optFallbackProvider) optFallbackProvider.value = s.fallbackProvider || "auto";
    if (optShowPhonetic) optShowPhonetic.value = String(!!s.showPhonetic);
    if (optSponsorBlock) optSponsorBlock.value = String(!!s.enableSponsorBlock);
    if (optEnableShortcuts) optEnableShortcuts.value = String(s.enableShortcuts !== false);
    if (scKeyPrev) scKeyPrev.value = (s.shortcuts?.prev || "a").toUpperCase();
    if (scKeyReplay) scKeyReplay.value = (s.shortcuts?.replay || "s").toUpperCase();
    if (scKeyNext) scKeyNext.value = (s.shortcuts?.next || "d").toUpperCase();
    if (scKeyLoop) scKeyLoop.value = (s.shortcuts?.loop || "r").toUpperCase();
    optAutoPause.value = String(s.defaultAutoPause);
    optLoopDelay.value = String(s.loopDelayMs ?? 1000);
  }

  function onGeneralSettingChange() {
    const prevSb = store.settings.enableSponsorBlock;
    const nextSb = optSponsorBlock.value === "true";
    const nextFb = optFallbackProvider.value;

    const originsToRequest = [];
    if (!prevSb && nextSb) originsToRequest.push(...(OPTIONAL_PROVIDER_ORIGINS.sponsorblock || []));
    if (nextFb === "microsoft") originsToRequest.push(...(OPTIONAL_PROVIDER_ORIGINS.microsoft || []));

    const commit = () => {
      const patch = {
        uiLang: optUiLang.value,
        targetLang: optTargetLang.value,
        theme: optTheme.value,
        autoHideYtSubs: optHideYt.value === "true",
        mergeShortSubs: optMergeShort.value === "true",
        slidingWindowTranslate: optSlidingWindow.value === "true",
        fallbackProvider: nextFb,
        showPhonetic: optShowPhonetic.value === "true",
        enableSponsorBlock: nextSb,
        enableShortcuts: optEnableShortcuts.value === "true",
        shortcuts: {
          prev: (scKeyPrev.value.trim() || "a").toLowerCase(),
          replay: (scKeyReplay.value.trim() || "s").toLowerCase(),
          next: (scKeyNext.value.trim() || "d").toLowerCase(),
          loop: (scKeyLoop.value.trim() || "r").toLowerCase()
        },
        defaultAutoPause: optAutoPause.value === "true",
        loopDelayMs: Number(optLoopDelay.value)
      };
      saveSettingsPatch(patch);
      if (typeof onAfterGeneralSave === "function") onAfterGeneralSave();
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
    optLoopDelay,
    scKeyPrev,
    scKeyReplay,
    scKeyNext,
    scKeyLoop
  ].forEach((el) => {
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

  return { fill, applyTheme, updateOverviewBanner };
}
