const test = require("node:test");
const assert = require("node:assert/strict");
const { parseJson3Events, parseSrtOrVtt, parseBiliSubtitleJson, segmentSemanticCues } = require("../../src/core/parsers/index.js");
const { assignTrackSpeakers } = require("../../src/core/speaker-diarization.js");
const { mergeDubbing, resolveSlotVoice, slotSpeechProfile, speechProfile, speechSegment } = require("../../src/core/dubbing.js");
const { speechRequest } = require("../../src/providers/tts/registry.js");
const { createSpeechGateway } = require("../../src/features/dubbing/gateway.js");
const { resolveSystemSlotDriver, selectSlotSystemVoice, synthesizeFreeNeuralSlotBlob } = require("../../src/features/dubbing/audio-player.js");
const { encodeMonoWavBlob, pitchShiftSamples, splitFreeTtsChunks } = require("../../src/features/dubbing/pitch-shift.js");
const { estimateVoiceFeatures, createVoiceClusterTracker } = require("../../src/features/dubbing/voice-detector.js");
const { createContentStore } = require("../../src/features/overlay/content-store.js");
const { sanitizeImportedBackup, planBackupImport } = require("../../src/core/backup.js");
const { MSG } = require("../../src/core/messages.js");

test("Parsers preserve speaker turns, WebVTT <v> tags, named labels and dual-line dialogue without altering display text", () => {
  const vtt = [
    "WEBVTT",
    "",
    "00:00:01.000 --> 00:00:03.000",
    "<v John>Hello Sarah, are you ready?</v>",
    "",
    "00:00:03.200 --> 00:00:05.000",
    "<v.female Sarah>Yes, let's head out!</v>",
    "",
    "00:00:06.000 --> 00:00:09.000",
    "- Where are the keys?",
    "- On the kitchen table."
  ].join("\n");

  const subs = parseSrtOrVtt(vtt);
  assert.equal(subs.length, 3);
  assert.equal(subs[0].text, "Hello Sarah, are you ready?");
  assert.equal(subs[0].speakerMeta.rawSpeaker, "John");
  assert.equal(subs[1].speakerMeta.rawSpeaker, "Sarah");
  assert.equal(subs[1].speakerMeta.genderHint, "F");
  assert.equal(subs[2].speakerMeta.dialogueLines.length, 2);

  // JSON3 mergeShortSubs must NOT merge across >> speaker change markers or different wpWinPosId
  const json3 = {
    events: [
      { tStartMs: 1000, dDurationMs: 800, wpWinPosId: 1, segs: [{ utf8: "Are you coming" }] },
      { tStartMs: 1900, dDurationMs: 900, wpWinPosId: 1, segs: [{ utf8: "with us" }] },
      { tStartMs: 2900, dDurationMs: 900, wpWinPosId: 2, segs: [{ utf8: ">> yes right now" }] }
    ]
  };
  const merged = parseJson3Events(json3, true, "en");
  assert.equal(merged.length, 2);
  assert.equal(merged[0].text, "Are you coming with us");
  assert.equal(merged[1].text, "yes right now");
  assert.equal(merged[1].speakerMeta.speakerTurn, true);

  // Bilibili speaker prefix extraction
  const bili = parseBiliSubtitleJson({
    body: [
      { from: 1, to: 3, content: "男：你好！" },
      { from: 3.2, to: 5, content: "女：早上好！" }
    ]
  });
  const biliPlan = assignTrackSpeakers(bili);
  assert.equal(biliPlan[0].slot, "M1");
  assert.equal(biliPlan[1].slot, "F1");
});

