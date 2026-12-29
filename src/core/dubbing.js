import { isSameLanguage, toSpeechBcp47 } from "./language.js";
import {
  endsWithCompleteSentence,
  endsWithContinuationEllipsis,
  isContinuationStart,
  isIncompleteClauseEnd,
  joinSemanticFragments,
  startsWithContinuationEllipsis
} from "./parsers/sentence-segmenter.js";
import { stripSpeakerPrefix } from "./parsers/speaker-markers.js";
import { SPEAKER_MODES, SPEAKER_SLOTS, splitTranslatedDialogueTurns } from "./speaker-diarization.js";

export function isRoleVoiceEnabled(speakerMode) {
  return Boolean(speakerMode && speakerMode !== "off");
}

export const DEFAULT_DUBBING = Object.freeze({
  provider: "system", mode: "overlay", volume: 100, duck: 20, idle: 100,
  speed: 1, gapMs: 700, cacheMB: 50, merge: true, fallback: false,
  voice: "", model: "", region: "southeastasia", endpoint: "http://127.0.0.1:8000/v1/audio/speech",
  speakerMode: "auto", voiceM1: "", voiceF1: "", voiceM2: "", voiceF2: ""
});

export const CLOUD_VOICES = ["google-tts", "azure", "openai", "elevenlabs"];
const choices = {
  provider: ["system", "local", ...CLOUD_VOICES],
  mode: ["overlay", "replace", "custom"],
  speakerMode: [...SPEAKER_MODES]
};
const ranges = {
  volume: [0, 150], duck: [0, 100], idle: [0, 100], speed: [0.5, 2],
  gapMs: [0, 2500], cacheMB: [0, 200]
};
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

const AZURE_CAST_PRESETS = {
  "vi-VN": {
    N: { voice: "vi-VN-HoaiMyNeural" },
    M1: { voice: "vi-VN-NamMinhNeural" },
    F1: { voice: "vi-VN-HoaiMyNeural" },
    M2: { voice: "vi-VN-NamMinhNeural", pitchPct: -6, ratePct: -3 },
    F2: { voice: "vi-VN-HoaiMyNeural", pitchPct: 6, ratePct: 3 }
  },
  "en-US": {
    N: { voice: "en-US-JennyNeural" },
    M1: { voice: "en-US-GuyNeural" },
    F1: { voice: "en-US-JennyNeural" },
    M2: { voice: "en-US-ChristopherNeural" },
    F2: { voice: "en-US-AriaNeural" }
  },
  "zh-CN": {
    N: { voice: "zh-CN-XiaoxiaoNeural" },
    M1: { voice: "zh-CN-YunxiNeural" },
    F1: { voice: "zh-CN-XiaoxiaoNeural" },
    M2: { voice: "zh-CN-YunjianNeural" },
    F2: { voice: "zh-CN-XiaoyiNeural" }
  },
  "ja-JP": {
    N: { voice: "ja-JP-NanamiNeural" },
    M1: { voice: "ja-JP-KeitaNeural" },
    F1: { voice: "ja-JP-NanamiNeural" },
    M2: { voice: "ja-JP-DaichiNeural" },
    F2: { voice: "ja-JP-AoiNeural" }
  },
  "ko-KR": {
    N: { voice: "ko-KR-SunHiNeural" },
    M1: { voice: "ko-KR-InJoonNeural" },
    F1: { voice: "ko-KR-SunHiNeural" },
    M2: { voice: "ko-KR-BongJinNeural" },
    F2: { voice: "ko-KR-SeoHyeonNeural" }
  },
  "fr-FR": {
    N: { voice: "fr-FR-DeniseNeural" },
    M1: { voice: "fr-FR-HenriNeural" },
    F1: { voice: "fr-FR-DeniseNeural" },
    M2: { voice: "fr-FR-AlainNeural" },
    F2: { voice: "fr-FR-EloiseNeural" }
  },
  "de-DE": {
    N: { voice: "de-DE-KatjaNeural" },
    M1: { voice: "de-DE-ConradNeural" },
    F1: { voice: "de-DE-KatjaNeural" },
    M2: { voice: "de-DE-KillianNeural" },
    F2: { voice: "de-DE-AmalaNeural" }
  }
};

