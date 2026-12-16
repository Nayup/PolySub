import vi from "./vi.js";
import en from "./en.js";
import zh from "./zh.js";

export const DT_I18N = { vi, en, zh };

export function dtT(lang, key) {
  const dict = DT_I18N[lang] || DT_I18N.vi;
  return dict[key] || DT_I18N.vi[key] || key;
}

export function applyDtI18n(lang, root = document) {
  const dict = DT_I18N[lang] || DT_I18N.vi;
  if (!root || typeof root.querySelectorAll !== "function") return;
  root.querySelectorAll("[data-i18n]").forEach((el) => {
    const k = el.getAttribute("data-i18n");
    if (dict[k]) el.textContent = dict[k];
  });
  root.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const k = el.getAttribute("data-i18n-placeholder");
    if (dict[k]) el.placeholder = dict[k];
  });
  root.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const k = el.getAttribute("data-i18n-title");
    if (dict[k]) el.title = dict[k];
  });
}
