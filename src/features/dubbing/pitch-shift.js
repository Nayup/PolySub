// Constant-duration time-domain pitch shifter (Dual-Grain Hann WSOLA-lite) + PCM WAV encoder.
// Shifts voice pitch in semitones without altering speaking duration or subtitle sync,
// and concatenates multi-chunk AudioBuffers with zero gap.

export function pitchShiftSamples(input, sampleRate, semitones) {
  const n = input?.length || 0;
  if (!n || !Number.isFinite(semitones) || Math.abs(semitones) < 0.05) return input;

  const ratio = Math.pow(2, semitones / 12);
  const sign = ratio >= 1 ? 1 : -1;
  const out = new Float32Array(n);
  const grainLen = Math.max(256, Math.round((sampleRate || 24000) * 0.036));
  const seekRadius = Math.max(32, Math.round((sampleRate || 24000) * 0.006));
  const phaseStep = Math.abs(ratio - 1) / grainLen;

  let phaseA = 0;
  let offsetA = 0;
  let offsetB = 0;

  function sampleAt(pos) {
    if (pos <= 0) return input[0];
    if (pos >= n - 1) return input[n - 1];
    const idx = pos | 0;
    const frac = pos - idx;
    return input[idx] + (input[idx + 1] - input[idx]) * frac;
  }

  // Align the resetting grain in-phase with the active grain to prevent comb-filtering
  function alignOffset(anchorPos, centerPos) {
    const refIdx = Math.max(0, Math.min(n - 64, Math.round(anchorPos)));
    const baseCenter = Math.max(seekRadius, Math.min(n - 64 - seekRadius, Math.round(centerPos)));
    let bestShift = 0;
    let bestDot = -Infinity;
    const step = 2;
    for (let d = -seekRadius; d <= seekRadius; d += step) {
      const cand = baseCenter + d;
      let dot = 0;
      for (let k = 0; k < 48; k += 3) {
        dot += input[refIdx + k] * input[cand + k];
      }
      if (dot > bestDot) {
        bestDot = dot;
        bestShift = d;
      }
    }
    return (baseCenter + bestShift) - centerPos;
  }

  for (let i = 0; i < n; i++) {
    let phaseB = phaseA + 0.5;
    if (phaseB >= 1) phaseB -= 1;

    // Constant-sum Hann crossfade weights: wA + wB === 1.0
    const wA = 0.5 - 0.5 * Math.cos(2 * Math.PI * phaseA);
    const wB = 1 - wA;

    const readA = i + offsetA + sign * (phaseA - 0.5) * grainLen;
    const readB = i + offsetB + sign * (phaseB - 0.5) * grainLen;
    out[i] = sampleAt(readA) * wA + sampleAt(readB) * wB;

    const prevPhaseA = phaseA;
    const prevPhaseB = phaseB;
    phaseA += phaseStep;
    if (phaseA >= 1) {
      phaseA -= 1;
      const activePosB = i + offsetB + sign * (prevPhaseB - 0.5) * grainLen;
      const nextStartA = i - sign * 0.5 * grainLen;
      offsetA = alignOffset(activePosB, nextStartA);
    } else if (prevPhaseB + phaseStep >= 1) {
      const activePosA = i + offsetA + sign * (prevPhaseA - 0.5) * grainLen;
      const nextStartB = i - sign * 0.5 * grainLen;
      offsetB = alignOffset(activePosA, nextStartB);
    }
  }

  return out;
}

export function encodeMonoWavBlob(samples, sampleRate = 24000) {
  const n = samples.length;
  const buffer = new ArrayBuffer(44 + n * 2);
  const view = new DataView(buffer);
  const writeAscii = (off, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + n * 2, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, n * 2, true);

  let offset = 44;
  for (let i = 0; i < n; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export function splitFreeTtsChunks(text, maxLen = 185) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const chunks = [];
  let rest = clean;
  while (rest.length > maxLen) {
    const slice = rest.slice(0, maxLen);
    let cut = Math.max(
      slice.lastIndexOf(". "),
      slice.lastIndexOf("! "),
      slice.lastIndexOf("? "),
      slice.lastIndexOf("。"),
      slice.lastIndexOf("！"),
      slice.lastIndexOf("？"),
      slice.lastIndexOf("; "),
      slice.lastIndexOf(", "),
      slice.lastIndexOf("，"),
      slice.lastIndexOf("、")
    );
    if (cut < maxLen * 0.35) cut = slice.lastIndexOf(" ");
    if (cut <= 0) cut = maxLen;
    else cut += 1;
    const head = rest.slice(0, cut).trim();
    if (head) chunks.push(head);
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

let transformAudioCtx = null;

function getDecodeContext() {
  const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!transformAudioCtx || transformAudioCtx.state === "closed") {
    transformAudioCtx = new AudioCtx();
  }
  return transformAudioCtx;
}

function base64ToArrayBuffer(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function trimSilenceMono(samples, sampleRate, threshold = 0.006) {
  const pad = Math.round(sampleRate * 0.018);
  let start = 0;
  let end = samples.length - 1;
  while (start < end && Math.abs(samples[start]) < threshold) start++;
  while (end > start && Math.abs(samples[end]) < threshold) end--;
  start = Math.max(0, start - pad);
  end = Math.min(samples.length, end + pad + 1);
  return end - start >= Math.round(sampleRate * 0.05) ? samples.subarray(start, end) : samples;
}

export async function transformAudioBlobsToClip(base64Items, semitones = 0) {
  if (!Array.isArray(base64Items) || !base64Items.length) throw new Error("dub_audio_error");
  // Fast path: single chunk with 0 semitone shift needs no re-encoding
  if (base64Items.length === 1 && Math.abs(semitones) < 0.05) {
    const item = base64Items[0];
    return new Blob([new Uint8Array(base64ToArrayBuffer(item.audioBase64))], { type: item.mimeType || item.mime || "audio/mpeg" });
  }

  const ctx = getDecodeContext();
  if (!ctx || typeof ctx.decodeAudioData !== "function") {
    const item = base64Items[0];
    return new Blob([new Uint8Array(base64ToArrayBuffer(item.audioBase64))], { type: item.mimeType || item.mime || "audio/mpeg" });
  }

  const decodedParts = [];
  let sampleRate = 24000;
  let totalLen = 0;

  for (let i = 0; i < base64Items.length; i++) {
    const buf = base64ToArrayBuffer(base64Items[i].audioBase64);
    const audioBuf = await ctx.decodeAudioData(buf);
    sampleRate = audioBuf.sampleRate;
    const ch0 = audioBuf.getChannelData(0);
    const part = base64Items.length > 1 ? trimSilenceMono(ch0, sampleRate) : ch0;
    decodedParts.push(part);
    totalLen += part.length;
  }

  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const part of decodedParts) {
    merged.set(part, offset);
    offset += part.length;
  }

  const shifted = Math.abs(semitones) >= 0.05 ? pitchShiftSamples(merged, sampleRate, semitones) : merged;
  return encodeMonoWavBlob(shifted, sampleRate);
}
