import {
  CLOUD_VOICES,
  castPlaceholder,
  dubbingPatch,
  getBuiltinVoiceCatalog,
  isRoleVoiceEnabled,
  mergeDubbing,
  resolveSlotVoice,
  ttsOrigins
} from "../../core/dubbing.js";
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
  let serverLocalVoices = null;
  const target = () => toSpeechBcp47(store.settings.targetLang);

  function result(key, extra = "") {
    const msg = key ? t(key) : "";
    el("result").textContent = extra ? `${msg}: ${extra}` : msg;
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
    if (el("refresh-voices")) el("refresh-voices").disabled = busy;
    for (const slot of DIALOGUE_SLOTS) el("test-" + slot).disabled = lockTest;
    const grid = el("catalog-grid");
    if (grid) {
      for (const btn of grid.querySelectorAll(".js-preview-voice")) btn.disabled = busy;
    }
  }

  function currentSampleText() {
    const custom = el("preview-text")?.value?.trim();
    return custom || samples[store.settings.targetLang] || samples.en;
  }

  function markDirty() {
    dirty = true;
    result("dub_unsaved");
    buttons();
  }

  function activeMainVoiceId() {
    const id = provider.value;
    return (id === "system" ? el("voices").value : el("voice").value).trim();
  }

  function copyVoiceId(voiceId) {
    navigator.clipboard?.writeText?.(voiceId).catch(() => {});
    result("dub_copied_id", voiceId);
  }

  function selectCatalogMainVoice(voiceId) {
    const id = provider.value;
    if (id === "system") {
      el("voices").value = voiceId;
    } else {
      el("voice").value = voiceId;
      if (id === "local" && !el("model").value.trim()) {
        el("model").value = "bambu";
      }
    }
    navigator.clipboard?.writeText?.(voiceId).catch(() => {});
    markDirty();
    result("dub_copied_id", voiceId);
    renderCatalog();
  }

  function assignCatalogSlotVoice(slot, voiceId) {
    const id = provider.value;
    if (id === "system") {
      el("sys-" + slot).value = voiceId;
    } else {
      el("voice" + slot).value = voiceId;
      if (id === "local" && !el("model").value.trim()) {
        el("model").value = "bambu";
      }
    }
    markDirty();
  }

  function currentCatalogItems() {
    const id = provider.value;
    if (id === "system") {
      const list = (globalThis.speechSynthesis?.getVoices() || []).filter(v =>
        v.lang.split(/[-_]/)[0].toLowerCase() === target().split("-")[0].toLowerCase() &&
        (!restrictCloud(store.settings) || v.localService === true));
      return list.map(v => ({
        id: v.name,
        name: v.name,
        gender: /female|woman|hoaimy|jenny|zira|google\s+(?!.*male)/i.test(v.name)
          ? "female"
          : /male|man|namminh|\ban\b|guy|david/i.test(v.name) ? "male" : "neutral",
        region: v.localService ? v.lang : `${v.lang} · ${t("dub_online")}`
      }));
    }
    if (id === "local" && Array.isArray(serverLocalVoices) && serverLocalVoices.length) {
      return serverLocalVoices;
    }
    return getBuiltinVoiceCatalog(id, target());
  }

  function renderCatalog() {
    const row = el("catalog-row");
    const grid = el("catalog-grid");
    if (!row || !grid) return;
    const id = provider.value;
    const items = currentCatalogItems();
    row.hidden = id === "elevenlabs" || items.length === 0;
    if (el("refresh-voices")) el("refresh-voices").hidden = id !== "local";
    if (el("preview-text") && !el("preview-text").value) {
      el("preview-text").value = samples[store.settings.targetLang] || samples.en;
    }
    if (row.hidden) {
      grid.replaceChildren();
      return;
    }

    const currentMain = activeMainVoiceId();
    const showSlotAssign = isRoleVoiceEnabled(el("speakerMode").value);
    const frag = document.createDocumentFragment();

    for (const item of items) {
      const isSelected = currentMain && currentMain.toLowerCase() === item.id.toLowerCase();
      const card = document.createElement("div");
      card.className = "tts-voice-card" + (isSelected ? " is-selected" : "");

      const top = document.createElement("div");
      top.className = "tts-voice-top";
      const nameEl = document.createElement("span");
      nameEl.className = "tts-voice-name";
      nameEl.textContent = item.name;
      top.appendChild(nameEl);

      if (item.region || item.gender) {
        const tag = document.createElement("span");
        tag.className = "tts-voice-tag";
        tag.dataset.gender = item.gender || "neutral";
        const gLabel = item.gender === "male"
          ? t("dub_role_m1").replace(/\s*\d+$/, "")
          : item.gender === "female"
            ? t("dub_role_f1").replace(/\s*\d+$/, "")
            : "";
        tag.textContent = [gLabel, item.region].filter(Boolean).join(" · ");
        if (tag.textContent) top.appendChild(tag);
      }

      const idBtn = document.createElement("button");
      idBtn.type = "button";
      idBtn.className = "tts-voice-id";
      idBtn.title = t("dub_copy_id");
      idBtn.textContent = item.id;
      idBtn.addEventListener("click", () => copyVoiceId(item.id));

      const actions = document.createElement("div");
      actions.className = "tts-voice-actions";

      const playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.className = "tts-voice-btn js-preview-voice";
      playBtn.disabled = busy;
      playBtn.textContent = "▶ " + t("dub_preview_btn");
      playBtn.addEventListener("click", () => previewCatalogVoice(item.id));

      const pickBtn = document.createElement("button");
      pickBtn.type = "button";
      pickBtn.className = "tts-voice-btn" + (isSelected ? " is-primary" : "");
      pickBtn.textContent = t(isSelected ? "dub_active_main" : "dub_use_main");
      pickBtn.addEventListener("click", () => selectCatalogMainVoice(item.id));

      actions.append(playBtn, pickBtn);

      if (showSlotAssign) {
        for (const sl of DIALOGUE_SLOTS) {
          const sBtn = document.createElement("button");
          sBtn.type = "button";
          sBtn.className = "tts-slot-mini";
          sBtn.title = `${t("dub_role_" + sl.toLowerCase())} ← ${item.id}`;
          sBtn.textContent = sl;
          sBtn.addEventListener("click", () => assignCatalogSlotVoice(sl, item.id));
          actions.appendChild(sBtn);
        }
      }

      card.append(top, idBtn, actions);
      frag.appendChild(card);
    }

    grid.replaceChildren(frag);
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
    const multi = isRoleVoiceEnabled(el("speakerMode").value);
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
      elevenlabs: "Voice ID", local: "vi_nu2_bac" })[id] || "";
    el("model").placeholder = ({ openai: "gpt-4o-mini-tts", elevenlabs: "eleven_flash_v2_5", local: "bambu" })[id] || "";
    el("notice").textContent = t(cloud ? restrictCloud(store.settings) ? "dub_restricted" : "dub_cost" :
      system ? "dub_system_note" : "dub_local_note") + (id === "openai" ? " " + t("dub_legacy") : "");
    voices();
    renderCatalog();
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

  document.getElementById("tab-dubbing").addEventListener("input", e => {
    if (e.target === el("preview-text")) return;
    stop();
    dirty = true;
    result("dub_unsaved");
    el("speed-value").value = Number(el("speed").value).toFixed(2) + "×";
    if (e.target === el("voice") || e.target === el("voices")) renderCatalog();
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

  function draftPreviewConfig(voiceOverride = "") {
    const id = provider.value;
    return dubbingPatch({
      provider: id,
      voice: voiceOverride || (id === "system" ? el("voices").value : el("voice").value),
      model: el("model").value.trim() || (id === "local" ? "bambu" : id === "openai" ? "gpt-4o-mini-tts" : ""),
      region: id === "azure" ? el("region").value : saved.region,
      endpoint: id === "local" ? el("endpoint").value : saved.endpoint,
      speed: Number(el("speed").value),
      speakerMode: "off"
    });
  }

  async function loadLocalServerVoices() {
    stop();
    const run = token;
    busy = true;
    buttons();
    result("dub_pending");
    try {
      const previewCfg = draftPreviewConfig("vi_nu2_bac");
      if (!await requestOriginsIfNeeded(ttsOrigins(previewCfg))) throw new Error("dub_permission");
      const response = await api.runtime.sendMessage({
        type: MSG.DUBBING_HEALTH,
        previewConfig: previewCfg
      });
      if (run !== token) return;
      if (!response?.success) throw new Error(response?.error);
      if (Array.isArray(response.voices) && response.voices.length) {
        serverLocalVoices = response.voices;
      }
      if (response.modelId && !el("model").value.trim()) {
        el("model").value = response.modelId;
        dirty = true;
      }
      renderCatalog();
      result("dub_connected");
    } catch (err) {
      if (run === token) error(err);
    } finally {
      busy = false;
      buttons();
    }
  }

  async function previewCatalogVoice(voiceId) {
    stop();
    const run = token;
    busy = true;
    buttons();
    result("dub_pending");
    try {
      const text = currentSampleText();
      const id = provider.value;
      const localOnly = restrictCloud(store.settings);
      if (id === "system") {
        const voice = await selectVoice(target(), voiceId, localOnly);
        if (run !== token) return;
        utter = new SpeechSynthesisUtterance(text);
        utter.voice = voice;
        utter.lang = target();
        utter.rate = Math.min(2, Math.max(0.5, Number(el("speed").value) || 1));
        utter.volume = Math.min(1, saved.volume / 100);
        utter.onend = () => { utter = null; result("dub_ready"); };
        utter.onerror = () => { utter = null; result("dub_audio_error"); };
        speechSynthesis.speak(utter);
        result("dub_speaking");
        return;
      }
      const previewCfg = draftPreviewConfig(voiceId);
      if (CLOUD_VOICES.includes(id) && localOnly) throw new Error("dub_restricted");
      if (!await requestOriginsIfNeeded(ttsOrigins(previewCfg))) throw new Error("dub_permission");
      const response = await api.runtime.sendMessage({
        type: MSG.DUBBING_TEST,
        text,
        previewConfig: previewCfg,
        previewSecret: CLOUD_VOICES.includes(id) ? el("key").value.trim() : ""
      });
      if (run !== token) return;
      if (!response?.success) throw new Error(response?.error);
      const blob = clipBlob(response);
      preview = new Audio(URL.createObjectURL(blob));
      preview.volume = Math.min(1, saved.volume / 100);
      preview.onended = () => { if (run === token) { stop(); result("dub_ready"); } };
      await preview.play();
      if (run === token) result("dub_speaking");
    } catch (err) {
      if (run === token) { stop(); error(err); }
    } finally {
      busy = false;
      buttons();
    }
  }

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
      const hasAnyVoice = Boolean(fields.voice || (isRoleVoiceEnabled(fields.speakerMode) && DIALOGUE_SLOTS.every(s => fields["voice" + s])));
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
      const text = currentSampleText();
      const localOnly = restrictCloud(store.settings);
      if (saved.provider === "system") {
        if (slot !== "N" && isRoleVoiceEnabled(saved.speakerMode) && !localOnly) {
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
        const spec = slot !== "N" && isRoleVoiceEnabled(saved.speakerMode)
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
        if (health) {
          if (Array.isArray(response.voices) && response.voices.length) {
            serverLocalVoices = response.voices;
          }
          const rec = response.recommendedSlots;
          if (rec && saved.provider === "local") {
            const autoPatch = {};
            if (!saved.model && response.modelId) autoPatch.model = response.modelId;
            if (!saved.voice && rec.N) autoPatch.voice = rec.N;
            for (const sl of DIALOGUE_SLOTS) {
              if (!saved["voice" + sl] && rec[sl]) autoPatch["voice" + sl] = rec[sl];
            }
            if (Object.keys(autoPatch).length) {
              const next = await patchDubbing(autoPatch, api);
              if (run !== token) return;
              fill(next, true);
            }
          }
          renderCatalog();
          return result("dub_connected");
        }
        const resolved = slot !== "N" && isRoleVoiceEnabled(saved.speakerMode)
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
  if (el("refresh-voices")) el("refresh-voices").addEventListener("click", loadLocalServerVoices);
  for (const slot of DIALOGUE_SLOTS) {
    el("test-" + slot).addEventListener("click", () => test(false, slot));
  }
  globalThis.speechSynthesis?.addEventListener?.("voiceschanged", () => { voices(); renderCatalog(); });
  window.addEventListener("pagehide", stop);
  return { fill, refresh, stop };
}
