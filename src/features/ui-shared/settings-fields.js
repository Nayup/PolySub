import { DEFAULT_APPEARANCE, providerChoices } from "../../core/constants.js";

export function populateProviders(select, localized = false) {
  const choices = providerChoices().map(({ id, label }) => {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = label;
    if (localized) option.dataset.i18n = "tr_" + id;
    return option;
  });
  select.replaceChildren(...choices);
}

const fields = {
  "show-orig": "showOrig", "show-trans": "showTrans", "show-phonetic": "showPhonetic",
  "ipa-accent": "ipaAccent", "orig-size": "origSize", "phonetic-size": "phoneticSize",
  "trans-size": "transSize", "orig-color": "origColor", "phonetic-color": "phoneticColor",
  "trans-color": "transColor", opacity: "bgOpacity", "bg-opacity": "bgOpacity",
  bottom: "bottomOffset", "max-width": "maxWidth", "glow-mode": "glowMode",
  "glow-speed": "glowSpeed", "glow-color": "glowColor", "box-style": "boxStyle", "line-anim": "lineTransition"
};

// The two forms can be open simultaneously. Never send unrelated controls
// from a stale form when the user edits a single field.
export function appearanceChange(control) {
  const key = fields[control.id.replace(/^app?-/, "")];
  if (!key) throw new Error("Unknown appearance field: " + control.id);
  const value = typeof DEFAULT_APPEARANCE[key] === "boolean" ? control.checked :
    typeof DEFAULT_APPEARANCE[key] === "number" ? Number(control.value) : control.value;
  return key === "bottomOffset" ? { bottomOffset: value, posX: null, posY: null } : { [key]: value };
}
