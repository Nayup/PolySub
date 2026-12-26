const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const vm = require("node:vm");
const { performance } = require("node:perf_hooks");

const ROOT = path.resolve(__dirname, "..", "..");
const DIST_IPA_EN_GZ = path.join(ROOT, "dist", "data", "ipa-en.tsv.gz");
const DIST_IPA_EN_GB_GZ = path.join(ROOT, "dist", "data", "ipa-en-gb.tsv.gz");

function loadRealEnDictText() {
  assert.ok(fs.existsSync(DIST_IPA_EN_GZ), "dist/data/ipa-en.tsv.gz must exist after build");
  const gz = fs.readFileSync(DIST_IPA_EN_GZ);
  return zlib.gunzipSync(gz).toString("utf8");
}

function loadRealEnGbDictText() {
  assert.ok(fs.existsSync(DIST_IPA_EN_GB_GZ), "dist/data/ipa-en-gb.tsv.gz must exist after build");
  const gz = fs.readFileSync(DIST_IPA_EN_GB_GZ);
  return zlib.gunzipSync(gz).toString("utf8");
}

test("Phonetic IPA (English): loads real dist/data/ipa-en.tsv.gz, transcribes normal sentences, contractions, and connected speech", async () => {
  const { createPhoneticProviderRegistry } = await import("../../src/providers/phonetic/registry.js");
  const dictText = loadRealEnDictText();

  const registry = createPhoneticProviderRegistry(null, {
    loadDictText: async (lang) => (lang === "en" ? dictText : ""),
    allowOnlineOov: false
  });

  // Verify real dictionary has ~39k+ entries
  const loadedMap = await registry.dictLoader.loadLanguageDict("en");
  assert.ok(loadedMap.size >= 35000, `Expected >= 35,000 English IPA entries, got ${loadedMap.size}`);

  const lines = [
    "Learning a new language opens up the world.",
    "I'm really happy you're here today.",
    "The hour passed before the university opened."
  ];
  const out = await registry.fetchPhoneticsBatch(lines, "en", "vi");
  assert.equal(out.length, 3);
  for (const ph of out) {
    assert.ok(ph.startsWith("/") && ph.endsWith("/"), `Expected IPA wrapped in /.../, got: ${ph}`);
  }

  // Verify connected-speech weak forms & vowel-conditioned "the" allomorphy:
  // "the hour" starts with vowel sound /aʊ/ -> /ði aʊ.../ (despite silent 'h')
  // "the university" starts with consonant sound /j/ -> /ðə ˌjunəˈvɜrsəti/ (despite letter 'u')
  assert.ok(out[2].includes("ði aʊ"), `Expected 'the hour' -> 'ði aʊ...', got: ${out[2]}`);
  assert.ok(out[2].includes("ðə ˌjunəˈvɜrsəti"), `Expected 'the university' -> 'ðə ˌjunəˈvɜrsəti', got: ${out[2]}`);
  // Weak form "a" -> /ə/
  assert.ok(out[0].includes(" ə "), `Expected unstressed weak form 'ə' in: ${out[0]}`);
});

test("Phonetic IPA (English): contextually disambiguates heteronyms and multi-pronunciation words", async () => {
  const { createPhoneticProviderRegistry } = await import("../../src/providers/phonetic/registry.js");
  const dictText = loadRealEnDictText();

  const registry = createPhoneticProviderRegistry(null, {
    loadDictText: async () => dictText,
    allowOnlineOov: false
  });

  const pairs = [
    ["I will read this book tomorrow.", "I have already read this book yesterday.", "rid", "rɛd"],
    ["They live in Tokyo.", "We watched a live concert tonight.", "lɪv", "laɪv"],
    ["She will lead the team.", "The pipe is made of lead.", "lid", "lɛd"],
    ["He broke a world record.", "Please record the meeting.", "ˈrɛkərd", "rɪˈkɔrd"],
    ["She gave me a birthday present.", "I will present the results.", "ˈprɛzənt", "prɪˈzɛnt"],
    ["Please close the door.", "My friend lives very close to me.", "kloʊz", "kloʊs"],
    ["The strong wind blew all night.", "Please wind up the clock.", "wɪnd", "waɪnd"],
    ["A single tear fell down.", "Do not tear the paper.", "tɪr", "tɛr"],
    ["Wait one minute please.", "Check every minute detail.", "ˈmɪnət", "maɪˈnjut"],
    ["We can use this tool.", "This old machine is of no use.", "juz", "jus"]
  ];

  for (const [sentA, sentB, expectedA, expectedB] of pairs) {
    const [ipaA, ipaB] = await registry.fetchPhoneticsBatch([sentA, sentB], "en", "vi");
    assert.ok(
      ipaA.includes(expectedA) && !ipaA.includes(expectedB),
      `Sentence A "${sentA}" expected /${expectedA}/ (not /${expectedB}/), got: ${ipaA}`
    );
    assert.ok(
      ipaB.includes(expectedB) && !ipaB.includes(expectedA),
      `Sentence B "${sentB}" expected /${expectedB}/ (not /${expectedA}/), got: ${ipaB}`
    );
  }
});

