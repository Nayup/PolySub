import { getApi } from "../platform/api.js";
import { requireProviderPermission } from "../platform/permissions.js";
import { mergeDubbing, speechProfile } from "../core/dubbing.js";
import { mergeSettings, restrictCloud } from "../core/constants.js";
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
import { fetchGoogleTtsAudio, normalizeGoogleTtsLang } from "../providers/translation/google.js";
import { clearExampleCache } from "../providers/translation/examples.js";
import { createTranslationProviderRegistry } from "../providers/translation/registry.js";
import { createPhoneticProviderRegistry } from "../providers/phonetic/registry.js";
import { createLyricsService } from "../providers/lyrics/registry.js";
import { callWhisperASR } from "../providers/asr/whisper-client.js";
import { createTranslationService } from "../features/translation/translation-service.js";
import { createSpeechGateway } from "../features/dubbing/gateway.js";

const api = getApi();
const speechGateway = createSpeechGateway(api);
const cacheStore = createCacheStore();
const storageCoordinator = createStorageCoordinator(api);
const providerRegistry = createTranslationProviderRegistry(api);
const phoneticRegistry = createPhoneticProviderRegistry(api);
const translationService = createTranslationService({ cacheStore, providerRegistry, phoneticRegistry, api });
const lyricsService = createLyricsService({ cacheStore });
const ttsCache = new Map();
const TTS_CACHE_MAX = 40;

function setTtsCache(key, value) {
  if (ttsCache.has(key)) ttsCache.delete(key);
  ttsCache.set(key, value);
  if (ttsCache.size > TTS_CACHE_MAX) {
    const oldest = ttsCache.keys().next().value;
    if (oldest !== undefined) ttsCache.delete(oldest);
  }
}

// Enabled is shared across tabs. Invalidate existing requests even if the
// user switches back on before a provider's retry delay has elapsed.
let processing = new AbortController();
api.storage.onChanged?.addListener((changes, area) => {
  if (area === "session" && Object.keys(changes).some(key => key.startsWith("ttsKey:"))) {
    speechGateway.cancel();
    speechGateway.resetCooldown();
  }
  if (area !== "local") return;
  if (changes.ltDubbing) {
    const { oldValue, newValue } = changes.ltDubbing;
    if (speechProfile(mergeDubbing(oldValue), "") !== speechProfile(mergeDubbing(newValue), "")) {
      speechGateway.cancel();
      speechGateway.resetCooldown();
    }
  }
  if (!changes.ltSettings) return;
  const {oldValue, newValue} = changes.ltSettings;
  if (oldValue?.targetLang !== newValue?.targetLang) speechGateway.cancel();
  if (newValue?.enabled !== false && oldValue?.provider === newValue?.provider &&
      oldValue?.allowCloudForLocal === newValue?.allowCloudForLocal &&
      oldValue?.customUrl === newValue?.customUrl && oldValue?.whisperMode === newValue?.whisperMode) return;
  speechGateway.cancel();
  processing.abort();
  processing = new AbortController();
});

async function getStoredSettings() {
  const signal = processing.signal;
  const res = await api.storage.local.get("ltSettings");
  const settings = mergeSettings(res?.ltSettings);
  if (!settings.enabled || signal.aborted) throw new Error("PolySub is off");
  return { ...settings, signal };
}

async function getStoredAppearanceRaw() {
  try {
    const res = await api.storage.local.get("ltAppearance");
    return res?.ltAppearance && typeof res.ltAppearance === "object" ? res.ltAppearance : null;
  } catch {
    return null;
  }
}

