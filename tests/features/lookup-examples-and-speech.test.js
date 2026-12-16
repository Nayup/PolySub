const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("Lookup Speech: inferSpeechLang resolves script, detectedLang, trackLang, and pickBestSpeechVoice ranks high-quality voices", async () => {
  const { inferSpeechLang } = await import("../../src/core/language.js");
  const { pickBestSpeechVoice } = await import("../../src/features/lookup/speech.js");

  // Lyrics/SRT without track lang should NOT default CJK/Kana/Hangul to en-US
  assert.equal(inferSpeechLang("ありがとう", "", "", "en-US"), "ja-JP");
  assert.equal(inferSpeechLang("사랑해", "", "", "en-US"), "ko-KR");
  assert.equal(inferSpeechLang("图书馆", "", "", "en-US"), "zh-CN");
  assert.equal(inferSpeechLang("世界", "ja", "", "en-US"), "ja-JP");
  assert.equal(inferSpeechLang("世界", "zh-TW", "", "en-US"), "zh-TW");
  assert.equal(inferSpeechLang("привет", "", "", "en-US"), "ru-RU");
  assert.equal(inferSpeechLang("สวัสดี", "", "", "en-US"), "th-TH");
  assert.equal(inferSpeechLang("cảm ơn", "", "", "en-US"), "vi-VN");
  assert.equal(inferSpeechLang("xin chào", "vi", "", "en-US"), "vi-VN");
  assert.equal(inferSpeechLang("voilà", "fr", "", "en-US"), "fr-FR");
  assert.equal(inferSpeechLang("bonjour", "fr", "", "en-US"), "fr-FR");
  assert.equal(inferSpeechLang("resilient", "", "en", "en-US"), "en-US");

  const voices = [
    { name: "Microsoft David", lang: "en-US", default: true },
    { name: "Google US English", lang: "en-US", default: false },
    { name: "Microsoft Aria Online (Natural)", lang: "en-US", default: false },
    { name: "Google 日本語", lang: "ja-JP", default: false }
  ];
  assert.equal(pickBestSpeechVoice(voices, "en-US").name, "Microsoft Aria Online (Natural)");
  assert.equal(pickBestSpeechVoice(voices, "ja-JP").name, "Google 日本語");
});

function loadDistBg(storedSettings, fetchImpl) {
  let handler = null;
  const sandbox = {
    chrome: {
      runtime: {
        id: "test-ext-id",
        getURL: (p = "") => `chrome-extension://test-ext-id/${p}`,
        onMessage: { addListener: (fn) => { handler = fn; } }
      },
      storage: {
        local: { async get() { return { ltSettings: storedSettings }; }, async set() {} },
        session: { async get() { return {}; }, async set() {}, async remove() {} }
      }
    },
    fetch: fetchImpl,
    URL,
    URLSearchParams,
    AbortController,
    TextDecoder,
    FormData,
    Blob,
    Uint8Array,
    atob,
    setTimeout,
    clearTimeout,
    console
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const code = fs.readFileSync(path.join(__dirname, "..", "..", "dist", "background.js"), "utf8");
  vm.runInContext(code, vm.createContext(sandbox), { filename: "dist/background.js" });
  return (msg) =>
    new Promise((resolve) =>
      handler(msg, { id: "test-ext-id", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }, (r) =>
        resolve(JSON.parse(JSON.stringify(r)))
      )
    );
}

test("Lookup Examples: Google TRANSLATE_WORD extracts dt=ex examples, strips HTML safely, translates them, and returns detectedLang", async () => {
  const seenUrls = [];
  const dispatch = loadDistBg({ provider: "google", targetLang: "vi", fallbackProvider: "none" }, async (url) => {
    seenUrls.push(url);
    if (url.includes("clients5.google.com")) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => JSON.stringify(["Cô ấy rất kiên cường.", "Cây cối có sức sống bền bỉ."])
      };
    }
    const fakeGoogle = [
      [["kiên cường", "resilient", null, "ri-zil-yuhnt"]],
      [["adjective", ["kiên cường", "bền bỉ"]]],
      "en",
      null, null, null, null, null, null, null, null, null, null,
      [[
        ["She is very <b>resilient</b>.", null, null, null, null, "ex1"],
        ["Trees are <b>resilient</b> &amp; strong.", null, null, null, null, "ex2"]
      ]]
    ];
    return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(fakeGoogle) };
  });

  const res = await dispatch({ type: "TRANSLATE_WORD", text: "resilient", sourceLang: "auto", targetLang: "vi" });
  assert.equal(res.success, true);
  assert.equal(seenUrls[0].includes("&dt=bd&dt=rm&dt=ex"), true);
  assert.equal(res.detectedLang, "en");
  assert.equal(res.examples.length, 2);
  assert.equal(res.examples[0].orig, "She is very resilient.");
  assert.equal(res.examples[0].trans, "Cô ấy rất kiên cường.");
  assert.equal(res.examples[1].orig, "Trees are resilient & strong.");
  assert.equal(res.examples[1].trans, "Cây cối có sức sống bền bỉ.");
});