test("assignTrackSpeakers keeps monologues steady, maps up to 4 characters + Narrator, and applies global character overrides", () => {
  const monologue = parseSrtOrVtt([
    "1\n00:00:01,000 --> 00:00:03,000\nWelcome to today's programming tutorial.",
    "2\n00:00:03,200 --> 00:00:06,000\nFirst we will configure the build script.",
    "3\n00:00:06,200 --> 00:00:09,000\nThen we run the automated test suite."
  ].join("\n\n"));
  const monoPlan = assignTrackSpeakers(monologue);
  assert.deepEqual(new Set(monoPlan.map(p => p.slot)), new Set(["N"]));

  const castSrt = parseSrtOrVtt([
    "1\n00:00:01,000 --> 00:00:03,000\n[Narrator]: Đêm hôm đó trời mưa rất to.",
    "2\n00:00:03,500 --> 00:00:05,500\n[John]: Sarah, David đã đến chưa?",
    "3\n00:00:05,800 --> 00:00:07,800\n[Sarah]: Anh ấy vừa đi cùng Anna rồi.",
    "4\n00:00:08,000 --> 00:00:10,000\n[David]: Xin chào mọi người!",
    "5\n00:00:10,200 --> 00:00:12,000\n[Anna]: Chào buổi tối nhé!",
    "6\n00:00:12,500 --> 00:00:14,500\n[John]: Tuyệt vời, bắt đầu thôi."
  ].join("\n\n"));
  const plan = assignTrackSpeakers(castSrt);
  assert.deepEqual(plan.map(p => p.slot), ["N", "M1", "F1", "M2", "F2", "M1"]);

  // Overriding John on cue 1 updates BOTH cue 1 and cue 5 across the entire video
  const store = createContentStore({ getVideoId: () => "vid1" });
  store.setSubtitles(castSrt, { lang: "vi", selection: store.beginSelection("file") });
  const updated = store.setSpeakerOverride(1, "M2");
  assert.equal(updated.speakerSlots[1], "M2");
  assert.equal(updated.speakerSlots[5], "M2");
});

test("speechSegment blocks cross-speaker merging, strips speaker labels from TTS text, and splits dual-turn translations", () => {
  const subs = parseSrtOrVtt([
    "1\n00:00:01,000 --> 00:00:02,000\n[John]: Hôm nay trời đẹp",
    "2\n00:00:02,100 --> 00:00:03,200\n[Sarah]: đúng vậy đó.",
    "3\n00:00:04,000 --> 00:00:07,000\n- Are you going?\n- Yes, right away!"
  ].join("\n\n"));
  subs[0].trans = "[John]: Hôm nay trời đẹp";
  subs[1].trans = "[Sarah]: đúng vậy đó.";
  subs[2].trans = "- Bạn có đi không? - Có, đi ngay đây!";

  const track = { currentLang: "en", subtitles: subs };
  const plan = assignTrackSpeakers(subs);

  // Cue 0 has no ending period and is 100ms before Cue 1, so single-speaker mode would merge them;
  // multi-speaker mode MUST keep John (M1) and Sarah (F1) separate and strip "[John]:"!
  const seg0 = speechSegment(track, 0, "vi", true, plan);
  assert.equal(seg0.last, 0);
  assert.equal(seg0.slot, "M1");
  assert.equal(seg0.text, "Hôm nay trời đẹp");

  const seg1 = speechSegment(track, 1, "vi", true, plan);
  assert.equal(seg1.slot, "F1");
  assert.equal(seg1.text, "đúng vậy đó.");

  const seg2 = speechSegment(track, 2, "vi", true, plan);
  assert.equal(seg2.turns.length, 2);
  assert.notEqual(seg2.turns[0].slot, seg2.turns[1].slot);
  assert.deepEqual(seg2.turns.map(t => t.text), ["Bạn có đi không?", "Có, đi ngay đây!"]);
});