const GOOGLE_CAST_PRESETS = {
  "vi-VN": {
    N: { voice: "vi-VN-Wavenet-A" },
    M1: { voice: "vi-VN-Neural2-D" },
    F1: { voice: "vi-VN-Neural2-A" },
    M2: { voice: "vi-VN-Wavenet-B", pitchSemi: -1.5 },
    F2: { voice: "vi-VN-Wavenet-C", pitchSemi: 1.5 }
  },
  "en-US": {
    N: { voice: "en-US-Neural2-F" },
    M1: { voice: "en-US-Neural2-D" },
    F1: { voice: "en-US-Neural2-F" },
    M2: { voice: "en-US-Neural2-J" },
    F2: { voice: "en-US-Neural2-C" }
  },
  "ja-JP": {
    N: { voice: "ja-JP-Neural2-B" },
    M1: { voice: "ja-JP-Neural2-C" },
    F1: { voice: "ja-JP-Neural2-B" },
    M2: { voice: "ja-JP-Neural2-D" },
    F2: { voice: "ja-JP-Wavenet-A" }
  },
  "ko-KR": {
    N: { voice: "ko-KR-Neural2-A" },
    M1: { voice: "ko-KR-Neural2-C" },
    F1: { voice: "ko-KR-Neural2-A" },
    M2: { voice: "ko-KR-Wavenet-D" },
    F2: { voice: "ko-KR-Neural2-B" }
  },
  "fr-FR": {
    N: { voice: "fr-FR-Neural2-A" },
    M1: { voice: "fr-FR-Neural2-B" },
    F1: { voice: "fr-FR-Neural2-A" },
    M2: { voice: "fr-FR-Neural2-D" },
    F2: { voice: "fr-FR-Neural2-C" }
  },
  "de-DE": {
    N: { voice: "de-DE-Neural2-F" },
    M1: { voice: "de-DE-Neural2-B" },
    F1: { voice: "de-DE-Neural2-F" },
    M2: { voice: "de-DE-Neural2-D" },
    F2: { voice: "de-DE-Neural2-C" }
  }
};

const OPENAI_CAST_PRESETS = {
  N: "alloy",
  M1: "onyx",
  F1: "nova",
  M2: "echo",
  F2: "shimmer"
};

const BAMBU_CAST_PRESETS = {
  M1: "vi_nam1_bac",
  F1: "vi_nu2_bac",
  M2: "vi_nam10_bac",
  F2: "vi_nu6_nam"
};

const KOKORO_CAST_PRESETS = {
  M1: "am_adam",
  F1: "af_heart",
  M2: "am_michael",
  F2: "af_bella"
};

const BAMBU_VOICE_HINT_RE = /^(?:vi_(?:nu|nam)\d+_(?:bac|nam)|an nhiên|nhật minh|hoàng long|bảo ngọc|khánh linh|tường vy|gia huy|thanh phong|anh khoa|tuấn kiệt)$/iu;
const KOKORO_VOICE_HINT_RE = /^[abefhipjz][fm]_[a-z0-9_]+$/i;

export const BAMBU_VOICE_CATALOG = Object.freeze([
  { id: "vi_nu2_bac", name: "An Nhiên", gender: "female", region: "Miền Bắc", lang: "vi-VN", slotHint: "F1" },
  { id: "vi_nam1_bac", name: "Nhật Minh", gender: "male", region: "Miền Bắc", lang: "vi-VN", slotHint: "M1" },
  { id: "vi_nam10_bac", name: "Hoàng Long", gender: "male", region: "Miền Bắc", lang: "vi-VN", slotHint: "M2" },
  { id: "vi_nu1_bac", name: "Bảo Ngọc", gender: "female", region: "Miền Bắc", lang: "vi-VN", slotHint: "" },
  { id: "vi_nu4_bac", name: "Khánh Linh", gender: "female", region: "Miền Bắc", lang: "vi-VN", slotHint: "" },
  { id: "vi_nu6_nam", name: "Tường Vy", gender: "female", region: "Miền Nam", lang: "vi-VN", slotHint: "F2" },
  { id: "vi_nam2_bac", name: "Gia Huy", gender: "male", region: "Miền Bắc", lang: "vi-VN", slotHint: "" },
  { id: "vi_nam4_bac", name: "Thanh Phong", gender: "male", region: "Miền Bắc", lang: "vi-VN", slotHint: "" },
  { id: "vi_nam7_nam", name: "Anh Khoa", gender: "male", region: "Miền Nam", lang: "vi-VN", slotHint: "" },
  { id: "vi_nam8_nam", name: "Tuấn Kiệt", gender: "male", region: "Miền Nam", lang: "vi-VN", slotHint: "" }
]);