test("Phonetic IPA (English): morphological inflection, OOV fallback (G2P & offline resilience), and large batch performance", async () => {
  const { createPhoneticProviderRegistry } = await import("../../src/providers/phonetic/registry.js");
  const dictText = loadRealEnDictText();

  const registry = createPhoneticProviderRegistry(null, {
    loadDictText: async () => dictText,
    allowOnlineOov: false
  });

  // Unknown coined words + inflections + acronyms must never return empty and must run offline
  const [fallbackLine] = await registry.fetchPhoneticsBatch(
    ["AI hyperfluxed the unblorbable widgets cleanly."],
    "en",
    "vi"
  );
  assert.ok(fallbackLine.startsWith("/") && fallbackLine.endsWith("/"));
  assert.ok(fallbackLine.includes("eɪaɪ"), `Expected acronym AI -> eɪaɪ, got: ${fallbackLine}`);
  assert.ok(fallbackLine.split(" ").length >= 6, `Every token should produce IPA, got: ${fallbackLine}`);

  // Large 60-line subtitle batch performance check
  const largeBatch = Array.from({ length: 60 }, (_, i) =>
    `Line ${i + 1}: Learning English through real videos helps you understand fast speakers and live shows.`
  );
  const t0 = performance.now();
  const batchOut = await registry.fetchPhoneticsBatch(largeBatch, "en", "vi");
  const elapsedMs = performance.now() - t0;
  assert.equal(batchOut.length, 60);
  assert.ok(batchOut.every((x) => x.startsWith("/") && x.endsWith("/")));
  assert.ok(elapsedMs < 200, `60-line IPA batch should complete well under 200ms (took ${elapsedMs.toFixed(1)}ms)`);
});

test("Phonetic Registry: extensible multi-language architecture supports custom IPA providers (e.g. French) without modifying core", async () => {
  const { createPhoneticProviderRegistry } = await import("../../src/providers/phonetic/registry.js");
  const registry = createPhoneticProviderRegistry(null, {
    loadDictText: async () => "",
    allowOnlineOov: false
  });

  // Without a French provider, French text with sl="auto" or sl="fr" must NOT be misclassified as English IPA
  const [unregisteredFr] = await registry.fetchPhoneticsBatch(["Bonjour, comment allez-vous aujourd'hui ?"], "fr", "vi");
  assert.equal(unregisteredFr, "");
  const [unregisteredFrAuto] = await registry.fetchPhoneticsBatch(["C'est une journée magnifique à Paris."], "auto", "vi");
  assert.equal(unregisteredFrAuto, "");
  const [unregisteredViAuto] = await registry.fetchPhoneticsBatch(["Hôm nay trời rất đẹp."], "auto", "vi");
  assert.equal(unregisteredViAuto, "");

  // Dynamically register a French IPA provider
  registry.register({
    id: "ipa-fr",
    type: "ipa",
    languages: ["fr"],
    supports(_text, lang) {
      return String(lang || "").toLowerCase().startsWith("fr");
    },
    async fetchBatch(texts) {
      return texts.map(() => "/bɔ̃.ʒuʁ/");
    }
  });

  const [registeredFr] = await registry.fetchPhoneticsBatch(["Bonjour"], "fr", "vi");
  assert.equal(registeredFr, "/bɔ̃.ʒuʁ/");
  assert.ok(registry.list().some((p) => p.id === "ipa-fr" && p.type === "ipa"));
});

test("Background Integration: supports English IPA + Chinese Pinyin + Japanese Romaji + Korean Romanization in dist/background.js", async () => {
  let handler = null;
  const gzBuffer = fs.readFileSync(DIST_IPA_EN_GZ);
  const sandbox = {
    chrome: {
      runtime: {
        id: "test-ext-id",
        getURL: (p = "") => `chrome-extension://test-ext-id/${p}`,
        onMessage: { addListener: (fn) => { handler = fn; } }
      },
      storage: {
        local: {
          async get(k) {
            if (k === "ltSettings") return { ltSettings: { provider: "google", targetLang: "vi", fallbackProvider: "none" } };
            if (k === "ltAppearance") return { ltAppearance: { showPhonetic: true } };
            return {};
          },
          async set() {}
        },
        session: { async get() { return {}; }, async set() {}, async remove() {} }
      }
    },
    fetch: async (url) => {
      if (String(url).endsWith("data/ipa-en.tsv.gz")) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => "application/gzip" },
          arrayBuffer: async () => gzBuffer.buffer.slice(gzBuffer.byteOffset, gzBuffer.byteOffset + gzBuffer.byteLength)
        };
      }
      if (String(url).includes("clients5.google.com")) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          text: async () => JSON.stringify(["Tôi sẽ đọc cuốn sách này.", "Tôi đã đọc nó hôm qua."])
        };
      }
      if (String(url).includes("dt=rm")) {
        if (String(url).includes("sl=zh")) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => null },
            text: async () => JSON.stringify([[["Xin chào", "你好世界", null, "Nǐ hǎo shìjiè"]]])
          };
        }
        if (String(url).includes("sl=ja")) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => null },
            text: async () => JSON.stringify([[[null, null, null, "Kon'nichiwa [ [1 ] ] arigatō"]]])
          };
        }
        if (String(url).includes("sl=ko")) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => null },
            text: async () => JSON.stringify([[["Xin chào", "안녕하세요", null, "annyeonghaseyo"]]])
          };
        }
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => JSON.stringify([[["Bản dịch"]]])
      };
    },
    URL,
    URLSearchParams,
    AbortController,
    TextDecoder,
    FormData,
    Blob,
    Response,
    DecompressionStream,
    Uint8Array,
    atob,
    setTimeout,
    clearTimeout,
    console
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  vm.runInContext(fs.readFileSync(path.join(ROOT, "dist", "background.js"), "utf8"), vm.createContext(sandbox), {
    filename: "dist/background.js"
  });

  const dispatch = (msg) =>
    new Promise((resolve) =>
      handler(msg, { id: "test-ext-id", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }, (r) =>
        resolve(JSON.parse(JSON.stringify(r)))
      )
    );

  // 1. English IPA (heteronym 'read' in 2-line batch)
  const enRes = await dispatch({
    type: "TRANSLATE_BATCH",
    texts: ["I will read this book.", "I have read it yesterday."],
    sourceLang: "en",
    targetLang: "vi",
    needPhonetic: true
  });
  assert.equal(enRes.success, true);
  assert.ok(enRes.phonetics[0].includes("rid"), `Expected present 'read' -> rid, got ${enRes.phonetics[0]}`);
  assert.ok(enRes.phonetics[1].includes("rɛd"), `Expected past 'read' -> rɛd, got ${enRes.phonetics[1]}`);

  // 2. Chinese Pinyin
  const zhRes = await dispatch({
    type: "TRANSLATE_BATCH",
    texts: ["你好世界"],
    sourceLang: "zh-CN",
    targetLang: "vi",
    needPhonetic: true
  });
  assert.equal(zhRes.success, true);
  assert.equal(zhRes.phonetics[0], "Nǐ hǎo shìjiè");

  // 3. Japanese Romaji (batch with spaced markers)
  const jaRes = await dispatch({
    type: "TRANSLATE_BATCH",
    texts: ["こんにちは", "ありがとう"],
    sourceLang: "ja",
    targetLang: "vi",
    needPhonetic: true
  });
  assert.equal(jaRes.success, true);
  assert.deepEqual(jaRes.phonetics, ["Kon'nichiwa", "arigatō"]);

  // 4. Korean Romanization
  const koRes = await dispatch({
    type: "TRANSLATE_BATCH",
    texts: ["안녕하세요"],
    sourceLang: "ko",
    targetLang: "vi",
    needPhonetic: true
  });
  assert.equal(koRes.success, true);
  assert.equal(koRes.phonetics[0], "annyeonghaseyo");
});