test("Providers synthesize distinct character voices, multi-voice Azure SSML, and isolated IndexedDB cache keys per character", async t => {
  const cfg = mergeDubbing({ provider: "azure", speakerMode: "auto" });
  assert.equal(resolveSlotVoice(cfg, "vi-VN", "M1").voice, "vi-VN-NamMinhNeural");
  assert.equal(resolveSlotVoice(cfg, "vi-VN", "F1").voice, "vi-VN-HoaiMyNeural");

  const multiSsml = speechRequest(cfg, "vi-VN", "Đi không? Đi chứ!", "KEY", {
    slot: "M1",
    turns: [{ slot: "M1", text: "Đi không?" }, { slot: "F1", text: "Đi chứ & ngay!" }]
  });
  assert.match(multiSsml.body, /<voice name="vi-VN-NamMinhNeural"><prosody rate="\+0%">Đi không\?<\/prosody><\/voice>/);
  assert.match(multiSsml.body, /<voice name="vi-VN-HoaiMyNeural"><prosody rate="\+0%">Đi chứ &#38; ngay!<\/prosody><\/voice>/);

  const openaiCfg = mergeDubbing({ provider: "openai", speakerMode: "auto" });
  assert.equal(JSON.parse(speechRequest(openaiCfg, "vi-VN", "Alo", "KEY", { slot: "M1" }).body).voice, "onyx");
  assert.equal(JSON.parse(speechRequest(openaiCfg, "vi-VN", "Alo", "KEY", { slot: "F1" }).body).voice, "nova");

  // Gateway cache must isolate identical text ("Đúng vậy.") spoken by M1 vs F1
  assert.notEqual(slotSpeechProfile(cfg, "vi", "M1"), slotSpeechProfile(cfg, "vi", "F1"));
  const mem = new Map();
  const fakeCache = {
    get: async k => mem.get(k) || null,
    put: async (k, v) => { mem.set(k, v); },
    clear: async () => mem.clear()
  };
  const data = { ltSettings: { enabled: true, targetLang: "vi" }, ltDubbing: cfg };
  const api = {
    runtime: { getURL: () => "chrome-extension://test/" },
    permissions: { contains: async () => true },
    storage: { local: { get: async () => data }, session: { get: async id => ({ [id]: "SECRET" }) } }
  };
  const bodies = [];
  t.mock.method(global, "fetch", async (_url, req) => {
    bodies.push(req.body);
    return new Response("audio-" + bodies.length, { headers: { "content-type": "audio/mpeg" } });
  });
  const gateway = createSpeechGateway(api, fakeCache);
  const sender = { tab: { id: 3 }, frameId: 0, url: "https://www.youtube.com/watch" };
  const profile = speechProfile(cfg, "vi");

  const rM1 = await gateway.handle({ type: MSG.DUBBING_SYNTHESIZE, epoch: 1, profile, slot: "M1", text: "Đúng vậy." }, sender);
  const rF1 = await gateway.handle({ type: MSG.DUBBING_SYNTHESIZE, epoch: 1, profile, slot: "F1", text: "Đúng vậy." }, sender);
  const rM1Cached = await gateway.handle({ type: MSG.DUBBING_SYNTHESIZE, epoch: 1, profile, slot: "M1", text: "Đúng vậy." }, sender);

  assert.equal(bodies.length, 2, "M1 and F1 must trigger 2 separate syntheses while M1 repeat hits cache");
  assert.notEqual(rM1.audioBase64, rF1.audioBase64);
  assert.equal(rM1.audioBase64, rM1Cached.audioBase64);
});

test("System voice cast selects distinct gender voices or pitch-morphs single voice, and backup preserves cast settings", async () => {
  const saved = global.speechSynthesis;
  try {
    // Only 1 local Vietnamese voice installed -> must separate M1 and F1 via utterPitch
    global.speechSynthesis = { getVoices: () => [{ name: "Single VI", lang: "vi-VN", localService: true }] };
    const cfg = mergeDubbing({ provider: "system", speakerMode: "auto" });
    const m1Single = await selectSlotSystemVoice("vi-VN", cfg, true, "M1");
    const f1Single = await selectSlotSystemVoice("vi-VN", cfg, true, "F1");
    assert.ok(m1Single.pitch < 1 && f1Single.pitch > 1);

    // Both NamMinh and HoaiMy available -> selects distinct voices at natural pitch 1
    global.speechSynthesis = {
      getVoices: () => [
        { name: "Microsoft HoaiMy Online (Natural)", lang: "vi-VN", localService: false },
        { name: "Microsoft NamMinh Online (Natural)", lang: "vi-VN", localService: false }
      ]
    };
    const m1Dual = await selectSlotSystemVoice("vi-VN", cfg, false, "M1");
    const f1Dual = await selectSlotSystemVoice("vi-VN", cfg, false, "F1");
    assert.match(m1Dual.voice.name, /NamMinh/);
    assert.match(f1Dual.voice.name, /HoaiMy/);
    assert.equal(m1Dual.pitch, 1);
    assert.equal(f1Dual.pitch, 1);
  } finally {
    global.speechSynthesis = saved;
  }

  const clean = sanitizeImportedBackup({ ltDubbing: { speakerMode: "auto", voiceM1: "am_adam", voiceF1: "af_heart" } });
  const plan = planBackupImport(clean, { ltDubbing: { speakerMode: "off" } });
  assert.equal(plan.next.ltDubbing.speakerMode, "auto");
  assert.equal(plan.next.ltDubbing.voiceM1, "am_adam");
  assert.equal(plan.recovery.ltDubbing.speakerMode, "off");
});

test("Windows Chrome mixed neutral + male system voices never collide M1 and F1 onto the same voice", async () => {
  const saved = global.speechSynthesis;
  try {
    global.speechSynthesis = {
      getVoices: () => [
        { name: "Google Tiếng Việt", lang: "vi-VN", localService: false },
        { name: "Microsoft An - Vietnamese (Vietnam)", lang: "vi-VN", localService: true }
      ]
    };
    const cfg = mergeDubbing({ provider: "system" }); // speakerMode defaults to "auto"
    assert.equal(cfg.speakerMode, "auto");
    const m1 = await selectSlotSystemVoice("vi-VN", cfg, false, "M1");
    const f1 = await selectSlotSystemVoice("vi-VN", cfg, false, "F1");
    assert.notEqual(m1.voice.name, f1.voice.name, "M1 and F1 must select distinct voices when 2 voices exist");
    assert.match(m1.voice.name, /Microsoft An/);
    assert.match(f1.voice.name, /Google Tiếng Việt/);
  } finally {
    global.speechSynthesis = saved;
  }
});

test("Semantic sentence segmenter keeps broken multi-clause thoughts intact across JSON3, SRT, Bilibili and speechSegment", () => {
  // 1. Long broken sentence (>80 chars, dangling 'that needs', uppercase 'I', abbreviation 'Dr.')
  const brokenEvents = {
    events: [
      { tStartMs: 0, dDurationMs: 2800, segs: [{ utf8: "When you build a distributed system that needs" }] },
      { tStartMs: 2900, dDurationMs: 2600, segs: [{ utf8: "to handle thousands of requests," }] },
      { tStartMs: 5600, dDurationMs: 2000, segs: [{ utf8: "I always check latency first." }] },
      { tStartMs: 8500, dDurationMs: 1500, segs: [{ utf8: "We spoke with Dr." }] },
      { tStartMs: 10100, dDurationMs: 1800, segs: [{ utf8: "Smith about this yesterday." }] }
    ]
  };
  const segmented = parseJson3Events(brokenEvents, true, "en");
  assert.equal(segmented.length, 3);
  assert.equal(segmented[0].text, "When you build a distributed system that needs to handle thousands of requests,");
  assert.equal(segmented[1].text, "I always check latency first.");
  assert.equal(segmented[2].text, "We spoke with Dr. Smith about this yesterday.");

  // 2. speechSegment joins comma-separated clauses of the same sentence smoothly (>150 chars, >2.8s first clause, 450ms breath gap)
  segmented[0].trans = "Khi bạn xây dựng một hệ thống phân tán cần phải xử lý hàng ngàn yêu cầu đồng thời từ người dùng,";
  segmented[1].trans = "tôi luôn kiểm tra độ trễ mạng đầu tiên trước khi tối ưu các phần khác.";
  segmented[2].trans = "Chúng tôi đã trao đổi với Tiến sĩ Smith về vấn đề này hôm qua.";
  const track = { currentLang: "en", subtitles: segmented };
  const fullSpoken = speechSegment(track, 0, "vi", true);
  assert.equal(fullSpoken.last, 1, "Comma clause and concluding clause must merge into one smooth spoken sentence");
  assert.ok(fullSpoken.text.includes("người dùng, tôi luôn kiểm tra độ trễ"));

  // 3. Bilibili CJK dangling clause merging when mergeShortSubs=true
  const biliMerged = parseBiliSubtitleJson({
    body: [
      { from: 1.0, to: 2.5, content: "很多人以为" },
      { from: 2.6, to: 4.8, content: "学习一门外语最难的是背单词。" },
      { from: 5.2, to: 7.0, content: "其实并不是这样。" }
    ]
  }, null, { mergeShortSubs: true });
  assert.equal(biliMerged.length, 2);
  assert.equal(biliMerged[0].text, "很多人以为学习一门外语最难的是背单词。");
  assert.equal(biliMerged[1].text, "其实并不是这样。");
  assert.ok(segmentSemanticCues([]).length === 0);
});

test("Acoustic 2-voice pitch & timbre detector separates Male+Female and Male1+Male2 invariant to volume ducking", () => {
  const sampleRate = 48000;
  function synthVoice(f0, amplitude, bright = 0.35) {
    const n = 2048;
    const buf = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const w = 2 * Math.PI * f0 * t;
      buf[i] = amplitude * (Math.sin(w) + 0.55 * Math.sin(2 * w) + bright * Math.sin(3 * w) + bright * 0.5 * Math.sin(4 * w));
    }
    return buf;
  }

  // Male 118 Hz full volume vs Female 218 Hz ducked to 18% volume
  const maleFeat = estimateVoiceFeatures(synthVoice(118, 0.4, 0.25), sampleRate);
  const femaleDuckedFeat = estimateVoiceFeatures(synthVoice(218, 0.072, 0.65), sampleRate);
  assert.ok(maleFeat && Math.abs(maleFeat.f0 - 118) < 4, `Expected ~118Hz, got ${maleFeat?.f0}`);
  assert.ok(femaleDuckedFeat && Math.abs(femaleDuckedFeat.f0 - 218) < 5, `Expected ~218Hz, got ${femaleDuckedFeat?.f0}`);

  const trackerMF = createVoiceClusterTracker();
  trackerMF.observe(maleFeat);
  const r1 = trackerMF.observe(maleFeat);
  assert.equal(r1.slot, "M1");

  trackerMF.resetTurnWindow();
  trackerMF.observe(femaleDuckedFeat);
  trackerMF.observe(femaleDuckedFeat);
  const r2 = trackerMF.observe(femaleDuckedFeat);
  assert.equal(r2.slot, "F1");
  assert.equal(r2.clusterCount, 2);

  // Two distinct Male voices (104 Hz baritone vs 146 Hz tenor) -> M1 and M2
  const trackerMM = createVoiceClusterTracker();
  const mLow = estimateVoiceFeatures(synthVoice(104, 0.3, 0.2), sampleRate);
  const mHigh = estimateVoiceFeatures(synthVoice(146, 0.3, 0.7), sampleRate);
  trackerMM.observe(mLow);
  trackerMM.observe(mLow);
  trackerMM.resetTurnWindow();
  trackerMM.observe(mHigh);
  trackerMM.observe(mHigh);
  const rM2 = trackerMM.observe(mHigh);
  assert.equal(rM2.clusterCount, 2);
  assert.deepEqual(new Set(rM2.pair), new Set(["M1", "M2"]));
});

