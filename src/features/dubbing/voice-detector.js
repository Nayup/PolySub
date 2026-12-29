// Non-destructive real-time 2-voice acoustic pitch (F0) & spectral timbre detector.
// Uses video.captureStream() into an off-destination AnalyserNode so video playback
// and CORS-restricted streams are never disrupted.

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
}

/**
 * Pure acoustic feature extraction from a time-domain PCM frame (e.g. 2048 samples).
 * Scale-invariant to volume ducking because the signal is RMS-normalized first.
 */
export function estimateVoiceFeatures(samples, sampleRate = 48000) {
  const n = samples?.length || 0;
  if (n < 512 || !Number.isFinite(sampleRate) || sampleRate < 8000) return null;

  let mean = 0;
  for (let i = 0; i < n; i++) mean += samples[i];
  mean /= n;

  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const d = samples[i] - mean;
    sumSq += d * d;
  }
  const rms = Math.sqrt(sumSq / n);
  if (rms < 0.0008) return null;

  const invRms = 1 / rms;
  let zeroCrossings = 0;
  let diffEnergy = 0;
  let lowEnergy = 0;
  let prev = (samples[0] - mean) * invRms;

  // Downsample 2x if sampleRate >= 36kHz for fast O(N) normalized autocorrelation
  const step = sampleRate >= 36000 ? 2 : 1;
  const effRate = sampleRate / step;
  const m = Math.floor(n / step);
  const decimated = new Float32Array(m);

  for (let i = 0, j = 0; i < n; i++) {
    const cur = (samples[i] - mean) * invRms;
    if (i > 0) {
      if ((cur >= 0 && prev < 0) || (cur < 0 && prev >= 0)) zeroCrossings++;
      const diff = cur - prev;
      diffEnergy += diff * diff;
    }
    if (i >= 3) {
      const low = ((samples[i] + samples[i - 1] + samples[i - 2] + samples[i - 3]) * 0.25 - mean) * invRms;
      lowEnergy += low * low;
    }
    if (i % step === 0 && j < m) {
      decimated[j++] = step === 2 && i + 1 < n
        ? ((samples[i] + samples[i + 1]) * 0.5 - mean) * invRms
        : cur;
    }
    prev = cur;
  }

  const zcr = zeroCrossings / (n - 1);
  // Reject broadband unvoiced noise / pure sibilants
  if (zcr > 0.34) return null;

  // Normalized autocorrelation across human speech fundamental range [75 Hz .. 340 Hz]
  const minLag = Math.max(2, Math.floor(effRate / 340));
  const maxLag = Math.min(Math.floor(m * 0.55), Math.ceil(effRate / 75));
  if (maxLag <= minLag + 2) return null;

  const winLen = m - maxLag;
  const corr = new Float32Array(maxLag + 1);
  let globalPeak = 0;

  let energy0 = 0;
  for (let i = 0; i < winLen; i++) energy0 += decimated[i] * decimated[i];
  if (energy0 <= 1e-6) return null;

  let energyLag = 0;
  for (let i = minLag; i < minLag + winLen; i++) energyLag += decimated[i] * decimated[i];

  for (let lag = minLag; lag <= maxLag; lag++) {
    if (lag > minLag) {
      const outVal = decimated[lag - 1];
      const inVal = decimated[lag + winLen - 1];
      energyLag += inVal * inVal - outVal * outVal;
    }
    if (energyLag <= 1e-6) continue;
    let dot = 0;
    for (let i = 0; i < winLen; i++) dot += decimated[i] * decimated[i + lag];
    const r = dot / Math.sqrt(energy0 * energyLag);
    corr[lag] = r;
    if (r > globalPeak) globalPeak = r;
  }

  // Require clear harmonic periodicity typical of voiced vowels
  if (globalPeak < 0.54) return null;

  // Pick first strong peak (>= 94% of globalPeak) to avoid octave-halving subharmonics
  // while preventing lapel-mic wind-cut bass rolloff from octave-doubling 115Hz men to 230Hz women!
  const threshold = Math.max(0.52, globalPeak * 0.94);
  let bestLag = -1;
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    if (corr[lag] >= threshold && corr[lag] >= corr[lag - 1] && corr[lag] > corr[lag + 1]) {
      bestLag = lag;
      break;
    }
  }
  if (bestLag === -1) {
    for (let lag = minLag; lag <= maxLag; lag++) {
      if (corr[lag] === globalPeak) {
        bestLag = lag;
        break;
      }
    }
  }
  if (bestLag <= 0) return null;

  // Octave-doubling guard: if a male voice's fundamental F0 was attenuated by a lapel mic high-pass filter,
  // half-period T/2 (2*F0, e.g. 230 Hz) has lower correlation than full period T (F0, e.g. 115 Hz) because
  // odd harmonics cancel at T/2 and reinforce at T. Rescue true fundamental T when corr[2*lag] is stronger!
  if (bestLag * 2 <= maxLag) {
    const lo = Math.max(minLag, bestLag * 2 - 2);
    const hi = Math.min(maxLag, bestLag * 2 + 2);
    let doubleLag = -1;
    let doublePeak = -1;
    for (let lag = lo; lag <= hi; lag++) {
      if (corr[lag] > doublePeak) {
        doublePeak = corr[lag];
        doubleLag = lag;
      }
    }
    if (doubleLag > 0 && doublePeak > corr[bestLag] * 1.03) {
      bestLag = doubleLag;
    }
  }

  // Parabolic interpolation for sub-sample pitch accuracy
  let refinedLag = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const y1 = corr[bestLag - 1];
    const y2 = corr[bestLag];
    const y3 = corr[bestLag + 1];
    const denom = y1 - 2 * y2 + y3;
    if (Math.abs(denom) > 1e-6) {
      const delta = 0.5 * (y1 - y3) / denom;
      if (Math.abs(delta) < 1) refinedLag = bestLag + delta;
    }
  }

  const f0 = effRate / refinedLag;
  if (f0 < 72 || f0 > 350) return null;

  const timbre = Math.log(((diffEnergy / n) + 1e-4) / ((lowEnergy / Math.max(1, n - 3)) + 1e-4));
  return { f0, clarity: corr[bestLag], timbre };
}

