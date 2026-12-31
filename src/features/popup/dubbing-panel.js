import { mergeDubbing, ttsOrigins } from "../../core/dubbing.js";
import { restrictCloud } from "../../core/constants.js";
import { MSG } from "../../core/messages.js";
import { patchDubbing, patchSettings } from "../../platform/storage.js";

export function createDubbingPanel({ store, api, t, sendToTab, requestOriginsIfNeeded, showStatus, floating, onConfigChange }) {
  const field = id => document.getElementById("dub-" + id);
  const toggle = field("toggle");
  const styleSelect = document.getElementById("dub-translationStyle");
  const trigger = document.getElementById("btn-dubbing");
  const names = { "google-tts": "Google Cloud TTS", azure: "Azure", openai: "OpenAI", elevenlabs: "ElevenLabs" };
  let config = mergeDubbing(), pending = false;

  function render() {
    const { pageState: ps, settings } = store.state;
    const on = !!(ps.isWatchPage && ps.enabled && ps.dubbing?.enabled);
    const status = !ps.isWatchPage ? "status_no_video" : !ps.enabled ? "toast_sub_off" :
      ps.aiAsrActive ? "dub_asr" : !ps.subtitles?.length ? "dub_track" :
      restrictCloud(settings) && names[config.provider] ? "dub_restricted" : "";
    trigger.classList.toggle("active", on);
    toggle.textContent = t(on ? "dub_stop" : "dub_start");
    toggle.setAttribute("aria-pressed", String(on));
    toggle.disabled = pending || (!on && !!status);
    const key = status || (on ? ps.dubbing.status || "dub_ready" : "dub_off");
    field("status").textContent = t(key);
    field("status").dataset.warning = String(!["dub_ready", "dub_off", "dub_speaking"].includes(key));
    const language = document.getElementById("target-lang-select").selectedOptions[0]?.textContent;
    field("provider").textContent = (names[config.provider] || t("dub_" + config.provider)) + " · " + (language || settings.targetLang);
    if (styleSelect) styleSelect.value = settings.translationStyle || "natural";
  }

  function fill(raw) {
    const prevMulti = store.state.dubbingConfig?.speakerMode;
    config = mergeDubbing(raw);
    store.state.dubbingConfig = config;
    field("mode").value = config.mode;
    field("speakerMode").value = config.speakerMode;
    field("volume").max = config.provider === "system" ? 100 : 150;
    for (const id of ["volume", "duck", "idle"]) {
      field(id).value = config[id];
      document.getElementById("val-dub-" + id).value = field(id).value + "%";
    }
    field("duck-row").hidden = config.mode === "replace";
    field("idle-row").hidden = config.mode !== "custom";
    field("replace-info").hidden = config.mode !== "replace";
    render();
    if (prevMulti !== undefined && prevMulti !== config.speakerMode) onConfigChange?.();
  }

  toggle.addEventListener("click", async () => {
    const ps = store.state.pageState;
    const value = !ps.dubbing?.enabled;
    pending = true;
    render();
    try {
      if (value && !await requestOriginsIfNeeded(ttsOrigins(config))) return;
      if (store.state.pageState !== ps) return;
      const result = await sendToTab({ type: MSG.TOGGLE_STATE, key: "dubbing", value });
      if (result?.success) ps.dubbing = result.dubbing;
    } finally { pending = false; render(); onConfigChange?.(); }
  });

  for (const id of ["mode", "speakerMode", "volume", "duck", "idle"]) {
    const input = field(id);
    const isSelect = id === "mode" || id === "speakerMode";
    if (!isSelect) input.addEventListener("input", () => {
      document.getElementById("val-dub-" + id).value = input.value + "%";
    });
    input.addEventListener("change", async () => {
      try {
        fill(await patchDubbing({ [id]: isSelect ? input.value : Number(input.value) }, api));
      } catch {
        fill(config);
        showStatus(t("dub_invalid"), true);
      }
    });
  }

  styleSelect?.addEventListener("change", async () => {
    try {
      store.state.settings = await patchSettings({ translationStyle: styleSelect.value }, api);
      render();
    } catch {
      render();
      showStatus(t("dub_invalid"), true);
    }
  });

  field("settings").addEventListener("click", () => {
    api.tabs.create({ url: api.runtime.getURL("options.html#dubbing") });
    if (!floating) window.close();
  });
  return { render, fill };
}
