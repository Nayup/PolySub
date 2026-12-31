const test = require("node:test");
const assert = require("node:assert/strict");
const constants = {
  ...require("../src/core/constants.js"),
  ...require("../src/core/language.js"),
  ...require("../src/core/shortcuts.js"),
  ...require("../src/core/backup.js")
};
const utils = require("../src/core/translator-utils.js");

test("isAllowedBiliSubUrl blocks SSRF targets and allows only HTTPS bilibili/hdslb", () => {
  assert.equal(utils.isAllowedBiliSubUrl("https://aisubtitle.hdslb.com/bfs/ai_subtitle/prod/123.json"), true);
  assert.equal(utils.isAllowedBiliSubUrl("//i0.hdslb.com/bfs/subtitle/abc.json"), true);
  assert.equal(utils.isAllowedBiliSubUrl("https://api.bilibili.com/x/player/v2"), true);

  // Blocked SSRF / malicious URLs
  assert.equal(utils.isAllowedBiliSubUrl("http://localhost:11434/api/tags"), false);
  assert.equal(utils.isAllowedBiliSubUrl("http://127.0.0.1:8000/secret"), false);
  assert.equal(utils.isAllowedBiliSubUrl("https://www.bing.com/translator"), false);
  assert.equal(utils.isAllowedBiliSubUrl("https://evil-hdslb.com/sub.json"), false);
  assert.equal(utils.isAllowedBiliSubUrl("https://hdslb.com.evil.com/sub.json"), false);
  assert.equal(utils.isAllowedBiliSubUrl("http://aisubtitle.hdslb.com/insecure.json"), false);
  assert.equal(utils.isAllowedBiliSubUrl("https://user:pass@aisubtitle.hdslb.com/sub.json"), false);
  assert.equal(utils.isAllowedBiliSubUrl("javascript:alert(1)"), false);
});

test("stripSecretSettings removes API keys and sanitizeImportedBackup rejects unknown/malicious keys", () => {
  const raw = { ...constants.DEFAULT_SETTINGS, geminiKey: "AIzaSecret", groqKey: "gsk_secret", customKey: "sk-secret" };
  const stripped = constants.stripSecretSettings(raw);
  assert.equal(stripped.geminiKey, undefined);
  assert.equal(stripped.groqKey, undefined);
  assert.equal(stripped.customKey, undefined);
  assert.equal(stripped.provider, "google");

  const sanitized = constants.sanitizeImportedBackup({
    ltSettings: { provider: "gemini", loopDelayMs: 1500, autoHideYtSubs: false, __proto__: { polluted: true }, evilField: "x" },
    ltSavedWords: [
      { word: "hello", meaning: "xin chào", videoUrl: "https://youtube.com/watch?v=abc", timeSec: 12 },
      { word: "bad", meaning: "x", videoUrl: "javascript:alert(1)" },
      { notAWord: 123 }
    ],
    injectedArbitraryKey: "shouldBeDropped"
  });
  assert.equal(sanitized.injectedArbitraryKey, undefined);
  assert.equal(sanitized.ltSettings.evilField, undefined);
  assert.equal(sanitized.ltSettings.provider, "gemini");
  assert.equal(sanitized.ltSavedWords.length, 2);
  assert.equal(sanitized.ltSavedWords[1].videoUrl, "", "Non-http(s) videoUrl must be stripped");

  assert.throws(() => constants.sanitizeImportedBackup({ totallyInvalid: true }));
});

test("language normalization, same-language skip, and script detection", () => {
  assert.equal(constants.isSameLanguage("vi", "vi"), true);
  assert.equal(constants.isSameLanguage("en-US", "en"), true);
  assert.equal(constants.isSameLanguage("ai-zh", "zh-CN"), true);
  assert.equal(constants.isSameLanguage("zh-Hans", "zh-CN"), true);
  assert.equal(constants.isSameLanguage("en", "vi"), false);
  assert.equal(constants.isSameLanguage("auto", "vi"), false);

  assert.equal(constants.detectTextMatchesTarget("Hôm nay trời đẹp quá", "vi"), true);
  assert.equal(constants.detectTextMatchesTarget("Hello world today", "vi"), false);
  assert.equal(constants.detectTextMatchesTarget("今天天气真好", "zh-CN"), true);
  assert.equal(constants.detectTextMatchesTarget("今日はいい天気ですね", "ja"), true);
  assert.equal(constants.detectTextMatchesTarget("오늘 날씨가 좋아요", "ko"), true);
  assert.equal(constants.detectTextMatchesTarget("12345 !!!", "vi"), true);
});

