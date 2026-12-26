const test = require("node:test");
const assert = require("node:assert/strict");
const parsers = require("../src/core/parsers/index.js");

test("tokenizeSubtitleText uses Intl.Segmenter for multi-character CJK words", () => {
  const zhTokens = parsers.tokenizeSubtitleText("我喜欢去图书馆看书", "zh-CN").filter((t) => !t.isSpace);
  const words = zhTokens.map((t) => t.text);
  assert.ok(words.includes("喜欢") || words.includes("图书馆"), `Expected multi-char Chinese words, got: ${JSON.stringify(words)}`);
  assert.ok(words.length < 9, "Should not split every Chinese character individually");

  const enTokens = parsers.tokenizeSubtitleText("Hello, world! It's 2026.", "en").filter((t) => !t.isSpace);
  assert.deepEqual(enTokens.map((t) => t.text), ["Hello,", "world!", "It's", "2026."]);
});

test("parseJson3Events handles contractions, deduplication, merging, and non-overlapping timestamps", () => {
  const sample = {
    events: [
      { tStartMs: 1000, dDurationMs: 1500, segs: [{ utf8: "[Music] I" }] },
      { tStartMs: 1800, dDurationMs: 1200, segs: [{ utf8: "'m going to" }] },
      { tStartMs: 2600, dDurationMs: 1200, segs: [{ utf8: "the store." }] },
      { tStartMs: 2700, dDurationMs: 1200, segs: [{ utf8: "the store." }] }, // duplicate ignored
      { tStartMs: 6000, dDurationMs: 5000, segs: [{ utf8: "Next line starts." }] },
      { tStartMs: 8000, dDurationMs: 2000, segs: [{ utf8: "Overlapping end clamped." }] }
    ]
  };
  const subs = parsers.parseJson3Events(sample, true);
  assert.equal(subs.length, 3);
  assert.equal(subs[0].text, "I'm going to the store.");
  assert.ok(subs[1].endMs < subs[2].startMs, "Adjacent subtitle endMs must not overlap next startMs");

  // Repeated song chorus lines sung back-to-back MUST be preserved as separate lines!
  const chorus = {
    events: [
      { tStartMs: 10000, dDurationMs: 2500, segs: [{ utf8: "Hold on" }] },
      { tStartMs: 12000, dDurationMs: 2500, segs: [{ utf8: "Hold on" }] },
      { tStartMs: 14000, dDurationMs: 2500, segs: [{ utf8: "Hold on" }] }
    ]
  };
  const chorusSubs = parsers.parseJson3Events(chorus, true);
  assert.equal(chorusSubs.length, 3, "Repeated song lines must not be collapsed into 1 line");
  assert.deepEqual(chorusSubs.map((s) => s.text), ["Hold on", "Hold on", "Hold on"]);
});

test("Speaker markers are removed from YouTube text and timed words, even across segments", () => {
  const { getJson3CaptionText } = require("../src/core/parsers/json3.js");
  const events = [
    { tStartMs: 1000, dDurationMs: 2000, segs: [
      { utf8: "[Music] >" }, { utf8: ">안녕", tOffsetMs: 150 },
      { utf8: " 세상", tOffsetMs: 640 }, { utf8: "<< ♪" }
    ] },
    { tStartMs: 1900, segs: [{ utf8: ">>" }] },
    { tStartMs: 3200, segs: [{ utf8: "<<\n>>" }] },
    { tStartMs: 4000, segs: [{ utf8: "&gt;&gt;Hello\n<< world &lt;&lt;" }] }
  ];
  assert.equal(getJson3CaptionText(events[1]), "");
  const rows = parsers.parseJson3Events({ events }, false);
  assert.deepEqual(rows.map(row => row.text), ["안녕 세상", "Hello world"]);
  assert.deepEqual([rows[0].startMs, rows[0].endMs], [1000, 3000]);
  assert.deepEqual(rows[0].words, [{ text: "안녕", startMs: 1150 }, { text: "세상", startMs: 1640 }]);
});

