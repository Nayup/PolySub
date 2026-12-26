import { LANG_LABELS, OPTIONAL_PROVIDER_ORIGINS, PROVIDER_LABELS } from "../../core/constants.js";

export function createGeneralTab({ store, saveSettingsPatch, requestOriginsIfNeeded, onAfterGeneralSave }) {
  const allowCloud = document.getElementById("allow-cloud");
  allowCloud.addEventListener("change", async () => {
    if (!await saveSettingsPatch({ allowCloudForLocal: allowCloud.checked })) fill();
  });
  const optUiLang = document.getElementById("opt-ui-lang");
  const optTargetLang = document.getElementById("opt-target-lang");
  const optTheme = document.getElementById("opt-theme");
  const optHideYt = document.getElementById("opt-hide-yt");
  const optMergeShort = document.getElementById("opt-merge-short");
  const optSlidingWindow = document.getElementById("opt-sliding-window");
  const optFallbackProvider = document.getElementById("opt-fallback-provider");
  const optSponsorBlock = document.getElementById("opt-sponsorblock");
  const optEnableShortcuts = document.getElementById("opt-enable-shortcuts");
  const scKeyPrev = document.getElementById("sc-key-prev");
  const scKeyReplay = document.getElementById("sc-key-replay");
  const scKeyNext = document.getElementById("sc-key-next");
  const scKeyLoop = document.getElementById("sc-key-loop");
  const scKeyLoopStart = document.getElementById("sc-key-loop-start");
  const scKeyLoopEnd = document.getElementById("sc-key-loop-end");
  const optAutoPause = document.getElementById("opt-auto-pause");
  const optLoopDelay = document.getElementById("opt-loop-delay");
  const optLoopCount = document.getElementById("opt-loop-count");

  function applyTheme() {
    document.body.className = store.settings.theme === "classic" ? "theme-classic" : "theme-starlight";
  }

  function updateShortcutCard() {
    const sc = store.settings.shortcuts || {};
    const p = document.getElementById("kbd-prev");
    const r = document.getElementById("kbd-replay");
    const l = document.getElementById("kbd-loop");
    const ls = document.getElementById("kbd-loop-start");
    const le = document.getElementById("kbd-loop-end");
    const n = document.getElementById("kbd-next");
    if (p) p.textContent = (sc.prev || "A").toUpperCase();
    if (r) r.textContent = (sc.replay || "S").toUpperCase();
    if (l) l.textContent = (sc.loop || "R").toUpperCase();
    if (ls) ls.textContent = (sc.loopStart || "Q").toUpperCase();
    if (le) le.textContent = (sc.loopEnd || "E").toUpperCase();
    if (n) n.textContent = (sc.next || "D").toUpperCase();
  }

  function updateOverviewBanner() {
    const prov = document.getElementById("ov-provider-name");
    const lang = document.getElementById("ov-lang-name");
    if (prov) prov.textContent = PROVIDER_LABELS[store.settings.provider] || store.settings.provider;
    if (lang) lang.textContent = LANG_LABELS[store.settings.targetLang] || store.settings.targetLang;
    updateShortcutCard();
  }

  function fill() {
    const s = store.settings;
    allowCloud.checked = !!s.allowCloudForLocal;
    optUiLang.value = s.uiLang || "vi";
    optTargetLang.value = s.targetLang;
    optTheme.value = s.theme;
    optHideYt.value = String(s.autoHideYtSubs);
    optMergeShort.value = String(s.mergeShortSubs);
    if (optSlidingWindow) optSlidingWindow.value = String(s.slidingWindowTranslate);
    if (optFallbackProvider) optFallbackProvider.value = s.fallbackProvider || "auto";
    if (optSponsorBlock) optSponsorBlock.value = String(!!s.enableSponsorBlock);
    if (optEnableShortcuts) optEnableShortcuts.value = String(s.enableShortcuts !== false);
    if (scKeyPrev) scKeyPrev.value = (s.shortcuts?.prev || "a").toUpperCase();
    if (scKeyReplay) scKeyReplay.value = (s.shortcuts?.replay || "s").toUpperCase();
    if (scKeyNext) scKeyNext.value = (s.shortcuts?.next || "d").toUpperCase();
    if (scKeyLoop) scKeyLoop.value = (s.shortcuts?.loop || "r").toUpperCase();
    if (scKeyLoopStart) scKeyLoopStart.value = (s.shortcuts?.loopStart || "q").toUpperCase();
    if (scKeyLoopEnd) scKeyLoopEnd.value = (s.shortcuts?.loopEnd || "e").toUpperCase();
    optAutoPause.value = String(s.defaultAutoPause);
    optLoopDelay.value = String(s.loopDelayMs ?? 1000);
    if (optLoopCount) optLoopCount.value = String(s.loopCount ?? 0);
  }

  async function onGeneralSettingChange(event) {
    const field = event?.target;
    const values = [
      [optUiLang, "uiLang", optUiLang.value],
      [optTargetLang, "targetLang", optTargetLang.value],
      [optTheme, "theme", optTheme.value],
      [optHideYt, "autoHideYtSubs", optHideYt.value === "true"],
      [optMergeShort, "mergeShortSubs", optMergeShort.value === "true"],
      [optSlidingWindow, "slidingWindowTranslate", optSlidingWindow.value === "true"],
      [optFallbackProvider, "fallbackProvider", optFallbackProvider.value],
      [optSponsorBlock, "enableSponsorBlock", optSponsorBlock.value === "true"],
      [optEnableShortcuts, "enableShortcuts", optEnableShortcuts.value === "true"],
      [optAutoPause, "defaultAutoPause", optAutoPause.value === "true"],
      [optLoopDelay, "loopDelayMs", Number(optLoopDelay.value)],
      [optLoopCount, "loopCount", Math.max(0, Math.min(99, Math.floor(Number(optLoopCount?.value) || 0)))]
    ];
    const entry = values.find(([el]) => el === field);
    const patch = entry ? { [entry[1]]: entry[2] } : { shortcuts: {
      prev: (scKeyPrev.value.trim() || "a").toLowerCase(),
      replay: (scKeyReplay.value.trim() || "s").toLowerCase(),
      next: (scKeyNext.value.trim() || "d").toLowerCase(),
      loop: (scKeyLoop.value.trim() || "r").toLowerCase(),
      loopStart: (scKeyLoopStart?.value.trim() || "q").toLowerCase(),
      loopEnd: (scKeyLoopEnd?.value.trim() || "e").toLowerCase()
    } };
    const origins = patch.enableSponsorBlock ? OPTIONAL_PROVIDER_ORIGINS.sponsorblock :
      patch.fallbackProvider === "microsoft" ? OPTIONAL_PROVIDER_ORIGINS.microsoft : [];
    if (origins.length && !await requestOriginsIfNeeded(origins)) {
      field.value = String(store.settings[entry[1]]);
      return;
    }
    if (await saveSettingsPatch(patch)) onAfterGeneralSave?.();
  }

  [
    optUiLang,
    optTargetLang,
    optTheme,
    optHideYt,
    optMergeShort,
    optSlidingWindow,
    optFallbackProvider,
    optSponsorBlock,
    optEnableShortcuts,
    optAutoPause,
    optLoopDelay,
    optLoopCount,
    scKeyPrev,
    scKeyReplay,
    scKeyNext,
    scKeyLoop,
    scKeyLoopStart,
    scKeyLoopEnd
  ].forEach((el) => {
    if (el) el.addEventListener("change", onGeneralSettingChange);
  });

  document.getElementById("btn-sc-preset-unikey")?.addEventListener("click", () => {
    scKeyPrev.value = "[";
    scKeyReplay.value = "\\";
    scKeyNext.value = "]";
    scKeyLoop.value = "'";
    if (scKeyLoopStart) scKeyLoopStart.value = "-";
    if (scKeyLoopEnd) scKeyLoopEnd.value = "=";
    onGeneralSettingChange();
  });

  document.getElementById("btn-sc-preset-default")?.addEventListener("click", () => {
    scKeyPrev.value = "A";
    scKeyReplay.value = "S";
    scKeyNext.value = "D";
    scKeyLoop.value = "R";
    if (scKeyLoopStart) scKeyLoopStart.value = "Q";
    if (scKeyLoopEnd) scKeyLoopEnd.value = "E";
    onGeneralSettingChange();
  });

  return { fill, applyTheme, updateOverviewBanner };
}
