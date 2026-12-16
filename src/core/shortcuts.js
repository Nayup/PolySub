export const TELEX_TONE_TO_KEY = {
  "\u0301": "s",
  "\u0309": "r",
  "\u0300": "f",
  "\u0303": "x",
  "\u0323": "j"
};

export const TELEX_CHAR_TO_KEY = {
  "â": "a",
  "ă": "a",
  "đ": "d",
  "ê": "e",
  "ô": "o",
  "ơ": "o",
  "ư": "u"
};

export function isSyntheticImeEvent(e) {
  const code = String(e?.code || "");
  return !code || code === "Unidentified";
}

export function matchShortcutKey(e, configuredKey) {
  const target = String(configuredKey || "").trim().toLowerCase();
  if (!target || !e) return false;

  const code = String(e.code || "");
  if (/^[a-z]$/.test(target) && code === `Key${target.toUpperCase()}`) return true;
  if (/^[0-9]$/.test(target) && (code === `Digit${target}` || code === `Numpad${target}`)) return true;

  const key = String(e.key || "").toLowerCase();
  if (key === target) return true;

  // Handle synthetic Unicode events injected by Vietnamese Telex IMEs (UniKey / EVKey) where e.code is "" or "Unidentified"
  if (isSyntheticImeEvent(e) && key.length === 1) {
    const nfd = key.normalize("NFD");
    for (const [mark, toneKey] of Object.entries(TELEX_TONE_TO_KEY)) {
      if (nfd.includes(mark)) {
        return toneKey === target;
      }
    }
    if (TELEX_CHAR_TO_KEY[key] === target) return true;
  }

  return false;
}
