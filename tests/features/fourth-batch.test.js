const test = require("node:test");
const assert = require("node:assert/strict");
const { safeFetchJson, withRetry, withRequestBudget } = require("../../src/providers/http.js");
const { fetchPhoneticsBatch } = require("../../src/providers/translation/google.js");
const { createEnglishIpaProvider } = require("../../src/providers/phonetic/ipa-en-provider.js");
const { callWhisperASR } = require("../../src/providers/asr/whisper-client.js");
const { mapSegments } = require("../../src/features/asr/whisper-capturer.js");

test("A20 timeout covers stalled body even when fetch ignores abort", async t => {
  t.mock.method(global, "fetch", async () => ({ok:true, text:async () => {
    await new Promise(r => setTimeout(r, 95));
    return "{}";
  }}));
  await assert.rejects(safeFetchJson("mock", {}, 10), {isTimeout:true});
});

test("A20 missing romanization stops recursion", async t => {
  const spy = t.mock.method(global, "fetch", async () => Response.json([[["ok"]]]));
  const out = await fetchPhoneticsBatch(Array(15).fill("日本語"), "ja", "vi");
  assert.equal(out.filter(Boolean).length, 0);
  assert.equal(spy.mock.callCount(), 1);
});

test("A20 request cap, cancellation, long Retry-After and deadline", async t => {
  const spy = t.mock.method(global, "fetch", async () => Response.json({}));
  await assert.rejects(withRequestBudget(null, async signal => {
    for (let i=0;i<4;i++) await safeFetchJson("mock", {signal});
  }, {maxRequests:2}), /budget/i);
  assert.equal(spy.mock.callCount(), 2);
  const ctrl = new AbortController();
  await assert.rejects(withRequestBudget(ctrl.signal, async signal => {
    ctrl.abort();
    return safeFetchJson("mock",{signal});
  }), /cancel/i);
  for (const status of [429,503]) {
    let runs = 0;
    await assert.rejects(withRetry(async () => {
      runs++;
      throw Object.assign(new Error("busy"), {status, retryAfterMs:60000});
    }), /busy/);
    assert.equal(runs, 1);
  }
  await assert.rejects(withRequestBudget(null, () => new Promise(() => {}), {timeoutMs:15}), {isTimeout:true});
});

test("A19 unresolved text and requested vs effective accent", async () => {
  const dict = new Map([["i","aɪ"],["book","bʊk"]]);
  const provider = createEnglishIpaProvider({dictLoader:{loadLanguageDict: async k => k==="en" ? dict : new Map()}});
  const details = [];
  const [value] = await provider.fetchBatch(["I read the book in 1999 Xyzzqplm"], "en-GB", {details});
  assert.match(value,/rɛd/);
  assert.match(value, /⟨Xyzzqplm⟩/);
  assert.equal(details[0].accent, "en-US");
  assert.equal(details[0].requested, "en-GB");
  assert.equal(details[0].sources.at(-1), "unknown");
});

test("A08 map timestamps to media bounds at different playback rates", () => {
  for (const rate of [.5,1,2]) {
    const items = mapSegments([
      {text:"late", startOffsetMs:3200,endOffsetMs:5500},
      {text:"early", startOffsetMs:0,endOffsetMs:600},
      {text:"bad",startOffsetMs:-1,endOffsetMs:200}
    ], {start:12000,end:12000+4800*rate,rate});
    assert.deepEqual(items.map(s=>[s.startMs,s.endMs]), [[12000,12000+600*rate],[12000+3200*rate,12000+4800*rate]]);
  }
});

test("A08 preserve short real speech, reject invalid segments", async t => {
  t.mock.method(global, "fetch", async () => Response.json({segments:[
    {start:0,end:1,text:"Thank you."},{start:1,end:1.5,text:"You"},
    {start:"oops",end:3,text:"bad"},null,{start:1,end:0,text:"wrong"}
  ]}));
  assert.deepEqual((await callWhisperASR([], "audio/webm", {whisperMode:"local"})).map(x=>x.text), ["Thank you.","You"]);
});

const { createContentStore } = require("../../src/features/overlay/content-store.js");
const { createWhisperCapturer } = require("../../src/features/asr/whisper-capturer.js");
const { createPlaybackSync } = require("../../src/features/overlay/playback-sync.js");

