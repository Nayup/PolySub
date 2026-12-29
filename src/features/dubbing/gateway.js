import { mergeSettings, restrictCloud } from "../../core/constants.js";
import { CLOUD_VOICES, dubbingPatch, mergeDubbing, slotSpeechProfile, speechProfile, ttsOrigins } from "../../core/dubbing.js";
import { toSpeechBcp47 } from "../../core/language.js";
import { MSG } from "../../core/messages.js";
import { SPEAKER_SLOTS } from "../../core/speaker-diarization.js";
import { hasOriginsPermission } from "../../platform/permissions.js";
import { isExtensionPageSender, isSupportedContentSender } from "../../platform/sender-auth.js";
import { clipKey, createAudioCache } from "../../platform/audio-cache.js";
import { encodeClip, synthesize, testLocal } from "../../providers/tts/registry.js";

export const AZURE_RPM_BUDGET = 90;

function validateTurns(rawTurns, provider) {
  if (rawTurns === undefined || rawTurns === null) return null;
  if (provider !== "azure" || !Array.isArray(rawTurns) || rawTurns.length < 2 || rawTurns.length > 6) {
    throw new Error("dub_invalid");
  }
  const clean = [];
  let totalLen = 0;
  for (const item of rawTurns) {
    if (!item || typeof item !== "object" || !SPEAKER_SLOTS.includes(item.slot) || typeof item.text !== "string") {
      throw new Error("dub_invalid");
    }
    const text = item.text.trim().replace(/\s+/g, " ");
    if (!text) throw new Error("dub_invalid");
    totalLen += text.length;
    if (totalLen > 500) throw new Error("dub_invalid");
    clean.push({ slot: item.slot, text });
  }
  return clean;
}

export function createSpeechGateway(api, cache = createAudioCache()) {
  const jobs = new Set();
  const lanes = new Map();
  const cooldown = new Map();
  let azureTimes = [];

  function cancel(match = () => true) {
    for (const job of jobs) if (match(job)) job.controller.abort();
  }

  // One lane per provider across frames. Check IndexedDB cache outside the network lane first.
  function enqueue(provider, task) {
    const result = (lanes.get(provider) || Promise.resolve()).then(task);
    const settled = result.catch(() => {});
    lanes.set(provider, settled);
    settled.then(() => { if (lanes.get(provider) === settled) lanes.delete(provider); });
    return result;
  }

  async function handle(msg, sender) {
    const preview = msg.type === MSG.DUBBING_TEST || msg.type === MSG.DUBBING_HEALTH;
    if (preview ? !isExtensionPageSender(sender, api) :
        (!isSupportedContentSender(sender, api) || isExtensionPageSender(sender, api) || !Number.isInteger(sender.tab?.id))) {
      throw new Error("dub_denied");
    }
    const owner = [sender.tab?.id, sender.frameId, sender.documentId, msg.epoch].join("/");
    if (msg.type === MSG.DUBBING_ABORT) {
      cancel(job => job.owner === owner);
      return {};
    }
    if (jobs.size >= 32) throw new Error("dub_limit");
    const job = { owner, controller: new AbortController() };
    const { signal } = job.controller;
    jobs.add(job);
    try {
      const stored = await api.storage.local.get(["ltDubbing", "ltSettings"]);
      const settings = mergeSettings(stored.ltSettings);
      const baseConfig = mergeDubbing(stored.ltDubbing);
      const previewPatch = preview && msg.previewConfig && typeof msg.previewConfig === "object"
        ? dubbingPatch(msg.previewConfig, false)
        : null;
      const config = previewPatch ? { ...baseConfig, ...previewPatch } : baseConfig;
      const { provider, cacheMB } = config;
      const target = settings.targetLang;
      const profile = speechProfile(config, target);
      if ((!preview && (!settings.enabled || msg.profile !== profile)) || provider === "system" ||
          (restrictCloud(settings) && provider !== "local")) throw new Error("dub_restricted");
      if (!await hasOriginsPermission(ttsOrigins(config), api)) throw new Error("dub_permission");
      signal.throwIfAborted();
      if (msg.type === MSG.DUBBING_HEALTH) {
        if (provider !== "local") throw new Error("dub_invalid");
        return await testLocal(config, signal);
      }
      const slot = msg.slot === undefined ? "N" : msg.slot;
      if (!SPEAKER_SLOTS.includes(slot)) throw new Error("dub_invalid");
      const turns = validateTurns(msg.turns, provider);
      if (typeof msg.text !== "string" || !msg.text.trim() || msg.text.length > 500) throw new Error("dub_invalid");
      const text = msg.text.trim().replace(/\s+/g, " ");
      let secret;
      if (CLOUD_VOICES.includes(provider)) {
        const previewKey = preview && typeof msg.previewSecret === "string" ? msg.previewSecret.trim() : "";
        const id = "ttsKey:" + provider;
        secret = previewKey || (await api.storage.session.get(id))[id];
        if (!secret) throw new Error("dub_key_missing");
      }
      const persist = !preview && cacheMB && !sender.tab?.incognito;
      const slotProf = slotSpeechProfile(config, target, slot, turns);
      const cacheText = turns ? JSON.stringify(turns) : text;
      const key = persist && await clipKey(slotProf, cacheText);
      if (key) {
        const hit = await cache.get(key).catch(() => null);
        signal.throwIfAborted();
        if (hit) return encodeClip(hit);
      }
      return await enqueue(provider, async () => {
        signal.throwIfAborted();
        const cached = key && await cache.get(key).catch(() => null);
        signal.throwIfAborted();
        if (cached) return encodeClip(cached);
        const now = Date.now();
        if (now < cooldown.get(provider)) throw new Error("dub_limit");
        if (provider === "azure") {
          azureTimes = azureTimes.filter(time => time > now - 60000);
          if (azureTimes.length >= AZURE_RPM_BUDGET) throw new Error("dub_limit");
          azureTimes.push(now);
        }
        // A timed-out or abandoned POST can still be billed. Never retry it automatically.
        let data;
        try {
          data = await synthesize(config, toSpeechBcp47(target), text, secret, signal, { slot, turns });
        } catch (error) {
          if (error.message === "dub_limit") cooldown.set(provider, now + 60000);
          throw error;
        }
        signal.throwIfAborted();
        if (key) await cache.put(key, data, cacheMB, signal).catch(() => {});
        signal.throwIfAborted();
        return encodeClip(data);
      });
    } finally { jobs.delete(job); }
  }

  return {
    handle,
    cancel,
    resetCooldown: () => cooldown.clear(),
    clear: () => { cancel(); cooldown.clear(); return cache.clear(); }
  };
}