// Synchronous top-level MV3 Service Worker listener registration
api.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || typeof request !== "object") return false;
  if (!isAllowedExtensionSender(sender, api)) {
    sendResponse({ success: false, error: "Unauthorized sender" });
    return false;
  }

  if ([MSG.DUBBING_SYNTHESIZE, MSG.DUBBING_ABORT, MSG.DUBBING_TEST, MSG.DUBBING_HEALTH].includes(request.type)) {
    speechGateway.handle(request, sender).then(data => sendResponse({ success: true, ...data }))
      .catch(err => sendResponse({ success: false, error: err.name === "AbortError" && !err.isTimeout
        ? "dub_cancelled" : /^dub_[a-z_]+$/.test(err.message) ? err.message : "dub_service_error" }));
    return true;
  }

  if (request.type === MSG.GET_FRAME_ID) {
    sendResponse({ frameId: sender.frameId });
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
        if (restrictCloud(settings)) throw new Error("Online lyrics disabled in local mode");
        await requireProviderPermission("lyrics", {
          enableSponsorBlock: settings.enableSponsorBlock, customQuery: request.customQuery
        }, api);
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
        const [settings, rawAppearance] = await Promise.all([getStoredSettings(), getStoredAppearanceRaw()]);
        const tl = request.targetLang || settings.targetLang || "vi";
        const sl = request.sourceLang || "auto";
        const ipaAccent = request.ipaAccent || rawAppearance?.ipaAccent || "auto";
        const out = await translationService.lookupWord(request.text, sl, tl, settings, request.contextSentence, { ipaAccent });
        sendResponse({ success: true, ...out });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.type === MSG.FETCH_TTS_AUDIO) {
    (async () => {
      try {
        const settings = isExtensionPageSender(sender, api)
          ? mergeSettings((await api.storage.local.get("ltSettings")).ltSettings) : await getStoredSettings();
        if (restrictCloud(settings)) {
          sendResponse({ success: false, localOnly: true });
          return;
        }
        const cleanText = String(request.text || "").replace(/\s+/g, " ").trim().slice(0, 200);
        if (!cleanText) throw new Error("Empty TTS text");
        const normLang = normalizeGoogleTtsLang(request.lang);
        const cacheKey = `${normLang}::${cleanText}`;
        if (ttsCache.has(cacheKey)) {
          const cached = ttsCache.get(cacheKey);
          setTtsCache(cacheKey, cached);
          sendResponse({ success: true, ...cached });
          return;
        }
        const signal = settings.signal || processing.signal;
        const out = await fetchGoogleTtsAudio(cleanText, normLang, signal);
        signal.throwIfAborted();
        setTtsCache(cacheKey, out);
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
        const [settings, rawAppearance] = await Promise.all([getStoredSettings(), getStoredAppearanceRaw()]);
        const tl = request.targetLang || settings.targetLang || "vi";
        const appearancePhonetic =
          rawAppearance && typeof rawAppearance.showPhonetic === "boolean"
            ? rawAppearance.showPhonetic
            : !!settings.showPhonetic;
        const needPhonetic =
          request.needPhonetic !== undefined ? !!request.needPhonetic : appearancePhonetic;
        const ipaAccent = request.ipaAccent || rawAppearance?.ipaAccent || "auto";
        const videoTitle = typeof request.videoTitle === "string" ? request.videoTitle.trim().slice(0, 160) : "";
        const prevContext = Array.isArray(request.prevContext)
          ? request.prevContext
              .slice(-3)
              .filter((row) => row && typeof row.orig === "string" && row.orig.trim())
              .map((row) => ({
                orig: row.orig.trim().slice(0, 180),
                trans: typeof row.trans === "string" ? row.trans.trim().slice(0, 180) : ""
              }))
          : [];
        const out = await translationService.runBatchTranslate(
          Array.isArray(request.texts) ? request.texts : [],
          request.sourceLang || "auto",
          tl,
          settings,
          {
            forceRefresh: !!request.forceRefresh,
            needTranslation: request.needTranslation !== false,
            needPhonetic, ipaAccent, allowOnlineOov: request.allowOnlineOov,
            context: (videoTitle || prevContext.length) ? { videoTitle, prevContext } : null
          }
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
        if (restrictCloud(settings) && settings.whisperMode !== "local") throw new Error("Select Local Whisper in Settings");
        await requireProviderPermission("whisper", settings, api);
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
        if (restrictCloud(settings) && settings.whisperMode !== "local") throw new Error("Select Local Whisper in Settings");
        await requireProviderPermission("whisper", settings, api);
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
        const { signal } = await getStoredSettings();
        const safeUrl = request.url.startsWith("//") ? "https:" + request.url : request.url.trim();
        const data = await safeFetchJson(safeUrl, { credentials: "omit", signal }, 10000, "Bilibili Subtitle");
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
        await requireProviderPermission(s.provider, s, api);
        // The test sentence is English. Exercise the selected provider even when the UI target is English.
        const tl = s.targetLang === "en" ? "vi" : s.targetLang || "vi";
        const out = await translationService.runBatchTranslate(request.texts || ["I love you so"], "en", tl,
          { ...s, fallbackProvider: "none", signal: processing.signal },
          { forceRefresh: true, needPhonetic: false });
        if (!out.translations.length || out.translationStatus.some((status) => status !== "ready")) {
          throw new Error(out.translationError || "No translation returned");
        }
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
        processing.abort();
        processing = new AbortController();
        ttsCache.clear();
        clearExampleCache();
        phoneticRegistry.clearCache();
        await Promise.all([cacheStore.clearAllCaches(), speechGateway.clear()]);
        await storageCoordinator.publishCacheClear();
        sendResponse({ success: true });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  return false;
});