const OPENAI_VOICE_CATALOG = Object.freeze([
  { id: "alloy", name: "Alloy", gender: "neutral", region: "OpenAI", slotHint: "N" },
  { id: "nova", name: "Nova", gender: "female", region: "OpenAI", slotHint: "F1" },
  { id: "onyx", name: "Onyx", gender: "male", region: "OpenAI", slotHint: "M1" },
  { id: "shimmer", name: "Shimmer", gender: "female", region: "OpenAI", slotHint: "F2" },
  { id: "echo", name: "Echo", gender: "male", region: "OpenAI", slotHint: "M2" },
  { id: "coral", name: "Coral", gender: "female", region: "OpenAI", slotHint: "" },
  { id: "sage", name: "Sage", gender: "female", region: "OpenAI", slotHint: "" },
  { id: "ash", name: "Ash", gender: "male", region: "OpenAI", slotHint: "" },
  { id: "fable", name: "Fable", gender: "neutral", region: "OpenAI", slotHint: "" }
]);

export function getBuiltinVoiceCatalog(provider, bcp47Lang = "vi-VN") {
  const lang = bcp47Lang || "vi-VN";
  if (provider === "local") return [...BAMBU_VOICE_CATALOG];
  if (provider === "openai") return [...OPENAI_VOICE_CATALOG];
  if (provider === "azure") {
    const table = AZURE_CAST_PRESETS[lang] || AZURE_CAST_PRESETS["vi-VN"];
    const seen = new Set();
    const out = [];
    for (const [slot, item] of Object.entries(table || {})) {
      if (!item?.voice || seen.has(item.voice)) continue;
      seen.add(item.voice);
      const shortName = item.voice.split("-").slice(2).join("-").replace(/Neural$/i, "");
      out.push({
        id: item.voice,
        name: shortName || item.voice,
        gender: slot.startsWith("M") ? "male" : slot.startsWith("F") ? "female" : "neutral",
        region: lang,
        slotHint: slot === "N" ? "" : slot
      });
    }
    return out;
  }
  if (provider === "google-tts") {
    const table = GOOGLE_CAST_PRESETS[lang] || GOOGLE_CAST_PRESETS["vi-VN"];
    const seen = new Set();
    const out = [];
    for (const [slot, item] of Object.entries(table || {})) {
      if (!item?.voice || seen.has(item.voice)) continue;
      seen.add(item.voice);
      out.push({
        id: item.voice,
        name: item.voice.split("-").slice(2).join("-") || item.voice,
        gender: slot.startsWith("M") ? "male" : slot.startsWith("F") ? "female" : "neutral",
        region: lang,
        slotHint: slot === "N" ? "" : slot
      });
    }
    return out;
  }
  return [];
}

const SYSTEM_UTTER_PITCH = { N: 1, M1: 0.88, F1: 1.12, M2: 0.8, F2: 1.2 };
const FALLBACK_DETUNE_CENTS = { N: 0, M1: -85, F1: 85, M2: -145, F2: 145 };

export function localEndpoint(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname) &&
        !url.username && !url.password && !url.search && !url.hash &&
        url.pathname === "/v1/audio/speech") return url.href;
  } catch {}
  throw new Error("dub_endpoint_error");
}

export function dubbingPatch(input, strict = true) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("dub_invalid");
  const patch = {};
  for (const [key, raw] of Object.entries(input)) {
    try {
      if (!Object.hasOwn(DEFAULT_DUBBING, key) || typeof raw !== typeof DEFAULT_DUBBING[key] ||
          (choices[key] && !choices[key].includes(raw))) throw new Error("dub_invalid");
      if (typeof raw === "number") {
        if (!Number.isFinite(raw)) throw new Error("dub_invalid");
        patch[key] = clamp(key === "speed" ? raw : Math.round(raw), ...ranges[key]);
      } else if (typeof raw === "string") {
        const value = raw.trim();
        if (value.length > 256 || /[\u0000-\u001f]/.test(value) ||
            (key === "region" && !/^[a-z0-9-]{1,40}$/.test(value))) throw new Error("dub_invalid");
        patch[key] = key === "endpoint" ? localEndpoint(value) : value;
      } else patch[key] = raw;
    } catch (err) { if (strict) throw err; }
  }
  return patch;
}

export function mergeDubbing(input) {
  return { ...DEFAULT_DUBBING, ...dubbingPatch(input && typeof input === "object" && !Array.isArray(input) ? input : {}, false) };
}