test("dedupeBatchTexts collapses duplicate chorus lines and maps indices accurately", () => {
  const { uniqueTexts, indexMap } = utils.dedupeBatchTexts(["Oh baby", "I love you", "Oh baby", "I love you", "Forever"]);
  assert.deepEqual(uniqueTexts, ["Oh baby", "I love you", "Forever"]);
  assert.deepEqual(indexMap, [0, 1, 0, 1, 2]);
});

test("extractJsonArray enforces exact expectedLength and strips markdown fences", () => {
  assert.deepEqual(utils.extractJsonArray('```json\n["Một", "Hai"]\n```', 2), ["Một", "Hai"]);
  assert.throws(() => utils.extractJsonArray('["Chỉ có 1 dòng"]', 2), (err) => err.code === "LENGTH_MISMATCH");
  assert.throws(() => utils.extractJsonArray('{"not": "array"}', 1));
});

test("buildTranslationCacheKey changes when model, prompt, translationStyle, or phonetic option changes", () => {
  const k1 = utils.buildTranslationCacheKey("gemini", { geminiModel: "gemini-2.5-flash", customPrompt: "", translationStyle: "natural" }, "en", "vi", "Hi", false);
  const k2 = utils.buildTranslationCacheKey("gemini", { geminiModel: "gemini-2.5-pro", customPrompt: "", translationStyle: "natural" }, "en", "vi", "Hi", false);
  const k3 = utils.buildTranslationCacheKey("gemini", { geminiModel: "gemini-2.5-flash", customPrompt: "Translate poetically", translationStyle: "natural" }, "en", "vi", "Hi", false);
  const k4 = utils.buildTranslationCacheKey("gemini", { geminiModel: "gemini-2.5-flash", customPrompt: "", translationStyle: "natural" }, "en", "vi", "Hi", true);
  const kDub = utils.buildTranslationCacheKey("gemini", { geminiModel: "gemini-2.5-flash", customPrompt: "", translationStyle: "dubbing" }, "en", "vi", "Hi", false);
  const kStudy = utils.buildTranslationCacheKey("gemini", { geminiModel: "gemini-2.5-flash", customPrompt: "", translationStyle: "study" }, "en", "vi", "Hi", false);
  assert.notEqual(k1, k2);
  assert.notEqual(k1, k3);
  assert.notEqual(k1, k4);
  assert.notEqual(k1, kDub);
  assert.notEqual(kDub, kStudy);

  // Non-AI providers ignore translationStyle so Google/Microsoft caches stay valid
  const g1 = utils.buildTranslationCacheKey("google", { translationStyle: "natural" }, "en", "vi", "Hi", false);
  const g2 = utils.buildTranslationCacheKey("google", { translationStyle: "dubbing" }, "en", "vi", "Hi", false);
  assert.equal(g1, g2);

  const { needsRetranslate } = require("../src/features/overlay/content-store.js");
  assert.equal(
    needsRetranslate(
      { provider: "gemini", geminiModel: "gemini-2.5-flash", targetLang: "vi", translationStyle: "natural" },
      { provider: "gemini", geminiModel: "gemini-2.5-flash", targetLang: "vi", translationStyle: "dubbing" }
    ),
    true
  );
  assert.equal(
    needsRetranslate(
      { provider: "google", targetLang: "vi", translationStyle: "natural" },
      { provider: "google", targetLang: "vi", translationStyle: "dubbing" }
    ),
    false
  );
});