test("English JSON3 keeps the timed English words when a second line is a Chinese translation", () => {
  const data = { events: [{ tStartMs: 55000, dDurationMs: 4000, segs: [
    { utf8: "今天的天气很好。\n" }, { utf8: "It's", tOffsetMs: 110 },
    { utf8: " sunny", tOffsetMs: 360 }, { utf8: " today!", tOffsetMs: 800 }
  ] }] };
  const [sub] = parsers.parseJson3Events(data, false, "en-GB");
  assert.equal(sub.text, "It's sunny today!");
  assert.deepEqual([sub.startMs, sub.endMs], [55000, 59000]);
  assert.deepEqual(sub.words, [
    { text: "It's", startMs: 55110 }, { text: "sunny", startMs: 55360 }, { text: "today!", startMs: 55800 }
  ]);
  // The raw input remains available to reparse, including for other track languages.
  for (const lang of ["zh-Hans", "ja", "auto"]) {
    assert.equal(parsers.parseJson3Events(data, false, lang)[0].text, "今天的天气很好。 It's sunny today!");
  }
});

test("A mention of Chinese in English dialogue is not a parallel translation", () => {
  const lines = ["Can you read 你好世界", "I saw 北京 on the map.", "你好世界", "We can go now.", "Thank you!"];
  const events = lines.map((utf8, i) => ({ tStartMs: i * 3000, segs: [{ utf8 }] }));
  assert.deepEqual(parsers.parseJson3Events({ events }, false, "en").map(s => s.text), lines);
});

test("YouTube timedtext removes parallel Han events before calculating cue boundaries and merging", () => {
  // Native captions can put the translation at a cue boundary, in a separate
  // event without a duration. The panel instead returns a single mixed string.
  const events = [
    { tStartMs: 30000, dDurationMs: 2000, segs: [{ utf8: "We can go outside" }] },
    { tStartMs: 32000, segs: [{ utf8: "我们可以出去" }] },
    { tStartMs: 32000, dDurationMs: 5000, segs: [{ utf8: "Look" }, { utf8: " up", tOffsetMs: 240 }] },
    { tStartMs: 37000, dDurationMs: 2000, segs: [{ utf8: "Blue sky" }] },
    { tStartMs: 37000, segs: [{ utf8: "抬头看" }] },
    { tStartMs: 39000, segs: [{ utf8: "蓝天" }] },
    { tStartMs: 55000, dDurationMs: 4000, segs: [{ utf8: "We are going home." }] },
    { tStartMs: 55000, segs: [{ utf8: "我们要回家了。" }] },
    { tStartMs: 182000, segs: [{ utf8: "快到家了。" }] },
    { tStartMs: 182000, dDurationMs: 4000, segs: [{ utf8: "This is the last line." }] },
    { tStartMs: 186000, dDurationMs: 3000, segs: [{ utf8: "这是最后一句。" }] }
  ];
  const original = structuredClone(events);
  const rows = parsers.parseJson3Events({ events }, false, "en");
  assert.deepEqual(rows.map(s => [s.startMs, s.endMs, s.text]), [
    [30000, 31990, "We can go outside"], [32000, 36990, "Look up"],
    [37000, 39000, "Blue sky"], [55000, 59000, "We are going home."],
    [182000, 189000, "This is the last line."]
  ]);
  assert.deepEqual(rows[1].words, [{ text: "Look", startMs: 32000 }, { text: "up", startMs: 32240 }]);
  const merged = parsers.parseJson3Events({ events }, true, "en-US");
  assert.deepEqual(merged.map(s => s.text), ["We can go outside Look up Blue sky", "We are going home.", "This is the last line."]);
  assert.ok(merged[0].words.some(w => w.text === "up" && w.startMs === 32240));
  assert.deepEqual(events, original);
  assert.ok(parsers.parseJson3Events({ events }, false, "zh-Hans").some(s => s.text.includes("蓝天")));
});

test("An isolated simultaneous line or an independently timed Chinese cue survives on English tracks", () => {
  const cue = (tStartMs, utf8) => ({ tStartMs, dDurationMs: 1000, segs: [{ utf8 }] });
  const events = [cue(0, "Hello"), cue(0, "你好"), cue(2000, "Good morning")];
  assert.deepEqual(parsers.parseJson3Events({ events }, false, "en").map(s => s.text), ["Hello 你好", "Good morning"]);
  events.push(cue(2000, "早上好"), cue(6000, "再见"));
  assert.deepEqual(parsers.parseJson3Events({ events }, false, "en").map(s => s.text), ["Hello", "Good morning", "再见"]);
});

