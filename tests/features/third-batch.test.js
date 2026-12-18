const test = require("node:test");
const assert = require("node:assert/strict");
const { parseSrtOrVtt, parseJson3Events, parseBiliSubtitleJson, parseLrc, findSubtitleIndex,
  formatSubtitlesExport } = require("../../src/core/parsers/index.js");
const { createLyricsController } = require("../../src/features/overlay/lyrics-controller.js");
const { createContentStore } = require("../../src/features/overlay/content-store.js");
const { createStorageCoordinator } = require("../../src/platform/storage-coordinator.js");
const { createTranslationProviderRegistry } = require("../../src/providers/translation/registry.js");
const { createTranslationService } = require("../../src/features/translation/translation-service.js");
const { translateMyMemoryBatch } = require("../../src/providers/translation/mymemory.js");
const { extractJsonArray, buildTranslationCacheKey } = require("../../src/core/translator-utils.js");
const { getRequiredOriginsForProvider, mergeSettings } = require("../../src/core/constants.js");

test("A16 invalid times are not zero, simultaneous lines survive and seek history has no effect", () => {
  const rows = parseSrtOrVtt("\uFEFFWEBVTT\r\n\r\nbad --> 00:02.000\r\nnoise\r\n\r\n" +
    "00:00.100 --> 00:00.200\r\n第二\r\n\r\n00:00.000 --> 00:01.000\r\nA\r\nB\r\n\r\n" +
    "00:00.100 --> 00:00.550\r\nC\r\n\r\n00:61:01.000 --> 01:02:03.000\r\ninvalid");
  assert.deepEqual(rows.map((s) => s.text), ["A B", "第二 C"]);
  for (const hint of [-1, 0, 1, 2, 90]) {
    assert.equal(findSubtitleIndex(rows, 150, hint), 1);
    assert.equal(findSubtitleIndex(rows, 540, hint), 1);
    assert.equal(findSubtitleIndex(rows, 50, hint), 0);
    assert.equal(findSubtitleIndex([{startMs: 0, endMs: 200}, {startMs: 100, endMs: 300}], 150, hint), 1);
  }
});

test("A16 JSON3, Bilibili and LRC sort, keep zero, reject bad times and preserve short cues", () => {
  const events = [3000, undefined, 0, -10, 100, NaN, null].map((tStartMs, i) =>
    ({ tStartMs, dDurationMs: 80, segs: [{ utf8: "L" + i }] }));
  const rows = parseJson3Events({ events }, false);
  assert.deepEqual(rows.map((s) => [s.startMs, s.endMs]), [[0,80], [100,180], [3000,3080]]);
  const body = [[3,4], [null,1], [0,0.1], [2,1], [-1,0], [1,1.05]].map(([from,to]) => ({from,to,content:"ok"}));
  assert.deepEqual(parseBiliSubtitleJson({ body }).map((s) => s.endMs), [100,1050,4000]);
  assert.deepEqual(parseLrc("[00:00.00]一\n[00:00.00]二\n[00:02.00]三").map((s) => s.text), ["一 二","三"]);
});

test("A29 manual zero survives reload even when automatic intro offset is available", async () => {
  const store = createContentStore();
  store.config.settings.enableSponsorBlock = true;
  const data = {};
  const writer = createStorageCoordinator({ runtime: { id: "test" }, storage: { local: {
    get: async () => data, set: async (p) => Object.assign(data,p)
  } } });
  const lyrics = createLyricsController({ store, getVideoMusicMeta: () => ({ videoId: "A" }),
    getSavedOffsets: async () => data.ltLyricsOffsets, getVideoElement: () => null,
    saveOffset: (videoId, offsetMs) => writer.handleStorageMutate({
      key: "ltLyricsOffsets", op: "setOffset", payload: {videoId, offsetMs}
    }, {id:"test",url:"https://www.youtube.com/watch?v=i7MtYfUhfiQ",tab:{id:1}}),
    sendBgMessage: async () => ({ success: true, autoOffsetMs: 1500, source: "LyricsPlus",
      structuredLines: [{startMs:1000,endMs:3000,text:"One two",words:[{text:"One",startMs:1100},{text:"two",startMs:1700}]}] }),
    commitTrack: (selection, subs, options) => { store.setSubtitles(subs, { ...options, selection }); return true; },
    t: k => k, setStatus() {}, hideOverlay() {}, onCheckSubtitleTick() {}, onNotifyPopup() {}
  });
  assert.equal((await lyrics.loadLrclibForCurrentVideo()).lrcOffsetMs, 1500);
  await lyrics.shiftOffsetBy(0,true);
  assert.equal((await lyrics.loadLrclibForCurrentVideo()).lrcOffsetMs, 0);
  assert.equal(data.ltLyricsOffsets.A, 0);
  for (const offset of [-500, 700, 0]) {
    await lyrics.applySubOffset(offset);
    await lyrics.loadLrclibForCurrentVideo();
    assert.equal(store.track.subtitles[0].words[1].startMs, 1700 + offset);
  }
  await lyrics.shiftOffsetBy(0, false, true);
  assert.equal(store.track.lrcOffsetMs, 1500);
  assert.equal(Object.hasOwn(data.ltLyricsOffsets, "A"), false);
  assert.equal((await lyrics.loadLrclibForCurrentVideo()).lrcOffsetMs, 1500);
});

