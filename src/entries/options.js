import { mountTooltips } from "../features/ui-shared/tooltips.js";
import { mountIcons } from "../features/ui-shared/icons.js";
import { clearSpeechCache } from "../features/lookup/speech.js";
import { saveErrorKey } from "../core/save-feedback.js";
import { ensureOriginsPermission } from "../platform/permissions.js";
import { getApi } from "../platform/api.js";
import { sendRuntimeMessage } from "../platform/messaging.js";
import { mergeAppearance, mergeSettings } from "../core/constants.js";
import { applyDtI18n, dtT } from "../i18n/index.js";
import {
  clearSavedWords,
  deleteSavedWord,
  getSavedWords,
  getStorageKeys,
  importBackup,
  migrateGlowV2,
  onStorageChanged,
  patchAppearance,
  patchSettings,
  resetAppearance
} from "../platform/storage.js";
import { createOptionsStore } from "../features/options/options-store.js";
import { createNavigationSearch } from "../features/options/navigation-search.js";
import { createGeneralTab } from "../features/options/general-tab.js";
import { createAppearancePreview } from "../features/options/appearance-preview.js";
import { createProvidersTab } from "../features/options/providers-tab.js";
import { createVocabTab } from "../features/options/vocab-tab.js";
import { createBackupTab } from "../features/options/backup-tab.js";
import { createDubbingTab } from "../features/options/dubbing-tab.js";
import { createSrtTab } from "../features/options/srt-tab.js";

(function initOptions() {
  mountIcons();
  mountTooltips();
  const api = getApi();
  const store = createOptionsStore();
  const toastEl = document.getElementById("toast");
  let toastHideTimer = null;

  function t(key) {
    return dtT(store.settings.uiLang, key);
  }

  function showToast(msg) {
    toastEl.textContent = msg || t("toast_saved");
    toastEl.classList.add("show");
    if (toastHideTimer) clearTimeout(toastHideTimer);
    toastHideTimer = setTimeout(() => toastEl.classList.remove("show"), 2200);
  }

  function requestOriginsIfNeeded(origins) {
    return ensureOriginsPermission(origins, api, (key) => showToast(t(key)));
  }

  const dubbingTab = createDubbingTab({ api, t, store, requestOriginsIfNeeded });

  const srtTab = createSrtTab({ api, t });

  const vocabTab = createVocabTab({
    store,
    getSavedWords: () => getSavedWords(api),
    deleteSavedWord: (word, savedAt) => deleteSavedWord(word, savedAt, api),
    clearSavedWords: () => clearSavedWords(api),
    showToast,
    sendBgMessage: (payload) => sendRuntimeMessage(payload, api),
    t
  });

  const appearancePreview = createAppearancePreview({
    store,
    patchAppearance: (p) => patchAppearance(p, api),
    resetAppearance: () => resetAppearance(api),
    showToast,
    t
  });

  let generalTab = null;

  async function saveSettingsPatch(partial, msg) {
    try {
      store.settings = mergeSettings(await patchSettings(partial, api));
    } catch (err) {
      showToast(t(saveErrorKey(err)));
      return false;
    }
    applyDtI18n(store.settings.uiLang);
    appearancePreview.glowPicker.sync();
    generalTab.updateOverviewBanner();
    generalTab.applyTheme();
    showToast(msg);
    return true;
  }

  generalTab = createGeneralTab({
    store,
    saveSettingsPatch,
    requestOriginsIfNeeded,
    onAfterGeneralSave: () => vocabTab.render()
  });

  const providersTab = createProvidersTab({
    store,
    api,
    saveSettingsPatch,
    requestOriginsIfNeeded,
    showToast,
    t
  });

  const preview = document.querySelector(".preview-stage");
  const overviewPreview = document.getElementById("overview-preview");
  const stylePreview = document.getElementById("style-preview");
  overviewPreview.append(preview);
  const nav = createNavigationSearch({
    store,
    onTabSwitched: (tabId) => {
      if (tabId !== "dubbing") dubbingTab.stop();
      if (tabId === "appearance") stylePreview.append(preview);
      if (tabId === "overview") overviewPreview.append(preview);
      if (tabId === "vocab") vocabTab.render();
      if (tabId === "srt") srtTab.refreshTargetTabs();
      appearancePreview.syncPreviewLoopState();
    }
  });

  async function loadAll() {
    const stored = await getStorageKeys(["ltSettings", "ltAppearance", "ltDubbing"], api);
    store.settings = mergeSettings(stored?.ltSettings);
    store.appearance = mergeAppearance(stored?.ltAppearance);
    if (
      stored?.ltSettings &&
      typeof stored.ltSettings.showPhonetic === "boolean" &&
      typeof stored?.ltAppearance?.showPhonetic !== "boolean"
    ) {
      store.appearance.showPhonetic = stored.ltSettings.showPhonetic;
    }
    if (stored?.ltAppearance?.appearanceVersion !== 3) {
      migrateGlowV2(api).catch(() => {});
    }

    generalTab.fill();
    dubbingTab.fill(stored.ltDubbing, true);
    providersTab.fillProviders();
    providersTab.fillPrompt();
    providersTab.setPvDirty(false);
    providersTab.setPrDirty(false);
    applyDtI18n(store.settings.uiLang || "vi");
    generalTab.applyTheme();
    generalTab.updateOverviewBanner();
    appearancePreview.fill();
    vocabTab.render();
    srtTab.refreshTargetTabs();
  }

  createBackupTab({
    getStorageKeys: (keys) => api.storage.local.get(keys),
    importBackup: (backup, expected) => importBackup(backup, expected, api),
    onAfterImport: loadAll,
    showToast,
    t
  });

  onStorageChanged((changes) => {
    if (changes.ltDubbing) dubbingTab.fill(changes.ltDubbing.newValue);
    if (changes.ltCacheRevision) {
      clearSpeechCache();
    }
    if (changes.ltSettings?.newValue) {
      store.settings = mergeSettings(changes.ltSettings.newValue);
      generalTab.fill();
      dubbingTab.stop();
      dubbingTab.refresh();
      if (!store.pvDirty) providersTab.fillProviders();
      if (!store.prDirty) providersTab.fillPrompt();
      applyDtI18n(store.settings.uiLang || "vi");
      generalTab.applyTheme();
      generalTab.updateOverviewBanner();
      appearancePreview.fill();
      vocabTab.render();
    }
    if (changes.ltAppearance?.newValue) {
      store.appearance = mergeAppearance(changes.ltAppearance.newValue);
      appearancePreview.fill();
    }
    if (changes.ltSavedWords) {
      vocabTab.render();
    }
  }, api);

  function openSection() {
    const section = window.location.hash.slice(1);
    if (["srt", "vocab", "dubbing"].includes(section)) nav.switchTab(section);
  }
  window.addEventListener("hashchange", openSection);
  openSection();
  loadAll();
})();