test("A08 continuous capture, bounded queue, drop report, ordered deltas and OFF", async t => {
  const store = createContentStore();
  store.config.appearance.showTrans = false;
  const blocked = Promise.withResolvers();
  const video = Object.assign(new EventTarget(), {
    currentTime: 0, playbackRate: 1, paused: false,
    captureStream: () => ({ getAudioTracks: () => [{stop(){}}] })
  });
  let started=0;
  global.MediaStream = class { getTracks(){return [];} };
  global.MediaRecorder = class {
    static isTypeSupported(){return true;}
    start(){this.state="recording"; started++;}
    stop(){
      this.state="inactive";
      this.ondataavailable({data:new Blob(["sample"])});
      this.onstop();
    }
  };
  global.FileReader = class {
    readAsDataURL(){this.result="data:audio/webm;base64,YQ=="; this.onloadend();}
  };
  const messages=[];
  const item = {success:true,segments:[{text:"speech",startOffsetMs:0,endOffsetMs:1000}]};
  let requests=0;
  const asr = createWhisperCapturer({
    store, t:k=>k, getVideoElement:()=>video, setStatus:store.setStatus, ensureOverlayUI(){},
    commitTrack(selection,subs,opts){ store.setSubtitles(subs,{...opts,selection}); return true; },
    sendBgMessage:async m=>m.type==="CHECK_ASR_READY" ? {ready:true} : ++requests===1 ? blocked.promise : item,
    onNotifyPopup:m=>messages.push(m), onCheckSubtitleTick(){}
  });
  t.after(()=>{asr.stop(); delete global.MediaStream;delete global.FileReader;delete global.MediaRecorder;});
  await asr.start();
  for(let i=1;i<=6;i++){
    video.currentTime=i;
    video.dispatchEvent(new Event("ratechange"));
    await new Promise(r=>setImmediate(r));
  }
  assert.equal(started,7);
  assert.equal(requests,1);
  assert.match(store.status.statusMsg,/status_asr_gap/);
  blocked.resolve(item);
  await new Promise(r=>setImmediate(r));
  assert.deepEqual(store.track.subtitles.map(s=>s.startMs),[0,3000,4000,5000]);
  assert.deepEqual(messages.filter(m=>m.append).map(m=>[m.append.length,m.offset]),[[1,0],[1,1],[1,2],[1,3]]);
  asr.stop();
  assert.equal(store.asr.preview,null);
  video.dispatchEvent(new Event("playing"));
  assert.equal(started,7);
});

test("A24 unbind listeners across 30 player replacements and stop while hidden", t=>{
  const store=createContentStore();
  let video, count=0, scheduled=0;
  global.document={hidden:false,addEventListener(){}};
  global.requestAnimationFrame=()=>++scheduled;
  global.cancelAnimationFrame=()=>{};
  t.after(()=>{delete global.document;delete global.requestAnimationFrame;delete global.cancelAnimationFrame;});
  store.config.appearance.glowMode="lyric";
  store.setSubtitles([{text:"line",startMs:0,endMs:10000}]);
  const sync=createPlaybackSync({store,getVideoElement:()=>video,onRenderOverlay(){},onUpdateWordGlow(){},
    onNotifyPopup(){},onMaybeTranslateNextWindow(){}});
  for(let i=0;i<30;i++){
    video={paused:true,currentTime:0,addEventListener(){count++;},removeEventListener(){count--;}};
    sync.bindVideoEvents();
    assert.ok(count>0 && count<15);
  }
  video.paused=false;
  document.hidden=true;
  sync.startSyncTimer();
  assert.equal(scheduled,0);
  document.hidden=false;
  sync.startSyncTimer();
  assert.equal(scheduled,1);
  sync.unbindVideoEvents();
  assert.equal(count,0);
});

test("A19 US/GB controls and token provenance from the packaged dictionaries", async () => {
  const { readFileSync }=require("node:fs");
  const { gunzipSync }=require("node:zlib");
  const { createPhoneticProviderRegistry }=require("../../src/providers/phonetic/registry.js");
  const registry=createPhoneticProviderRegistry(null,{
    loadDictText:async lang=>gunzipSync(readFileSync("dist/data/ipa-"+lang+".tsv.gz")).toString(),
    allowOnlineOov:false
  });
  for (const ipaAccent of ["en-US","en-GB"]) {
    const details=[];
    const lines=["I read the whole book in 1999.", "I will read it.", "I live here.", "Live music.",
      "I love Xyzzqplm.", "ChatGPT 4K.", "Hi.", "日本語"];
    const values=await registry.get("ipa-en").fetchBatch(lines,"en",{ipaAccent,details});
    assert.match(values[0], /rɛd/);
    assert.match(values[1], ipaAccent==="en-GB" ? /riːd/ : /rid/);
    assert.match(values[2], /lɪv/);
    assert.match(values[3], /laɪv/);
    assert.match(values[4], /⟨Xyzzqplm⟩/);
    assert.ok(values[5].includes("4K") || values[5].includes("keɪ"));
    assert.ok(values[6]);
    assert.equal(values[7],"");
    assert.ok(details.every(info=>info.accent===ipaAccent));
    const sources=details.flatMap(d=>d.sources);
    console.log(ipaAccent, "sources",sources.length,"unknown",sources.filter(s=>s==="unknown").length,
      "estimates",sources.filter(s=>s==="estimate").length);
  }
});

test("A20 preserve a real Retry-After header through parsing and the retry policy", async t => {
  const fetchSpy = t.mock.method(global, "fetch", async () =>
    Response.json({message:"busy"}, {status:429, headers:{"Retry-After":"60"}}));
  await assert.rejects(safeFetchJson("mock"), {status:429, retryAfterMs:60000});
  await assert.rejects(withRetry(()=>safeFetchJson("mock")), {status:429});
  assert.equal(fetchSpy.mock.callCount(),2);
});

test("A20 concurrent reads hold a slot until the body completes", async t => {
  let active=0, peak=0;
  t.mock.method(global,"fetch",async()=>({ok:true,text:async()=>{
    active++;
    peak=Math.max(peak,active);
    await new Promise(r=>setImmediate(r));
    active--;
    return "{}";
  }}));
  await withRequestBudget(null,signal=>Promise.all(Array.from({length:9},()=>safeFetchJson("mock",{signal}))));
  assert.equal(peak,4);
  assert.equal(active,0);
});
