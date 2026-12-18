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
  if (root.documentElement) root.documentElement.lang = DT_I18N[lang] ? lang : "vi";
  root.querySelectorAll("[data-i18n-aria]").forEach(el => el.setAttribute("aria-label", dtT(lang, el.dataset.i18nAria)));
  root.querySelectorAll("[data-i18n]").forEach((el) => {
    const k = el.getAttribute("data-i18n");
    if (dict[k]) el.textContent = dict[k];
  });
  root.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const k = el.getAttribute("data-i18n-placeholder");
    if (dict[k]) { el.placeholder = dict[k]; el.setAttribute("aria-label", dict[k]); }
  });
  root.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const k = el.getAttribute("data-i18n-title");
    if (dict[k]) {
      if (!el.classList.contains("icon-btn")) el.title = dict[k];
      el.setAttribute("aria-label", dict[k]);
    }
  });
}