test("A28 a provider definition drives selection, permissions, batching, model and cache keys", async () => {
  const { providerConfig, providerChoices } = require("../../src/core/constants.js");
  const registry = createTranslationProviderRegistry(null);
  registry.register({ id: "sample", translateBatch: async rows => rows,
    config: { label: "Sample", origins: ["https://example.com/*"], modelKey: "sampleModel", batchSize: 3 } });
  assert.equal(providerChoices().find((def) => def.id === "sample").label, "Sample");
  assert.deepEqual(getRequiredOriginsForProvider("sample"), ["https://example.com/*"]);
  assert.equal(providerConfig("sample").batchSize, 3);
  const key = sampleModel => buildTranslationCacheKey("sample", { sampleModel }, "en","vi","text");
  assert.notEqual(key("modelA"), key("modelB"));
  const { createBatchOrchestrator } = require("../../src/features/translation/batch-orchestrator.js");
  const store = createContentStore();
  store.applyStoredSettings({ provider: "sample" });
  store.setSubtitles(Array.from({ length: 5 }, (_, n) => ({ text: "Line " + n })));
  const batches = [];
  const runner = createBatchOrchestrator({
    store, t: k => k, setStatus: store.setStatus, onNotifyPopup() {},
    sendBgMessage: async ({ texts }) => {
      batches.push(texts.length);
      return {success:true, translations:texts.map((text) => "tr " + text)};
    }
  });
  await runner.translateAllSubtitles("en");
  assert.deepEqual(batches, [3, 2]);
});

function engine(translate) {
  const data = new Map();
  const service = createTranslationService({
    providerRegistry: { get: id => ({translateBatch: texts => translate(id, texts)}) },
    api: {permissions: {contains: async () => true}},
    cacheStore: {l1TransCache:data, l1Set:(map,k,v)=>map.set(k,v),
      idbGetMany:async()=>new Map(), idbPutMany:async()=>{} }
  });
  return service.runBatchTranslate;
}

test("A09 no implicit Google provider, malformed AI output never becomes subtitle text", () => {
  const reg = createTranslationProviderRegistry(null);
  assert.equal(reg.get("invalid"), null);
  assert.throws(() => extractJsonArray('[null,{},42," "]', 4));
});

test("A09 fall back only for invalid rows, including duplicate indexes, never cache fallback", async () => {
  const calls = [];
  const run = engine((id, lines) => {
    calls.push([id,lines]);
    return lines.map(s => id === "google" && s === "bad" ? {} : id+" "+s);
  });
  const query = () => run(["ok","bad","bad"],"en","vi",mergeSettings({fallbackProvider:"microsoft"}));
  assert.deepEqual((await query()).translations, ["google ok","microsoft bad","microsoft bad"]);
  await query();
  assert.deepEqual(calls, [["google",["ok","bad"]],["microsoft",["bad"]],["google",["bad"]],["microsoft",["bad"]]]);
});

test("A09 MyMemory refuses auto instead of guessing English and never truncates Unicode", async t => {
  const seen = [];
  t.mock.method(global, "fetch", async (url) => {
    const q = new URL(url).searchParams.get("q");
    seen.push(q);
    return Response.json({ responseStatus: 200, responseData: { translatedText:q } });
  });
  await assert.rejects(translateMyMemoryBatch(["你好"], "auto","en"), /auto/i);
  const text = "界".repeat(449) + "🙂" + "好".repeat(77);
  const result = await translateMyMemoryBatch([text],"zh","vi");
  assert.equal(seen.join(""),text);
  assert.equal(result[0],text);
  assert.ok(seen.every(q=>Buffer.byteLength(q)<=450));
});

test("A14 translation-only exports never substitute original text for incomplete or skipped lines", () => {
  const rows = ["done","pending","skipped","failed"].map((text,i)=>({text,startMs:i*1000,endMs:i*1000+750}));
  rows[0].trans = "translated";
  rows[2].transSkipped = true;
  rows[3].transError = true;
  const output = formatSubtitlesExport(rows,"srt_trans");
  assert.match(output.content,/translated/);
  assert.doesNotMatch(output.content,/pending|failed|skipped/);
  assert.equal(formatSubtitlesExport(rows.slice(1),"srt_trans").content,"");
  assert.doesNotMatch(formatSubtitlesExport(rows,"srt_orig").content,/translated/);
  for (const type of ["srt_dual","vtt_dual","txt_dual"]) {
    assert.match(formatSubtitlesExport(rows,type).content,/translated/);
    assert.match(formatSubtitlesExport(rows,type).content,/pending/);
  }
});

