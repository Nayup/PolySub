import { getApi } from "../platform/api.js";
import { mergeSettings } from "../core/constants.js";
import { MSG } from "../core/messages.js";
import { isAllowedBiliSubUrl } from "../core/translator-utils.js";
import { createCacheStore } from "../platform/idb-cache.js";
import {
  isAllowedExtensionSender,
  isBilibiliSender,
  isExtensionPageSender
} from "../platform/sender-auth.js";
import { createStorageCoordinator } from "../platform/storage-coordinator.js";
import { safeFetchJson } from "../providers/http.js";
import { createTranslationProviderRegistry } from "../providers/translation/registry.js";
import { createLyricsService } from "../providers/lyrics/registry.js";
import { callWhisperASR } from "../providers/asr/whisper-client.js";
import { createTranslationService } from "../features/translation/translation-service.js";

const api = getApi();
const cacheStore = createCacheStore();
const storageCoordinator = createStorageCoordinator(api);
const providerRegistry = createTranslationProviderRegistry(api);
const translationService = createTranslationService({ cacheStore, providerRegistry, api });
const lyricsService = createLyricsService({ cacheStore });

async function getStoredSettings() {
  try {
    const res = await api.storage.local.get("ltSettings");
    return mergeSettings(res?.ltSettings);
  } catch {
    return mergeSettings(null);
  }
}

// Synchronous top-level MV3 Service Worker listener registration
api.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || typeof request !== "object") return false;
  if (!isAllowedExtensionSender(sender, api)) {
    sendResponse({ success: false, error: "Unauthorized sender" });
    return false;
  }

  if (request.type === MSG.STORAGE_MUTATE) {
    (async () => {
      try {
        const value = await storageCoordinator.handleStorageMutate(request, sender);
        sendResponse({ success: true, value });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.type === MSG.FETCH_LRCLIB_LYRICS) {
    (async () => {
      try {
        const settings = await getStoredSettings();
        const data = await lyricsService.fetchLyrics(request, settings);
        sendResponse({ success: true, ...data });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.type === MSG.TRANSLATE_WORD) {
    (async () => {
      try {
        const settings = await getStoredSettings();
        const tl = request.targetLang || settings.targetLang || "vi";
        const sl = request.sourceLang || "auto";
        const out = await translationService.lookupWord(request.text, sl, tl, settings, request.contextSentence);
        sendResponse({ success: true, ...out });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.type === MSG.TRANSLATE_BATCH) {
    (async () => {
      try {
        const settings = await getStoredSettings();
        const tl = request.targetLang || settings.targetLang || "vi";
        const out = await translationService.runBatchTranslate(
          Array.isArray(request.texts) ? request.texts : [],
          request.sourceLang || "auto",
          tl,
          settings,
          { forceRefresh: !!request.forceRefresh }
        );
        sendResponse({ success: true, ...out });
      } catch (err) {
        sendResponse({ success: false, error: err.message, status: err.status || 0 });
      }
    })();
    return true;
  }

  if (request.type === MSG.WHISPER_TRANSCRIBE) {
    (async () => {
      try {
        const settings = await getStoredSettings();
        const payload = request.audioBase64 || request.bytes;
        const segments = await callWhisperASR(payload, request.mimeType, settings);
        sendResponse({ success: true, segments });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.type === MSG.CHECK_ASR_READY) {
    (async () => {
      try {
        const settings = await getStoredSettings();
        if ((settings.whisperMode || "groq") === "groq" && !settings.groqKey?.trim()) {
          sendResponse({ ready: false, error: "Cần nhập Groq API Key trong ⚙️ Cấu hình trình dịch để tạo sub AI miễn phí." });
          return;
        }
        sendResponse({ ready: true });
      } catch (err) {
        sendResponse({ ready: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.type === MSG.FETCH_BILI_SUB_URL) {
    (async () => {
      try {
        if (!isBilibiliSender(sender, api) || !isAllowedBiliSubUrl(request.url)) {
          throw new Error("Blocked disallowed subtitle URL");
        }
        const safeUrl = request.url.startsWith("//") ? "https:" + request.url : request.url.trim();
        const data = await safeFetchJson(safeUrl, { credentials: "omit" }, 10000, "Bilibili Subtitle");
        sendResponse({ success: true, data });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.type === MSG.TEST_TRANSLATE) {
    (async () => {
      try {
        if (!isExtensionPageSender(sender, api)) {
          throw new Error("Unauthorized test request");
        }
        const s = mergeSettings(request.settings);
        const tl = s.targetLang || "vi";
        const out = await translationService.runBatchTranslate(request.texts || ["I love you so"], "en", tl, s, { forceRefresh: true });
        sendResponse({ success: true, translations: out.translations, fallbackUsed: out.fallbackUsed });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.type === MSG.CLEAR_CACHE) {
    (async () => {
      try {
        if (!isExtensionPageSender(sender, api)) throw new Error("Unauthorized");
        await cacheStore.clearAllCaches();
        sendResponse({ success: true });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  return false;
});