test("Live Video Phonetic Update: toggling showPhonetic ON mid-playback fetches missing IPA and updates active overlay without reloading", async () => {
  const { createContentStore } = await import("../../src/features/overlay/content-store.js");
  const { createBatchOrchestrator } = await import("../../src/features/translation/batch-orchestrator.js");

  const store = createContentStore({ defaultLang: "en" });
  store.track.currentVideoId = "vidLive";
  store.config.settings.provider = "google";
  store.config.settings.slidingWindowTranslate = true;
  store.applyStoredAppearance({ showOrig: true, showPhonetic: false, showTrans: true });

  // Subtitles already translated while showPhonetic was OFF
  store.setSubtitles(
    [
      { startMs: 0, endMs: 2000, text: "We will record a live show.", trans: "Chúng tôi sẽ ghi hình chương trình trực tiếp.", phonetic: "", phoneticChecked: false },
      { startMs: 2000, endMs: 4000, text: "That set a world record.", trans: "Điều đó lập kỷ lục thế giới.", phonetic: "", phoneticChecked: false }
    ],
    { lang: "en" }
  );
  store.playback.activeIndex = 0;

  const overlayUpdates = [];
  const popupPatches = [];
  const sentMessages = [];

  const orchestrator = createBatchOrchestrator({
    store,
    sendBgMessage: async (msg) => {
      sentMessages.push(msg);
      return {
        success: true,
        translations: msg.texts.map((_, i) => store.track.subtitles[i].trans),
        phonetics: ["/wi wɪl rɪˈkɔrd ə laɪv ʃoʊ/", "/ðæt sɛt ə wɜrld ˈrɛkərd/"]
      };
    },
    t: (k) => k,
    setStatus: () => {},
    onUpdateOverlayTranslation: (sub) => overlayUpdates.push({ text: sub.text, phonetic: sub.phonetic }),
    onNotifyPopup: (m) => popupPatches.push(m)
  });

  // Simulate user toggling showPhonetic ON while video is playing
  const { prevPhonetic, next } = store.applyStoredAppearance({ showOrig: true, showPhonetic: true, showTrans: true });
  assert.equal(prevPhonetic, false);
  assert.equal(next.showPhonetic, true);

  await orchestrator.translateAllSubtitles(store.track.currentLang, 0, { fullVideo: false, forceRefresh: false });

  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].needPhonetic, true);
  assert.equal(store.track.subtitles[0].phonetic, "/wi wɪl rɪˈkɔrd ə laɪv ʃoʊ/");
  assert.equal(store.track.subtitles[1].phonetic, "/ðæt sɛt ə wɜrld ˈrɛkərd/");
  assert.equal(overlayUpdates.length, 1);
  assert.equal(overlayUpdates[0].phonetic, "/wi wɪl rɪˈkɔrd ə laɪv ʃoʊ/");
  assert.ok(popupPatches.some((p) => p.phonetics?.length === 2));
});

