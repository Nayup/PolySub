import { DEFAULT_SETTINGS, getRequiredOriginsForProvider } from "../../core/constants.js";
import { populateProviders } from "../ui-shared/settings-fields.js";
import { MSG } from "../../core/messages.js";
import { sendRuntimeMessage } from "../../platform/messaging.js";

export function createProvidersTab({ store, api, saveSettingsPatch, requestOriginsIfNeeded, showToast, t }) {
  const pvProvider = document.getElementById("pv-provider");
  populateProviders(pvProvider);
  const pvTranslationStyle = document.getElementById("pv-translation-style");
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
  const prCustomPrompt = document.getElementById("pr-custom-prompt");

  function setPvDirty(val) {
    store.pvDirty = !!val;
    if (pvUnsavedBadge) pvUnsavedBadge.style.display = store.pvDirty ? "inline-block" : "none";
  }

  function setPrDirty(val) {
    store.prDirty = !!val;
    if (prUnsavedBadge) prUnsavedBadge.style.display = store.prDirty ? "inline-block" : "none";
  }

  let originalFields = {};

  function fillProviders() {
    const s = store.settings;
    pvProvider.value = s.provider;
    if (pvTranslationStyle) pvTranslationStyle.value = s.translationStyle || "natural";
    if (pvMymemoryEmail) pvMymemoryEmail.value = s.mymemoryEmail || "";
    pvGeminiKey.value = s.geminiKey;
    pvGeminiModel.value = s.geminiModel;
    pvGroqKey.value = s.groqKey;
    pvGroqModel.value = s.groqModel;
    pvOllamaUrl.value = s.ollamaUrl;
    pvOllamaModel.value = s.ollamaModel;
    pvCustomUrl.value = s.customUrl;
    pvCustomKey.value = s.customKey;
    pvCustomModel.value = s.customModel;
    if (pvWhisperMode) pvWhisperMode.value = s.whisperMode || "groq";
    if (pvWhisperLang) pvWhisperLang.value = s.whisperLang || "auto";
    if (pvWhisperUrl) pvWhisperUrl.value = s.whisperLocalUrl || DEFAULT_SETTINGS.whisperLocalUrl;
    originalFields = collectProviderPatch();
  }

  function fillPrompt() {
    prCustomPrompt.value = store.settings.customPrompt || "";
  }

  [
    pvProvider,
    pvTranslationStyle,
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

  function collectProviderPatch() {
    const patch = {
      provider: pvProvider.value,
      translationStyle: pvTranslationStyle ? pvTranslationStyle.value : (store.settings.translationStyle || "natural"),
      mymemoryEmail: pvMymemoryEmail ? pvMymemoryEmail.value.trim() : "",
      geminiKey: pvGeminiKey.value.trim(),
      geminiModel: pvGeminiModel.value.trim() || DEFAULT_SETTINGS.geminiModel,
      groqKey: pvGroqKey.value.trim(),
      groqModel: pvGroqModel.value.trim() || DEFAULT_SETTINGS.groqModel,
      ollamaUrl: pvOllamaUrl.value.trim() || "http://localhost:11434",
      ollamaModel: pvOllamaModel.value.trim() || DEFAULT_SETTINGS.ollamaModel,
      customUrl: pvCustomUrl.value.trim(),
      customKey: pvCustomKey.value.trim(),
      customModel: pvCustomModel.value.trim()
    };
    if (pvWhisperMode) patch.whisperMode = pvWhisperMode.value;
    if (pvWhisperLang) patch.whisperLang = pvWhisperLang.value;
    if (pvWhisperUrl) patch.whisperLocalUrl = pvWhisperUrl.value.trim();
    return patch;
  }

  function changedFields(fields) {
    // A different tab may have saved a newer configuration while this draft was open.
    return Object.fromEntries(Object.entries(fields).filter(([key, value]) => originalFields[key] !== value));
  }

  document.getElementById("btn-save-providers")?.addEventListener("click", async () => {
    const draft = collectProviderPatch();
    const patch = changedFields(draft);
    const fields = { ...store.settings, ...patch };
    const origins = getRequiredOriginsForProvider(fields.provider, fields);
    const changedWhisper = "whisperMode" in patch || "whisperLang" in patch ||
      ("whisperLocalUrl" in patch && fields.whisperMode === "local");
    const required = changedWhisper ? [...origins, ...getRequiredOriginsForProvider("whisper", fields)] : origins;
    if (!await requestOriginsIfNeeded([...new Set(required)])) return;
    if (await saveSettingsPatch(patch)) {
      const latest = collectProviderPatch();
      originalFields = draft;
      setPvDirty(Object.keys(changedFields(latest)).length > 0);
      if (!store.pvDirty) fillProviders();
    }
  });

  document.getElementById("btn-test-provider")?.addEventListener("click", async () => {
    const settings = { ...store.settings, ...changedFields(collectProviderPatch()) };
    const resEl = document.getElementById("test-result");
    resEl.textContent = "";
    if (!await requestOriginsIfNeeded(getRequiredOriginsForProvider(settings.provider, settings))) return;
    resEl.style.color = "var(--accent)";
    resEl.textContent = "...";
    const res = await sendRuntimeMessage(
      { type: MSG.TEST_TRANSLATE, texts: ["I've got to get away and let you go"], settings }, api
    );
    if (res?.success) {
      const fb = res.fallbackUsed ? ` (${t("status_fallback")}: ${res.fallbackUsed})` : "";
      resEl.textContent = `✔ "${res.translations[0]}"${fb}`;
    } else {
      resEl.style.color = "var(--danger)";
      resEl.textContent = `✘ ${res?.error || t("status_conn_err")}`;
    }
  });

  document.getElementById("btn-clear-cache")?.addEventListener("click", () => {
    api.runtime.sendMessage({ type: MSG.CLEAR_CACHE }, (res) => {
      showToast(t(!api.runtime.lastError && res?.success ? "toast_cache_cleared" : "status_conn_err"));
    });
  });

  prCustomPrompt?.addEventListener("input", () => setPrDirty(true));
  async function savePrompt() {
    const customPrompt = prCustomPrompt.value.trim();
    setPrDirty(true);
    if (await saveSettingsPatch({ customPrompt })) setPrDirty(customPrompt !== prCustomPrompt.value.trim());
  }
  document.getElementById("btn-save-prompt")?.addEventListener("click", savePrompt);
  document.getElementById("btn-reset-prompt")?.addEventListener("click", () => {
    prCustomPrompt.value = "";
    savePrompt();
  });

  return { fillProviders, fillPrompt, setPvDirty, setPrDirty };
}
