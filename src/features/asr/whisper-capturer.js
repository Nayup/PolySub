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

export function createWhisperCapturer({
  store,
  sendBgMessage,
  getVideoElement,
  ensureOverlayUI,
  setStatus,
  t,
  commitTrack,
  onCheckSubtitleTick,
  onNotifyPopup
}) {
  let asrLoopTimer = null;
  let currentRecorder = null;
  let asrAudioStream = null;

  function stop() {
    if (store.track.pending?.source === "asr") store.track.pending = null;
    store.asr.aiAsrActive = false;
    store.asr.asrRunId++;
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

    async function recordNextChunk() {
      if (!active()) return;
      if (v.paused || v.ended) {
        asrLoopTimer = setTimeout(recordNextChunk, 600);
        return;
      }

      const chunkStartMs = Math.round(v.currentTime * 1000);
      const chunks = [];
      let rec;
      try {
        rec = firstRecorder || createRecorder();
        firstRecorder = null;
      } catch (e) {
        stop();
        setStatus(`Whisper MediaRecorder: ${e.message}`, true);
        return;
      }

      currentRecorder = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = async () => {
        if (!active()) return;
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        if (blob.size > 1500) {
          try {
            const audioBase64 = await blobToBase64(blob);
            if (!active()) return;
            const res = await sendBgMessage({
              type: MSG.WHISPER_TRANSCRIBE,
              audioBase64,
              mimeType: blob.type
            });
            if (!active()) return;
            if (!res?.success) {
              stop();
              setStatus(`Whisper: ${res?.error || "Error"}`, true);
              return;
            }
            if (res.segments?.length > 0) {
              const newItems = res.segments.map((seg) => ({
                startMs: chunkStartMs + seg.startOffsetMs,
                endMs: chunkStartMs + Math.max(seg.endOffsetMs, seg.startOffsetMs + 1500),
                text: seg.text,
                trans: "",
                phonetic: ""
              }));
              let trRes = null;
              const wantPhonetic = store.isPhoneticEnabled();
              const runId = store.translation.translateRunId;
              try {
                if (store.canTranslate()) trRes = await sendBgMessage({
                  type: MSG.TRANSLATE_BATCH,
                  texts: newItems.map((x) => x.text),
                  sourceLang: store.track.currentLang,
                  targetLang: store.config.settings.targetLang || "vi",
                  needTranslation: store.config.appearance.showTrans,
                  needPhonetic: wantPhonetic,
                  ipaAccent: store.config.appearance.ipaAccent || "auto"
                });
              } catch {}
              if (!active()) return;
              if (runId === store.translation.translateRunId && trRes?.success && Array.isArray(trRes.translations)) {
                newItems.forEach((item, idx) => {
                  item.trans = trRes.translations[idx] || "";
                  if (wantPhonetic) applyPhoneticResult(item, trRes, idx);
                });
              }
              store.track.subtitles.push(...newItems);
              store.track.subtitles.sort((a, b) => a.startMs - b.startMs);
              onCheckSubtitleTick();
              onNotifyPopup({
                type: MSG.LT_POPUP_SYNC,
                subtitles: store.track.subtitles,
                activeIndex: store.playback.activeIndex
              });
            }
          } catch (err) {
            if (!active()) return;
            stop();
            setStatus(`Whisper: ${err?.message || "Error"}`, true);
            return;
          }
        }
        if (active()) recordNextChunk();
      };

      try {
        rec.start();
      } catch (err) {
        stop();
        setStatus(`Whisper MediaRecorder: ${err.message}`, true);
        return;
      }
      asrLoopTimer = setTimeout(() => {
        if (rec.state === "recording") rec.stop();
      }, 4800);
    }

    recordNextChunk();
  }

  return { start, stop };
}
