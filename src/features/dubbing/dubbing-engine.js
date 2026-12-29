import { restrictCloud } from "../../core/constants.js";
import { isRoleVoiceEnabled, isTooLate, mergeDubbing, resolveSlotVoice, speechProfile, speechSegment } from "../../core/dubbing.js";
import { toSpeechBcp47 } from "../../core/language.js";
import { MSG } from "../../core/messages.js";
import { findNearestSubtitleIndex } from "../../core/parsers/timing.js";
import { assignTrackSpeakers } from "../../core/speaker-diarization.js";
import { stopLookupSpeech } from "../lookup/speech.js";
import { createAudioMix } from "./audio-mix.js";
import {
  clipBlob,
  createAudioPlayer,
  resolveSystemSlotDriver,
  synthesizeFreeNeuralSlotBlob
} from "./audio-player.js";
import { transformAudioBlobsToClip } from "./pitch-shift.js";

export function createDubbingEngine({ store, sendBgMessage, notify, translate, isAdPlaying, warn, player = createAudioPlayer() }) {
  const state = store.dubbing;
  let config = mergeDubbing();
  let video, mix, epoch = 0, through = -1, stalled = false, ad = false;
  let timer, tailTimer, wakeAt = 0, retryAt = 0, lastTranslationCheck = 0, lastAwaitingCheck = 0;
  let failure = "";
  const inflight = new Set();
  const inflightMeta = new Map();
  const clips = new Map();
  const systemDriverCache = new Map();
  const warned = new Set();
  const listeners = [];

  function clipId(slot, text) {
    return isRoleVoiceEnabled(config.speakerMode) ? `${slot || "N"}\0${text}` : text;
  }

  function getCachedSystemDriver(lang, localOnly, slot) {
    if (config.provider !== "system" || localOnly || !isRoleVoiceEnabled(config.speakerMode) || !slot || slot === "N") {
      return "system";
    }
    if ((config["voice" + slot] || "").trim()) return "system";
    const key = `${lang}|${slot}`;
    if (systemDriverCache.has(key)) return systemDriverCache.get(key);
    resolveSystemSlotDriver(lang, config, localOnly, slot)
      .then(spec => {
        systemDriverCache.set(key, spec.driver);
        if (spec.driver === "free-neural" && state.enabled) schedule(0);
      })
      .catch(() => systemDriverCache.set(key, "system"));
    return "pending";
  }

  function segmentRequests(segment, lang, localOnly) {
    if (!segment) return [];
    const multi = isRoleVoiceEnabled(config.speakerMode);
    const turns = multi && Array.isArray(segment.turns) && segment.turns.length >= 2 ? segment.turns : null;

    if (config.provider === "system") {
      if (!multi || localOnly) return [];
      const turnItems = turns || [{ slot: segment.slot || "N", text: segment.text }];
      const driverStates = turnItems.map(t => getCachedSystemDriver(lang, localOnly, t.slot));
      if (driverStates.includes("pending")) return [{ pendingDriver: true }];
      if (driverStates.every(d => d === "system")) return [];
      // If any turn in this segment needs free-neural assist, synthesize blobs for the turns needing it
      // (or all turns in a multi-turn cue so `blobs` plays seamlessly in order).
      const allAsBlobs = turnItems.length > 1;
      return turnItems
        .filter((_, idx) => allAsBlobs || driverStates[idx] === "free-neural")
        .map(t => ({ key: clipId(t.slot, t.text), slot: t.slot, turns: null, text: t.text, freeNeural: true }));
    }

    if (turns) {
      if (config.provider === "azure") {
        const key = "turns\0" + JSON.stringify(turns);
        return [{ key, slot: segment.slot || "N", turns, text: segment.text }];
      }
      return turns.map(t => ({ key: clipId(t.slot, t.text), slot: t.slot, turns: null, text: t.text }));
    }
    const slot = multi ? (segment.slot || "N") : "N";
    return [{ key: clipId(slot, segment.text), slot, turns: null, text: segment.text }];
  }

  function resolveSegmentClips(segment, lang, localOnly) {
    const reqs = segmentRequests(segment, lang, localOnly);
    if (!reqs.length) return { nativeSystem: true, list: null };
    if (reqs[0]?.pendingDriver) return null;
    const list = [];
    for (const r of reqs) {
      const hit = clips.get(r.key);
      if (!hit) return null;
      list.push({ key: r.key, blob: hit });
    }
    return { nativeSystem: false, list };
  }

  function currentSpeakerPlan() {
    if (!isRoleVoiceEnabled(config.speakerMode)) return null;
    const subs = store.track.subtitles;
    if (!subs.length) return null;
    store.setSpeakerMode?.(config.speakerMode);
    if (Array.isArray(store.track.speakerPlan) && store.track.speakerPlan.length === subs.length) {
      return store.track.speakerPlan;
    }
    if (typeof store.refreshSpeakerPlan === "function") return store.refreshSpeakerPlan();
    return assignTrackSpeakers(subs, store.track.speakerOverrides, store.track.acousticSpeakers, config.speakerMode);
  }

  function status(key = "") {
    if (state.status === key) return;
    state.status = key;
    if (["dub_blocked", "dub_voice_error", "dub_limit", "dub_denied", "dub_permission",
      "dub_key_missing", "dub_audio_error", "dub_service_error", "dub_restricted"].includes(key) && !warned.has(key)) {
      warned.add(key);
      warn?.(key);
    }
    notify({ type: MSG.LT_DUBBING_STATE, dubbing: { ...state } });
  }

  function abort() {
    if (inflight.size > 0 && config.provider !== "system") {
      sendBgMessage({ type: MSG.DUBBING_ABORT, epoch }).catch(() => {});
    }
    epoch++;
    inflight.clear();
    inflightMeta.clear();
  }

  function stop() {
    clearTimeout(timer);
    clearTimeout(tailTimer);
    abort();
    player.stop();
    mix?.restore();
  }

  function reset(clear = true) {
    stop();
    through = -1;
    lastTranslationCheck = lastAwaitingCheck = wakeAt = 0;
    if (clear) {
      warned.clear();
      clips.clear();
      systemDriverCache.clear();
      retryAt = 0;
      failure = "";
    }
    if (state.enabled) schedule(0);
  }

  function schedule(delay = 85) {
    clearTimeout(timer);
    if (state.enabled && video && !video.paused && !video.ended && !video.seeking && !stalled) {
      timer = setTimeout(tick, delay);
    }
  }

  function remember(key, blob) {
    clips.set(key, blob);
    let bytes = 0;
    for (const clip of clips.values()) bytes += clip.size;
    while (clips.size > 32 || bytes > 15 * 1024 ** 2) {
      const first = clips.keys().next().value;
      bytes -= clips.get(first).size;
      clips.delete(first);
    }
  }

  async function fetchClip(reqItem, lang, segIndex = -1) {
    const run = epoch;
    inflight.add(reqItem.key);
    inflightMeta.set(reqItem.key, { index: segIndex, slot: reqItem.slot || "N" });
    try {
      if (reqItem.freeNeural) {
        const blob = await synthesizeFreeNeuralSlotBlob(reqItem.text, lang, reqItem.slot, sendBgMessage);
        if (run !== epoch) return;
        remember(reqItem.key, blob);
        failure = "";
        return;
      }

      const profile = speechProfile(config, store.config.settings.targetLang);
      const payload = { type: MSG.DUBBING_SYNTHESIZE, epoch, profile, text: reqItem.text };
      if (isRoleVoiceEnabled(config.speakerMode)) {
        payload.slot = reqItem.slot || "N";
        if (reqItem.turns) payload.turns = reqItem.turns;
      }
      const result = await sendBgMessage(payload);
      if (run !== epoch) return;
      if (!result?.success) {
        if (result?.error === "dub_cancelled") return;
        throw new Error(result?.error || "dub_service_error");
      }

      // If single-voice Local/ElevenLabs shares 1 voice ID across characters (`detuneCents !== 0`),
      // apply WSOLA constant-duration pitch shift so Male and Female characters sound genuinely distinct!
      const resolved = isRoleVoiceEnabled(config.speakerMode) ? resolveSlotVoice(config, lang, reqItem.slot) : null;
      const semitones = resolved?.detuneCents ? (resolved.detuneCents / 100) * 2.8 : 0;
      const blob = Math.abs(semitones) >= 0.2
        ? await transformAudioBlobsToClip([{ audioBase64: result.audioBase64, mimeType: result.mime }], semitones)
        : clipBlob(result);
      if (run !== epoch) return;
      remember(reqItem.key, blob);
      failure = "";
    } catch (error) {
      if (run !== epoch) return;
      // If free-neural assist fails (e.g. offline), degrade that slot gracefully to local system voice
      if (reqItem.freeNeural) {
        systemDriverCache.set(`${lang}|${reqItem.slot}`, "system");
        failure = "";
        return;
      }
      failure = /^dub_[a-z_]+$/.test(error.message) ? error.message : "dub_service_error";
      retryAt = Date.now() + (failure === "dub_limit" ? 60000 : 6000);
      status(failure);
      if (!player.segment) mix.restore();
    } finally {
      if (run === epoch) {
        inflight.delete(reqItem.key);
        inflightMeta.delete(reqItem.key);
        schedule(0);
      }
    }
  }

  function segmentAt(index, plan = currentSpeakerPlan()) {
    return speechSegment(store.track, index, store.config.settings.targetLang,
      config.merge && !store.playback.loopCurrent && !store.playback.autoPause, plan);
  }

  function prefetch(index, ms, plan, lang, localOnly) {
    const maxConcurrency = isRoleVoiceEnabled(config.speakerMode) ? 2 : 1;
    if (inflight.size >= maxConcurrency || Date.now() < retryAt) return;
    if (config.provider === "system" && (!isRoleVoiceEnabled(config.speakerMode) || localOnly)) return;
    const ahead = config.provider === "local" ? 5 : 4;
    const future = index <= through || store.track.subtitles[index].startMs > ms;
    for (let i = Math.max(index, through + 1), n = future ? 1 : 0; n <= ahead && i < store.track.subtitles.length; n++) {
      if (store.track.subtitles[i].startMs - ms > 18000) return;
      const segment = segmentAt(i, plan);
      if (segment?.awaitingNext != null) {
        // Wait for the next fragment's translation before pre-fetching TTS so we synthesize one complete sentence.
        if (Date.now() - lastAwaitingCheck > 250) {
          lastAwaitingCheck = Date.now();
          translate(segment.awaitingNext);
        }
        return;
      }
      i = segment ? segment.last + 1 : i + 1;
      if (!segment || isTooLate(segment, ms)) continue;
      for (const reqItem of segmentRequests(segment, lang, localOnly)) {
        if (reqItem.pendingDriver || clips.has(reqItem.key) || inflight.has(reqItem.key)) continue;
        fetchClip(reqItem, lang, segment.index);
        return;
      }
    }
  }

  function tick() {
    clearTimeout(timer);
    if (!state.enabled || !store.canProcess() || !video || stalled || video.seeking || video.ended || video.paused) return;
    if (!store.isCurrentVideo(store.track.currentVideoId) || video !== store.playback.videoEl) return stop();
    const subs = store.track.subtitles;
    if (store.track.source === "asr" || !subs.length) {
      stop();
      return status(store.track.source === "asr" ? "dub_asr" : "dub_track");
    }
    if (isAdPlaying?.()) {
      if (!ad) { ad = true; stop(); through = -1; }
      return schedule(400);
    }
    ad = false;
    if (mix.silent || !config.volume) {
      if (player.segment || inflight.size > 0) stop();
      mix.restore();
      status("dub_muted");
      return schedule(400);
    }
    if (Date.now() < wakeAt) return schedule(wakeAt - Date.now());
    const ms = video.currentTime * 1000;
    const index = findNearestSubtitleIndex(subs, ms);
    if (Date.now() - lastTranslationCheck > 500) {
      lastTranslationCheck = Date.now();
      translate(index);
    }
    const localOnly = restrictCloud(store.config.settings);
    if (localOnly && !["system", "local"].includes(config.provider)) {
      stop();
      return status("dub_restricted");
    }
    const lang = toSpeechBcp47(store.config.settings.targetLang);
    schedule();
    if (player.segment && ms >= player.segment.deadline) {
      player.stop();
      mix.finish();
      status(failure || "dub_ready");
    }
    const plan = currentSpeakerPlan();
    prefetch(index, ms, plan, lang, localOnly);
    if (player.segment || index <= through) return;
    if (ms < subs[index].startMs) {
      if (!failure) status("dub_ready");
      return;
    }
    const segment = segmentAt(index, plan);
    if (segment?.awaitingNext != null) {
      const holdUntil = Math.min(segment.start + 550, segment.deadline - 600);
      if (ms < holdUntil) {
        if (Date.now() - lastAwaitingCheck > 250) {
          lastAwaitingCheck = Date.now();
          translate(segment.awaitingNext);
        }
        status("dub_pending");
        schedule(60);
        return;
      }
    }
    const resolved = segment && resolveSegmentClips(segment, lang, localOnly || config.provider === "local");
    const readyToPlay = Boolean(segment && resolved && (resolved.nativeSystem || resolved.list));
    if (!segment || isTooLate(segment, ms) || (!readyToPlay && !(failure && config.fallback))) {
      mix.restore();
      status(failure || (!segment && subs[index].transError ? "dub_translation_error" :
        segment && isTooLate(segment, ms) ? "dub_late" : "dub_pending"));
      return;
    }
    if (resolved?.list) {
      for (const entry of resolved.list) {
        clips.delete(entry.key);
        clips.set(entry.key, entry.blob);
      }
    }
    const blobs = resolved?.list ? resolved.list.map(e => e.blob) : null;
    const blob = blobs?.length === 1 ? blobs[0] : undefined;
    through = segment.last;
    const run = epoch;
    stopLookupSpeech();
    player.play({
      segment, video, cfg: config, blob, blobs: blobs && blobs.length > 1 ? blobs : undefined,
      lang,
      localOnly: localOnly || config.provider === "local",
      onStart() {
        if (run !== epoch) return;
        mix.start();
        status(!readyToPlay && config.provider !== "system" ? "dub_fallback" : "dub_speaking");
      },
      onEnd(error) {
        if (run !== epoch) return;
        if (error || video.paused) mix.restore();
        else mix.finish();
        status(error || failure || "dub_ready");
        schedule(0);
      }
    });
  }

  function detach() {
    stop();
    for (const remove of listeners.splice(0)) remove();
    mix?.destroy();
    video = mix = null;
    stalled = ad = false;
  }

  function attach(next) {
    if (!state.enabled || next === video) return;
    detach();
    if (!next) return;
    video = next;
    mix = createAudioMix(video, () => config, muted => {
      if (muted) { stop(); status("dub_muted"); }
      else schedule(0);
    });
    function listen(target, type, fn) {
      target.addEventListener(type, fn);
      listeners.push(() => target.removeEventListener(type, fn));
    }
    const pause = () => {
      clearTimeout(timer);
      clearTimeout(tailTimer);
      const automatic = !stalled && store.playback.autoPause && player.playing &&
        store.playback.pausedAtIndex === player.segment?.last;
      if (automatic && player.remainingMs <= 300) {
        tailTimer = setTimeout(() => {
          player.stop();
          mix.restore();
          status("dub_ready");
        }, 300);
        return;
      }
      player.pause();
      mix.restore();
      status("dub_ready");
    };
    const resume = () => {
      clearTimeout(tailTimer);
      stalled = false;
      if (!mix.silent && player.segment) {
        stopLookupSpeech();
        player.resume();
      }
      schedule(0);
    };
    listen(next, "playing", resume);
    listen(next, "play", () => schedule(0));
    listen(next, "pause", () => { if (video.paused) pause(); });
    listen(next, "waiting", () => { stalled = true; pause(); });
    listen(next, "ended", stop);
    listen(next, "emptied", () => { stalled = true; reset(); });
    listen(next, "seeking", () => reset(false));
    listen(next, "seeked", () => {
      stalled = false;
      wakeAt = Date.now() + (store.playback.loopCurrent || config.provider === "system" ? 0 : 180);
      schedule(0);
    });
    listen(next, "ratechange", () => { player.adjust(); schedule(0); });
    listen(next, "timeupdate", tick);
    if (typeof document !== "undefined") {
      listen(document, "pointerdown", player.unlock);
      listen(document, "keydown", player.unlock);
      listen(document, "visibilitychange", () => schedule(0));
    }
    if (typeof globalThis.speechSynthesis?.addEventListener === "function") {
      listen(globalThis.speechSynthesis, "voiceschanged", () => {
        systemDriverCache.clear();
        schedule(0);
      });
    }
    reset();
  }

  function enable(value) {
    state.enabled = !!value;
    if (state.enabled) {
      if (typeof store.refreshSpeakerPlan === "function") store.refreshSpeakerPlan();
      attach(store.playback.videoEl);
      status(store.track.source === "asr" ? "dub_asr" : store.track.subtitles.length ? "dub_ready" : "dub_track");
    } else {
      detach();
      clips.clear();
      systemDriverCache.clear();
      player.destroy();
      status("");
    }
  }

  function configure(raw) {
    const next = mergeDubbing(raw);
    const old = config;
    config = next;
    systemDriverCache.clear();
    const modeRes = store.setSpeakerMode?.(next.speakerMode);
    if (modeRes?.changed) {
      notify({ type: MSG.LT_POPUP_SPEAKERS, speakerSlots: modeRes.speakerSlots });
    }
    if (!state.enabled) return;
    if (next.provider !== old.provider || next.endpoint !== old.endpoint || next.region !== old.region) {
      enable(false);
    } else if (speechProfile(old, "") !== speechProfile(next, "") || old.merge !== next.merge ||
        old.fallback !== next.fallback || old.cacheMB !== next.cacheMB) {
      reset();
    } else if (mix) {
      if (!next.volume) {
        stop();
        status("dub_muted");
      } else {
        player.setVolume?.(next.volume);
        if (player.playing && (next.mode !== old.mode || next.duck !== old.duck)) mix.start();
        else if (!player.playing && old.mode !== next.mode) mix.restore();
      }
      retryAt = 0;
      failure = "";
      schedule(0);
    }
  }

  function syncPlanChanges({ replayActive = false, targetIndex = -1 } = {}) {
    if (!state.enabled) return;
    const plan = currentSpeakerPlan();

    if (replayActive) {
      const playingSeg = player.segment;
      if (playingSeg) {
        const fresh = segmentAt(playingSeg.index, plan);
        const slotMismatch = !fresh || fresh.slot !== playingSeg.slot ||
          JSON.stringify(fresh.turns || null) !== JSON.stringify(playingSeg.turns || null);
        if (slotMismatch || (targetIndex >= playingSeg.index && targetIndex <= playingSeg.last)) {
          player.stop();
          mix?.restore();
          through = Math.min(through, playingSeg.index - 1);
        }
      } else if (video && Number.isInteger(targetIndex) && targetIndex >= 0) {
        const curIdx = findNearestSubtitleIndex(store.track.subtitles, video.currentTime * 1000);
        if (curIdx === targetIndex && through >= targetIndex) {
          through = targetIndex - 1;
        }
      }
      abort();
      schedule(0);
      return;
    }

    // Abort stale background prefetches if their cue's assigned speaker slot changed
    let hasStaleInflight = false;
    if (plan && inflightMeta.size > 0) {
      for (const meta of inflightMeta.values()) {
        if (meta.index >= 0 && (plan[meta.index]?.slot || "N") !== meta.slot) {
          hasStaleInflight = true;
          break;
        }
      }
    }
    if (hasStaleInflight) abort();
    schedule(0);
  }

  return {
    enable,
    attach,
    configure,
    reset,
    detach,
    wake: () => schedule(0),
    onPlanRefreshed: () => syncPlanChanges({ replayActive: false }),
    onSpeakersUpdated: (targetIndex = -1) => syncPlanChanges({ replayActive: true, targetIndex })
  };
}
