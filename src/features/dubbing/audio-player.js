import { MSG } from "../../core/messages.js";
import { pickBestSpeechVoice, waitForVoices } from "../lookup/speech.js";
import { fitRate, isRoleVoiceEnabled, isTooLate, resolveSlotVoice } from "../../core/dubbing.js";
import { splitFreeTtsChunks, transformAudioBlobsToClip } from "./pitch-shift.js";

// Chrome's built-in desktop "Google <lang>" network voices are female except "Google UK English Male".
const FEMALE_VOICE_HINT_RE = /\b(?:female|woman|girl|hoaimy|jenny|aria|zira|hazel|susan|heera|samantha|victoria|karen|moira|tessa|fiona|veena|alice|amelie|anna|ellen|kyoko|laura|luciana|mei-jia|monica|nora|paulina|sara|sin-ji|ting-ting|yuna|nanami|aoi|xiaoxiao|xiaoyi|sunhi|seohyeon|denise|eloise|katja|amala|haruka|ayumi|sayaka|huihui|yaoyao|heami|linh|lan|mai)\b|^google\s+(?!.*male\b)/i;
const MALE_VOICE_HINT_RE = /\b(?:male|man|boy|namminh|guy|christopher|david|mark|george|ravi|alex|daniel|fred|jorge|juan|luca|thomas|xander|yuri|keita|daichi|ichiro|yunxi|yunjian|kangkang|injoon|bongjin|henri|alain|paul|conrad|killian|stefan|\ban\b)\b/i;

// Semitone offsets applied to Google Neural Female TTS (FETCH_TTS_AUDIO) when filling missing OS gender slots
export const FREE_NEURAL_SLOT_SEMITONES = Object.freeze({
  F1: 0,
  F2: 2.2,
  M1: -4.2,
  M2: -5.6,
  N: 0
});

export function clipBlob(data) {
  const bytes = Uint8Array.from(atob(data.audioBase64), c => c.charCodeAt(0));
  return new Blob([bytes], { type: data.mime });
}

export async function selectVoice(lang, name, localOnly) {
  const synth = globalThis.speechSynthesis;
  if (!synth) throw new Error("dub_voice_error");
  const voices = (await waitForVoices(synth)).filter(voice => !localOnly || voice.localService === true);
  const selected = pickBestSpeechVoice(voices.filter(v => !name || v.name === name), lang)
    || pickBestSpeechVoice(voices, lang);
  if (!selected) throw new Error("dub_voice_error");
  return selected;
}

function rankVoiceQuality(v, target) {
  const vLang = String(v.lang || "").toLowerCase().replace(/_/g, "-");
  const name = String(v.name || "").toLowerCase();
  let score = vLang === target ? 100 : 60;
  if (name.includes("natural") || name.includes("online")) score += 25;
  if (name.includes("google")) score += 20;
  if (v.default) score += 5;
  return score;
}

function matchingLangVoices(voices, bcp47Lang) {
  if (!Array.isArray(voices) || !voices.length || !bcp47Lang) return [];
  const target = bcp47Lang.toLowerCase().replace(/_/g, "-");
  const base = target.split("-")[0];
  const exact = voices.filter(v => String(v.lang || "").toLowerCase().replace(/_/g, "-") === target);
  const matched = exact.length
    ? exact
    : voices.filter(v => String(v.lang || "").toLowerCase().replace(/_/g, "-").split("-")[0] === base);
  return [...matched].sort((a, b) => rankVoiceQuality(b, target) - rankVoiceQuality(a, target));
}

function partitionGenderPools(pool) {
  const males = pool.filter(v => MALE_VOICE_HINT_RE.test(v.name) && !FEMALE_VOICE_HINT_RE.test(v.name));
  const females = pool.filter(v => FEMALE_VOICE_HINT_RE.test(v.name) && !MALE_VOICE_HINT_RE.test(v.name));
  const neutrals = pool.filter(v => !males.includes(v) && !females.includes(v));
  return { males, females, neutrals };
}

/**
 * Checks whether `slot` on `provider === "system"` lacks a genuine gender-matched OS voice
 * and should instead be synthesized with PolySub's built-in free Google Neural TTS (FETCH_TTS_AUDIO)
 * so Male and Female characters have truly distinct voices (e.g. Windows vi-VN only has Microsoft An Male).
 */