test("Lookup Examples: capitalized word (first word of sentence) retries lowercase to fetch Google dt=ex examples", async () => {
  const queries = [];
  const dispatch = loadDistBg({ provider: "google", targetLang: "vi", fallbackProvider: "none" }, async (url) => {
    queries.push(url);
    if (url.includes("clients5.google.com")) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => JSON.stringify(["Ngọn núi yên bình và xinh đẹp.", "thơ ca tuyệt đẹp"])
      };
    }
    if (url.includes("q=Beautiful")) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => JSON.stringify([[["Xinh đẹp", "Beautiful"]], [["adjective", ["đẹp"]]], "en"])
      };
    }
    if (url.includes("q=beautiful")) {
      const lowerRes = [
        [["xinh đẹp", "beautiful"]],
        [["adjective", ["đẹp"]]],
        "en",
        null, null, null, null, null, null, null, null, null, null,
        [[
          ["<b>beautiful</b> poetry", null],
          ["the mountains were calm and <b>beautiful</b>", null]
        ]]
      ];
      return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(lowerRes) };
    }
    throw new Error("Unexpected URL: " + url);
  });

  const res = await dispatch({ type: "TRANSLATE_WORD", text: "Beautiful", sourceLang: "auto", targetLang: "vi" });
  assert.equal(res.success, true);
  assert.equal(queries.some((u) => u.includes("q=beautiful") && u.includes("sl=en")), true);
  assert.equal(res.examples.length, 2);
  // Full sentence is prioritized ahead of 2-word fragment
  assert.equal(res.examples[0].orig, "the mountains were calm and beautiful");
  assert.equal(res.examples[0].trans, "Ngọn núi yên bình và xinh đẹp.");
});

test("Lookup Examples: AI provider returns structured contextual note + bilingual usage examples", async () => {
  const dispatch = loadDistBg({ provider: "gemini", geminiKey: "AIza_TEST", targetLang: "vi" }, async (url) => {
    if (url.includes("generativelanguage.googleapis.com")) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () =>
          JSON.stringify({
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    note: "Diễn tả sự bền bỉ vượt qua khó khăn.",
                    examples: [
                      { orig: "He remained resilient under pressure.", trans: "Anh ấy vẫn kiên cường dưới áp lực." },
                      { orig: "A resilient community recovers fast.", trans: "Một cộng đồng kiên cường phục hồi rất nhanh." }
                    ]
                  })
                }]
              }
            }]
          })
      };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => JSON.stringify([[["kiên cường", "resilient"]], null, "en"])
    };
  });

  const res = await dispatch({
    type: "TRANSLATE_WORD",
    text: "resilient",
    contextSentence: "You have to stay resilient.",
    sourceLang: "en",
    targetLang: "vi"
  });
  assert.equal(res.success, true);
  assert.equal(res.aiContextNote, "Diễn tả sự bền bỉ vượt qua khó khăn.");
  assert.equal(res.examples.length, 2);
  assert.equal(res.examples[0].orig, "He remained resilient under pressure.");
  assert.equal(res.examples[0].trans, "Anh ấy vẫn kiên cường dưới áp lực.");
});
