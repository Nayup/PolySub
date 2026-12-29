import { fetchWithTimeout } from "../http.js";
import { localEndpoint, resolveSlotVoice, ttsOrigins } from "../../core/dubbing.js";

const MAX = 3 * 1024 * 1024;
const escapeXml = text => String(text || "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");

const AZURE_DEFAULTS = {
  "vi-VN": "vi-VN-HoaiMyNeural",
  "en-US": "en-US-JennyNeural",
  "zh-CN": "zh-CN-XiaoxiaoNeural",
  "ja-JP": "ja-JP-NanamiNeural",
  "ko-KR": "ko-KR-SunHiNeural",
  "fr-FR": "fr-FR-DeniseNeural",
  "de-DE": "de-DE-KatjaNeural"
};

function buildAzureVoiceBlock(config, lang, slot, segmentText) {
  const resolved = resolveSlotVoice(config, lang, slot);
  const name = resolved.voice || AZURE_DEFAULTS[lang];
  if (!name) throw new Error("dub_voice_error");
  const baseRate = Math.round((config.speed - 1) * 100) + (resolved.ratePct || 0);
  const rateAttr = (baseRate >= 0 ? "+" : "") + baseRate + "%";
  const pitchAttr = resolved.pitchPct
    ? ' pitch="' + (resolved.pitchPct >= 0 ? "+" : "") + resolved.pitchPct + '%"'
    : "";
  return '<voice name="' + escapeXml(name) + '"><prosody rate="' + rateAttr + '"' + pitchAttr + '>' +
    escapeXml(segmentText) + '</prosody></voice>';
}

export function speechRequest(config, lang, text, secret, options = {}) {
  const { provider, model, speed } = config;
  const slot = options.slot || "N";
  const turns = Array.isArray(options.turns) && options.turns.length >= 2 ? options.turns : null;
  const resolved = resolveSlotVoice(config, lang, slot);
  const voice = resolved.voice;
  const root = ttsOrigins(config)[0]?.slice(0, -2);
  const headers = { "Content-Type": "application/json" };
  let url, body;

  switch (provider) {
    case "google-tts": {
      url = root + "/v1/text:synthesize";
      headers["X-Goog-Api-Key"] = secret;
      const defaultName = lang === "vi-VN" ? "vi-VN-Wavenet-A" : undefined;
      const voiceName = voice || (resolved.gender ? undefined : defaultName);
      const voiceSpec = { languageCode: lang };
      if (voiceName) voiceSpec.name = voiceName;
      if (resolved.gender) voiceSpec.ssmlGender = resolved.gender;
      const audioConfig = { audioEncoding: "MP3", speakingRate: speed };
      if (resolved.pitchSemi) audioConfig.pitch = resolved.pitchSemi;
      body = { input: { text }, voice: voiceSpec, audioConfig };
      break;
    }
    case "azure": {
      url = root + "/cognitiveservices/v1";
      headers["Ocp-Apim-Subscription-Key"] = secret;
      headers["Content-Type"] = "application/ssml+xml";
      headers["X-Microsoft-OutputFormat"] = "audio-24khz-48kbitrate-mono-mp3";
      const inner = turns
        ? turns.map(t => buildAzureVoiceBlock(config, lang, t.slot, t.text)).join("")
        : buildAzureVoiceBlock(config, lang, slot, text);
      body = '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="' + escapeXml(lang) +
        '">' + inner + '</speak>';
      break;
    }
    case "elevenlabs":
      if (!/^[\w-]{1,100}$/.test(voice)) throw new Error("dub_voice_error");
      url = root + "/v1/text-to-speech/" + voice + "?output_format=mp3_44100_128";
      headers["xi-api-key"] = secret;
      body = {
        text,
        model_id: model || "eleven_flash_v2_5",
        voice_settings: { speed: Math.min(1.2, Math.max(0.7, speed)) }
      };
      break;
    case "local":
    case "openai":
      if (provider === "local") {
        url = localEndpoint(config.endpoint);
        if (!model || !voice) throw new Error("dub_voice_error");
      } else {
        url = root + "/v1/audio/speech";
        headers.Authorization = "Bearer " + secret;
      }
      body = {
        model: model || "gpt-4o-mini-tts",
        voice: voice || "alloy",
        input: text,
        speed,
        response_format: "mp3"
      };
      break;
    default:
      throw new Error("dub_invalid");
  }
  return { url, headers, body: typeof body === "string" ? body : JSON.stringify(body) };
}