test("Unlabelled YouTube ASR 2-person conversation automatically alternates voices from turn cues and acoustic observations", () => {
  const asrConversation = [
    { startMs: 0, endMs: 2800, text: "what made you decide to build this open source tool", trans: "Điều gì khiến bạn quyết định xây dựng công cụ mã nguồn mở này" },
    { startMs: 3200, endMs: 6400, text: "well i started building it when i struggled with foreign lectures", trans: "Thực ra tôi bắt đầu làm nó khi gặp khó khăn với bài giảng ngoại ngữ" },
    { startMs: 6800, endMs: 9200, text: "do you think students will use it every day", trans: "Bạn có nghĩ sinh viên sẽ dùng nó mỗi ngày không" },
    { startMs: 9600, endMs: 12500, text: "yeah definitely because it works right inside the browser", trans: "Vâng chắc chắn rồi vì nó chạy ngay trong trình duyệt" }
  ];
  const plan = assignTrackSpeakers(asrConversation);
  assert.equal(plan[0].slot, "M1");
  assert.equal(plan[1].slot, "F1");
  assert.equal(plan[2].slot, "M1");
  assert.equal(plan[3].slot, "F1");

  // When acoustic detector observes two male speakers M1 & M2 on cues 0 and 1, upcoming turns alternate M1 <-> M2!
  const acousticPlan = assignTrackSpeakers(asrConversation, null, {
    slots: { 0: "M1", 1: "M2" },
    pair: ["M1", "M2"]
  });
  assert.deepEqual(acousticPlan.map(p => p.slot), ["M1", "M2", "M1", "M2"]);
});