test("A09 all seven bundled provider adapters reject malformed result rows and accept valid ones", async t => {
  const api = { permissions: {contains:async () => true}, storage:{session:{
    get:async()=>({dtBingAuth:{expiresAt:Date.now()+60000,origin:"https://www.bing.com",token:"fixture"}})
  }} };
  const registry = createTranslationProviderRegistry(api);
  let active, malformed;
  t.mock.method(global, "fetch", async () => {
    const text = malformed ? {} : "translated";
    const ai = JSON.stringify([text]);
    if (active === "google") return Response.json([[[text,"original"]]]);
    if (active === "microsoft") return Response.json([{translations:[{text}]}]);
    if (active === "mymemory") return Response.json({responseData:{translatedText:text}});
    if (active === "gemini") return Response.json({candidates:[{content:{parts:[{text:ai}]}}]});
    if (active === "ollama") return Response.json({message:{content:ai}});
    return Response.json({choices:[{message:{content:ai}}]});
  });
  for (const provider of registry.listIds()) {
    active = provider;
    const cache = new Map();
    const service = createTranslationService({
      providerRegistry: registry, api,
      cacheStore: {l1TransCache:cache,l1Set:(map,k,v)=>map.set(k,v),
        idbGetMany:async()=>new Map(),idbPutMany:async()=>{}}
    });
    const config = mergeSettings({provider, fallbackProvider:"none", geminiKey:"mock", groqKey:"mock"});
    const check = () => service.runBatchTranslate(["test"],"en","vi",config);
    malformed = true;
    await assert.rejects(check(), undefined, provider);
    assert.equal(cache.size, 0, provider);
    malformed = false;
    assert.deepEqual((await check()).translations,["translated"], provider);
    assert.equal(cache.size, 1, provider);
  }
});

test("A09 unsupported auto routes only to an allowed fallback, mixed skipped and failed rows remain aligned", async () => {
  const calls = [];
  const run = engine((id, lines) => {
    calls.push([id, lines]);
    return lines.map(s => s === "bad" ? "" : "good");
  });
  const settings = mergeSettings({provider:"mymemory",fallbackProvider:"google"});
  const result = await run(["你好", "!", "bad"], "auto", "en", settings);
  assert.deepEqual(calls,[["google",["你好","bad"]]]);
  assert.deepEqual(result.translationStatus, ["ready","skipped","error"]);
  assert.deepEqual(result.skipReasons, [null,"symbols",null]);
  assert.equal(result.fallbackUsed,"google");
  await assert.rejects(run(["你好"],"auto","en",{...settings, fallbackProvider:"none"}), /auto/);
  await assert.rejects(run(["test"],"en","fr",{...settings,provider:"unknown"}), /Unknown/);
  assert.equal(calls.length, 1);
});

test("A14 review stays on the approved snapshot, is single use and cannot cross video or language changes", () => {
  const { createSubtitleExporter } = require("../../src/features/overlay/subtitle-exporter.js");
  const store = createContentStore();
  const rows = [{text:"1",trans:"first"}, {text:"2"}, {text:"3",transSkipped:true}, {text:"4",transError:true}];
  store.setSubtitles(rows);
  const output = [];
  const request = createSubtitleExporter(store, (subs, format, title) => {
    output.push({subs,format,title});
    return true;
  });
  const format = "srt_trans";
  const preview = request({format},"Title");
  assert.deepEqual(preview.counts,{total:4,ready:1,pending:1,skipped:1,failed:1});
  rows[1].trans = "late";
  const approval = {format,reviewId:preview.reviewId};
  assert.equal(request(approval,"Other title").success,true);
  assert.equal(output[0].subs[1].trans,undefined);
  assert.equal(output[0].title,"Title");
  assert.ok(request(approval).stale);
  const draft = request({format});
  store.cancelActiveTranslation();
  assert.ok(request({format,reviewId:draft.reviewId}).stale);
  const last = request({format});
  store.track.currentVideoId = "other";
  assert.ok(request({format,reviewId:last.reviewId}).stale);
  assert.equal(output.length, 1);
});

test("A29 SimpMusic eLRC uses its own timing after negative offsets, reset and reload", async () => {
  const store = createContentStore();
  store.config.settings.enableSponsorBlock = true;
  const offsets = {};
  const controller = createLyricsController({
    store, t: k => k, setStatus() {}, getVideoElement: () => null, hideOverlay() {}, onCheckSubtitleTick() {}, onNotifyPopup() {},
    getVideoMusicMeta: () => ({videoId:"test"}), getSavedOffsets: async () => offsets,
    saveOffset: async (videoId, offset) => { offsets[videoId] = offset; },
    sendBgMessage: async () => ({success:true, source:"SimpMusic", autoOffsetMs:0,
      syncedLyrics:"[00:01.00]<00:01.10>One <00:01.85>two\n[00:04.00]Three"}),
    commitTrack: (selection, subs, options) => { store.setSubtitles(subs,{...options,selection}); return true; }
  });
  await controller.loadLrclibForCurrentVideo();
  await controller.shiftOffsetBy(-500);
  assert.equal(store.track.subtitles[0].words[1].startMs,1350);
  await controller.loadLrclibForCurrentVideo();
  assert.equal(store.track.subtitles[0].words[1].startMs,1350);
  await controller.shiftOffsetBy(0,true);
  await controller.loadLrclibForCurrentVideo();
  assert.equal(store.track.subtitles[0].words[1].startMs,1850);
});