test("Phase 1 (P0): language routing handles short English, rejects unaccented foreign Latin, and fixes Bilibili English", async () => {
  const { createPhoneticProviderRegistry } = await import("../../src/providers/phonetic/registry.js");
  const dictText = loadRealEnDictText();
  const registry = createPhoneticProviderRegistry(null, {
    loadDictText: async (lang) => (lang === "en" ? dictText : ""),
    allowOnlineOov: false
  });

  // Short English sentences with lang="auto" must receive IPA
  const shortEn = [
    "Baby, baby, baby oh",
    "Hello, goodbye",
    "Dancing moonlight shadows",
    "Okay, great.",
    "Right, exactly.",
    "Welcome home, friend!"
  ];
  const enOut = await registry.fetchPhoneticsBatch(shortEn, "auto", "vi");
  enOut.forEach((ph, idx) => {
    assert.ok(ph.startsWith("/") && ph.endsWith("/"), `Expected English IPA for "${shortEn[idx]}", got "${ph}"`);
  });

  // Unaccented Spanish, Italian, French, Polish, German, Indonesian, and gibberish must return ""
  const nonEn = [
    "No me digas nada",
    "In un mondo senza te",
    "On va danser ce soir",
    "Il est un bon ami",
    "Komm mit mir nach Hause",
    "Saya mau makan nasi goreng",
    "To jest bardzo dobre",
    "blorble flimflam zork"
  ];
  const nonEnOut = await registry.fetchPhoneticsBatch(nonEn, "auto", "vi");
  nonEnOut.forEach((ph, idx) => {
    assert.equal(ph, "", `Must NOT output English IPA for non-English "${nonEn[idx]}", got "${ph}"`);
  });

  // English sentence arriving under Bilibili defaultLang="zh-CN" must still get English IPA
  const [biliEn] = await registry.fetchPhoneticsBatch(["Hello world, welcome to the channel!"], "zh-CN", "vi");
  assert.ok(biliEn.startsWith("/") && biliEn.includes("ˈtʃænəl"), `Expected English IPA on Bilibili zh-CN default, got "${biliEn}"`);
});

test("Phase 1 (P0): tokenizer handles Unicode accents, ordinals, double contractions, URLs, times, currency, units, and abbreviations", async () => {
  const { createPhoneticProviderRegistry } = await import("../../src/providers/phonetic/registry.js");
  const dictText = loadRealEnDictText();
  const registry = createPhoneticProviderRegistry(null, {
    loadDictText: async (lang) => (lang === "en" ? dictText : ""),
    allowOnlineOov: false
  });

  const [s1, s2, s3, s4, s5, s6] = await registry.fetchPhoneticsBatch(
    [
      "She works at a café near Beyoncé's Pokémon event.",
      "He finished 1st, she came 2nd, and Tom placed 3rd on Dec. 17th.",
      "I would've called, and they shouldn't've left.",
      "Check https://example.com/docs or email info@example.org.",
      "This laptop costs $1,299.99 at -15°C and runs 16:9 at 60fps in 4K HDR.",
      "Press Ctrl+C to copy at 3:30 p.m. for the Wi-Fi KPIs."
    ],
    "en",
    "vi"
  );

  // Unicode accents intact (no split into pɑk mɑn / kæf / bɛɪɑnk)
  assert.ok(s1.includes("kæˈfeɪ") && s1.includes("ˈpoʊkiˌmɑn") && s1.includes("biˈɑnseɪz"), `Unicode accents failed: ${s1}`);
  // Ordinals & Dec. abbreviation (never "wʌn seɪnt" or "dɛk")
  assert.ok(s2.includes("fɜrst") && s2.includes("ˈsɛkənd") && s2.includes("θɜrd") && s2.includes("dɪˈsɛmbər") && s2.includes("ˌsɛvənˈtinθ"), `Ordinals failed: ${s2}`);
  assert.equal(s2.includes("seɪnt"), false, `1st must not turn into 'saint': ${s2}`);
  // Double contractions
  assert.ok(s3.includes("ˈwʊdəv") && s3.includes("ˈʃʊdəntəv"), `Double contractions failed: ${s3}`);
  // URLs/emails passed through cleanly (no htps / kɑm / dɑks)
  assert.ok(s4.includes("https://example.com/docs") && s4.includes("info@example.org"), `URL/email passthrough failed: ${s4}`);
  assert.equal(s4.includes("htps"), false);
  // Currency, temp, ratio, units, 4K HDR
  assert.ok(s5.includes("$1,299.99") && s5.includes("-15°C") && s5.includes("16:9") && s5.includes("60fps") && s5.includes("fɔr keɪ"), `Special numeric tokens failed: ${s5}`);
  // Shortcuts, time, Wi-Fi, plural acronym KPIs
  assert.ok(s6.includes("Ctrl+C") && s6.includes("3:30") && s6.includes("pi ɛm") && s6.includes("ˈwaɪˌfaɪ") && s6.includes("keɪpiaɪz"), `Abbrev/time/acronym failed: ${s6}`);
});

