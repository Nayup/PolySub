export const GLOW_EFFECTS = [
  { id: "none", className: null, usesWaveNeighbors: false, usesRafMath: false },
  { id: "lyric", className: "lt-glow-on", usesWaveNeighbors: false, usesRafMath: false },
  { id: "spotify", className: "lt-glow-on", usesWaveNeighbors: false, usesRafMath: false },
  { id: "wave", className: "lt-glow-wave", alsoClassicGlow: true, usesWaveNeighbors: false, usesRafMath: false },
  { id: "karaoke", className: "lt-fx-karaoke", usesWaveNeighbors: false, usesRafMath: false },
  { id: "pop", className: "lt-fx-pop", usesWaveNeighbors: false, usesRafMath: false },
  { id: "pill", className: "lt-fx-pill", usesWaveNeighbors: false, usesRafMath: false },
  { id: "underline", className: "lt-fx-underline", usesWaveNeighbors: false, usesRafMath: false },
  { id: "spotlight", className: "lt-fx-spotlight", usesWaveNeighbors: false, usesRafMath: false },
  { id: "aurora", className: "lt-fx-aurora", usesWaveNeighbors: false, usesRafMath: false },
  { id: "ripple", className: "lt-fx-ripple", usesWaveNeighbors: true, usesRafMath: true },
  { id: "ribbon", className: "lt-fx-ribbon", usesWaveNeighbors: true, usesRafMath: true },
  { id: "equalizer", className: "lt-fx-equalizer", usesWaveNeighbors: true, usesRafMath: false },
  { id: "jelly", className: "lt-fx-jelly", usesWaveNeighbors: true, usesRafMath: false },
  { id: "starlight", className: "lt-fx-starlight", usesWaveNeighbors: true, usesRafMath: true },
  { id: "pulsewave", className: "lt-fx-pulsewave", usesWaveNeighbors: true, usesRafMath: false },
  { id: "bass", className: "lt-fx-bass", usesWaveNeighbors: false, usesRafMath: false }
];

export const BOX_STYLES = [
  { id: "solid", className: null },
  { id: "glass", className: "lt-box-glass" },
  { id: "glass-mint", className: "lt-box-glass-mint" },
  { id: "cinema", className: "lt-box-cinema" }
];

export const LINE_TRANSITIONS = [
  { id: "none", className: null },
  { id: "slide", className: "lt-anim-slide" },
  { id: "fade", className: "lt-anim-fade" },
  { id: "cascade", className: "lt-anim-cascade" },
  { id: "expand", className: "lt-anim-expand" }
];

const glowMap = new Map(GLOW_EFFECTS.map((g) => [g.id, g]));

export function getGlowEffect(id) {
  return glowMap.get(id) || glowMap.get("none");
}

export function applyEffectClasses(el, appearance) {
  if (!el || !appearance) return;
  const gm = appearance.glowMode || "none";
  const isClassicGlow = gm === "lyric" || gm === "spotify" || gm === "wave";
  el.classList.toggle("lt-glow-on", isClassicGlow);
  el.classList.toggle("lt-glow-wave", gm === "wave");
  el.classList.toggle("lt-fx-karaoke", gm === "karaoke");
  el.classList.toggle("lt-fx-pop", gm === "pop");
  el.classList.toggle("lt-fx-pill", gm === "pill");
  el.classList.toggle("lt-fx-underline", gm === "underline");
  el.classList.toggle("lt-fx-spotlight", gm === "spotlight");
  el.classList.toggle("lt-fx-aurora", gm === "aurora");
  el.classList.toggle("lt-fx-ripple", gm === "ripple");
  el.classList.toggle("lt-fx-ribbon", gm === "ribbon");
  el.classList.toggle("lt-fx-equalizer", gm === "equalizer");
  el.classList.toggle("lt-fx-jelly", gm === "jelly");
  el.classList.toggle("lt-fx-starlight", gm === "starlight");
  el.classList.toggle("lt-fx-pulsewave", gm === "pulsewave");
  el.classList.toggle("lt-fx-bass", gm === "bass");

  const boxStyle = appearance.boxStyle || "solid";
  const lineAnim = appearance.lineTransition || "none";
  for (const style of BOX_STYLES) {
    if (style.className) el.classList.toggle(style.className, boxStyle === style.id);
  }
  el.classList.toggle("lt-anim-slide", lineAnim === "slide");
  el.classList.toggle("lt-anim-fade", lineAnim === "fade");
  el.classList.toggle("lt-anim-cascade", lineAnim === "cascade");
  el.classList.toggle("lt-anim-expand", lineAnim === "expand");
}