test("Windows PC with only Microsoft An (Male) routes M1 to Microsoft An and F1 to built-in Google Neural Female TTS", async () => {
  const saved = global.speechSynthesis;
  try {
    global.speechSynthesis = {
      getVoices: () => [
        { name: "Microsoft An - Vietnamese (Vietnam)", lang: "vi-VN", localService: true }
      ]
    };
    const cfg = mergeDubbing({ provider: "system", speakerMode: "auto" });
    const m1Driver = await resolveSystemSlotDriver("vi-VN", cfg, false, "M1");
    const f1Driver = await resolveSystemSlotDriver("vi-VN", cfg, false, "F1");
    const f1LocalOnly = await resolveSystemSlotDriver("vi-VN", cfg, true, "F1");

    assert.equal(m1Driver.driver, "system", "M1 uses real Windows Male voice Microsoft An");
    assert.equal(f1Driver.driver, "free-neural", "F1 automatically upgrades to Google Neural Female voice when Windows has no Female vi-VN voice");
    assert.equal(f1Driver.semitones, 0);
    assert.equal(f1LocalOnly.driver, "system", "Local-only privacy mode stays strictly offline");

    const requestedChunks = [];
    const blob = await synthesizeFreeNeuralSlotBlob(
      "Xin chào bạn, hôm nay chúng ta sẽ cùng tìm hiểu cách hệ thống thuyết minh tự động phân biệt giọng nam và giọng nữ cực kỳ rõ ràng, mượt mà và tự nhiên khi xem video trên trình duyệt nhé.",
      "vi-VN",
      "F1",
      async msg => {
        requestedChunks.push(msg.text);
        return { success: true, audioBase64: "UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=", mimeType: "audio/wav" };
      }
    );
    assert.ok(requestedChunks.length >= 1 && requestedChunks.every(c => c.length <= 185));
    assert.ok(blob.size > 0);
  } finally {
    global.speechSynthesis = saved;
  }
});