test("Phase 2 (P1): G2P gating blocks garbage IPA on proper nouns, camelCase tech terms, ASR typos, and pure-OOV lines", async () => {
  const { g2pEnglishWord, g2pEnglishWordGated } = await import("../../src/providers/phonetic/g2p-en.js");
  const { createPhoneticProviderRegistry } = await import("../../src/providers/phonetic/registry.js");
  const dictText = loadRealEnDictText();
  const registry = createPhoneticProviderRegistry(null, {
    loadDictText: async (lang) => (lang === "en" ? dictText : ""),
    allowOnlineOov: false
  });
  const dictMap = await registry.dictLoader.loadLanguageDict("en");

  // Direct G2P fixes: cc -> k/ks (never kk), nk -> ŋk
  assert.equal(g2pEnglishWord("accustom").includes("kk"), false);
  assert.ok(g2pEnglishWord("debunk").includes("ŋk"));

  // Gating rejects proper nouns, camelCase, ASR typos, and long OOV words
  assert.equal(g2pEnglishWordGated("NVIDIA", { isSentenceStart: false, dictMap }).allowed, false);
  assert.equal(g2pEnglishWordGated("Spotify", { isSentenceStart: false, dictMap }).allowed, false);
  assert.equal(g2pEnglishWordGated("ChatGPT", { isSentenceStart: false, dictMap }).allowed, false);
  assert.equal(g2pEnglishWordGated("TypeScript", { isSentenceStart: false, dictMap }).allowed, false);
  assert.equal(g2pEnglishWordGated("messge", { isSentenceStart: false, dictMap }).allowed, false);
  assert.equal(g2pEnglishWordGated("becuase", { isSentenceStart: false, dictMap }).allowed, false);
  assert.equal(g2pEnglishWordGated("definately", { isSentenceStart: false, dictMap }).allowed, false);

  const [techSent, typoSent, allOovSent] = await registry.fetchPhoneticsBatch(
    [
      "NVIDIA, OpenAI, and Spotify use ChatGPT and TypeScript.",
      "I definately think becuase of the messge we should wait.",
      "Xyzq prst blorble"
    ],
    "en",
    "vi"
  );

  assert.ok(techSent.includes("NVIDIA") && techSent.includes("OpenAI") && techSent.includes("Spotify") && techSent.includes("ChatGPT") && techSent.includes("TypeScript"));
  assert.equal(techSent.includes("nvɪdɪæ"), false);
  assert.equal(techSent.includes("tʃætɡpt"), false);
  assert.ok(typoSent.includes("definately") && typoSent.includes("becuase") && typoSent.includes("messge"));
  assert.equal(typoSent.includes("bɛkʌeɪs"), false);
  assert.equal(allOovSent, "", "Sentence with zero reliable IPA tokens must return empty string");
});

test("Phase 2 (P1): upgraded context resolver handles inflected heteronyms, 3rd-person past read, imperatives, inverted questions, and plural noun subjects", async () => {
  const { createPhoneticProviderRegistry } = await import("../../src/providers/phonetic/registry.js");
  const dictText = loadRealEnDictText();
  const registry = createPhoneticProviderRegistry(null, {
    loadDictText: async (lang) => (lang === "en" ? dictText : ""),
    allowOnlineOov: false
  });

  const cases = [
    ["She lives in downtown Seattle.", "lɪvz", "laɪvz"],
    ["Seatbelts save thousands of lives every year.", "laɪvz", "lɪvz"],
    ["Strong winds damaged the roof overnight.", "wɪndz", "waɪndz"],
    ["The river winds through the canyon.", "waɪndz", "wɪndz"],
    ["Tears of joy streamed down his face.", "tɪrz", "tɛrz"],
    ["This fabric tears very easily.", "tɛrz", "tɪrz"],
    ["He read the entire novel in one sitting.", "rɛd", "rid"],
    ["Read the instructions carefully before starting.", "rid", "rɛd"],
    ["Have you ever read Dostoevsky?", "rɛd", "rid"],
    ["Wind the watch tightly before bed.", "waɪnd", "wɪnd"],
    ["Tear along the dotted line.", "tɛr", "tɪr"],
    ["Project your voice to the back of the room.", "prəˈdʒɛkt", "ˈprɑdʒɛkt"],
    ["Local farms produce organic vegetables.", "prəˈdus", "ˈproʊdus"],
    ["Classes resume on September first.", "rɪˈzum", "ˈrɛzəˌmeɪ"],
    ["In Japan, people bow when greeting elders.", "baʊ", "boʊ"],
    ["What time does the grocery store close?", "kloʊz", "kloʊs"],
    ["He wound the cable neatly around his arm.", "waʊnd", "wund"]
  ];

  const outputs = await registry.fetchPhoneticsBatch(cases.map((c) => c[0]), "en", "vi");
  cases.forEach(([sent, expected, wrong], i) => {
    const toks = outputs[i].replace(/^\/|\/$/g, "").split(/\s+/).map((x) => x.replace(/,$/, ""));
    assert.ok(toks.includes(expected) && !toks.includes(wrong), `"${sent}" expected ${expected} (not ${wrong}), got ${outputs[i]}`);
  });
});