export function ttsOrigins(config) {
  switch (config.provider) {
    case "system": return [];
    case "local": return ["http://" + new URL(localEndpoint(config.endpoint)).hostname + "/*"];
    case "google-tts": return ["https://texttospeech.googleapis.com/*"];
    case "azure": return ["https://" + config.region + ".tts.speech.microsoft.com/*"];
    case "openai": return ["https://api.openai.com/*"];
    case "elevenlabs": return ["https://api.elevenlabs.io/*"];
    default: throw new Error("dub_invalid");
  }
}

export function resolveSlotVoice(config, bcp47Lang, rawSlot = "N") {
  const slot = SPEAKER_SLOTS.includes(rawSlot) ? rawSlot : "N";
  const multi = isRoleVoiceEnabled(config.speakerMode);
  const explicitSlotVoice = multi && slot !== "N" ? (config["voice" + slot] || "").trim() : "";
  const baseVoice = (config.voice || "").trim();
  const lang = bcp47Lang || "en-US";
  const gender = slot.startsWith("M") ? "MALE" : slot.startsWith("F") ? "FEMALE" : "";

  if (!multi || slot === "N") {
    return {
      slot: "N",
      voice: baseVoice,
      gender: "",
      pitchPct: 0,
      ratePct: 0,
      pitchSemi: 0,
      detuneCents: 0,
      utterPitch: 1
    };
  }

  if (explicitSlotVoice) {
    return {
      slot,
      voice: explicitSlotVoice,
      gender,
      pitchPct: 0,
      ratePct: 0,
      pitchSemi: 0,
      detuneCents: 0,
      utterPitch: 1
    };
  }

  switch (config.provider) {
    case "azure": {
      const table = AZURE_CAST_PRESETS[lang];
      if (table?.[slot]) {
        return {
          slot,
          voice: table[slot].voice,
          gender,
          pitchPct: table[slot].pitchPct || 0,
          ratePct: table[slot].ratePct || 0,
          pitchSemi: 0,
          detuneCents: 0,
          utterPitch: 1
        };
      }
      return {
        slot,
        voice: baseVoice,
        gender,
        pitchPct: slot === "M1" ? -4 : slot === "F1" ? 4 : slot === "M2" ? -8 : 8,
        ratePct: 0,
        pitchSemi: 0,
        detuneCents: 0,
        utterPitch: 1
      };
    }
    case "google-tts": {
      const table = GOOGLE_CAST_PRESETS[lang];
      if (table?.[slot]) {
        return {
          slot,
          voice: table[slot].voice,
          gender,
          pitchPct: 0,
          ratePct: 0,
          pitchSemi: table[slot].pitchSemi || 0,
          detuneCents: 0,
          utterPitch: 1
        };
      }
      return {
        slot,
        voice: "",
        gender,
        pitchPct: 0,
        ratePct: 0,
        pitchSemi: slot === "M2" ? -2.0 : slot === "F2" ? 2.0 : 0,
        detuneCents: 0,
        utterPitch: 1
      };
    }
    case "openai":
      return {
        slot,
        voice: OPENAI_CAST_PRESETS[slot] || baseVoice || "alloy",
        gender,
        pitchPct: 0,
        ratePct: 0,
        pitchSemi: 0,
        detuneCents: 0,
        utterPitch: 1
      };
    case "local": {
      const modelStr = (config.model || "").trim();
      const isBambu = /^bambu/i.test(modelStr) || BAMBU_VOICE_HINT_RE.test(baseVoice);
      const isKokoro = !isBambu && (/^kokoro/i.test(modelStr) || KOKORO_VOICE_HINT_RE.test(baseVoice));
      const autoLocalVoice = isBambu
        ? BAMBU_CAST_PRESETS[slot]
        : isKokoro
          ? KOKORO_CAST_PRESETS[slot]
          : "";
      if (autoLocalVoice) {
        return {
          slot,
          voice: autoLocalVoice,
          gender,
          pitchPct: 0,
          ratePct: 0,
          pitchSemi: 0,
          detuneCents: 0,
          utterPitch: 1
        };
      }
      return {
        slot,
        voice: baseVoice,
        gender,
        pitchPct: 0,
        ratePct: 0,
        pitchSemi: 0,
        detuneCents: FALLBACK_DETUNE_CENTS[slot] || 0,
        utterPitch: 1
      };
    }
    case "elevenlabs":
      return {
        slot,
        voice: baseVoice,
        gender,
        pitchPct: 0,
        ratePct: 0,
        pitchSemi: 0,
        detuneCents: FALLBACK_DETUNE_CENTS[slot] || 0,
        utterPitch: 1
      };
    case "system":
    default:
      return {
        slot,
        voice: "",
        gender,
        pitchPct: 0,
        ratePct: 0,
        pitchSemi: 0,
        detuneCents: 0,
        utterPitch: SYSTEM_UTTER_PITCH[slot] || 1
      };
  }
}

