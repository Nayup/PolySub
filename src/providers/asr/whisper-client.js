import { safeFetchJson, withRetry, withRequestBudget } from "../http.js";

function base64ToUint8Array(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function callWhisperASR(audioPayload, mimeType, settings) {
  const mode = settings.whisperMode || "groq";
  let url = "https://api.groq.com/openai/v1/audio/transcriptions";
  const headers = {};
  let model = "whisper-large-v3-turbo";

  if (mode === "groq") {
    const key = settings.groqKey?.trim();
    if (!key) throw new Error("Cần nhập Groq API Key trong ⚙️ Cấu hình trình dịch để tạo sub AI miễn phí.");
    headers["Authorization"] = `Bearer ${key}`;
  } else {
    url = settings.whisperLocalUrl?.trim() || "http://localhost:8000/v1/audio/transcriptions";
    model = settings.whisperLocalModel?.trim() || "whisper-1";
  }

  const uint8 = typeof audioPayload === "string" ? base64ToUint8Array(audioPayload) : new Uint8Array(audioPayload || []);
  const ext = (mimeType || "").includes("ogg") ? "ogg" : "webm";
  const blob = new Blob([uint8], { type: mimeType || "audio/webm" });

  const form = new FormData();
  form.append("file", blob, `audio.${ext}`);
  form.append("model", model);
  form.append("response_format", "verbose_json");
  if (settings.whisperLang && settings.whisperLang !== "auto") {
    form.append("language", settings.whisperLang);
  }

  const data = await withRequestBudget(settings.signal, signal => withRetry(
    () => safeFetchJson(url, { method: "POST", headers, body: form, signal }, 22000, "Whisper"),
    { maxRetries: 1, baseDelayMs: 1200 }
  ), { maxRequests: 2 });

  if (!Array.isArray(data.segments) || !data.segments.length) {
    const text = typeof data.text === "string" ? data.text.trim() : "";
    return text ? [{ startOffsetMs: 0, endOffsetMs: 4800, text }] : [];
  }
  return data.segments.flatMap(s => {
    if (!Number.isFinite(s?.start) || !Number.isFinite(s.end) || s.start < 0 || s.end <= s.start ||
        typeof s.text !== "string" || !/[\p{L}\p{N}]/u.test(s.text)) return [];
    return [{ startOffsetMs: Math.round(s.start * 1000), endOffsetMs: Math.round(s.end * 1000), text: s.text.trim() }];
  });
}
