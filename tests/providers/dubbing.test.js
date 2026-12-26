const test = require("node:test");
const assert = require("node:assert/strict");
const { mergeDubbing, localEndpoint, speechProfile } = require("../../src/core/dubbing.js");
const { createSpeechGateway, AZURE_RPM_BUDGET } = require("../../src/features/dubbing/gateway.js");
const { speechRequest, readAudio } = require("../../src/providers/tts/registry.js");
const { expiredKeys, clipKey } = require("../../src/platform/audio-cache.js");
const { MSG } = require("../../src/core/messages.js");

const sender = { tab: { id: 7 }, frameId: 2, url: "https://www.youtube.com/watch" };
function mock(provider = "google-tts") {
  const data = { ltSettings: { targetLang: "vi" }, ltDubbing: mergeDubbing({ provider, voice: "abc", model: "test" }) };
  const api = {
    runtime: { getURL: () => "chrome-extension://test/" },
    permissions: { contains: async () => true },
    storage: {
      local: { get: async () => data },
      session: { get: async id => ({ [id]: "TEST_KEY" }) }
    }
  };
  const msg = { type: MSG.DUBBING_SYNTHESIZE, text: "Xin chào.", profile: speechProfile(data.ltDubbing,"vi"), epoch: 1 };
  const gateway = createSpeechGateway(api);
  return { api, data, msg, gateway };
}

test("TTS rejects remote local-service endpoints, credentials, unsupported paths and redirects", async t => {
  for (const raw of ["http://localhost.example.com/v1/audio/speech", "http://user@localhost/v1/audio/speech",
    "http://127.0.0.1:8000/other", "http://0.0.0.0/v1/audio/speech", "http://localhost/v1/audio/speech?token=x"]) {
    assert.throws(() => localEndpoint(raw));
  }
  const { api, gateway, msg, data } = mock("local");
  data.ltSettings.provider = "ollama";
  api.storage.session.get = async () => assert.fail("local requests must not read API keys");
  t.mock.method(global, "fetch", async (url, req) => {
    assert.equal(url, "http://127.0.0.1:8000/v1/audio/speech");
    assert.equal(req.headers.Authorization, undefined);
    assert.equal(req.redirect, "error");
    assert.equal(req.credentials, "omit");
    assert.equal(JSON.parse(req.body).input, msg.text);
    return new Response("demo", {headers:{"content-type":"audio/wav"}});
  });
  assert.equal((await gateway.handle(msg, sender)).mime, "audio/wav");
});

test("Cloud providers use fixed hosts, safe SSML and provider-specific header authentication", () => {
  const request = provider => speechRequest(mergeDubbing({ provider, voice: "voice" }), "vi-VN", "A < B & C", "SECRET");
  const google = request("google-tts");
  assert.equal(google.url, "https://texttospeech.googleapis.com/v1/text:synthesize");
  assert.equal(google.headers["X-Goog-Api-Key"], "SECRET");
  assert.equal(JSON.parse(google.body).voice.languageCode,"vi-VN");
  const azure = request("azure");
  assert.match(azure.url, /^https:\/\/southeastasia\.tts\.speech\.microsoft\.com\//);
  assert.ok(azure.body.includes("A &#60; B &#38; C"));
  assert.equal(azure.headers["Ocp-Apim-Subscription-Key"], "SECRET");
  assert.equal(request("openai").headers.Authorization, "Bearer SECRET");
  assert.equal(JSON.parse(request("elevenlabs").body).model_id, "eleven_flash_v2_5");
  for (const provider of ["google-tts","azure","openai","elevenlabs"]) {
    assert.ok(!request(provider).url.includes("SECRET"));
    assert.ok(!request(provider).body.includes("SECRET"));
  }
});

test("Gateway blocks missing access, keys, stale settings, local-only and preview from a content frame", async t => {
  const { api, gateway, msg, data } = mock();
  const spy = t.mock.method(global, "fetch", () => assert.fail("Unexpected HTTP request"));
  const call = () => gateway.handle(msg, sender);
  await assert.rejects(gateway.handle({ ...msg, type: MSG.DUBBING_TEST },sender), /dub_denied/);
  await assert.rejects(gateway.handle(msg, { ...sender, url: "https://unrelated.invalid/" }), /dub_denied/);
  await assert.rejects(gateway.handle({ ...msg, profile: "stale" }, sender), /dub_restricted/);
  await assert.rejects(gateway.handle({ ...msg, text: "a".repeat(501) }, sender), /dub_invalid/);
  data.ltSettings.provider = "ollama";
  await assert.rejects(call(), /dub_restricted/);
  data.ltSettings.allowCloudForLocal = true;
  api.permissions.contains = async () => false;
  await assert.rejects(call(), /dub_permission/);
  api.permissions.contains = async () => true;
  api.storage.session.get = async () => ({});
  await assert.rejects(call(), /dub_key_missing/);
  assert.equal(spy.mock.callCount(),0);
});

test("Bounded response parsing handles Google base64, malformed and over-budget audio and 429", async () => {
  const google = await readAudio(Response.json({audioContent:"YWJj"}),true);
  assert.equal(new TextDecoder().decode(google.bytes), "abc");
  await assert.rejects(readAudio(new Response("bad"), false), /dub_audio_error/);
  await assert.rejects(readAudio(new Response("limit", {status:429}),false),/dub_limit/);
  await assert.rejects(readAudio(new Response(new Uint8Array(3*1024**2+1),{headers:{"content-type":"audio/ogg"}}),false),/dub_audio_error/);
});

test("Aborting a stale epoch never cancels another frame or delivers the cancelled clip", async t => {
  const { gateway, msg } = mock();
  let started;
  const pending = new Promise(resolve => { started = resolve; });
  t.mock.method(global, "fetch", async (_, {signal}) => {
    started(signal);
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  });
  const work = gateway.handle(msg, sender);
  const signal = await pending;
  const abort = { type: MSG.DUBBING_ABORT, epoch: msg.epoch };
  await gateway.handle(abort, { ...sender, frameId: 3 });
  await gateway.handle({ ...abort, epoch: 0 }, sender);
  assert.equal(signal.aborted,false);
  await gateway.handle(abort,sender);
  await assert.rejects(work, e => e.name === "AbortError");
  assert.equal(signal.aborted,true);
});

test("Azure rate budget spans tabs for high-cadence dialogue", async t => {
  const { gateway, msg } = mock("azure");
  const stub = t.mock.method(global, "fetch", async () => new Response("sound",{headers:{"Content-Type":"audio/mpeg"}}));
  for (let i = 0; i < AZURE_RPM_BUDGET; i++) await gateway.handle({ ...msg, text: "text "+i }, sender);
  await assert.rejects(gateway.handle(msg,{ ...sender, tab: {id: 8} }),/dub_limit/);
  assert.equal(stub.mock.callCount(), AZURE_RPM_BUDGET);
});

test("Audio cache keys separate voice profiles and prune by TTL, size and count", async () => {
  const now = Date.now();
  const rows = Array.from({length:1001}, (_, i) => ({key:i,used:now-i,created:now,size:1024}));
  assert.deepEqual(expiredKeys(rows,50,now), [1000]);
  assert.deepEqual(expiredKeys(rows,0.5,now).slice(0,2), [512,513]);
  assert.equal(expiredKeys(rows,50,now+7*86400000).length,1001);
  assert.notEqual(await clipKey("A","text"),await clipKey("B","text"));
  assert.notEqual(await clipKey("A","text"),await clipKey("A","Text"));
});