/**
 * Online 2-voice (up to 3-voice) centroid tracker in perceptual semitone + timbre space.
 */
export function createVoiceClusterTracker() {
  const clusters = [];
  let recentFrames = [];
  let pendingNewFrames = 0;

  function toCoords(feat) {
    return {
      pitchSt: 12 * Math.log2(feat.f0 / 165),
      timbre: feat.timbre * 2.1,
      f0: feat.f0
    };
  }

  function recomputeClusterSlots() {
    if (clusters.length === 0) return;
    if (clusters.length === 1) {
      // Hysteresis around 168 Hz prevents a single speaker near 160-175 Hz from flipping M1 <-> F1
      const c = clusters[0];
      if (c.slot === "M1") c.slot = c.f0 > 180 ? "F1" : "M1";
      else if (c.slot === "F1") c.slot = c.f0 < 156 ? "M1" : "F1";
      else c.slot = c.f0 < 168 ? "M1" : "F1";
      return;
    }
    const ordered = [...clusters].sort((a, b) => a.f0 - b.f0);
    const low = ordered[0];
    const high = ordered[1];

    // Both within male/tenor range (< 178 Hz) -> M1 & M2 (never misclassify two men as Male + Female!);
    // both clearly female (> 184 Hz) -> F1 & F2; otherwise contrast as Male 1 & Female 1.
    if (high.f0 < 178) {
      low.slot = "M1";
      high.slot = "M2";
    } else if (low.f0 > 184) {
      low.slot = "F1";
      high.slot = "F2";
    } else {
      low.slot = "M1";
      high.slot = "F1";
    }

    if (ordered[2]) {
      const third = ordered[2];
      const used = new Set([low.slot, high.slot]);
      if (third.f0 >= 168) third.slot = used.has("F1") ? "F2" : "F1";
      else third.slot = used.has("M1") ? "M2" : "M1";
    }
  }

  function observe(feat) {
    if (!feat) return null;
    const coords = toCoords(feat);
    recentFrames.push(coords);
    if (recentFrames.length > 4) recentFrames.shift();
    if (recentFrames.length < 2) return null;

    const pMed = median(recentFrames.map(f => f.pitchSt));
    const tMed = median(recentFrames.map(f => f.timbre));
    const f0Med = median(recentFrames.map(f => f.f0));

    if (clusters.length === 0) {
      const first = { id: 0, pitchSt: pMed, timbre: tMed, f0: f0Med, count: 1, slot: f0Med < 168 ? "M1" : "F1" };
      clusters.push(first);
      return { slot: first.slot, pair: [first.slot], clusterCount: 1, f0: f0Med };
    }

    let nearest = clusters[0];
    let minDist = Infinity;
    for (const c of clusters) {
      const d = Math.hypot(pMed - c.pitchSt, (tMed - c.timbre) * 0.85);
      if (d < minDist) {
        minDist = d;
        nearest = c;
      }
    }

    // Distance >= 3.55 semitone-timbre units sustained across >= 2 windows spawns second voice cluster
    // (allows two distinct men like 115Hz + 142Hz to separate into M1 & M2 while <178Hz ceiling blocks false Female F1)
    if (minDist >= 3.55 && clusters.length < 3) {
      pendingNewFrames++;
      if (pendingNewFrames >= 2) {
        pendingNewFrames = 0;
        const created = { id: clusters.length, pitchSt: pMed, timbre: tMed, f0: f0Med, count: 1, slot: "F1" };
        clusters.push(created);
        recomputeClusterSlots();
        return {
          slot: created.slot,
          pair: clusters.slice(0, 2).map(c => c.slot),
          clusterCount: clusters.length,
          f0: f0Med
        };
      }
      return null;
    }

    pendingNewFrames = 0;
    if (minDist <= 2.8) {
      const alpha = Math.max(0.08, 1 / (nearest.count + 4));
      nearest.pitchSt += (pMed - nearest.pitchSt) * alpha;
      nearest.timbre += (tMed - nearest.timbre) * alpha;
      nearest.f0 += (f0Med - nearest.f0) * alpha;
      nearest.count++;
      recomputeClusterSlots();
    }

    return {
      slot: nearest.slot,
      pair: clusters.slice(0, 2).map(c => c.slot),
      clusterCount: clusters.length,
      f0: f0Med
    };
  }

  function resetTurnWindow() {
    recentFrames = [];
    pendingNewFrames = 0;
  }

  function resetAll() {
    clusters.length = 0;
    resetTurnWindow();
  }

  return { observe, resetTurnWindow, resetAll, get clusters() { return clusters; } };
}