test("Phase 3 (P2): bounded OOV cache never mutates dictMap, clearCache releases dictCache, retry cooldown stops storms, and compounds/hw- are normalized", async () => {
  const { createPhoneticProviderRegistry } = await import("../../src/providers/phonetic/registry.js");
  const dictText = loadRealEnDictText();

  // 1. Dictionary normalization (no archaic hw-, around keeps final -d, twenty keeps -t) & hyphenated connected speech
  const regNorm = createPhoneticProviderRegistry(null, {
    loadDictText: async () => dictText,
    allowOnlineOov: false
  });
  const [normSent, compoundSent] = await regNorm.fetchPhoneticsBatch(
    [
      "What went around twenty state-of-the-art YouTube studios?",
      "It was an out-of-the-ordinary experience."
    ],
    "en",
    "vi"
  );
  assert.equal(normSent.includes("hw"), false, `Archaic hw- must be normalized: ${normSent}`);
  assert.ok(normSent.includes("ɜrˈaʊnd"), `Expected 'around' with final -d: ${normSent}`);
  assert.ok(normSent.includes("ˈtwɛnti"), `Expected 'twenty' with -nt-: ${normSent}`);
  assert.ok(normSent.includes("ˌsteɪtəvðɪˈɑrt") || normSent.includes("steɪt əv ði ɑrt"), `Expected 'state-of-the-art' with vowel 'the': ${normSent}`);
  assert.ok(normSent.includes("ˈjuˌtub"), `Expected 'YouTube' -> 'ˈjuˌtub': ${normSent}`);
  assert.ok(compoundSent.includes("aʊt əv ði ˈɔrdəˌnɛri"), `Expected expanded hyphenated compound 'out-of-the-ordinary' -> 'aʊt əv ði ...': ${compoundSent}`);

  // 2. OOV online enrichment NEVER mutates dictMap, caps at 2/batch, and clearCache() releases dictCache
  const origFetch = global.fetch;
  let oovCalls = 0;
  let assetLoads = 0;
  const gzBuf = fs.readFileSync(DIST_IPA_EN_GZ);
  global.fetch = async (url) => {
    if (String(url).endsWith("ipa-en.tsv.gz")) {
      assetLoads++;
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => gzBuf.buffer.slice(gzBuf.byteOffset, gzBuf.byteOffset + gzBuf.byteLength)
      };
    }
    oovCalls++;
    return { ok: true, status: 200, json: async () => [{ phonetic: "/ˈzɔrkəl/" }] };
  };

  try {
    const fakeApi = { runtime: { getURL: (p) => `chrome-extension://test/${p}` } };
    const regCache = createPhoneticProviderRegistry(fakeApi, { allowOnlineOov: true });
    const dictBefore = await regCache.dictLoader.loadLanguageDict("en");
    const sizeBefore = dictBefore.size;
    assert.equal(regCache.dictLoader.isDictLoaded("en"), true);

    await regCache.fetchPhoneticsBatch(["The zorkle blorble flimflam quuxly."], "en", "vi");
    assert.equal(oovCalls, 2, "Must cap online OOV requests to max 2 per batch");
    assert.equal(dictBefore.size, sizeBefore, "Online OOV must NEVER mutate dictMap");

    regCache.clearCache();
    assert.equal(regCache.dictLoader.isDictLoaded("en"), false, "clearCache() must release dictCache");

    // 3. Failed asset load enforces retry cooldown instead of retrying every batch
    let failCount = 0;
    global.fetch = async () => {
      failCount++;
      return { ok: false, status: 404 };
    };
    const regFail = createPhoneticProviderRegistry(fakeApi, { allowOnlineOov: false, retryCooldownMs: 60000 });
    await regFail.fetchPhoneticsBatch(["Hello world."], "en", "vi");
    await regFail.fetchPhoneticsBatch(["Hello again."], "en", "vi");
    await regFail.fetchPhoneticsBatch(["Hello third."], "en", "vi");
    assert.equal(failCount, 1, `Expected single fetch + cooldown, got ${failCount} fetches`);
  } finally {
    global.fetch = origFetch;
  }
});