export async function resolveSystemSlotDriver(lang, cfg, localOnly, slot = "N") {
  if (cfg?.provider !== "system" || localOnly || !isRoleVoiceEnabled(cfg?.speakerMode) || !slot || slot === "N") {
    return { driver: "system", semitones: 0 };
  }
  const explicitName = (cfg["voice" + slot] || "").trim();
  if (explicitName) return { driver: "system", semitones: 0 };

  const synth = globalThis.speechSynthesis;
  const voices = synth ? (await waitForVoices(synth)).filter(v => v.localService === true || !localOnly) : [];
  const pool = matchingLangVoices(voices, lang);
  const { males, females, neutrals } = partitionGenderPools(pool);

  const isFemaleSlot = slot.startsWith("F");
  const isMaleSlot = slot.startsWith("M");
  const isSecondary = slot.endsWith("2");

  // Missing real Female voice on OS (e.g. Windows only has Microsoft An Male for vi-VN)
  // -> Use built-in Google Neural Female voice for F1 (0 st) and F2 (+2.2 st)!
  if (isFemaleSlot) {
    if (!females.length && !neutrals.length) {
      return { driver: "free-neural", semitones: FREE_NEURAL_SLOT_SEMITONES[slot] ?? 0 };
    }
    if (isSecondary && females.length + neutrals.length < 2) {
      return { driver: "free-neural", semitones: FREE_NEURAL_SLOT_SEMITONES.F2 };
    }
  }

  // Missing real Male voice on OS (e.g. OS has no local voice or only 1 Female voice)
  // -> Use WSOLA pitch-shifted Neural Male voice (-4.2 st for M1, -5.6 st for M2)!
  if (isMaleSlot) {
    if (!males.length && (females.length + neutrals.length <= 1)) {
      return { driver: "free-neural", semitones: FREE_NEURAL_SLOT_SEMITONES[slot] ?? -4.2 };
    }
    if (isSecondary && males.length < 2) {
      return { driver: "free-neural", semitones: FREE_NEURAL_SLOT_SEMITONES.M2 };
    }
  }

  return { driver: "system", semitones: 0 };
}

export async function synthesizeFreeNeuralSlotBlob(text, lang, slot, sendBgMessage) {
  const chunks = splitFreeTtsChunks(text, 185);
  if (!chunks.length) throw new Error("dub_invalid");
  const items = [];
  for (const chunk of chunks) {
    const res = await sendBgMessage({ type: MSG.FETCH_TTS_AUDIO, text: chunk, lang });
    if (!res?.success || !res.audioBase64) {
      throw new Error(res?.localOnly ? "dub_restricted" : "dub_service_error");
    }
    items.push({ audioBase64: res.audioBase64, mimeType: res.mimeType || "audio/mpeg" });
  }
  const semitones = FREE_NEURAL_SLOT_SEMITONES[slot] ?? 0;
  return await transformAudioBlobsToClip(items, semitones);
}

function buildSystemVoiceCast(pool) {
  const { males, females, neutrals } = partitionGenderPools(pool);

  const m1 = males[0] || neutrals[0] || pool[0];
  const f1 = females[0] || neutrals.find(v => v !== m1) || pool.find(v => v !== m1) || m1;
  const m2 = males[1] || neutrals.find(v => v !== m1 && v !== f1) || pool.find(v => v !== m1 && v !== f1) || m1;
  const f2 = females[1] || neutrals.find(v => v !== m1 && v !== f1 && v !== m2) || pool.find(v => v !== f1 && v !== m1) || f1;

  return {
    M1: m1 === f1 ? { voice: m1, pitch: 0.8, rateMul: 0.96 } : { voice: m1, pitch: 1, rateMul: 1 },
    F1: f1 === m1 ? { voice: f1, pitch: 1.22, rateMul: 1.04 } : { voice: f1, pitch: 1, rateMul: 1 },
    M2: m2 === m1
      ? { voice: m2, pitch: 0.72, rateMul: 0.93 }
      : m2 === f1
        ? { voice: m2, pitch: 0.82, rateMul: 0.96 }
        : { voice: m2, pitch: 1, rateMul: 1 },
    F2: f2 === f1
      ? { voice: f2, pitch: 1.26, rateMul: 1.05 }
      : f2 === m1
        ? { voice: f2, pitch: 1.18, rateMul: 1.03 }
        : { voice: f2, pitch: 1, rateMul: 1 }
  };
}