async function boundedBytes(res, limit) {
  if (Number(res.headers.get("content-length")) > limit || !res.body) throw new Error("dub_audio_error");
  const reader = res.body.getReader();
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) {
      await reader.cancel();
      throw new Error("dub_audio_error");
    }
    chunks.push(value);
  }
  const data = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.length; }
  return data;
}

export async function readAudio(res, google) {
  if (!res.ok) {
    if (res.status === 429) throw new Error("dub_limit");
    if ([401, 403].includes(res.status)) throw new Error("dub_denied");
    throw new Error("dub_service_error");
  }
  let mime = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  let bytes;
  if (google) {
    const data = JSON.parse(new TextDecoder().decode(await boundedBytes(res, MAX * 4 / 3 + 4096)));
    if (typeof data.audioContent !== "string") throw new Error("dub_audio_error");
    bytes = Uint8Array.from(atob(data.audioContent), c => c.charCodeAt(0));
    mime = "audio/mpeg";
  } else {
    if (!mime.startsWith("audio/")) throw new Error("dub_audio_error");
    bytes = await boundedBytes(res, MAX);
  }
  if (!bytes.length || bytes.length > MAX) throw new Error("dub_audio_error");
  return { bytes, mime };
}

export function encodeClip({ bytes, mime }) {
  let raw = "";
  for (let i = 0; i < bytes.length; i += 16384) raw += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return { audioBase64: btoa(raw), mime };
}

const transport = { redirect: "error", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" };

export function synthesize(config, lang, text, secret, signal, options = {}) {
  const { url, ...request } = speechRequest(config, lang, text, secret, options);
  return fetchWithTimeout(url, { ...transport, ...request, method: "POST", signal },
    config.provider === "local" ? 15000 : 10000, res => readAudio(res, config.provider === "google-tts"));
}

export async function testLocal(config, signal) {
  const url = new URL(localEndpoint(config.endpoint));
  const info = await fetchWithTimeout(url.origin + "/v1/models", { ...transport, signal }, 2500, async res => {
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error("dub_service_error");
    }
    try {
      const json = JSON.parse(new TextDecoder().decode(await boundedBytes(res, 65536)));
      const modelId = typeof json?.data?.[0]?.id === "string" ? json.data[0].id.trim() : "";
      return modelId ? { modelId } : {};
    } catch {
      return {};
    }
  });
  try {
    const voicesData = await fetchWithTimeout(url.origin + "/v1/voices", { ...transport, signal }, 1500, async res => {
      if (!res.ok) {
        await res.body?.cancel();
        return null;
      }
      return JSON.parse(new TextDecoder().decode(await boundedBytes(res, 131072)));
    });
    if (voicesData?.recommended_slots && typeof voicesData.recommended_slots === "object") {
      const cleanSlots = {};
      for (const k of ["N", "M1", "F1", "M2", "F2"]) {
        const val = voicesData.recommended_slots[k];
        if (typeof val === "string" && val.trim() && val.length <= 100) cleanSlots[k] = val.trim();
      }
      if (Object.keys(cleanSlots).length) info.recommendedSlots = cleanSlots;
    }
    if (Array.isArray(voicesData?.voices)) {
      const cleanVoices = [];
      for (const v of voicesData.voices.slice(0, 60)) {
        if (!v || typeof v !== "object" || typeof v.id !== "string" || !v.id.trim()) continue;
        cleanVoices.push({
          id: v.id.trim().slice(0, 100),
          name: typeof v.name === "string" && v.name.trim() ? v.name.trim().slice(0, 100) : v.id.trim().slice(0, 100),
          gender: v.gender === "male" || v.gender === "female" ? v.gender : "neutral",
          region: typeof v.description === "string" && v.description.trim()
            ? v.description.trim().slice(0, 80)
            : typeof v.region === "string" ? v.region.trim().slice(0, 60) : ""
        });
      }
      if (cleanVoices.length) info.voices = cleanVoices;
    }
  } catch {}
  return info;
}