test("Phase 4 (P3): British English (en-GB) dictionary, auto/manual accent routing, zero US/UK mixing, and clean fallback", async () => {
  const { createPhoneticProviderRegistry } = await import("../../src/providers/phonetic/registry.js");
  const { mergeAppearance } = await import("../../src/core/constants.js");
  const { buildTranslationCacheKey } = await import("../../src/core/translator-utils.js");

  const usText = loadRealEnDictText();
  const gbText = loadRealEnGbDictText();

  const registry = createPhoneticProviderRegistry(null, {
    loadDictText: async (lang) => {
      if (lang === "en") return usText;
      if (lang === "en-gb") return gbText;
      return "";
    },
    allowOnlineOov: false
  });

  const gbMap = await registry.dictLoader.loadLanguageDict("en-gb");
  assert.ok(gbMap.size >= 25000, `Expected >= 25,000 en-GB entries, got ${gbMap.size}`);
  // A sung syllable can form an entire cue when short-line merging is off.
  assert.deepEqual(await registry.fetchPhoneticsBatch(["Na"], "en", "vi", { ipaAccent: "en-GB" }), ["/nɑː/"]);

  // 1. General American vs British RP contrast on classic diagnostic sentence
  const sample = "I can't check my schedule for water and tomato in the car, no.";
  const [usOut] = await registry.fetchPhoneticsBatch([sample], "en", "vi", { ipaAccent: "en-US" });
  const [gbOut] = await registry.fetchPhoneticsBatch([sample], "en", "vi", { ipaAccent: "en-GB" });

  // US features: rhotic /kɑr/, /ˈwɔtɜr/, /ˈskɛdʒul/, /kænt/, /noʊ/
  assert.ok(usOut.includes("kænt") && usOut.includes("ˈwɔtɜr") && usOut.includes("ˈskɛdʒul") && usOut.includes("kɑr"), `Expected US GenAm IPA, got ${usOut}`);
  // UK features: non-rhotic /kɑː/, /ˈwɔːtə/, /ˈʃɛdjuːl/, /kɑːnt/, /təˈmɑːtəʊ/, /nəʊ/, weak /fə/
  assert.ok(
    gbOut.includes("kɑːnt") &&
      gbOut.includes("ˈʃɛdjuːl") &&
      gbOut.includes("ˈwɔːtə") &&
      gbOut.includes("təˈmɑːtəʊ") &&
      gbOut.includes("kɑː") &&
      gbOut.includes("nəʊ"),
    `Expected British RP IPA, got ${gbOut}`
  );
  // Zero US diphthong /oʊ/ or US rhotic /ˈwɔtɜr/ mixed into British sentence
  assert.equal(gbOut.includes("oʊ"), false, `Must not mix US /oʊ/ into en-GB sentence: ${gbOut}`);
  assert.equal(gbOut.includes("ˈwɔtɜr"), false, `Must not mix US /ˈwɔtɜr/ into en-GB sentence: ${gbOut}`);

  // 2. Auto accent detection from sourceLang (en-GB / en-AU -> UK; en / en-US -> US)
  const [autoGb] = await registry.fetchPhoneticsBatch(["Check the schedule for water."], "en-GB", "vi", { ipaAccent: "auto" });
  const [autoAu] = await registry.fetchPhoneticsBatch(["Check the schedule for water."], "en-AU", "vi", { ipaAccent: "auto" });
  const [autoUs] = await registry.fetchPhoneticsBatch(["Check the schedule for water."], "en-US", "vi", { ipaAccent: "auto" });
  assert.ok(autoGb.includes("ˈʃɛdjuːl") && autoGb.includes("ˈwɔːtə"), `en-GB auto must select UK: ${autoGb}`);
  assert.ok(autoAu.includes("ˈʃɛdjuːl") && autoAu.includes("ˈwɔːtə"), `en-AU auto must select UK: ${autoAu}`);
  assert.ok(autoUs.includes("ˈskɛdʒul") && autoUs.includes("ˈwɔtɜr"), `en-US auto must select US: ${autoUs}`);

  // 3. British heteronyms use British vowels (kləʊs / kləʊz, ˈrɛkɔːd / rɪˈkɔːd, no US oʊ/rhotic mix)
  const [gbHet1, gbHet2] = await registry.fetchPhoneticsBatch(
    ["Please close the door, the shop is close.", "They will record a world record."],
    "en",
    "vi",
    { ipaAccent: "en-GB" }
  );
  assert.ok(gbHet1.includes("kləʊz") && gbHet1.includes("kləʊs") && !gbHet1.includes("oʊ"), `UK close heteronym failed: ${gbHet1}`);
  assert.ok(gbHet2.includes("rɪˈkɔːd") && gbHet2.includes("ˈrɛkɔːd"), `UK record heteronym failed: ${gbHet2}`);

  // 4. Clean batch-level fallback to US when en-gb asset fails to load
  const fallbackRegistry = createPhoneticProviderRegistry(null, {
    loadDictText: async (lang) => (lang === "en" ? usText : ""),
    allowOnlineOov: false
  });
  const [fbOut] = await fallbackRegistry.fetchPhoneticsBatch(["Drink water in the car."], "en-GB", "vi", { ipaAccent: "en-GB" });
  assert.ok(fbOut.includes("ˈwɔtɜr") && fbOut.includes("kɑr"), `Missing en-gb asset must cleanly fall back to full US batch: ${fbOut}`);

  // 5. Appearance validation & cache key isolation
  assert.equal(mergeAppearance({ ipaAccent: "en-GB" }).ipaAccent, "en-GB");
  assert.equal(mergeAppearance({ ipaAccent: "invalid" }).ipaAccent, "auto");
  const kUs = buildTranslationCacheKey("google", {}, "en", "vi", "water", true, "en-US");
  const kGb = buildTranslationCacheKey("google", {}, "en", "vi", "water", true, "en-GB");
  assert.notEqual(kUs, kGb, "US and UK IPA must use separate translation cache keys");
});

test("Phase 5 Regression: preserves percentages (8.5%), handles subject+adverb+heteronym, and blocks UK oʊ leaks in acronyms/loanwords", async () => {
  const { createPhoneticProviderRegistry } = await import("../../src/providers/phonetic/registry.js");
  const { g2pEnglishWordGated } = await import("../../src/providers/phonetic/g2p-en.js");

  const usText = loadRealEnDictText();
  const gbText = loadRealEnGbDictText();
  const registry = createPhoneticProviderRegistry(null, {
    loadDictText: async (lang) => (lang === "en" ? usText : lang === "en-gb" ? gbText : ""),
    allowOnlineOov: false
  });

  // 1. Percentages keep % sign (8.5%, 50%, 100%)
  const [pctOut] = await registry.fetchPhoneticsBatch(["Tax is 8.5% and discount is 50%."], "en", "vi");
  assert.ok(pctOut.includes("8.5%") && pctOut.includes("50%"), `Percentages must preserve %: ${pctOut}`);

  // 2. Subject + -ly adverb + heteronym verb ("I strongly suspect...")
  const [advHet] = await registry.fetchPhoneticsBatch(["I strongly suspect a network hardware failure."], "en", "vi");
  assert.ok(advHet.includes("səˈspɛkt") && !advHet.includes("ˈsʌspɛkt"), `Expected verb 'suspect' after adverb: ${advHet}`);

  // 3. British acronyms & tech/loanwords never mix US /oʊ/ into en-GB output
  const [gbAcro] = await registry.fetchPhoneticsBatch(
    ["The CEO and CTO discussed OAuth and Pokémon."],
    "en-GB",
    "vi",
    { ipaAccent: "en-GB" }
  );
  assert.equal(gbAcro.includes("oʊ"), false, `British RP must never contain US /oʊ/: ${gbAcro}`);
  assert.ok(gbAcro.includes("siːiːəʊ") && gbAcro.includes("siːtiːəʊ") && gbAcro.includes("ˈəʊɔːθ"), `Expected British RP acronyms/OAuth: ${gbAcro}`);

  // 4. Non-English surname/loan clusters (aa, hl) rejected by gated G2P
  assert.equal(g2pEnglishWordGated("aaberg", { isSentenceStart: false }).allowed, false);
  assert.equal(g2pEnglishWordGated("ahlers", { isSentenceStart: false }).allowed, false);
});

