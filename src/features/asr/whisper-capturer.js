import { maskSpeakerMarkers } from "../../core/parsers/speaker-markers.js";
import { applyPhoneticResult } from "../../core/parsers/subtitle-nav.js";
import { MSG } from "../../core/messages.js";

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || "");
      const comma = res.indexOf(",");
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function mapSegments(segments, { start, end, rate }) {
  return segments.flatMap(({ text: raw, startOffsetMs, endOffsetMs }) => {
    const text = typeof raw === "string" ? maskSpeakerMarkers(raw).replace(/\s+/g, " ").trim() : "";
    const startMs = start + Math.round(startOffsetMs * rate);
    const endMs = Math.min(end, start + Math.round(endOffsetMs * rate));
    if (!(startOffsetMs >= 0 && startMs < endMs && Number.isFinite(startMs)) || !text) return [];
    return [{ startMs, endMs, text, trans: "", phonetic: "" }];
  }).sort((a, b) => a.startMs - b.startMs);
}

export function createWhisperCapturer({
  store,
  sendBgMessage,
  getVideoElement,
  ensureOverlayUI,
  setStatus,
  t,
  commitTrack,
  onCheckSubtitleTick,
  onPreview = () => {},
  onNotifyPopup
}) {
  let asrLoopTimer = null;
  let currentRecorder = null;
  let cleanup;
  let asrAudioStream = null;

  function stop() {
    if (store.track.pending?.source === "asr") store.track.pending = null;
    store.asr.aiAsrActive = false;
    store.asr.asrRunId++;
    cleanup?.();
    cleanup = null;
    if (asrLoopTimer) {
      clearTimeout(asrLoopTimer);
      asrLoopTimer = null;
    }
    if (currentRecorder && currentRecorder.state === "recording") {
      try {
        currentRecorder.stop();
      } catch {}
    }
    currentRecorder = null;
    if (asrAudioStream) {
      try {
        asrAudioStream.getTracks().forEach((tr) => tr.stop());
      } catch {}
      asrAudioStream = null;
    }
    setStatus("", false);
    onNotifyPopup({ type: MSG.LT_ASR_STATE, active: false });
  }

  async function start() {
    if (!store.canProcess() || store.asr.aiAsrActive) return;
    ensureOverlayUI();
    const v = store.playback.videoEl || getVideoElement();
    if (!v) {
      setStatus(t("status_no_video"), true);
      return;
    }

    const request = store.beginSelection("asr");
    const myRunId = ++store.asr.asrRunId;
    const ready = () => store.canProcess() && store.asr.asrRunId === myRunId && store.isCurrent(request);
    try {
      const check = await sendBgMessage({ type: MSG.CHECK_ASR_READY });
      if (!ready()) return;
      if (!check?.ready) throw new Error(check?.error || t("status_conn_err"));
    } catch (err) {
      if (!ready()) return;
      store.track.pending = null;
      setStatus(err.message, true);
      return;
    }

    let stream = null;
    try {
      stream = v.captureStream ? v.captureStream() : v.mozCaptureStream ? v.mozCaptureStream() : null;
    } catch {}

    stream?.getVideoTracks?.().forEach((track) => track.stop());
    if (!stream || stream.getAudioTracks().length === 0) {
      store.track.pending = null;
      setStatus(t("status_asr_no_audio"), true);
      return;
    }

    const [audioTrack, ...unused] = stream.getAudioTracks();
    unused.forEach((track) => track.stop());
    let mimeType;
    let firstRecorder;
    const createRecorder = () => mimeType ? new MediaRecorder(asrAudioStream, { mimeType }) : new MediaRecorder(asrAudioStream);
    try {
      asrAudioStream = new MediaStream([audioTrack]);
      mimeType = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus"].find((type) => MediaRecorder.isTypeSupported(type));
      firstRecorder = createRecorder();
    } catch (err) {
      if (!asrAudioStream) audioTrack.stop();
      stop();
      setStatus(`Whisper MediaRecorder: ${err.message}`, true);
      return;
    }

    if (!commitTrack(request, [], { lang: store.config.settings.whisperLang || "auto" })) return stop();
    store.asr.aiAsrActive = true;
    const active = () => store.canProcess() && store.asr.aiAsrActive && store.asr.asrRunId === myRunId &&
      store.track.selection === request && store.isCurrentVideo(request.videoId);
    setStatus(t("status_asr_listening"), false);
    onNotifyPopup({ type: MSG.LT_ASR_STATE, active: true });

    // Each recorder produces a standalone decodable file. Rotate immediately,
    // independently of encoding, transcription and translation.
    const queue = [];
    let generation = 0;
    let draining = false;
    let recording = null;
    let stalled = !!v.paused;
    let previewTimer;
    const mediaMs = () => Math.round(v.currentTime * 1000);
    const reportGap = (chunk) => setStatus(t("status_asr_gap") + " " +
      (chunk.start / 1000).toFixed(1) + "–" + (chunk.end / 1000).toFixed(1) + "s", true);

    function clearPreview() {
      clearTimeout(previewTimer);
      if (store.asr.preview) {
        store.asr.preview = null;
        onPreview(null);
      }
    }

    function publish(items) {
      const subs = store.track.subtitles;
      const offset = subs.length;
      const append = !offset || items[0].startMs >= subs.at(-1).endMs;
      if (append) subs.push(...items);
      else {
        // A seek can re-record an existing interval. Keep the original history
        // outside this interval and invalidate indices before replacing it.
        store.cancelActiveTranslation();
        store.track.subtitles = subs.filter(s => s.endMs <= items[0].startMs || s.startMs >= items.at(-1).endMs)
          .concat(items).sort((a, b) => a.startMs - b.startMs);
        store.playback.activeIndex = -1;
        onPreview(null);
      }
      onCheckSubtitleTick();
      onNotifyPopup({
        type: MSG.LT_POPUP_SYNC, activeIndex: store.playback.activeIndex,
        ...(append ? { append: items, offset } : { subtitles: store.track.subtitles })
      });
      if (!v.paused && store.playback.activeIndex === -1 && mediaMs() >= items.at(-1).endMs) {
        clearPreview();
        const lag = Math.max(0, mediaMs() - items[0].startMs);
        // Show a labelled delayed reading, never change the seek/export times.
        store.asr.preview = {
          lag, text: items.map(s => s.text).join(" "),
          trans: items.map(s => s.trans).join(" ").trim(),
          phonetic: items.map(s => s.phonetic).join(" ").trim()
        };
        onPreview(store.asr.preview);
        previewTimer = setTimeout(clearPreview, 4800);
      }
    }

    async function drain() {
      if (draining) return;
      draining = true;
      try {
        while (active() && queue.length) {
          const chunk = queue.shift();
          const valid = () => active() && chunk.generation === generation;
          try {
            const audioBase64 = await blobToBase64(chunk.blob);
            if (!valid()) continue;
            const res = await sendBgMessage({ type: MSG.WHISPER_TRANSCRIBE, audioBase64, mimeType: chunk.blob.type });
            if (!valid()) continue;
            if (!res?.success) throw new Error(res?.error || t("status_conn_err"));
            const items = mapSegments(res.segments || [], chunk);
            if (!items.length) continue;
            const runId = store.translation.translateRunId;
            const wantPhonetic = store.isPhoneticEnabled();
            if (store.canTranslate()) {
              let result;
              try {
                result = await sendBgMessage({
                  type: MSG.TRANSLATE_BATCH, texts: items.map(s => s.text), sourceLang: store.track.currentLang,
                  targetLang: store.config.settings.targetLang, needTranslation: store.config.appearance.showTrans,
                  needPhonetic: wantPhonetic, ipaAccent: store.config.appearance.ipaAccent
                });
              } catch {}
              if (!valid()) continue;
              if (runId === store.translation.translateRunId) {
                items.forEach((item, i) => {
                  item.trans = result?.translations?.[i] || "";
                  item.transSkipped = !!result?.skipped?.[i];
                  item.transError = !result?.success || result.translationStatus?.[i] === "error";
                  if (wantPhonetic && result?.success) applyPhoneticResult(item, result, i);
                });
              }
            }
            publish(items);
          } catch (err) {
            if (!valid()) continue;
            stop();
            setStatus("Whisper · " + (err?.message || t("status_conn_err")), true);
          }
        }
      } finally {
        draining = false;
      }
    }

    function finish(discard = false) {
      clearTimeout(asrLoopTimer);
      if (!recording) return;
      recording.end = mediaMs();
      recording.discard = discard;
      recording = null;
      const rec = currentRecorder;
      currentRecorder = null;
      if (rec?.state === "recording") rec.stop();
    }

    function begin() {
      if (!active() || recording || stalled || v.paused || v.ended || v.seeking) return;
      const chunk = { start: mediaMs(), rate: v.playbackRate || 1, generation };
      const parts = [];
      try {
        const rec = firstRecorder || createRecorder();
        firstRecorder = null;
        currentRecorder = rec;
        recording = chunk;
        rec.ondataavailable = ev => { if (ev.data?.size) parts.push(ev.data); };
        rec.onerror = () => {
          if (!active()) return;
          stop();
          setStatus(t("status_asr_no_audio"), true);
        };
        rec.onstop = () => {
          if (active() && recording === chunk) {
            stop();
            setStatus(t("status_asr_no_audio"), true);
            return;
          }
          if (!active() || generation !== chunk.generation || chunk.discard || chunk.end <= chunk.start) return;
          chunk.blob = new Blob(parts, { type: rec.mimeType || "audio/webm" });
          if (!chunk.blob.size) return reportGap(chunk);
          if (queue.length >= 3) reportGap(queue.shift());
          queue.push(chunk);
          drain();
        };
        rec.start();
        asrLoopTimer = setTimeout(rotate, 4800);
      } catch (err) {
        stop();
        setStatus("Whisper · " + err.message, true);
      }
    }

    function rotate() {
      finish();
      begin();
    }
    function reset() {
      generation++;
      queue.length = 0;
      finish(true);
      clearPreview();
    }
    const listeners = {
      playing: () => { stalled = false; begin(); },
      waiting: () => { stalled = true; finish(); },
      pause: () => finish(), ended: () => finish(),
      seeking: reset, seeked: () => { stalled = false; begin(); },
      ratechange: rotate, emptied: stop
    };
    for (const [event, fn] of Object.entries(listeners)) v.addEventListener?.(event, fn);
    cleanup = () => {
      for (const [event, fn] of Object.entries(listeners)) v.removeEventListener?.(event, fn);
      reset();
    };
    begin();
  }

  return { start, stop };
}
