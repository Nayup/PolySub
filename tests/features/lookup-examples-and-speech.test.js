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
      permissions: { contains: async () => true },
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

test("Lookup TTS: background FETCH_TTS_AUDIO fetches Google TTS MP3 for CJK/other langs, caches hits, and rejects non-audio", async () => {
  const fetchedUrls = [];
  const sampleBytes = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x01, 0x02, 0x03]);
  const dispatch = loadDistBg({ provider: "google", targetLang: "vi" }, async (url) => {
    fetchedUrls.push(url);
    if (url.includes("q=bad_html")) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => "text/html; charset=utf-8" },
        arrayBuffer: async () => sampleBytes.buffer
      };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => "audio/mpeg" },
      arrayBuffer: async () => sampleBytes.buffer
    };
  });

  const zhRes = await dispatch({ type: "FETCH_TTS_AUDIO", text: "学习", lang: "zh-CN" });
  assert.equal(zhRes.success, true);
  assert.equal(zhRes.mimeType, "audio/mpeg");
  assert.equal(zhRes.lang, "zh-CN");
  assert.equal(Buffer.from(zhRes.audioBase64, "base64").equals(Buffer.from(sampleBytes)), true);
  assert.equal(fetchedUrls.length, 1);
  assert.ok(fetchedUrls[0].includes("translate.googleapis.com/translate_tts"));
  assert.ok(fetchedUrls[0].includes("tl=zh-CN"));

  // Second request hits in-memory TTS cache without extra fetch
  const zhRes2 = await dispatch({ type: "FETCH_TTS_AUDIO", text: "学习", lang: "zh-CN" });
  assert.equal(zhRes2.success, true);
  assert.equal(zhRes2.audioBase64, zhRes.audioBase64);
  assert.equal(fetchedUrls.length, 1);

  const jaRes = await dispatch({ type: "FETCH_TTS_AUDIO", text: "ありがとう", lang: "ja-JP" });
  assert.equal(jaRes.success, true);
  assert.equal(jaRes.lang, "ja-JP");
  assert.equal(fetchedUrls.length, 2);

  const badRes = await dispatch({ type: "FETCH_TTS_AUDIO", text: "bad_html", lang: "ja-JP" });
  assert.equal(badRes.success, false);
});

test("Lookup Speech: speakText plays fetched TTS via AudioContext, caches client audio, and falls back to Web Speech when offline", async () => {
  const { speakText, __resetSpeechStateForTest } = await import("../../src/features/lookup/speech.js");
  __resetSpeechStateForTest();

  const origWindow = global.window;
  const origUtter = global.SpeechSynthesisUtterance;
  const playedBuffers = [];
  const spokenUtters = [];

  class FakeAudioContext {
    constructor() {
      this.state = "suspended";
      this.destination = {};
    }
    async resume() {
      this.state = "running";
    }
    async decodeAudioData(buf) {
      return { byteLength: buf.byteLength };
    }
    createBufferSource() {
      const node = {
        buffer: null,
        onended: null,
        connect() {},
        disconnect() {},
        stop() {},
        start() {
          playedBuffers.push(this.buffer);
        }
      };
      return node;
    }
  }

  class FakeUtterance {
    constructor(text) {
      this.text = text;
      this.lang = "";
      this.voice = null;
    }
  }

  global.SpeechSynthesisUtterance = FakeUtterance;
  global.window = {
    AudioContext: FakeAudioContext,
    speechSynthesis: {
      speaking: false,
      pending: false,
      getVoices: () => [{ name: "Google 日本語", lang: "ja-JP", default: false }],
      cancel() {},
      speak(u) {
        spokenUtters.push(u);
      }
    }
  };

  try {
    let bgCalls = 0;
    const sendBgMessage = async (msg) => {
      bgCalls++;
      assert.equal(msg.type, "FETCH_TTS_AUDIO");
      return {
        success: true,
        audioBase64: Buffer.from([1, 2, 3, 4]).toString("base64"),
        mimeType: "audio/mpeg"
      };
    };

    const ok1 = await speakText("ありがとう", "ja-JP", { sendBgMessage });
    assert.equal(ok1, true);
    assert.equal(bgCalls, 1);
    assert.equal(playedBuffers.length, 1);
    assert.equal(playedBuffers[0].byteLength, 4);

    // Cached on client side for instant replay
    const ok2 = await speakText("ありがとう", "ja-JP", { sendBgMessage });
    assert.equal(ok2, true);
    assert.equal(bgCalls, 1);
    assert.equal(playedBuffers.length, 2);

    // Offline / background failure falls back cleanly to Web Speech API
    const ok3 = await speakText("こんにちは", "ja-JP", {
      sendBgMessage: async () => ({ success: false, error: "offline" })
    });
    assert.equal(ok3, true);
    assert.equal(spokenUtters.length, 1);
    assert.equal(spokenUtters[0].text, "こんにちは");
    assert.equal(spokenUtters[0].lang, "ja-JP");
    assert.equal(spokenUtters[0].voice.name, "Google 日本語");
  } finally {
    __resetSpeechStateForTest();
    global.window = origWindow;
    global.SpeechSynthesisUtterance = origUtter;
  }
});

