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
  onRenderOverlay,
  onNotifyPopup
}) {
  let asrLoopTimer = null;
  let currentRecorder = null;
  let asrAudioStream = null;

  function stop() {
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
    store.cancelActiveTranslation();
    store.track.isLrclibActive = false;
    ensureOverlayUI();
    const v = store.playback.videoEl || getVideoElement();
    if (!v) {
      setStatus(t("status_no_video"), true);
      return;
    }

    try {
      const check = await sendBgMessage({ type: MSG.CHECK_ASR_READY });
      if (check && check.ready === false) {
        setStatus(check.error || "Missing Whisper API Key", true);
        return;
      }
    } catch {}

    let stream = null;
    try {
      stream = v.captureStream ? v.captureStream() : v.mozCaptureStream ? v.mozCaptureStream() : null;
    } catch {}

    if (!stream || stream.getAudioTracks().length === 0) {
      setStatus(t("status_asr_no_audio"), true);
      return;
    }

    const audioTrack = stream.getAudioTracks()[0];
    asrAudioStream = new MediaStream([audioTrack]);
    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : MediaRecorder.isTypeSupported("audio/ogg;codecs=opus")
        ? "audio/ogg;codecs=opus"
        : "";

    const myRunId = ++store.asr.asrRunId;
    const myVideoId = store.track.currentVideoId;
    store.asr.aiAsrActive = true;
    store.track.currentLang = store.config.settings.whisperLang || "auto";
    setStatus(t("status_asr_listening"), false);
    onNotifyPopup({ type: MSG.LT_ASR_STATE, active: true });

    async function recordNextChunk() {
      if (!store.asr.aiAsrActive || store.asr.asrRunId !== myRunId) return;
      if (v.paused || v.ended) {
        asrLoopTimer = setTimeout(recordNextChunk, 600);
        return;
      }

      const chunkStartMs = Math.round(v.currentTime * 1000);
      const chunks = [];
      let rec;
      try {
        rec = mimeType ? new MediaRecorder(asrAudioStream, { mimeType }) : new MediaRecorder(asrAudioStream);
      } catch (e) {
        setStatus(`Whisper MediaRecorder: ${e.message}`, true);
        stop();
        return;
      }

      currentRecorder = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = async () => {
        if (!store.asr.aiAsrActive || store.asr.asrRunId !== myRunId) return;
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        if (blob.size > 1500) {
          try {
            const audioBase64 = await blobToBase64(blob);
            const res = await sendBgMessage({
              type: MSG.WHISPER_TRANSCRIBE,
              audioBase64,
              mimeType: blob.type
            });
            if (!store.asr.aiAsrActive || store.asr.asrRunId !== myRunId || store.track.currentVideoId !== myVideoId) return;
            if (!res?.success) {
              setStatus(`Whisper: ${res?.error || "Error"}`, true);
              stop();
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
              try {
                trRes = await sendBgMessage({
                  type: MSG.TRANSLATE_BATCH,
                  texts: newItems.map((x) => x.text),
                  sourceLang: store.track.currentLang,
                  targetLang: store.config.settings.targetLang || "vi",
                  needPhonetic: wantPhonetic,
                  ipaAccent: store.config.appearance.ipaAccent || "auto"
                });
              } catch {}
              if (!store.asr.aiAsrActive || store.asr.asrRunId !== myRunId) return;
              if (trRes?.success && Array.isArray(trRes.translations)) {
                newItems.forEach((item, idx) => {
                  item.trans = trRes.translations[idx] || "";
                  item.phonetic = trRes.phonetics?.[idx] || "";
                  if (wantPhonetic) item.phoneticChecked = true;
                });
              }
              store.track.subtitles.push(...newItems);
              store.track.subtitles.sort((a, b) => a.startMs - b.startMs);
              onRenderOverlay(newItems[newItems.length - 1]);
              onNotifyPopup({
                type: MSG.LT_POPUP_SYNC,
                subtitles: store.track.subtitles,
                activeIndex: store.track.subtitles.length - 1
              });
            }
          } catch (err) {
            if (!store.asr.aiAsrActive || store.asr.asrRunId !== myRunId) return;
            setStatus(`Whisper: ${err?.message || "Error"}`, true);
            stop();
            return;
          }
        }
        if (store.asr.aiAsrActive && store.asr.asrRunId === myRunId) recordNextChunk();
      };

      rec.start();
      asrLoopTimer = setTimeout(() => {
        if (rec.state === "recording") rec.stop();
      }, 4800);
    }

    recordNextChunk();
  }

  return { start, stop };
}
