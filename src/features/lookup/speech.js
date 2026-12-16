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

export function speakText(text, bcp47Lang = "en-US") {
  const clean = String(text || "").trim();
  if (!clean || typeof window === "undefined" || !window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") {
    return false;
  }
  try {
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = bcp47Lang || "en-US";
    const voices = typeof window.speechSynthesis.getVoices === "function" ? window.speechSynthesis.getVoices() : [];
    const best = pickBestSpeechVoice(voices, utter.lang);
    if (best) utter.voice = best;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    return false;
  }
}
