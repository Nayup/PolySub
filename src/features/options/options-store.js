import { DEFAULT_APPEARANCE, DEFAULT_SETTINGS, mergeAppearance, mergeSettings } from "../../core/constants.js";

export function createOptionsStore() {
  return {
    settings: mergeSettings(DEFAULT_SETTINGS),
    appearance: mergeAppearance(DEFAULT_APPEARANCE),
    activeTabId: "overview",
    pvDirty: false,
    prDirty: false,
    vocabSearchQuery: ""
  };
}