test("buildBatchPrompt adapts style instructions and embeds videoTitle + prevContext without changing output count", () => {
  const texts = ["So we ended up walking there on foot.", "Pretty wild, right?"];
  const langNames = { vi: "Tiếng Việt" };

  const naturalPrompt = utils.buildBatchPrompt(texts, "vi", "", langNames, {
    translationStyle: "natural",
    videoTitle: "My Tokyo Travel Vlog",
    prevContext: [
      { orig: "Line 0 ignored", trans: "Câu 0 bỏ qua" },
      { orig: "Hey guys, welcome back!", trans: "Chào các bạn, mừng quay lại!" },
      { orig: "The last train had already left.", trans: "Chuyến tàu cuối đã chạy mất rồi." },
      { orig: "We had no cash for a cab.", trans: "" }
    ]
  });
  assert.match(naturalPrompt, /biên tập viên dịch phụ đề bản ngữ sang Tiếng Việt/);
  assert.match(naturalPrompt, /Tiêu đề video: "My Tokyo Travel Vlog"/);
  assert.doesNotMatch(naturalPrompt, /Line 0 ignored/);
  assert.match(naturalPrompt, /"Hey guys, welcome back!" => "Chào các bạn, mừng quay lại!"/);
  assert.match(naturalPrompt, /"We had no cash for a cab\."/);
  assert.match(naturalPrompt, /chứa đúng 2 chuỗi bản dịch/);

  const dubbingPrompt = utils.buildBatchPrompt(texts, "vi", "", langNames, { translationStyle: "dubbing" });
  assert.match(dubbingPrompt, /thuyết minh và lồng tiếng chuyên nghiệp sang Tiếng Việt/);
  assert.match(dubbingPrompt, /GỌN Ý, SÚC TÍCH/);

  const studyPrompt = utils.buildBatchPrompt(texts, "vi", "", langNames, { translationStyle: "study" });
  assert.match(studyPrompt, /hỗ trợ học ngoại ngữ sang Tiếng Việt/);

  const customOverride = utils.buildBatchPrompt(texts, "vi", "Dịch sang {{targetLang}} theo phong cách cổ trang.", langNames, {
    translationStyle: "dubbing",
    videoTitle: "Wuxia Clip"
  });
  assert.match(customOverride, /Dịch sang Tiếng Việt theo phong cách cổ trang\./);
  assert.doesNotMatch(customOverride, /GỌN Ý, SÚC TÍCH/);
  assert.match(customOverride, /Tiêu đề video: "Wuxia Clip"/);
});

test("createBatchOrchestrator forwards videoTitle and up to 3 preceding context cues on translation batches", async () => {
  const { createContentStore } = require("../src/features/overlay/content-store.js");
  const { createBatchOrchestrator } = require("../src/features/translation/batch-orchestrator.js");

  const store = createContentStore({ defaultLang: "en", ready: true, getVideoId: () => "vid-1" });
  store.applyStoredSettings({
    ...constants.DEFAULT_SETTINGS,
    provider: "gemini",
    targetLang: "vi",
    translationStyle: "dubbing",
    slidingWindowTranslate: true
  }, { initFlags: true });
  store.applyStoredAppearance({ showTrans: true, showPhonetic: true });

  const subs = [
    { start: 0, end: 1000, text: "First line", trans: "Câu một", phonetic: "/fɜrst/", phoneticChecked: true },
    { start: 1000, end: 2000, text: "Second line", trans: "Câu hai", phonetic: "/ˈsɛkənd/", phoneticChecked: true },
    { start: 2000, end: 3000, text: "Third line", trans: "Câu ba", phonetic: "/θɜrd/", phoneticChecked: true },
    { start: 3000, end: 4000, text: "Fourth line", trans: "Câu bốn", phonetic: "/fɔrθ/", phoneticChecked: true },
    { start: 4000, end: 5000, text: "Fifth line to translate", trans: "", phonetic: "" }
  ];
  store.setSubtitles(subs, { lang: "en" });

  const sentPayloads = [];
  const orchestrator = createBatchOrchestrator({
    store,
    sendBgMessage: async (payload) => {
      sentPayloads.push(payload);
      if (payload.needPhonetic) {
        return { success: true, phonetics: payload.texts.map(() => "/fɪfθ/"), phoneticComplete: payload.texts.map(() => true) };
      }
      return { success: true, translations: payload.texts.map(() => "Câu năm cần dịch") };
    },
    t: (k) => k,
    setStatus: () => {},
    getVideoTitle: () => "  B2 English Listening Practice  ",
    onUpdateOverlayTranslation: () => {},
    onNotifyPopup: () => {}
  });

  await orchestrator.translateAllSubtitles("en", 4, { fullVideo: false });

  const transPayload = sentPayloads.find((p) => p.needTranslation);
  const phonPayload = sentPayloads.find((p) => p.needPhonetic);
  assert.ok(transPayload, "Should send translation batch");
  assert.equal(transPayload.videoTitle, "B2 English Listening Practice");
  assert.deepEqual(transPayload.prevContext, [
    { orig: "Second line", trans: "Câu hai" },
    { orig: "Third line", trans: "Câu ba" },
    { orig: "Fourth line", trans: "Câu bốn" }
  ]);
  assert.ok(phonPayload, "Should send phonetic batch");
  assert.equal(phonPayload.videoTitle, undefined);
  assert.equal(phonPayload.prevContext, undefined);
});