test("SRT and VTT strip speaker marks per line without treating dialogue as HTML", () => {
  for (const header of ["", "WEBVTT\n\n"]) {
    const rows = parsers.parseSrtOrVtt(header +
      "1\n00:00:01,000 --> 00:00:02,000\n<< Hello >>\n<i>>> bạn ơi <<</i>\n\n" +
      "2\n00:00:03,000 --> 00:00:04,000\n>>\n\n" +
      "3\n00:00:05,000 --> 00:00:06,000\n<<Hello>>\n<<<i>Hi</i>>>\n>>고마워요\n\n" +
      "4\n00:00:07,000 --> 00:00:08,000\n<v Alice><00:00:07.500>&gt;&gt; Hi!</v>");
    assert.deepEqual(rows.map(row => row.text), ["Hello bạn ơi", "Hello Hi 고마워요", "Hi!"]);
    const saved = parsers.formatSubtitlesExport(rows, "srt_orig").content;
    assert.match(saved, /Hello bạn ơi/);
    assert.doesNotMatch(saved, /<<|>>|&gt;/);
  }
});

test("Inline shifts and comparisons remain intact in subtitles and word timings", () => {
  const line = "a << 2, b >> 1, 1 < 2, 4 > 3";
  const segs = [{ utf8: "a " }, { utf8: "<<", tOffsetMs: 80 }, { utf8: " 2, b >> 1, 1 < 2, 4 > 3" }];
  const [sub] = parsers.parseJson3Events({ events: [{ tStartMs: 0, segs }] });
  assert.equal(sub.text, line);
  assert.equal(sub.words[1].text, "<<");
  assert.equal(parsers.parseSrtOrVtt("00:01.000 --> 00:02.000\n" + line)[0].text, line);
});

test("Bilibili cache and Whisper segments receive only spoken text", () => {
  const { mapSegments } = require("../src/features/asr/whisper-capturer.js");
  const body = [{ from: 0, to: 1, content: ">>" }, { from: 1, to: 2, content: ">> 你好 <<" }];
  const rows = parsers.parseBiliSubtitleJson({ body }, new Map([["你好", "Xin chào"]]));
  assert.deepEqual(rows.map(row => [row.text, row.trans]), [["你好", "Xin chào"]]);
  const segments = body.map(({ from, to, content }) => ({
    startOffsetMs: from * 1000, endOffsetMs: to * 1000, text: content
  }));
  const speech = mapSegments(segments, { start: 5000, end: 7500, rate: 1 });
  assert.deepEqual(speech.map(row => [row.text, row.startMs, row.endMs]), [["你好", 6000, 7000]]);
});

test("parseLrc handles multiple timestamps, global offset, and eLRC word-level tags", () => {
  const lrc = [
    "[offset:500]",
    "[00:02.00][00:10.00]<00:02.00>Hello <00:02.50>world",
    "[00:05.00]Second line"
  ].join("\n");
  const subs = parsers.parseLrc(lrc, 20000);
  assert.equal(subs.length, 3);
  assert.equal(subs[0].startMs, 1500);
  assert.equal(subs[0].text, "Hello world");
  assert.equal(subs[0].words.length, 2);
  assert.equal(subs[0].words[1].startMs, 2000);
  assert.equal(subs[2].startMs, 9500);
});

test("parseSrtOrVtt parses both SRT and WEBVTT with HTML tag stripping", () => {
  const vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:04.000 align:start\n<i>Hello</i> <b>world</b>\n\n00:00:03.500 --> 00:00:06.000\nSecond";
  const subs = parsers.parseSrtOrVtt(vtt);
  assert.equal(subs.length, 2);
  assert.equal(subs[0].text, "Hello world");
  assert.ok(subs[0].endMs < subs[1].startMs);

  const srt = "\uFEFF1\r\n00:01:02,500 --> 00:01:05,000\r\nXin chào\r\n";
  const subs2 = parsers.parseSrtOrVtt(srt);
  assert.equal(subs2.length, 1);
  assert.equal(subs2[0].startMs, 62500);
  assert.equal(subs2[0].text, "Xin chào");
});

test("parseBiliSubtitleJson parses Bilibili JSON body and reuses cache", () => {
  const cache = new Map([["你好", "Xin chào"]]);
  const subs = parsers.parseBiliSubtitleJson(
    {
      body: [
        { from: 1.2, to: 3.5, content: "你好" },
        { from: 3.0, to: 5.0, content: "世界" }
      ]
    },
    cache
  );
  assert.equal(subs.length, 2);
  assert.equal(subs[0].trans, "Xin chào");
  assert.ok(subs[0].endMs < subs[1].startMs);
});