test("Lookup Examples: Japanese, Chinese, Korean, Russian (dt=md), and other languages get translated examples via Youdao/Tatoeba fallbacks", async () => {
  const seenUrls = [];
  const dispatch = loadDistBg({ provider: "google", targetLang: "vi", fallbackProvider: "none" }, async (url, opts) => {
    seenUrls.push(url);
    // Google batch POST translation for example sentences
    if (url.includes("clients5.google.com")) {
      const body = String(opts?.body || "");
      if (body.includes("%E5%8B%89%E5%BC%B7")) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          text: async () => JSON.stringify(["Người học giỏi đúng là khác biệt.", "Tôi muốn học chăm hơn để nâng điểm."])
        };
      }
      if (body.includes("%E5%AD%A6%E4%B9%A0")) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          text: async () => JSON.stringify(["Cô ấy chuẩn bị học phép cộng đơn giản.", "Bọn trẻ đã bắt đầu học phép nhân."])
        };
      }
      if (body.includes("amigo")) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          text: async () => JSON.stringify(["Anh ấy sẽ là bạn của bạn.", "Tôi đã tha thứ cho bạn bè của mình."])
        };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => JSON.stringify(["Bản dịch ví dụ 1", "Bản dịch ví dụ 2"])
      };
    }

    // Google single lookup
    if (url.includes("translate.googleapis.com/translate_a/single")) {
      if (url.includes(encodeURIComponent("勉強"))) {
        return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify([[["học tập", "勉強", null, "Benkyō"]], null, "ja"]) };
      }
      if (url.includes(encodeURIComponent("学习"))) {
        return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify([[["học", "学习", null, "Xuéxí"]], null, "zh-CN"]) };
      }
      if (url.includes(encodeURIComponent("amigo"))) {
        return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify([[["bạn bè", "amigo"]], null, "pt"]) };
      }
      if (url.includes(encodeURIComponent("Учиться"))) {
        return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify([[["Học đạt loại khá và giỏi."]]]) };
      }
      if (url.includes(encodeURIComponent("хорошо"))) {
        // Only dt=md (index 12) has examples, index 13 is null
        const ruRes = [
          [["tốt", "хорошо", null, "khorosho"]],
          null,
          "ru",
          null, null, null, null, null, null, null, null, null,
          [["adverb", [["tốt đẹp", "id1", "Учиться на <b>хорошо</b> и отлично."]]]]
        ];
        return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(ruRes) };
      }
    }

    // Youdao fallback
    if (url.includes("dict.youdao.com/jsonapi_s")) {
      if (url.includes("le=ja")) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          text: async () =>
            JSON.stringify({
              // Chinese sentence in blng must be rejected for Japanese!
              blng_sents_part: { "sentence-pair": [{ sentence: "我每天都在学习中文。" }] },
              newjc: {
                word: [{
                  trs: [
                    { sent: "やっぱり<b>勉強</b>できる人は違うね。" },
                    { sent: "もっと<b>勉強</b>して成績を上げたいんだ。" }
                  ]
                }]
              }
            })
        };
      }
      if (url.includes("le=en")) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          text: async () =>
            JSON.stringify({
              blng_sents_part: {
                "sentence-pair": [
                  { sentence: "她准备<b>学习</b>简单的加法和减法。" },
                  { sentence: "孩子们已经开始<b>学习</b>乘法和除法了。" }
                ]
              }
            })
        };
      }
    }

    // Tatoeba fallback (for Portuguese and any language without Google/Youdao examples)
    if (url.includes("api.tatoeba.org/unstable/sentences")) {
      assert.ok(url.includes("lang=por"));
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () =>
          JSON.stringify({
            data: [
              { text: "Amigo!" },
              { text: "Ele será seu amigo." },
              { text: "Eu perdoei meus amigos." }
            ]
          })
      };
    }

    throw new Error("Unexpected URL in multilingual test: " + url);
  });

  // 1. Japanese via Youdao newjc (Chinese sentence in blng filtered out)
  const ja = await dispatch({ type: "TRANSLATE_WORD", text: "勉強", sourceLang: "ja", targetLang: "vi" });
  assert.equal(ja.success, true);
  assert.equal(ja.examples.length, 2);
  assert.equal(ja.examples[0].orig, "やっぱり勉強できる人は違うね。");
  assert.equal(ja.examples[0].trans, "Người học giỏi đúng là khác biệt.");

  // 2. Chinese via Youdao blng_sents_part
  const zh = await dispatch({ type: "TRANSLATE_WORD", text: "学习", sourceLang: "zh-CN", targetLang: "vi" });
  assert.equal(zh.success, true);
  assert.equal(zh.examples.length, 2);
  assert.equal(zh.examples[0].orig, "她准备学习简单的加法和减法。");
  assert.equal(zh.examples[0].trans, "Cô ấy chuẩn bị học phép cộng đơn giản.");

  // 3. Portuguese via Tatoeba fallback (skips 1-word "Amigo!" exclamation)
  const pt = await dispatch({ type: "TRANSLATE_WORD", text: "amigo", sourceLang: "pt", targetLang: "vi" });
  assert.equal(pt.success, true);
  assert.equal(pt.examples.length, 2);
  assert.equal(pt.examples[0].orig, "Ele será seu amigo.");
  assert.equal(pt.examples[0].trans, "Anh ấy sẽ là bạn của bạn.");

  // 4. Russian via Google dt=md (data[12]) without calling Youdao/Tatoeba
  const ru = await dispatch({ type: "TRANSLATE_WORD", text: "хорошо", sourceLang: "ru", targetLang: "vi" });
  assert.equal(ru.success, true);
  assert.equal(ru.examples.length, 1);
  assert.equal(ru.examples[0].orig, "Учиться на хорошо и отлично.");
  assert.equal(ru.examples[0].trans, "Học đạt loại khá và giỏi.");
});