export function createVideoVoiceDetector(video, onDetected) {
  const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
  const captureFn = video && (video.captureStream || video.mozCaptureStream);
  if (!AudioCtx || typeof captureFn !== "function") {
    return { isActive: false, hasCueSample: () => false, startSampling() {}, stopSampling() {}, sample() {}, resetCue() {}, destroy() {} };
  }

  let ctx = null;
  let source = null;
  let analyser = null;
  let clonedStream = null;
  let buffer = null;
  let sampleTimer = null;
  let destroyed = false;
  const tracker = createVoiceClusterTracker();
  let currentCueIdx = -1;
  const cueVotes = new Map();

  function ensurePipeline() {
    if (destroyed || analyser) return Boolean(analyser);
    try {
      const rawStream = captureFn.call(video);
      if (!rawStream) return false;
      rawStream.getVideoTracks?.().forEach(t => t.stop());
      const audioTracks = rawStream.getAudioTracks?.() || [];
      if (!audioTracks.length) return false;
      const [primary, ...rest] = audioTracks;
      rest.forEach(t => t.stop());
      clonedStream = new MediaStream([primary]);
      ctx = new AudioCtx();
      source = ctx.createMediaStreamSource(clonedStream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      buffer = new Float32Array(analyser.fftSize);
      return true;
    } catch {
      cleanupMedia();
      return false;
    }
  }

  function sample(cueIndex) {
    // Note: HTMLMediaElement.captureStream() taps raw decoded track audio BEFORE video.volume ducking/replace(0)!
    // Never abort when video.volume is 0 in "replace" dubbing mode!
    if (destroyed || !video || video.paused || video.ended || video.muted) return;
    if (cueIndex < 0) return;
    if (!ensurePipeline()) return;
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    if (ctx.state !== "running") return;

    if (cueIndex !== currentCueIdx) {
      currentCueIdx = cueIndex;
      tracker.resetTurnWindow();
    }

    analyser.getFloatTimeDomainData(buffer);
    // Use the full 2048-sample frame (~42.6ms at 48kHz) for accurate low-pitch male F0
    // and strict 1-observation-per-tick debouncing (requires multiple 50ms ticks to confirm a new speaker).
    const feat = estimateVoiceFeatures(buffer, ctx.sampleRate);
    if (!feat || feat.clarity < 0.60) return;
    const res = tracker.observe(feat);
    if (!res) return;

    let tallies = cueVotes.get(cueIndex);
    if (!tallies) {
      tallies = {};
      cueVotes.set(cueIndex, tallies);
      if (cueVotes.size > 80) cueVotes.delete(cueVotes.keys().next().value);
    }
    tallies[res.slot] = (tallies[res.slot] || 0) + 1;

    let winningSlot = res.slot;
    let bestCount = 0;
    let totalVotes = 0;
    for (const [sl, cnt] of Object.entries(tallies)) {
      totalVotes += cnt;
      if (cnt > bestCount) {
        bestCount = cnt;
        winningSlot = sl;
      }
    }

    // Require at least 3 consistent voiced frames (~150ms) and >=65% majority on this cue
    // so transient street noise, background music, or pitch inflections don't flip speaker gender.
    if (bestCount < 3 || bestCount / totalVotes < 0.65) return;

    onDetected?.({
      index: cueIndex,
      slot: winningSlot,
      pair: res.pair,
      clusterCount: res.clusterCount
    });
  }

  function startSampling(getCueIndex) {
    clearInterval(sampleTimer);
    sampleTimer = setInterval(() => sample(getCueIndex()), 55);
  }

  function stopSampling() {
    clearInterval(sampleTimer);
    sampleTimer = null;
  }

  function cleanupMedia() {
    stopSampling();
    try { source?.disconnect(); } catch {}
    try { analyser?.disconnect(); } catch {}
    if (clonedStream) {
      try { clonedStream.getTracks().forEach(t => t.stop()); } catch {}
    }
    if (ctx) {
      try { ctx.close().catch(() => {}); } catch {}
    }
    ctx = source = analyser = clonedStream = buffer = null;
  }

  let pipelineFailed = false;
  const origEnsure = ensurePipeline;
  function tryEnsure() {
    if (pipelineFailed) return false;
    const ok = origEnsure();
    if (!ok) pipelineFailed = true;
    return ok;
  }

  return {
    get isActive() { return !destroyed && !pipelineFailed; },
    hasCueSample(idx) { return cueVotes.has(idx); },
    startSampling(getCueIndex) {
      clearInterval(sampleTimer);
      sampleTimer = setInterval(() => {
        if (!tryEnsure()) { stopSampling(); return; }
        sample(getCueIndex());
      }, 50);
    },
    stopSampling,
    sample(cueIndex) {
      if (!tryEnsure()) return;
      sample(cueIndex);
    },
    resetCue() {
      currentCueIdx = -1;
      tracker.resetTurnWindow();
    },
    destroy() {
      destroyed = true;
      tracker.resetAll();
      cueVotes.clear();
      cleanupMedia();
    }
  };
}
