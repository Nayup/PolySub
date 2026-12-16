import { getRequiredOriginsForProvider } from "../../core/constants.js";
import { MSG } from "../../core/messages.js";

export function createProvidersTab({ store, api, saveSettingsPatch, requestOriginsIfNeeded, showToast, t }) {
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
  const prCustomPrompt = document.getElementById("pr-custom-prompt");

  function setPvDirty(val) {
    store.pvDirty = !!val;
    if (pvUnsavedBadge) pvUnsavedBadge.style.display = store.pvDirty ? "inline-block" : "none";
  }

  function setPrDirty(val) {
    store.prDirty = !!val;
    if (prUnsavedBadge) prUnsavedBadge.style.display = store.prDirty ? "inline-block" : "none";
  }

  function fillProviders() {
    const s = store.settings;
    pvProvider.value = s.provider;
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
    if (pvWhisperUrl) pvWhisperUrl.value = s.whisperLocalUrl || "http://localhost:8000/v1/audio/transcriptions";
  }

  function fillPrompt() {
    prCustomPrompt.value = store.settings.customPrompt || "";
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

  function collectProviderPatch() {
    const patch = {
      provider: pvProvider.value,
      mymemoryEmail: pvMymemoryEmail ? pvMymemoryEmail.value.trim() : "",
      geminiKey: pvGeminiKey.value.trim(),
      geminiModel: pvGeminiModel.value.trim() || "gemini-2.5-flash",
      groqKey: pvGroqKey.value.trim(),
      groqModel: pvGroqModel.value.trim() || "llama-3.3-70b-versatile",
      ollamaUrl: pvOllamaUrl.value.trim() || "http://localhost:11434",
      ollamaModel: pvOllamaModel.value.trim() || "qwen2.5:7b",
      customUrl: pvCustomUrl.value.trim(),
      customKey: pvCustomKey.value.trim(),
      customModel: pvCustomModel.value.trim()
    };
    if (pvWhisperMode) patch.whisperMode = pvWhisperMode.value;
    if (pvWhisperLang) patch.whisperLang = pvWhisperLang.value;
    if (pvWhisperUrl) patch.whisperLocalUrl = pvWhisperUrl.value.trim();
    Object.assign(store.settings, patch);
    return patch;
  }

  document.getElementById("btn-save-providers")?.addEventListener("click", () => {
    const patch = collectProviderPatch();
    const origins = Array.from(
      new Set([
        ...getRequiredOriginsForProvider(store.settings.provider, store.settings),
        ...getRequiredOriginsForProvider("whisper", store.settings)
      ])
    );
    requestOriginsIfNeeded(origins).then(() => {
      setPvDirty(false);
      saveSettingsPatch(patch);
    });
  });

  document.getElementById("btn-test-provider")?.addEventListener("click", () => {
    collectProviderPatch();
    const origins = getRequiredOriginsForProvider(store.settings.provider, store.settings);
    const resEl = document.getElementById("test-result");
    resEl.style.color = "var(--accent)";
    resEl.textContent = "...";
    requestOriginsIfNeeded(origins).then(() => {
      api.runtime.sendMessage(
        { type: MSG.TEST_TRANSLATE, texts: ["I've got to get away and let you go"], settings: store.settings },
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
    api.runtime.sendMessage({ type: MSG.CLEAR_CACHE }, (res) => {
      if (res?.success) showToast(t("toast_cache_cleared"));
    });
  });

  prCustomPrompt?.addEventListener("input", () => setPrDirty(true));
  document.getElementById("btn-save-prompt")?.addEventListener("click", () => {
    const customPrompt = prCustomPrompt.value.trim();
    setPrDirty(false);
    saveSettingsPatch({ customPrompt });
  });
  document.getElementById("btn-reset-prompt")?.addEventListener("click", () => {
    prCustomPrompt.value = "";
    setPrDirty(false);
    saveSettingsPatch({ customPrompt: "" });
  });

  return { fillProviders, fillPrompt, setPvDirty, setPrDirty };
}
