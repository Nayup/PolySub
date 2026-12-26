import {
  DEFAULT_APPEARANCE,
  DEFAULT_SETTINGS,
  mergeAppearance,
  mergeSettings
} from "../../core/constants.js";
import { stripSecretSettings } from "../../core/backup.js";
import { SPEAKER_SLOTS, assignTrackSpeakers, normalizeSpeakerKey } from "../../core/speaker-diarization.js";
import { translationConfigKey } from "../../core/translator-utils.js";

export function needsRetranslate(oldS, newS) {
  const key = (s) => translationConfigKey(s.provider || "google", s, "auto", s.targetLang, s.showPhonetic);
  return key(oldS) !== key(newS);
}

export function createContentStore({ defaultLang = "auto", ready = true, getVideoId } = {}) {
  const playback = {
    videoEl: null,
    get isPlaying() {
      return this.videoEl?.paused === false && !this.videoEl.ended;
    },
    activeIndex: -1,
    pausedAtIndex: -1,
    pendingSeek: null,
    autoPause: false,
    loopCurrent: false,
    loopResumeAt: 0,
    loopResumeTimer: null,
    loopRange: null,
    loopIteration: 0,
    loopFinishedSubIndex: -1,
    loopPickMode: null
  };

  const track = {
    currentVideoId: getVideoId?.() || null,
    source: null,
    selection: null,
    pending: null,
    tracks: [],
    currentTrackIndex: 0,
    subtitles: [],
    rawJson3: null,
    currentLang: defaultLang,
    isLrclibActive: false,
    lrcOffsetMs: 0,
    autoOffsetMs: 0,
    speakerOverrides: {},
    acousticSpeakers: { slots: {}, pair: [] },
    speakerPlan: []
  };

  const translation = {
    translateRunId: 0,
    isTranslating: false,
    inflightIndices: new Set(),
    lastErrorAt: 0,
    cancelDelay: null
  };

  const asr = {
    aiAsrActive: false,
    asrRunId: 0
  };

  const config = {
    ready,
    enabled: ready,
    settings: stripSecretSettings(mergeSettings(DEFAULT_SETTINGS)),
    appearance: mergeAppearance(DEFAULT_APPEARANCE)
  };

  const status = {
    statusMsg: "",
    statusIsError: false
  };

  function canProcess() {
    return config.ready && config.enabled;
  }

  const dubbing = { enabled: false, status: "" };

  function workLayers() {
    const needsSpeech = dubbing.enabled && track.source !== "asr" && track.subtitles.length > 0;
    return { showTrans: config.appearance.showTrans || needsSpeech, showPhonetic: config.appearance.showPhonetic };
  }

  function canTranslate(explicit = false) {
    return canProcess() && (explicit || workLayers().showTrans || config.appearance.showPhonetic);
  }

  function cancelActiveTranslation() {
    translation.cancelDelay?.();
    translation.translateRunId++;
    translation.isTranslating = false;
    translation.inflightIndices.clear();
    playback.pendingSeek = null;
  }

  function clearLoopTimer() {
    playback.loopResumeAt = 0;
    if (playback.loopResumeTimer) {
      clearTimeout(playback.loopResumeTimer);
      playback.loopResumeTimer = null;
    }
  }

  function clearLoopState() {
    clearLoopTimer();
    playback.loopRange = null;
    playback.loopIteration = 0;
    playback.loopFinishedSubIndex = -1;
    playback.loopPickMode = null;
  }

  function setStatus(msg, isError = false) {
    status.statusMsg = msg;
    status.statusIsError = !!isError;
    if (isError) translation.lastErrorAt = Date.now();
  }

  function isPhoneticEnabled() {
    return !!config.appearance.showPhonetic;
  }

  function applyStoredSettings(rawSettings, { initFlags = false } = {}) {
    const prev = config.settings;
    const next = stripSecretSettings(mergeSettings(rawSettings));
    config.settings = next;
    if (initFlags) {
      config.ready = true;
      config.enabled = next.enabled !== false;
      playback.autoPause = !!next.defaultAutoPause;
    }
    return { prev, next };
  }

  function applyStoredAppearance(rawAppearance, fallbackSettings = null) {
    const prevGlow = config.appearance.glowMode;
    const prevPhonetic = !!config.appearance.showPhonetic;
    const prevIpaAccent = config.appearance.ipaAccent || "auto";
    const hasExplicitPhonetic = rawAppearance && typeof rawAppearance.showPhonetic === "boolean";
    const next = mergeAppearance(rawAppearance);
    if (!hasExplicitPhonetic && fallbackSettings && typeof fallbackSettings.showPhonetic === "boolean") {
      next.showPhonetic = fallbackSettings.showPhonetic;
    }
    config.appearance = next;
    return { prevGlow, prevPhonetic, prevIpaAccent, next };
  }

  function setEnabled(val) {
    config.enabled = !!val;
    config.settings.enabled = config.enabled;
  }

  let requestId = 0;

  // Pending sources supersede older requests, but leave the current timeline
  // usable until a valid replacement has been parsed.
  function beginSelection(source, index = -1, manual = true) {
    const request = { id: ++requestId, videoId: track.currentVideoId, source, index, manual };
    track.pending = request;
    return request;
  }

  function isCurrentVideo(videoId) {
    return videoId === track.currentVideoId && (!getVideoId || videoId === getVideoId());
  }

  function isCurrent(request) {
    return !!request && request === (track.pending || track.selection) && isCurrentVideo(request.videoId);
  }

  function hasManualSelection() {
    return !!(track.pending?.manual || track.selection?.manual);
  }

  function setSubtitles(subs, { lang, isLrclib = false, offsetMs = 0, autoOffsetMs = 0, rawJson3 = null, selection = null } = {}) {
    cancelActiveTranslation();
    clearLoopState();
    translation.lastErrorAt = 0;
    track.selection = selection;
    track.pending = null;
    track.source = selection?.source || null;
    if (selection) track.currentTrackIndex = selection.index;
    track.isLrclibActive = isLrclib;
    track.lrcOffsetMs = offsetMs;
    track.autoOffsetMs = autoOffsetMs;
    track.rawJson3 = rawJson3;
    track.exportReview = null;
    track.subtitles = subs;
    track.speakerOverrides = {};
    track.acousticSpeakers = { slots: {}, pair: [] };
    track.speakerPlan = subs.length ? assignTrackSpeakers(subs, track.speakerOverrides, track.acousticSpeakers) : [];
    playback.activeIndex = -1;
    playback.pausedAtIndex = -1;
    if (lang !== undefined) track.currentLang = lang;
  }

  function refreshSpeakerPlan() {
    track.speakerPlan = track.subtitles.length
      ? assignTrackSpeakers(track.subtitles, track.speakerOverrides, track.acousticSpeakers)
      : [];
    return track.speakerPlan;
  }

  function recordAcousticSpeaker(index, slot, pair = []) {
    if (!Number.isInteger(index) || index < 0 || index >= track.subtitles.length || !SPEAKER_SLOTS.includes(slot)) {
      return { changed: false };
    }
    const prevSlot = track.acousticSpeakers.slots[index];
    const prevPair = track.acousticSpeakers.pair;
    const nextPair = Array.isArray(pair) && pair.length > prevPair.length ? [...pair] : prevPair;
    const pairChanged = nextPair.length !== prevPair.length || nextPair.some((s, k) => s !== prevPair[k]);
    if (prevSlot === slot && !pairChanged) return { changed: false };
    track.acousticSpeakers.slots[index] = slot;
    if (pairChanged) track.acousticSpeakers.pair = nextPair;
    refreshSpeakerPlan();
    return { changed: true, speakerSlots: track.speakerPlan.map(p => p.slot) };
  }

  function setSpeakerOverride(index, requestedSlot = "") {
    const sub = track.subtitles[index];
    if (!sub) return null;
    if (!track.speakerPlan.length) refreshSpeakerPlan();
    const currentSlot = track.speakerPlan[index]?.slot || "M1";
    const order = ["M1", "F1", "M2", "F2", "N"];
    const nextSlot = SPEAKER_SLOTS.includes(requestedSlot)
      ? requestedSlot
      : order[(order.indexOf(currentSlot) + 1) % order.length];
    const namedKey = normalizeSpeakerKey(sub.speakerMeta?.rawSpeaker);
    if (namedKey) {
      track.speakerOverrides["name:" + namedKey] = nextSlot;
    } else {
      track.speakerOverrides["cue:" + index] = nextSlot;
    }
    refreshSpeakerPlan();
    return { slot: nextSlot, speakerSlots: track.speakerPlan.map(p => p.slot) };
  }

  function resetTrackState({ clearVideoEl = false, lang = defaultLang } = {}) {
    setSubtitles([], { lang });
    track.tracks = [];
    track.currentTrackIndex = 0;
    if (clearVideoEl) playback.videoEl = null;
  }

  // The track picker follows the user's request even if the popup is closed
  // and reopened before YouTube supplies the new cues. Keep the committed
  // timeline and its ID separate until a matching response arrives.
  function getPopupTrackIndex() {
    const { pending } = track;
    return pending?.source === "youtube" && pending.manual ? pending.index : track.currentTrackIndex;
  }

  function getPopupSnapshot({ isWatchPage, site, videoTitle }) {
    return {
      trackId: track.selection?.id || 0,
      isWatchPage: !!isWatchPage,
      site: site || "other",
      enabled: config.enabled,
      isPlaying: playback.isPlaying,
      dubbing: { ...dubbing },
      autoPause: playback.autoPause,
      loopCurrent: playback.loopCurrent,
      loopIteration: playback.loopIteration,
      loopRange: playback.loopRange ? {
        subIndex: playback.loopRange.startSubIndex,
        startSubIndex: playback.loopRange.startSubIndex,
        endSubIndex: playback.loopRange.endSubIndex,
        startWordIdx: playback.loopRange.startWordIdx,
        endWordIdx: playback.loopRange.endWordIdx,
        isWordRange: !!playback.loopRange.isWordRange
      } : null,
      aiAsrActive: asr.aiAsrActive,
      isLrclibActive: track.isLrclibActive,
      lrcOffsetMs: track.lrcOffsetMs,
      videoTitle: videoTitle || "",
      tracks: track.tracks,
      currentTrackIndex: getPopupTrackIndex(),
      subtitles: track.subtitles,
      speakerSlots: (track.speakerPlan.length === track.subtitles.length ? track.speakerPlan : refreshSpeakerPlan()).map(p => p.slot),
      activeIndex: playback.activeIndex,
      statusMsg: status.statusMsg,
      statusIsError: status.statusIsError
    };
  }

  return {
    playback,
    track,
    translation,
    asr,
    config,
    status,
    canProcess,
    canTranslate,
    workLayers,
    dubbing,
    beginSelection,
    isCurrent,
    isCurrentVideo,
    hasManualSelection,
    cancelActiveTranslation,
    clearLoopTimer,
    clearLoopState,
    setStatus,
    isPhoneticEnabled,
    applyStoredSettings,
    applyStoredAppearance,
    setEnabled,
    setSubtitles,
    refreshSpeakerPlan,
    recordAcousticSpeaker,
    setSpeakerOverride,
    resetTrackState,
    getPopupTrackIndex,
    getPopupSnapshot
  };
}