export async function selectSlotSystemVoice(lang, cfg, localOnly, slot = "N") {
  const multi = isRoleVoiceEnabled(cfg?.speakerMode) && slot && slot !== "N";
  if (!multi) {
    const voice = await selectVoice(lang, cfg?.provider === "system" ? cfg.voice : "", localOnly);
    return { voice, pitch: 1, rateMul: 1 };
  }

  const synth = globalThis.speechSynthesis;
  if (!synth) throw new Error("dub_voice_error");
  const voices = (await waitForVoices(synth)).filter(voice => !localOnly || voice.localService === true);
  const explicitName = cfg?.provider === "system" ? (cfg["voice" + slot] || "").trim() : "";
  if (explicitName) {
    const direct = voices.find(v => v.name === explicitName);
    if (direct) return { voice: direct, pitch: 1, rateMul: 1 };
  }

  const pool = matchingLangVoices(voices, lang);
  if (!pool.length) throw new Error("dub_voice_error");
  const cast = buildSystemVoiceCast(pool);
  return cast[slot] || { voice: pool[0], pitch: 1, rateMul: 1 };
}

// Both drivers report actual playback start. Never suppress the video for a pending request.
export function createAudioPlayer() {
  let ctx, gain, filterNode, compressor, current;

  function unlock() {
    if (ctx?.state === "suspended") ctx.resume().catch(() => {});
  }

  function releaseAudio(old) {
    if (!old?.audio) return;
    old.audio.onplaying = old.audio.onended = old.audio.onerror = old.audio.onloadedmetadata = null;
    old.audio.pause();
    old.node?.disconnect();
    old.audio.removeAttribute("src");
    if (old.url) URL.revokeObjectURL(old.url);
    old.audio = old.node = old.url = null;
  }

  function stop() {
    const old = current;
    current = null;
    if (!old) return;
    clearTimeout(old.watchdog);
    if (old.utter) {
      old.utter.onstart = old.utter.onerror = old.utter.onend = old.utter.onboundary = null;
      globalThis.speechSynthesis.cancel();
    }
    releaseAudio(old);
  }

  function play({ segment, video, cfg, blob, blobs, lang, localOnly, onStart, onEnd }) {
    stop();
    const clipList = Array.isArray(blobs) && blobs.length ? blobs : blob ? [blob] : null;
    const item = current = { segment, volume: cfg.volume, offset: 0, turnIndex: 0 };
    function finish(error) {
      if (item !== current) return;
      stop();
      onEnd(error);
    }
    const watch = () => {
      clearTimeout(item.watchdog);
      item.watchdog = setTimeout(() => finish("dub_blocked"), 3000);
    };
    const start = () => {
      if (current !== item) return;
      clearTimeout(item.watchdog);
      const ms = video.currentTime * 1000;
      if (video.paused || video.muted || ms >= segment.deadline || (!item.started && isTooLate(segment, ms))) return finish("dub_late");
      if (!item.started) {
        item.started = true;
        onStart();
      }
    };
    const fail = err => {
      if (item.paused && err?.name === "AbortError") return;
      finish(err?.name === "NotAllowedError" || err?.error === "not-allowed" ?
        "dub_blocked" : err?.message === "dub_voice_error" ? err.message : "dub_audio_error");
    };
    item.fail = fail;
    watch();

    async function run() {
      if (!clipList) {
        const turns = Array.isArray(segment.turns) && segment.turns.length >= 2
          ? segment.turns
          : [{ slot: segment.slot || "N", text: segment.text }];
        const voiceSpecs = [];
        for (const t of turns) {
          voiceSpecs.push(await selectSlotSystemVoice(lang, cfg, localOnly, t.slot));
          if (current !== item) return;
        }
        item.resume = () => {
          const tIdx = item.turnIndex;
          if (tIdx >= turns.length) return finish();
          const turn = turns[tIdx];
          const spec = voiceSpecs[tIdx];
          const offset = item.offset;
          watch();
          const utter = item.utter = new SpeechSynthesisUtterance(turn.text.slice(offset));
          utter.lang = lang;
          utter.voice = spec.voice;
          if (spec.pitch && spec.pitch !== 1) utter.pitch = spec.pitch;
          utter.volume = Math.min(1, item.volume / 100);
          const rateMul = spec.rateMul || 1;
          utter.rate = Math.min(2, Math.max(0.5, cfg.speed * rateMul * video.playbackRate));
          utter.onstart = start;
          utter.onboundary = event => {
            if (event.name === "word" && Number.isInteger(event.charIndex)) item.offset = offset + event.charIndex;
          };
          utter.onend = () => {
            if (current !== item) return;
            item.turnIndex++;
            item.offset = 0;
            if (item.turnIndex < turns.length) item.resume();
            else finish();
          };
          utter.onerror = fail;
          globalThis.speechSynthesis.speak(utter);
        };
        if (!item.paused) item.resume();
        return;
      }

      if (!ctx) {
        ctx = new AudioContext();
        gain = ctx.createGain();
        filterNode = typeof ctx.createBiquadFilter === "function" ? ctx.createBiquadFilter() : null;
        compressor = ctx.createDynamicsCompressor();
        if (filterNode) {
          filterNode.type = "highshelf";
          filterNode.frequency.value = 1800;
          filterNode.gain.value = 0;
          gain.connect(filterNode);
          filterNode.connect(compressor);
        } else {
          gain.connect(compressor);
        }
        compressor.connect(ctx.destination);
      }
      if (ctx.state !== "running") await ctx.resume();
      if (current !== item) return;

      async function playClipAt(idx) {
        if (current !== item) return;
        releaseAudio(item);
        const activeBlob = clipList[idx];
        const turnSlot = segment.turns?.[idx]?.slot || segment.slot || "N";
        const resolved = resolveSlotVoice(cfg, lang, turnSlot);
        if (filterNode) {
          const isShiftedMale = cfg.provider === "system" && turnSlot.startsWith("M");
          const eqGain = isShiftedMale
            ? -3.5
            : resolved.detuneCents > 0 ? 3.5 : resolved.detuneCents < 0 ? -3.5 : 0;
          filterNode.gain.setValueAtTime(eqGain, ctx.currentTime);
        }
        const audio = item.audio = new Audio();
        item.node = ctx.createMediaElementSource(audio);
        item.node.connect(gain);
        gain.gain.cancelScheduledValues(ctx.currentTime);
        gain.gain.setValueAtTime(idx === 0 ? 0 : item.volume / 100, ctx.currentTime);
        if (idx === 0) gain.gain.linearRampToValueAtTime(item.volume / 100, ctx.currentTime + 0.015);
        audio.preservesPitch = true;
        item.adjust = () => {
          const remaining = (audio.duration - audio.currentTime) * 1000 * (clipList.length - idx);
          if (Number.isFinite(remaining)) audio.playbackRate =
            fitRate(segment, video.currentTime * 1000, video.playbackRate, remaining);
        };
        item.resume = () => { watch(); item.adjust(); audio.play().catch(fail); };
        audio.onloadedmetadata = item.adjust;
        audio.onplaying = start;
        audio.onerror = fail;
        audio.onended = () => {
          if (current !== item) return;
          if (idx + 1 < clipList.length) {
            item.turnIndex = idx + 1;
            playClipAt(idx + 1).catch(fail);
          } else {
            finish();
          }
        };
        audio.src = item.url = URL.createObjectURL(activeBlob);
        if (!item.paused) await audio.play();
      }

      await playClipAt(0);
    }
    run().catch(fail);
  }

  function pause() {
    if (!current || current.paused) return;
    clearTimeout(current.watchdog);
    current.paused = true;
    if (current.audio) current.audio.pause();
    else if (current.utter) {
      const utter = current.utter;
      utter.onstart = utter.onerror = utter.onend = utter.onboundary = null;
      current.utter = null;
      globalThis.speechSynthesis.cancel();
    }
  }

  function destroy() {
    stop();
    if (ctx) ctx.close().catch(() => {});
    ctx = gain = filterNode = compressor = null;
  }
  return {
    play, stop, unlock, pause, destroy,
    resume() {
      if (!current?.paused) return;
      current.paused = false;
      try { current.resume?.(); } catch { current.fail(); }
    },
    setVolume(value) {
      if (!current) return;
      current.volume = value;
      if (current.audio) gain.gain.setTargetAtTime(value / 100, ctx.currentTime, 0.012);
    },
    get remainingMs() {
      const audio = current?.audio;
      return audio && Number.isFinite(audio.duration)
        ? Math.max(0, audio.duration - audio.currentTime) * 1000 / audio.playbackRate : Infinity;
    },
    get playing() { return !!current?.started && !current?.paused; },
    adjust() { current?.adjust?.(); },
    get segment() { return current?.segment; }
  };
}
