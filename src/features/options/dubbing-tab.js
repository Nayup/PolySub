import { CLOUD_VOICES, castPlaceholder, dubbingPatch, mergeDubbing, resolveSlotVoice, ttsOrigins } from "../../core/dubbing.js";
import { restrictCloud } from "../../core/constants.js";
import { toSpeechBcp47 } from "../../core/language.js";
import { MSG } from "../../core/messages.js";
import { DIALOGUE_SLOTS } from "../../core/speaker-diarization.js";
import { patchDubbing } from "../../platform/storage.js";
import {
  clipBlob,
  resolveSystemSlotDriver,
  selectSlotSystemVoice,
  selectVoice,
  synthesizeFreeNeuralSlotBlob
} from "../dubbing/audio-player.js";
import { transformAudioBlobsToClip } from "../dubbing/pitch-shift.js";

const samples = {
  vi: "Xin chào, đây là giọng thuyết minh của PolySub.", en: "Welcome. This is a sample of the narration.",
  ja: "こんにちは。音声のサンプルです。", ko: "안녕하세요. 음성 예시입니다.",
  "zh-CN": "你好，这是配音示例。", fr: "Bonjour, voici un exemple de narration.",
  de: "Hallo, dies ist eine Hörprobe."
};

export function createDubbingTab({ api, t, store, requestOriginsIfNeeded }) {
  const el = id => document.getElementById("tts-" + id);
  const provider = el("provider");
  let saved = mergeDubbing(), dirty = false, busy = false, preview, utter, token = 0;
  const target = () => toSpeechBcp47(store.settings.targetLang);

  function result(key) {
    el("result").textContent = key ? t(key) : "";
  }

  function stop() {
    token++;
    if (preview) {
      preview.pause();
      URL.revokeObjectURL(preview.src);
      preview = null;
    }
    if (utter) {
      utter.onend = utter.onerror = null;
      speechSynthesis.cancel();
      utter = null;
    }
  }

  function buttons() {
    el("save").disabled = busy;
    const lockTest = dirty || busy;
    el("test").disabled = el("health").disabled = lockTest;
    for (const slot of DIALOGUE_SLOTS) el("test-" + slot).disabled = lockTest;
  }

  function populateVoiceSelect(select, list, selected, autoLabel) {
    select.replaceChildren(new Option(autoLabel, ""));
    for (const voice of list) {
      select.add(new Option(voice.name + (voice.localService ? "" : " · " + t("dub_online")), voice.name));
    }
    if (list.some(v => v.name === selected)) select.value = selected;
  }

  function voices() {
    const list = (globalThis.speechSynthesis?.getVoices() || []).filter(v =>
      v.lang.split(/[-_]/)[0].toLowerCase() === target().split("-")[0].toLowerCase() &&
      (!restrictCloud(store.settings) || v.localService === true));
    const headLabel = (list.length ? t("dub_auto") : t("dub_unavailable")) + " · " + target();

    const mainSelect = el("voices");
    const mainSelected = dirty ? mainSelect.value : saved.provider === "system" ? saved.voice : "";
    populateVoiceSelect(mainSelect, list, mainSelected, headLabel);

    for (const slot of DIALOGUE_SLOTS) {
      const slotSelect = el("sys-" + slot);
      const slotKey = "voice" + slot;
      const slotSelected = dirty ? slotSelect.value : saved.provider === "system" ? saved[slotKey] : "";
      populateVoiceSelect(slotSelect, list, slotSelected, t("dub_auto") + " · " + slot);
    }
  }

  function refresh() {
    const id = provider.value;
    const cloud = CLOUD_VOICES.includes(id);
    const local = id === "local";
    const system = id === "system";
    const multi = el("speakerMode").value === "auto";
    el("endpoint-row").hidden = el("health").hidden = !local;
    el("region-row").hidden = id !== "azure";
    el("key-row").hidden = !cloud;
    el("voices-row").hidden = !system;
    el("model-row").hidden = !["openai", "elevenlabs", "local"].includes(id);
    for (const name of ["voice", "fallback", "cacheMB"]) el(name + "-row").hidden = system;
    el("cast-row").hidden = !multi;
    for (const slot of DIALOGUE_SLOTS) {
      el("sys-" + slot).hidden = !system;
      el("voice" + slot).hidden = system;
      el("voice" + slot).placeholder = castPlaceholder(id, target(), slot);
    }
    el("speed").min = id === "elevenlabs" ? 0.7 : 0.5;
    el("speed").max = id === "elevenlabs" ? 1.2 : 2;
    el("speed-value").value = Number(el("speed").value).toFixed(2) + "×";
    el("voice").placeholder = ({ openai: "alloy", azure: "vi-VN-HoaiMyNeural", "google-tts": "vi-VN-Wavenet-A",
      elevenlabs: "Voice ID", local: "af_heart" })[id] || "";
    el("model").placeholder = ({ openai: "gpt-4o-mini-tts", elevenlabs: "eleven_flash_v2_5", local: "kokoro" })[id] || "";
    el("notice").textContent = t(cloud ? restrictCloud(store.settings) ? "dub_restricted" : "dub_cost" :
      system ? "dub_system_note" : "dub_local_note") + (id === "openai" ? " " + t("dub_legacy") : "");
    voices();
    buttons();
  }

  function fill(raw, force = false) {
    saved = mergeDubbing(raw);
    if (dirty && !force) return;
    dirty = false;
    for (const key of ["provider", "region", "voice", "model", "endpoint", "speed", "cacheMB", "gapMs", "speakerMode"]) {
      el(key).value = saved[key];
    }
    for (const slot of DIALOGUE_SLOTS) {
      el("voice" + slot).value = saved.provider === "system" ? "" : saved["voice" + slot];
      el("sys-" + slot).value = "";
    }
    for (const key of ["merge", "fallback"]) el(key).checked = saved[key];
    el("key").value = el("voices").value = "";
    el("forget").checked = false;
    refresh();
  }

  document.getElementById("tab-dubbing").addEventListener("input", () => {
    stop();
    dirty = true;
    result("dub_unsaved");
    el("speed-value").value = Number(el("speed").value).toFixed(2) + "×";
    buttons();
  });

  el("speakerMode").addEventListener("change", refresh);

  provider.addEventListener("change", () => {
    const sameProvider = provider.value === saved.provider;
    el("voice").value = sameProvider && provider.value !== "system" ? saved.voice : "";
    el("model").value = sameProvider ? saved.model : "";
    for (const slot of DIALOGUE_SLOTS) {
      el("voice" + slot).value = sameProvider && provider.value !== "system" ? saved["voice" + slot] : "";
      el("sys-" + slot).value = "";
    }
    el("key").value = "";
    el("forget").checked = false;
    refresh();
  });

  const error = err => result(/^dub_[a-z_]+$/.test(err?.message) ? err.message : "dub_service_error");

  el("save").addEventListener("click", async () => {
    stop();
    busy = true;
    buttons();
    const id = provider.value;
    try {
      const castFields = {};
      for (const slot of DIALOGUE_SLOTS) {
        castFields["voice" + slot] = el(id === "system" ? "sys-" + slot : "voice" + slot).value;
      }
      const fields = dubbingPatch({
        provider: id,
        voice: el(id === "system" ? "voices" : "voice").value,
        speakerMode: el("speakerMode").value,
        ...castFields,
        model: el("model").value,
        region: id === "azure" ? el("region").value : saved.region,
        endpoint: id === "local" ? el("endpoint").value : saved.endpoint,
        gapMs: Number(el("gapMs").value),
        cacheMB: Number(el("cacheMB").value),
        speed: Number(el("speed").value),
        merge: el("merge").checked,
        fallback: el("fallback").checked
      });
      const hasAnyVoice = Boolean(fields.voice || (fields.speakerMode === "auto" && DIALOGUE_SLOTS.every(s => fields["voice" + s])));
      if ((id === "local" && (!fields.model || !hasAnyVoice)) || (id === "elevenlabs" && !hasAnyVoice && !el("forget").checked)) {
        throw new Error("dub_voice_error");
      }
      const cloud = CLOUD_VOICES.includes(id);
      const secret = cloud ? el("forget").checked ? "" : el("key").value.trim() || undefined : undefined;
      if (cloud && restrictCloud(store.settings) && secret !== "") throw new Error("dub_restricted");
      if (secret !== "" && !await requestOriginsIfNeeded(ttsOrigins(fields))) throw new Error("dub_permission");
      if (id !== provider.value) return;
      if (cloud && secret === undefined && !(await api.storage.session.get("ttsKey:" + id))["ttsKey:" + id]) {
        throw new Error("dub_key_missing");
      }
      const next = await patchDubbing(fields, api, secret);
      fill(next, true);
      result(secret === "" ? "dub_forgotten" : "toast_saved");
    } catch (err) { error(err); }
    finally { busy = false; buttons(); }
  });

  async function test(health, slot = "N") {
    stop();
    const run = token;
    busy = true;
    buttons();
    result("dub_pending");
    try {
      const text = samples[store.settings.targetLang] || samples.en;
      const localOnly = restrictCloud(store.settings);
      if (saved.provider === "system") {
        if (slot !== "N" && saved.speakerMode === "auto" && !localOnly) {
          const driverSpec = await resolveSystemSlotDriver(target(), saved, localOnly, slot);
          if (run !== token) return;
          if (driverSpec.driver === "free-neural") {
            const blob = await synthesizeFreeNeuralSlotBlob(
              text,
              target(),
              slot,
              msg => api.runtime.sendMessage(msg)
            );
            if (run !== token) return;
            preview = new Audio(URL.createObjectURL(blob));
            preview.volume = Math.min(1, saved.volume / 100);
            preview.onended = () => { if (run === token) { stop(); result("dub_ready"); } };
            await preview.play();
            if (run === token) result("dub_speaking");
            return;
          }
        }
        const spec = slot !== "N" && saved.speakerMode === "auto"
          ? await selectSlotSystemVoice(target(), saved, localOnly, slot)
          : { voice: await selectVoice(target(), saved.voice, localOnly), pitch: 1, rateMul: 1 };
        if (run !== token) return;
        utter = new SpeechSynthesisUtterance(text);
        utter.voice = spec.voice;
        if (spec.pitch && spec.pitch !== 1) utter.pitch = spec.pitch;
        utter.lang = target();
        utter.rate = Math.min(2, Math.max(0.5, saved.speed * (spec.rateMul || 1)));
        utter.volume = Math.min(1, saved.volume / 100);
        utter.onend = () => { utter = null; result("dub_ready"); };
        utter.onerror = () => { utter = null; result("dub_audio_error"); };
        speechSynthesis.speak(utter);
      } else {
        const payload = { type: health ? MSG.DUBBING_HEALTH : MSG.DUBBING_TEST, text };
        if (!health && slot !== "N") payload.slot = slot;
        const response = await api.runtime.sendMessage(payload);
        if (run !== token) return;
        if (!response?.success) throw new Error(response?.error);
        if (health) return result("dub_connected");
        const resolved = slot !== "N" && saved.speakerMode === "auto"
          ? resolveSlotVoice(saved, target(), slot)
          : null;
        const semitones = resolved?.detuneCents ? (resolved.detuneCents / 100) * 2.8 : 0;
        const blob = Math.abs(semitones) >= 0.2
          ? await transformAudioBlobsToClip([{ audioBase64: response.audioBase64, mimeType: response.mime }], semitones)
          : clipBlob(response);
        if (run !== token) return;
        preview = new Audio(URL.createObjectURL(blob));
        preview.volume = Math.min(1, saved.volume / 100);
        preview.onended = () => { if (run === token) { stop(); result("dub_ready"); } };
        await preview.play();
      }
      if (run === token) result("dub_speaking");
    } catch (err) { if (run === token) { stop(); error(err); } }
    finally { busy = false; buttons(); }
  }

  el("test").addEventListener("click", () => test(false, "N"));
  el("health").addEventListener("click", () => test(true));
  for (const slot of DIALOGUE_SLOTS) {
    el("test-" + slot).addEventListener("click", () => test(false, slot));
  }
  globalThis.speechSynthesis?.addEventListener?.("voiceschanged", voices);
  window.addEventListener("pagehide", stop);
  return { fill, refresh, stop };
}
