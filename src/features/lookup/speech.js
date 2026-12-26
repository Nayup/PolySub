import { MSG } from "../../core/messages.js";

const CLIENT_AUDIO_CACHE_MAX = 40;
const clientAudioCache = new Map();

let sharedAudioCtx = null;
let activeSourceNode = null;
let activeHtmlAudio = null;
let activePlayToken = 0;
let lookupUtterance = null;

function setClientAudioCache(key, entry) {
  if (clientAudioCache.has(key)) clientAudioCache.delete(key);
  clientAudioCache.set(key, entry);
  if (clientAudioCache.size > CLIENT_AUDIO_CACHE_MAX) {
    const oldest = clientAudioCache.keys().next().value;
    if (oldest !== undefined) clientAudioCache.delete(oldest);
  }
}

function base64ToArrayBuffer(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

function stopActiveAudio() {
  if (activeSourceNode) {
    try {
      activeSourceNode.onended = null;
      activeSourceNode.stop();
      activeSourceNode.disconnect();
    } catch {}
    activeSourceNode = null;
  }
  if (activeHtmlAudio) {
    try {
      activeHtmlAudio.pause();
      activeHtmlAudio.currentTime = 0;
    } catch {}
    activeHtmlAudio = null;
  }
  if (lookupUtterance && typeof window !== "undefined" && window.speechSynthesis) {
    lookupUtterance = null;
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {}
  }
}

function unlockAudioContext() {
  const AudioCtx = typeof window !== "undefined" ? window.AudioContext || window.webkitAudioContext : null;
  if (!AudioCtx) return null;
  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === "suspended" && typeof sharedAudioCtx.resume === "function") {
      const p = sharedAudioCtx.resume();
      if (p && typeof p.catch === "function") p.catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

async function playBase64Audio(audioBase64, mimeType, ctx, token) {
  if (token !== activePlayToken) return false;
  if (ctx && typeof ctx.decodeAudioData === "function") {
    try {
      const buf = base64ToArrayBuffer(audioBase64);
      const audioBuffer = await ctx.decodeAudioData(buf);
      if (token !== activePlayToken) return false;
      if (ctx.state === "suspended" && typeof ctx.resume === "function") {
        await ctx.resume().catch(() => {});
      }
      if (token !== activePlayToken) return false;
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      activeSourceNode = source;
      source.onended = () => {
        if (activeSourceNode === source) activeSourceNode = null;
        try {
          source.disconnect();
        } catch {}
      };
      source.start(0);
      return true;
    } catch {}
  }

  if (token !== activePlayToken || typeof Audio === "undefined") return false;
  try {
    const audio = new Audio(`data:${mimeType || "audio/mpeg"};base64,${audioBase64}`);
    activeHtmlAudio = audio;
    const clearRef = () => {
      if (activeHtmlAudio === audio) activeHtmlAudio = null;
    };
    audio.addEventListener?.("ended", clearRef, { once: true });
    audio.addEventListener?.("error", clearRef, { once: true });
    await audio.play();
    return true;
  } catch {
    return false;
  }
}

export function waitForVoices(synth, timeoutMs = 350) {
  const initial = typeof synth.getVoices === "function" ? synth.getVoices() : [];
  if (initial.length > 0 || typeof synth.addEventListener !== "function") {
    return Promise.resolve(initial);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        synth.removeEventListener?.("voiceschanged", finish);
      } catch {}
      resolve(typeof synth.getVoices === "function" ? synth.getVoices() : []);
    };
    const timer = setTimeout(finish, timeoutMs);
    try {
      synth.addEventListener("voiceschanged", finish, { once: true });
    } catch {
      finish();
    }
  });
}

async function speakWithWebSpeech(clean, lang, token, localOnly = false) {
  if (typeof window === "undefined" || !window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") {
    return false;
  }
  try {
    const synth = window.speechSynthesis;
    const voices = await waitForVoices(synth);
    if (token !== activePlayToken) return false;
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = lang;
    const best = pickBestSpeechVoice(localOnly ? voices.filter(v => v.localService === true) : voices, utter.lang);
    if (localOnly && !best) return false;
    if (best) utter.voice = best;
    lookupUtterance = utter;
    utter.onend = utter.onerror = () => { if (lookupUtterance === utter) lookupUtterance = null; };
    synth.speak(utter);
    return true;
  } catch {
    return false;
  }
}

export function pickBestSpeechVoice(voices, bcp47Lang) {
  if (!Array.isArray(voices) || voices.length === 0 || !bcp47Lang) return null;
  const target = bcp47Lang.toLowerCase();
  const base = target.split("-")[0];

  const scoreVoice = (v) => {
    const vLang = String(v.lang || "").toLowerCase().replace(/_/g, "-");
    let score = 0;
    if (vLang === target) score += 100;
    else if (vLang.split("-")[0] === base) score += 60;
    else return -1;

    const name = String(v.name || "").toLowerCase();
    if (name.includes("natural") || name.includes("online")) score += 25;
    if (name.includes("google")) score += 20;
    if (v.default) score += 5;
    return score;
  };

  let best = null;
  let bestScore = -1;
  for (const v of voices) {
    const s = scoreVoice(v);
    if (s > bestScore) {
      bestScore = s;
      best = v;
    }
  }
  return best;
}

export async function speakText(text, bcp47Lang = "en-US", options = {}) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return false;

  const lang = bcp47Lang || "en-US";
  const token = ++activePlayToken;
  stopActiveAudio();

  if (options.localOnly) return speakWithWebSpeech(clean, lang, token, true);
  const sendBgMessage = typeof options?.sendBgMessage === "function" ? options.sendBgMessage : null;
  if (sendBgMessage) {
    const ctx = unlockAudioContext();
    const ttsText = clean.slice(0, 200);
    const cacheKey = `${lang}::${ttsText}`;
    const cached = clientAudioCache.get(cacheKey);
    if (cached) {
      setClientAudioCache(cacheKey, cached);
      const played = await playBase64Audio(cached.audioBase64, cached.mimeType, ctx, token);
      if (played || token !== activePlayToken) return played;
    } else {
      try {
        const res = await sendBgMessage({
          type: MSG.FETCH_TTS_AUDIO,
          text: ttsText,
          lang
        });
        if (token !== activePlayToken) return false;
        if (res?.localOnly) return speakWithWebSpeech(clean, lang, token, true);
        if (res?.success && res.audioBase64) {
          const entry = { audioBase64: res.audioBase64, mimeType: res.mimeType || "audio/mpeg" };
          setClientAudioCache(cacheKey, entry);
          const played = await playBase64Audio(entry.audioBase64, entry.mimeType, ctx, token);
          if (played || token !== activePlayToken) return played;
        }
      } catch {}
    }
  }

  if (token !== activePlayToken) return false;
  return await speakWithWebSpeech(clean, lang, token);
}

export function stopLookupSpeech() {
  activePlayToken++;
  stopActiveAudio();
}

export function clearSpeechCache() {
  activePlayToken++;
  clientAudioCache.clear();
  stopActiveAudio();
}

export function __resetSpeechStateForTest() {
  stopActiveAudio();
  clientAudioCache.clear();
  sharedAudioCtx = null;
  activePlayToken = 0;
}
