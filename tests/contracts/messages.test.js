const test = require("node:test");
const assert = require("node:assert/strict");

test("PR-3 Contracts: wire messages and storage keys match exact extension protocol", async () => {
  const { MSG, WINDOW_MSG, STORAGE_KEYS, STORAGE_OPS } = await import("../../src/core/messages.js");

  assert.equal(STORAGE_KEYS.SETTINGS, "ltSettings");
  assert.equal(STORAGE_KEYS.APPEARANCE, "ltAppearance");
  assert.equal(STORAGE_KEYS.SAVED_WORDS, "ltSavedWords");
  assert.equal(STORAGE_KEYS.LYRICS_OFFSETS, "ltLyricsOffsets");
  assert.equal(STORAGE_KEYS.BING_AUTH, "dtBingAuth");

  assert.equal(MSG.STORAGE_MUTATE, "STORAGE_MUTATE");
  assert.equal(MSG.TRANSLATE_BATCH, "TRANSLATE_BATCH");
  assert.equal(MSG.TRANSLATE_WORD, "TRANSLATE_WORD");
  assert.equal(MSG.FETCH_LRCLIB_LYRICS, "FETCH_LRCLIB_LYRICS");
  assert.equal(MSG.FETCH_BILI_SUB_URL, "FETCH_BILI_SUB_URL");
  assert.equal(MSG.FETCH_TTS_AUDIO, "FETCH_TTS_AUDIO");
  assert.equal(MSG.WHISPER_TRANSCRIBE, "WHISPER_TRANSCRIBE");
  assert.equal(MSG.CHECK_ASR_READY, "CHECK_ASR_READY");
  assert.equal(MSG.TEST_TRANSLATE, "TEST_TRANSLATE");
  assert.equal(MSG.CLEAR_CACHE, "CLEAR_CACHE");
  assert.equal(MSG.GET_STATE, "GET_STATE");
  assert.equal(MSG.LT_POPUP_SYNC, "LT_POPUP_SYNC");
  assert.equal(MSG.LT_POPUP_ACTIVE, "LT_POPUP_ACTIVE");

  assert.equal(WINDOW_MSG.LT_CAPTIONS_DATA, "LT_CAPTIONS_DATA");
  assert.equal(WINDOW_MSG.LT_TIMEDTEXT_DATA, "LT_TIMEDTEXT_DATA");
  assert.equal(WINDOW_MSG.LT_SELECT_TRACK, "LT_SELECT_TRACK");
  assert.equal(WINDOW_MSG.DT_BILI_TRACKS, "DT_BILI_TRACKS");
  assert.equal(WINDOW_MSG.DT_BILI_JSON, "DT_BILI_JSON");
  assert.equal(WINDOW_MSG.DT_BILI_RESOURCE_URL, "DT_BILI_RESOURCE_URL");
  assert.equal(WINDOW_MSG.DT_BILI_RESCAN, "DT_BILI_RESCAN");
  assert.equal(STORAGE_OPS.PATCH, "patch");
});

test("PR-3 Contracts: src/core constants, language, shortcuts, backup, translator-utils, and i18n parity", async () => {
  const c = await import("../../src/core/constants.js");
  const lang = await import("../../src/core/language.js");
  const sc = await import("../../src/core/shortcuts.js");
  const bk = await import("../../src/core/backup.js");
  const tu = await import("../../src/core/translator-utils.js");
  const i18n = await import("../../src/i18n/index.js");

  assert.equal(c.mergeSettings({ theme: "frieren" }).theme, "starlight");
  assert.equal(c.mergeAppearance({ glowMode: "spotify", glowV2Migrated: false }).glowMode, "none");
  assert.equal(c.mergeAppearance({ glowMode: "spotify", glowV2Migrated: false }).glowV2Migrated, true);
  assert.equal(lang.isSameLanguage("zh-Hans", "zh-CN"), true);
  assert.equal(sc.matchShortcutKey({ key: "á", code: "" }, "s"), true);
  assert.equal(bk.stripSecretSettings({ geminiKey: "k", groqKey: "g", provider: "google" }).geminiKey, undefined);
  assert.deepEqual(tu.dedupeBatchTexts(["a", "b", "a"]), { uniqueTexts: ["a", "b"], indexMap: [0, 1, 0] });
  assert.equal(Object.keys(i18n.DT_I18N.vi).length, Object.keys(i18n.DT_I18N.en).length);
  assert.equal(Object.keys(i18n.DT_I18N.vi).length, Object.keys(i18n.DT_I18N.zh).length);
  assert.equal(i18n.dtT("en", "btn_on"), "ON");
});