export function castPlaceholder(provider, bcp47Lang, slot) {
  const lang = bcp47Lang || "vi-VN";
  if (provider === "azure") return AZURE_CAST_PRESETS[lang]?.[slot]?.voice || AZURE_CAST_PRESETS["vi-VN"][slot]?.voice || "";
  if (provider === "google-tts") return GOOGLE_CAST_PRESETS[lang]?.[slot]?.voice || GOOGLE_CAST_PRESETS["vi-VN"][slot]?.voice || "";
  if (provider === "openai") return OPENAI_CAST_PRESETS[slot] || "alloy";
  if (provider === "local") return ({ M1: "am_adam", F1: "af_heart", M2: "am_michael", F2: "af_bella" })[slot] || "af_heart";
  if (provider === "elevenlabs") return "Voice ID (" + slot + ")";
  return "";
}

export function speechProfile(config, target) {
  const { provider, voice, model, region, endpoint, speed, speakerMode, voiceM1, voiceF1, voiceM2, voiceF2 } = config;
  const base = [provider, voice, model, region, endpoint, speed, toSpeechBcp47(target)];
  if (isRoleVoiceEnabled(speakerMode)) base.push(speakerMode, voiceM1, voiceF1, voiceM2, voiceF2);
  return JSON.stringify(base);
}

export function slotSpeechProfile(config, target, slot = "N", turns = null) {
  const lang = toSpeechBcp47(target);
  const { provider, model, region, endpoint, speed } = config;
  if (Array.isArray(turns) && turns.length >= 2) {
    const turnProfiles = turns.map(t => {
      const r = resolveSlotVoice(config, lang, t.slot);
      return [r.slot, r.voice, r.gender, r.pitchPct, r.ratePct, r.pitchSemi];
    });
    return JSON.stringify([provider, model, region, endpoint, speed, lang, "multi", turnProfiles]);
  }
  const resolved = resolveSlotVoice(config, lang, slot);
  return JSON.stringify([
    provider, resolved.voice, model, region, endpoint, speed, lang,
    resolved.slot, resolved.gender, resolved.pitchPct, resolved.ratePct, resolved.pitchSemi
  ]);
}