test("parseRetryAfterMs handles seconds and caps at 8000ms", () => {
  assert.equal(utils.parseRetryAfterMs("2"), 2000);
  assert.equal(utils.parseRetryAfterMs("60"), 8000);
  assert.equal(utils.parseRetryAfterMs(""), 0);
});

test("matchShortcutKey matches physical e.code, Windows IME Process key, and Vietnamese Telex synthetic chars", () => {
  // Normal physical keys & CapsLock
  assert.equal(constants.matchShortcutKey({ key: "A", code: "KeyA" }, "a"), true);
  assert.equal(constants.matchShortcutKey({ key: "d", code: "KeyD" }, "d"), true);
  assert.equal(constants.matchShortcutKey({ key: "d", code: "KeyD" }, "a"), false);

  // Windows native IME sends key="Process" with physical code="KeyD"
  assert.equal(constants.matchShortcutKey({ key: "Process", code: "KeyD" }, "d"), true);
  assert.equal(constants.matchShortcutKey({ key: "Process", code: "KeyA" }, "a"), true);

  // UniKey / EVKey synthetic Telex transformations (code === "" or "Unidentified")
  assert.equal(constants.isSyntheticImeEvent({ key: "đ", code: "" }), true);
  assert.equal(constants.isSyntheticImeEvent({ key: "đ", code: "Unidentified" }), true);
  assert.equal(constants.isSyntheticImeEvent({ key: "d", code: "KeyD" }), false);
  assert.equal(constants.matchShortcutKey({ key: "â", code: "" }, "a"), true);
  assert.equal(constants.matchShortcutKey({ key: "đ", code: "Unidentified" }, "d"), true);
  assert.equal(constants.matchShortcutKey({ key: "á", code: "Unidentified" }, "s"), true);
  assert.equal(constants.matchShortcutKey({ key: "ấ", code: "" }, "s"), true);
  assert.equal(constants.matchShortcutKey({ key: "ấ", code: "" }, "a"), false);
  assert.equal(constants.matchShortcutKey({ key: "ả", code: "Unidentified" }, "r"), true);
  assert.equal(constants.matchShortcutKey({ key: "ẩ", code: "" }, "r"), true);

  // Custom UniKey-safe punctuation keys
  assert.equal(constants.matchShortcutKey({ key: "[", code: "BracketLeft" }, "["), true);
  assert.equal(constants.matchShortcutKey({ key: "\\", code: "Backslash" }, "\\"), true);
  assert.equal(constants.matchShortcutKey({ key: "]", code: "BracketRight" }, "]"), true);
  assert.equal(constants.matchShortcutKey({ key: "'", code: "Quote" }, "'"), true);
});