test("QA Audit Regression: lang='auto' accepts English with proper nouns/tech/loanwords, blocks Airbnb/dojo/adress G2P, fixes -ed after /s/, don't->doʊnt, and 5 heteronyms", async () => {
  const { createPhoneticProviderRegistry } = await import("../../src/providers/phonetic/registry.js");
  const { g2pEnglishWordGated } = await import("../../src/providers/phonetic/g2p-en.js");

  const usText = loadRealEnDictText();
  const gbText = loadRealEnGbDictText();
  const registry = createPhoneticProviderRegistry(null, {
    loadDictText: async (lang) => (lang === "en" ? usText : lang === "en-gb" ? gbText : ""),
    allowOnlineOov: false
  });
  const usMap = await registry.dictLoader.loadLanguageDict("en");

  // 1. lang="auto" must accept English sentences with €/"per", tech acronyms, proper nouns, non-stick, and accented loanwords
  const mustAcceptAuto = [
    "The membership costs €19.99 per month plus 7.5% tax.",
    "The monitor supports 16:9 widescreen at 144fps in 4K HDR.",
    "NVIDIA unveiled its latest Blackwell GPU in San Jose.",
    "PostgreSQL, Kubernetes, and Terraform run our production cluster.",
    "This ultra-lightweight, non-stick pan is actually fire.",
    "The dessert menu featured tiramisu and crème brûlée.",
    "A jalapeño pepper adds nice heat to guacamole.",
    "Fans lined up early for Beyoncé's stadium concert.",
    "A sudden tsunami warning triggered coastal evacuations."
  ];
  const autoRes = await registry.fetchPhoneticsBatch(mustAcceptAuto, "auto", "vi");
  autoRes.forEach((ph, i) => {
    assert.ok(ph.startsWith("/") && ph.endsWith("/"), `lang="auto" must accept English "${mustAcceptAuto[i]}", got "${ph}"`);
  });

  // 2. Sentence-initial Airbnb/Haruki, foreign -a/-o/-i loanwords, final -h, nh, and doubled-consonant ASR typos blocked from G2P
  assert.equal(g2pEnglishWordGated("Airbnb", { isSentenceStart: true, dictMap: usMap }).allowed, false);
  assert.equal(g2pEnglishWordGated("Haruki", { isSentenceStart: true, dictMap: usMap }).allowed, false);
  assert.equal(g2pEnglishWordGated("dojo", { isSentenceStart: false, dictMap: usMap }).allowed, false);
  assert.equal(g2pEnglishWordGated("matcha", { isSentenceStart: false, dictMap: usMap }).allowed, false);
  assert.equal(g2pEnglishWordGated("bruh", { isSentenceStart: false, dictMap: usMap }).allowed, false);
  assert.equal(g2pEnglishWordGated("banh", { isSentenceStart: false, dictMap: usMap }).allowed, false);
  assert.equal(g2pEnglishWordGated("adress", { isSentenceStart: false, dictMap: usMap }).allowed, false);

  // 3. Voiceless sibilant -ed ("showcased" -> ˈʃoʊˌkeɪst) and "don't" -> doʊnt
  const [edOut, dontOut] = await registry.fetchPhoneticsBatch(
    ["Toyota showcased new batteries.", "Don't forget to save."],
    "en",
    "vi"
  );
  assert.ok(edOut.includes("ˈʃoʊˌkeɪst") && !edOut.includes("ˈʃoʊˌkeɪsd"), `Expected voiceless -ed /t/: ${edOut}`);
  assert.ok(dontOut.includes("doʊnt"), `Expected "don't" -> doʊnt: ${dontOut}`);

  // 4. 5 heteronym context regressions from fresh 50-sentence audit
  const het5 = [
    ["When does the pharmacy close on Sundays?", "kloʊz", "kloʊs"],
    ["Old pipes often contain dangerous lead.", "lɛd", "lid"],
    ["They wore lead vests during the scan.", "lɛd", "lid"],
    ["Were all committee members present at the hearing?", "ˈprɛzənt", "prɪˈzɛnt"],
    ["Farmers in this valley produce sweet peaches.", "prəˈdus", "ˈproʊdus"]
  ];
  const hetOuts = await registry.fetchPhoneticsBatch(het5.map((x) => x[0]), "en", "vi");
  het5.forEach(([sent, exp, bad], i) => {
    const toks = hetOuts[i].replace(/^\/|\/$/g, "").split(/\s+/).map((x) => x.replace(/[,?!.]$/, ""));
    assert.ok(toks.includes(exp) && !toks.includes(bad), `"${sent}" expected ${exp} (not ${bad}), got ${hetOuts[i]}`);
  });
});