export function cleanSpokenLine(raw, stripSpeaker = false) {
  let cleaned = String(raw || "")
    .replace(/\[(?:music|applause|laughter|cheering|sigh|sighs|gasp|bgm|sfx|âm nhạc|nhạc|vỗ tay|tiếng cười|thở dài|音乐|掌声|笑|박수|음악)\]/gi, " ")
    .replace(/\((?:music|applause|laughter|laughs|sigh|sighs|gasp|gasps|coughs|cheering|âm nhạc|vỗ tay|cười|tiếng cười|thở dài)\)/gi, " ")
    .replace(/（(?:笑|音乐|掌声|叹气)）/g, " ")
    .replace(/[♪♫]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (stripSpeaker && cleaned) {
    cleaned = cleaned.replace(/^[-–—―]\s*/, "");
    cleaned = stripSpeakerPrefix(cleaned).body;
  }
  return cleaned.replace(/\s+/g, " ").trim();
}

function spokenText(sub, same, stripSpeaker = false) {
  const original = same || sub.skipReason === "target-language" || sub.skipReason === "same-language";
  const text = original ? sub.text : sub.trans;
  return cleanSpokenLine(text, stripSpeaker || Boolean(sub.speakerMeta?.rawSpeaker));
}

// Group only complete, adjoining phrases belonging to the same speaker.
// Keep cue indexes and display/export text intact.
export function speechSegment(track, index, target, merge, speakerPlan = null) {
  const list = track.subtitles;
  const first = list[index];
  if (!first) return null;
  const same = isSameLanguage(track.currentLang, target);
  const multiMode = Array.isArray(speakerPlan);
  const planEntry = multiMode ? speakerPlan[index] : null;
  const slot = planEntry?.slot || "N";

  // Multi-turn dialogue inside a single cue (- Line 1 / - Line 2 or <v A> / <v B>)
  if (multiMode && Array.isArray(planEntry?.turns) && planEntry.turns.length >= 2) {
    const original = same || first.skipReason === "target-language" || first.skipReason === "same-language";
    let turnTexts = null;
    if (original) {
      turnTexts = planEntry.turns.map(t => cleanSpokenLine(t.rawText, true));
    } else {
      if (!first.trans) return null;
      turnTexts = splitTranslatedDialogueTurns(first.trans, planEntry.turns.length)
        ?.map(line => cleanSpokenLine(line, true));
    }
    if (turnTexts && turnTexts.length === planEntry.turns.length && turnTexts.every(t => /[\p{L}\p{N}]/u.test(t))) {
      const turns = planEntry.turns.map((t, k) => ({ slot: t.slot, text: turnTexts[k] }));
      const joined = turns.map(t => t.text).join(" ");
      if (joined.length <= 500) {
        return {
          index,
          last: index,
          slot: turns[0].slot,
          turns,
          text: joined,
          start: first.startMs,
          end: first.endMs,
          deadline: Math.min(first.endMs + 600, (list[index + 1]?.startMs ?? Infinity) - 50)
        };
      }
    }
  }

  let text = spokenText(first, same, multiMode);
  if (!/[\p{L}\p{N}]/u.test(text) || text.length > 500) return null;
  let last = index;
  let awaitingNext = null;
  while (merge && last < index + 4 && !endsWithCompleteSentence(text)) {
    const next = list[last + 1];
    if (!next) break;
    const gap = next.startMs - list[last].endMs;
    const unfinished = isIncompleteClauseEnd(text) || endsWithContinuationEllipsis(text);
    const maxUnfinishedGap = 1250;
    if (gap > maxUnfinishedGap || next.endMs - first.startMs > 12000) break;
    if (next.speakerMeta?.speakerTurn || next.speakerMeta?.dialogueLines) break;
    if (multiMode) {
      const nextPlan = speakerPlan[last + 1];
      if ((nextPlan?.slot || "N") !== slot || nextPlan?.turns) break;
    }
    const more = spokenText(next, same, multiMode);
    if (!more) {
      // If the next cue belongs to the same unfinished sentence and is still waiting for translation,
      // signal the dubbing engine to hold briefly instead of speaking a broken half-sentence.
      const nextRaw = cleanSpokenLine(next.text, multiMode || Boolean(next.speakerMeta?.rawSpeaker));
      const nextPendingTranslation = !same && !next.trans && !next.transError && !next.skipReason
        && /[\p{L}\p{N}]/u.test(nextRaw) && !/^[-–—―]/.test(nextRaw);
      const nextLooksLikeCont = unfinished || startsWithContinuationEllipsis(nextRaw) || isContinuationStart(nextRaw);
      if (nextPendingTranslation && (nextLooksLikeCont || gap <= 750)) {
        awaitingNext = last + 1;
      }
      break;
    }
    if (/^[-–—―]/.test(more)) break;
    const contNext = startsWithContinuationEllipsis(more) || isContinuationStart(more);
    const maxGap = (unfinished || contNext) ? maxUnfinishedGap : 750;
    if (gap > maxGap) break;
    const moreFinishes = endsWithCompleteSentence(more);
    const isShortConclusion = moreFinishes && more.length <= 65;
    const charLimit = (unfinished || isShortConclusion || contNext) ? 360 : 260;
    const joined = joinSemanticFragments(text, more);
    if (joined.length > charLimit) break;
    text = joined;
    last++;
  }
  const seg = {
    index,
    last,
    slot,
    text,
    start: first.startMs,
    end: list[last].endMs,
    deadline: Math.min(list[last].endMs + 600, (list[last + 1]?.startMs ?? Infinity) - 50)
  };
  if (awaitingNext !== null) seg.awaitingNext = awaitingNext;
  return seg;
}

export function isTooLate(segment, ms) {
  const span = Math.max(0, segment.end - segment.start);
  const grace = span > 3500 ? Math.min(1300, 800 + (span - 3500) * 0.25) : Math.min(800, span * 0.45);
  return ms >= segment.deadline || ms > segment.start + grace;
}

export function fitRate(segment, ms, videoRate, durationMs) {
  const available = Math.max(1, segment.deadline - ms) / Math.max(0.1, videoRate);
  return clamp(Math.max(videoRate, durationMs / available), 0.5, Math.max(1.45, videoRate));
}