test("WSOLA constant-duration pitch shifter genuinely shifts voice F0 in semitones without changing clip duration", () => {
  const sampleRate = 24000;
  const len = 12000; // 500ms mono buffer
  const baseF0 = 220; // Female 220 Hz voice
  const input = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const w = 2 * Math.PI * baseF0 * t;
    input[i] = 0.45 * Math.sin(w) + 0.22 * Math.sin(2 * w) + 0.1 * Math.sin(3 * w);
  }

  // Shift -4.2 semitones -> expected F0 = 220 * 2^(-4.2 / 12) ≈ 172.6 Hz
  const maleShifted = pitchShiftSamples(input, sampleRate, -4.2);
  assert.equal(maleShifted.length, input.length, "Duration must remain 100% identical");
  const maleFeat = estimateVoiceFeatures(maleShifted.subarray(2000, 4048), sampleRate);
  assert.ok(maleFeat && maleFeat.f0 < 185 && maleFeat.f0 > 160, `Expected shifted F0 ~172.6Hz, got ${maleFeat?.f0}`);

  // Shift +2.2 semitones -> expected F0 = 220 * 2^(2.2 / 12) ≈ 249.8 Hz
  const highFemale = pitchShiftSamples(input, sampleRate, 2.2);
  assert.equal(highFemale.length, input.length);
  const femFeat = estimateVoiceFeatures(highFemale.subarray(2000, 4048), sampleRate);
  assert.ok(femFeat && femFeat.f0 > 238 && femFeat.f0 < 262, `Expected shifted F0 ~249.8Hz, got ${femFeat?.f0}`);

  const wav = encodeMonoWavBlob(maleShifted, sampleRate);
  assert.equal(wav.type, "audio/wav");
  assert.equal(wav.size, 44 + len * 2);
  assert.equal(splitFreeTtsChunks("Câu một. Câu hai.", 10).length, 2);
});