test("buildPendingBatches supports sliding window vs full video mode", () => {
  const subs = Array.from({ length: 100 }, (_, i) => ({
    startMs: i * 1000,
    endMs: (i + 1) * 1000 - 20,
    text: `Line ${i}`,
    trans: ""
  }));

  const windowed = parsers.buildPendingBatches(subs, 20, 10, { windowAhead: 15, windowBehind: 2 });
  const flatWin = windowed.flat();
  assert.equal(flatWin[0], 20, "Must prioritize current index first");
  assert.ok(flatWin.every((idx) => idx >= 18 && idx < 35), `Indices must stay inside window [18, 35), got ${flatWin}`);
  assert.ok(flatWin.length === 17);

  const full = parsers.buildPendingBatches(subs, 20, 15, { windowAhead: Infinity, windowBehind: Infinity });
  assert.equal(full.flat().length, 100);

  // Backward jump prioritizes current line + preceding lines immediately
  const backBatches = parsers.buildPendingBatches(subs, 20, 10, { windowAhead: 32, windowBehind: 12, direction: -1 });
  assert.deepEqual(backBatches[0], [20, 19, 18, 17, 16]);
  assert.equal(backBatches[1][0], 15);
});

test("computeJumpTargetIndex handles active lines, gaps, past-last, and rapid multi-tap", () => {
  const subs = [
    { startMs: 1000, endMs: 3000 },
    { startMs: 6000, endMs: 8000 },
    { startMs: 10000, endMs: 12000 }
  ];
  // Active index stepping forward / backward + clamping
  assert.equal(parsers.computeJumpTargetIndex(subs, 1, 7000, 1), 2);
  assert.equal(parsers.computeJumpTargetIndex(subs, 1, 7000, -1), 0);
  assert.equal(parsers.computeJumpTargetIndex(subs, 0, 1500, -1), 0);
  assert.equal(parsers.computeJumpTargetIndex(subs, 2, 11000, 1), 2);

  // In a gap between sub 0 and sub 1 (4500ms, activeIndex = -1)
  assert.equal(parsers.computeJumpTargetIndex(subs, -1, 4500, 1), 1);
  assert.equal(parsers.computeJumpTargetIndex(subs, -1, 4500, -1), 0);

  // Past the last subtitle (15000ms, activeIndex = -1)
  assert.equal(parsers.computeJumpTargetIndex(subs, -1, 15000, -1), 2);
  assert.equal(parsers.computeJumpTargetIndex(subs, -1, 15000, 1), 2);

  // Before the first subtitle (200ms, activeIndex = -1)
  assert.equal(parsers.computeJumpTargetIndex(subs, -1, 200, 1), 0);
  assert.equal(parsers.computeJumpTargetIndex(subs, -1, 200, -1), 0);
});

test("findSubtitleIndex and findNearestSubtitleIndex binary search accurately", () => {
  const subs = [
    { startMs: 1000, endMs: 2000 },
    { startMs: 3000, endMs: 4000 },
    { startMs: 6000, endMs: 7000 }
  ];
  assert.equal(parsers.findSubtitleIndex(subs, 1500), 0);
  assert.equal(parsers.findSubtitleIndex(subs, 2500), -1);
  assert.equal(parsers.findNearestSubtitleIndex(subs, 2500), 1);
  assert.equal(parsers.findNearestSubtitleIndex(subs, 9000), 2);
});

test("formatSubtitlesExport generates valid SRT, VTT, and TXT outputs", () => {
  const subs = [{ startMs: 1500, endMs: 4250, text: "Hello", trans: "Xin chào" }];
  const srt = parsers.formatSubtitlesExport(subs, "srt_dual");
  assert.equal(srt.ext, "srt");
  assert.match(srt.content, /00:00:01,500 --> 00:00:04,250\nHello\nXin chào/);

  const vtt = parsers.formatSubtitlesExport(subs, "vtt_dual");
  assert.equal(vtt.ext, "vtt");
  assert.ok(vtt.content.startsWith("WEBVTT\n\n"));

  const txt = parsers.formatSubtitlesExport(subs, "txt_dual");
  assert.equal(txt.ext, "txt");
  assert.equal(txt.content, "Hello\nXin chào");
});

test("cleanMusicTitle and pickBestLrclibMatch score candidates cleanly", () => {
  assert.equal(parsers.cleanMusicTitle("(2) JVKE - golden hour (Official Music Video) [4K] - YouTube"), "JVKE - golden hour");
  const best = parsers.pickBestLrclibMatch(
    [
      { trackName: "Golden Hour", artistName: "Other", duration: 150, syncedLyrics: "[00:01.00]wrong line here" },
      { trackName: "golden hour", artistName: "JVKE", duration: 209, syncedLyrics: "[00:01.00]It was just two lovers" }
    ],
    "golden hour",
    "JVKE",
    210
  );
  assert.equal(best.artistName, "JVKE");
});
