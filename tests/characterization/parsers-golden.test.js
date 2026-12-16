const test = require("node:test");
const assert = require("node:assert/strict");
const parsers = require("../../src/core/parsers/index.js");

test("Golden JSON3: contractions, music stripping, ghost dupe <350ms, repeated chorus preserved, mergeShortSubs toggle", () => {
  const fixture = {
    events: [
      { tStartMs: 500, dDurationMs: 1200, segs: [{ utf8: "♪ [Music] Don" }] },
      { tStartMs: 1100, dDurationMs: 1000, segs: [{ utf8: "'t stop" }] },
      { tStartMs: 1700, dDurationMs: 1000, segs: [{ utf8: "believing." }] },
      { tStartMs: 1850, dDurationMs: 1000, segs: [{ utf8: "believing." }] }, // ghost dupe < 350ms
      { tStartMs: 5000, dDurationMs: 2000, segs: [{ utf8: "Hold on!" }] },
      { tStartMs: 6500, dDurationMs: 2000, segs: [{ utf8: "Hold on!" }] }, // repeated chorus -> MUST stay separate
      { tStartMs: 9000, dDurationMs: 4000, segs: [{ utf8: "Timed", tOffsetMs: 0 }, { utf8: " words.", tOffsetMs: 450 }] },
      { tStartMs: 11000, dDurationMs: 2000, segs: [{ utf8: "Clamped overlap." }] }
    ]
  };

  const merged = parsers.parseJson3Events(fixture, true);
  assert.equal(merged.length, 5);
  assert.equal(merged[0].text, "Don't stop believing.");
  assert.equal(merged[1].text, "Hold on!");
  assert.equal(merged[2].text, "Hold on!");
  assert.equal(merged[3].text, "Timed words.");
  assert.deepEqual(merged[3].words, [
    { text: "Timed", startMs: 9000 },
    { text: "words.", startMs: 9450 }
  ]);
  assert.equal(merged[3].endMs, 10990);
  assert.equal(merged[4].text, "Clamped overlap.");

  const unmerged = parsers.parseJson3Events(fixture, false);
  assert.equal(unmerged.length, 7);
  assert.equal(unmerged[0].text, "Don't");
  assert.equal(unmerged[1].text, "stop");
  assert.equal(unmerged[2].text, "believing.");
});

test("Golden LRC & eLRC: global offset, multi-timestamp chorus, word tags, and CJK char splitting", () => {
  const lrc = [
    "[offset:250]",
    "[00:01.50][00:12.00]<00:01.50>Hello <00:02.10>world",
    "[00:04.00]<00:04.00>你好<00:04.50>世界"
  ].join("\n");

  const subs = parsers.parseLrc(lrc, 20000);
  assert.equal(subs.length, 3);
  assert.equal(subs[0].startMs, 1250);
  assert.equal(subs[0].text, "Hello world");
  assert.deepEqual(subs[0].words, [
    { text: "Hello", startMs: 1250 },
    { text: "world", startMs: 1850 }
  ]);
  assert.equal(subs[1].startMs, 3750);
  assert.deepEqual(subs[1].words.map((w) => w.text), ["你", "好", "世", "界"]);
  assert.equal(subs[2].startMs, 11750);
  assert.equal(subs[2].endMs, 17750);
});

test("Golden SRT/VTT & Export: BOM, CRLF, VTT cue settings, HTML stripping, and all 5 export formats", () => {
  const vtt = "\uFEFFWEBVTT\r\n\r\n00:00:01.200 --> 00:00:03.800 align:start position:10%\r\n<i>First</i> <b>line</b>\r\n\r\n00:00:03.500 --> 00:00:05.000\r\nSecond line";
  const subs = parsers.parseSrtOrVtt(vtt);
  assert.equal(subs.length, 2);
  assert.equal(subs[0].text, "First line");
  assert.equal(subs[0].endMs, 3490);
  subs[0].trans = "Dòng một";
  subs[1].trans = "Dòng hai";

  assert.equal(parsers.formatSubtitlesExport(subs, "srt_dual").ext, "srt");
  assert.match(parsers.formatSubtitlesExport(subs, "srt_dual").content, /00:00:01,200 --> 00:00:03,490\nFirst line\nDòng một/);
  assert.match(parsers.formatSubtitlesExport(subs, "srt_orig").content, /00:00:01,200 --> 00:00:03,490\nFirst line\n\n2/);
  assert.match(parsers.formatSubtitlesExport(subs, "srt_trans").content, /00:00:01,200 --> 00:00:03,490\nDòng một/);
  assert.ok(parsers.formatSubtitlesExport(subs, "vtt_dual").content.startsWith("WEBVTT\n\n1\n00:00:01.200 --> 00:00:03.490\nFirst line\nDòng một"));
  assert.equal(parsers.formatSubtitlesExport(subs, "txt_dual").content, "First line\nDòng một\n\nSecond line\nDòng hai");
});

test("Golden LyricsPlus & Bilibili JSON parsers", () => {
  const plus = {
    lyrics: [
      {
        time: 1000,
        duration: 2500,
        text: "",
        syllabus: [
          { time: 1000, duration: 400, text: "Hel" },
          { time: 1400, duration: 400, text: "lo " },
          { time: 1800, duration: 500, text: "world" }
        ]
      },
      {
        time: 4000,
        duration: 2000,
        text: "你好",
        syllabus: [{ time: 4000, duration: 600, text: "你好" }]
      }
    ]
  };
  const lines = parsers.convertLyricsPlusToLines(plus);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].text, "Hello world");
  assert.deepEqual(lines[0].words, [
    { text: "Hello", startMs: 1000 },
    { text: "world", startMs: 1800 }
  ]);
  assert.deepEqual(lines[1].words, [
    { text: "你", startMs: 4000 },
    { text: "好", startMs: 4300 }
  ]);

  const bili = parsers.parseBiliSubtitleJson(
    { body: [{ from: 2.0, to: 4.5, content: "测试" }, { from: 4.0, to: 6.0, content: "第二句" }] },
    new Map([["测试", "Kiểm thử"]])
  );
  assert.equal(bili.length, 2);
  assert.equal(bili[0].trans, "Kiểm thử");
  assert.equal(bili[0].endMs, 3990);
});
