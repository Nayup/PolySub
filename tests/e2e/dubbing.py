"""Timed captions and real video/Web Audio playback against an offline speech service."""
import base64
import io
import math
import os
import wave
from pathlib import Path
from priority_fixes import DIST, WATCH, player_html, sync_playwright, expect


def run(ctx):
    errors = []
    ctx.on("page", lambda p: p.on("pageerror", lambda error: errors.append(str(error))))
    html = player_html()
    ctx.route("https://**/*", lambda r: r.fulfill(content_type="text/html", body=html)
              if r.request.url == WATCH else r.abort())
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    root = sw.url.rsplit("/", 1)[0]
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setparams((1, 1, 8000, 0, "NONE", ""))
        wav.writeframes(bytes(128 + round(24 * math.sin(i*2*math.pi*220/8000)) for i in range(16000)))
    sw.evaluate("""b64 => {
      self.calls = [];
      chrome.permissions.contains = async () => true;
      self.fetch = async (url, opts) => {
        if (url.startsWith("https://clients5.google.com/")) {
          return Response.json(new URLSearchParams(opts.body).getAll("q").map(s => "Dịch " + s));
        }
        if (url.startsWith("https://translate.googleapis.com/")) {
          return Response.json([[["Dịch " + new URL(url).searchParams.get("q")]]]);
        }
        if (url === "http://127.0.0.1:8000/v1/models") return Response.json({data:[]});
        if (url !== "http://127.0.0.1:8000/v1/audio/speech") throw Error("unexpected url: "+url);
        const body = JSON.parse(opts.body);
        self.calls.push(body.input);
        self.voiceCalls = self.voiceCalls || [];
        self.voiceCalls.push({ voice: body.voice, input: body.input });
        if (self.refuse) return new Response("",{status:429});
        return new Response(Uint8Array.from(atob(b64), c => c.charCodeAt(0)), {headers:{"Content-Type":"audio/wav"}});
      };
    }""", base64.b64encode(buf.getvalue()).decode())
    opts = ctx.new_page()
    opts.goto(root + "/options.html#dubbing")
    opts.evaluate("""async () => {
      chrome.permissions.request = chrome.permissions.contains = async () => true;
      await chrome.storage.local.set({ltSettings:{enabled:true,targetLang:"vi"},
        ltAppearance:{showOrig:true,showTrans:false,showPhonetic:false,appearanceVersion:3}});
    }""")
    opts.locator("#tts-provider").select_option("local")
    opts.locator("#tts-model").fill("demo")
    opts.locator("#tts-voice").fill("sample")
    opts.locator("#tts-save").click()
    expect(opts.locator("#tts-health")).to_be_enabled()
    opts.locator("#tts-health").click()
    expect(opts.locator("#tts-result")).to_have_text("Đã kết nối")

    p = ctx.new_page()
    p.goto(WATCH)
    p.wait_for_function("(window.v=document.querySelector('video')).readyState>=2")
    tab = opts.evaluate("async url => (await chrome.tabs.query({url}))[0].id", WATCH)

    def send(kind="GET_STATE", **kw):
        return opts.evaluate("([id,msg])=>chrome.tabs.sendMessage(id,msg,{frameId:0})", [tab,dict(type=kind,**kw)])

    raw = "\n\n".join(f"{i+1}\n00:00:{i*4:02d},000 --> 00:00:{i*4+3:02d},900\nCâu số {i}." for i in range(10))
    assert send("LOAD_CUSTOM_SUBS",rawText=raw,sourceLang="vi")["success"]
    p.evaluate("()=>{v.muted=false;v.volume=.8}")
    assert not send()["dubbing"]["enabled"]
    pop = ctx.new_page()
    pop.set_viewport_size(dict(width=425,height=590))
    pop.goto(root+f"/popup.html?tabId={tab}")
    pop.evaluate("()=>{chrome.permissions.request=chrome.permissions.contains=async()=>true}")
    pop.locator("#btn-dubbing").click()
    expect(pop.locator("#dub-toggle")).to_be_enabled()
    pop.locator("#dub-mode").select_option("replace")
    expect(pop.locator("#dub-replace-info")).to_be_visible()
    pop.locator("#dub-toggle").click()
    expect(pop.locator("#dub-toggle")).to_have_attribute("aria-pressed","true")
    assert not sw.evaluate("calls.length")
    p.evaluate("()=>v.play()")
    try:
        p.wait_for_function("v.volume===0", timeout=3200)
    except Exception:
        print(send()["dubbing"], sw.evaluate("calls"), errors)
        raise
    if os.getenv("POLYSUB_SCREEN_DIR"):
        path = Path(os.environ["POLYSUB_SCREEN_DIR"])
        pop.screenshot(path=str(path/"dub-popup.png"))
        opts.screenshot(path=str(path/"dub-options.png"), full_page=True)
    pop.locator("#dub-volume").press("ArrowLeft")
    expect(pop.locator("#val-dub-volume")).to_have_text("95%")
    p.wait_for_timeout(120)
    assert p.evaluate("v.volume===0")
    p.evaluate("()=>v.pause()")
    p.wait_for_function("v.volume===.8")
    p.evaluate("()=>v.play()")
    p.wait_for_function("v.volume===0")
    p.evaluate("()=>{v.volume=.6}")
    p.wait_for_timeout(180)
    assert p.evaluate("v.volume===.6")
    p.evaluate("()=>{v.currentTime=4}")
    p.wait_for_function("!v.seeking && v.volume===0")
    p.evaluate("()=>{v.muted=true}")
    p.wait_for_function("v.volume===.6 && v.muted")
    p.evaluate("()=>{v.pause();v.muted=false;v.currentTime=0}")
    p.wait_for_function("!v.seeking")
    pop.locator("#dub-toggle").click()
    expect(pop.locator("#dub-toggle")).to_have_attribute("aria-pressed","false")
    assert sw.evaluate("calls.filter(t=>t==='Câu số 0.').length") == 1
    pop.locator("#dub-toggle").click()
    expect(pop.locator("#dub-toggle")).to_have_attribute("aria-pressed","true")
    p.evaluate("()=>v.play()")
    p.wait_for_function("v.volume===0")
    assert sw.evaluate("calls.filter(t=>t==='Câu số 0.').length") == 1
    sw.evaluate("self.refuse=true")
    p.evaluate("()=>{v.currentTime=36}")
    expect(pop.locator("#dub-status")).to_contain_text("giới hạn")
    assert p.evaluate("v.volume===.6")
    pop.locator("#dub-toggle").click()
    assert not send()["dubbing"]["enabled"]
    p.evaluate("()=>{v.pause();v.currentTime=0}")
    p.wait_for_function("!v.seeking")
    # A hidden translation line still has to feed speech, including after a large seek.
    sw.evaluate("self.refuse=false")
    raw = "\n\n".join(f"{i+1}\n00:00:{i:02d},000 --> 00:00:{i:02d},990\nTest {i}." for i in range(55))
    assert send("LOAD_CUSTOM_SUBS",rawText=raw,sourceLang="en")["success"]
    assert not send()["subtitles"][0]["trans"]
    pop.locator("#dub-toggle").click()
    expect(pop.locator("#dub-toggle")).to_have_attribute("aria-pressed","true")
    p.evaluate("()=>{v.currentTime=40}")
    p.wait_for_function("!v.seeking")
    for _ in range(60):
        state = send()
        if state["subtitles"][40]["trans"]:
            break
        opts.wait_for_timeout(50)
    assert state["subtitles"][40]["trans"] == "Dịch Test 40.", state["subtitles"][40]
    assert not opts.evaluate("async()=> (await chrome.storage.local.get('ltAppearance')).ltAppearance.showTrans")
    assert opts.evaluate("()=>chrome.runtime.sendMessage({type:'CLEAR_CACHE'})")["success"]
    assert sw.evaluate("""async()=>new Promise(resolve=>{
      const r=indexedDB.open("PolySubAudioCacheV1");
      r.onsuccess=()=>{const tx=r.result.transaction("clips");
        const c=tx.objectStore("clips").count(); c.onsuccess=()=>resolve(c.result)};
    })""") == 0
    # Multi-speaker voice cast separates characters and supports live role badge override in Popup.
    pop.locator("#dub-toggle").click()
    expect(pop.locator("#dub-toggle")).to_have_attribute("aria-pressed","false")
    opts.locator("#tts-speakerMode").select_option("auto")
    expect(opts.locator("#tts-cast-row")).to_be_visible()
    opts.locator("#tts-voiceM1").fill("voice-male-1")
    opts.locator("#tts-voiceF1").fill("voice-female-1")
    opts.locator("#tts-voiceM2").fill("voice-male-2")
    opts.locator("#tts-save").click()
    expect(opts.locator("#tts-result")).to_have_text("Đã lưu cài đặt!")
    sw.evaluate("self.voiceCalls=[]")
    vtt_dialogue = (
        "WEBVTT\n\n"
        "00:00:00.000 --> 00:00:03.500\n<v John>Xin chào Sarah.</v>\n\n"
        "00:00:04.000 --> 00:00:07.500\n<v.female Sarah>Chào buổi sáng John.</v>"
    )
    assert send("LOAD_CUSTOM_SUBS", rawText=vtt_dialogue, sourceLang="vi")["success"]
    p.evaluate("()=>{v.pause();v.currentTime=0}")
    p.wait_for_function("!v.seeking")
    pop.locator("[data-close='dubbing']").click()
    chips = pop.locator(".lt-role-chip")
    expect(chips.nth(0)).to_have_text("Nam 1")
    expect(chips.nth(1)).to_have_text("Nữ 1")
    pop.locator("#btn-dubbing").click()
    pop.locator("#dub-toggle").click()
    expect(pop.locator("#dub-toggle")).to_have_attribute("aria-pressed","true")
    p.evaluate("()=>v.play()")
    p.wait_for_function("v.volume===0", timeout=3200)
    for _ in range(40):
        vc = sw.evaluate("self.voiceCalls")
        if len(vc) >= 2:
            break
        opts.wait_for_timeout(60)
    vc = sw.evaluate("self.voiceCalls")
    assert any(c["voice"] == "voice-male-1" and "Xin chào Sarah." in c["input"] for c in vc), vc
    assert any(c["voice"] == "voice-female-1" and "Chào buổi sáng John." in c["input"] for c in vc), vc
    p.evaluate("()=>v.pause()")
    pop.locator("[data-close='dubbing']").click()
    chips.nth(0).click()
    expect(chips.nth(0)).to_have_text("Nữ 1")
    pop.locator("#btn-dubbing").click()
    # Granting another provider must not send current captions there.
    opts.locator("#tts-provider").select_option("azure")
    opts.locator("#tts-key").fill("demo-key")
    opts.locator("#tts-save").click()
    expect(pop.locator("#dub-toggle")).to_have_attribute("aria-pressed","false")
    assert opts.evaluate("async()=> (await chrome.storage.session.get('ttsKey:azure'))['ttsKey:azure']") == "demo-key"
    assert "demo-key" not in str(opts.evaluate("()=>chrome.storage.local.get(null)"))
    opts.locator("#tts-forget").check()
    opts.locator("#tts-save").click()
    expect(opts.locator("#tts-result")).to_have_text("Đã xóa khóa.")
    assert not opts.evaluate("()=>chrome.storage.session.get('ttsKey:azure')")
    assert not errors, errors
    print("PASS: voice setup, per-frame toggle, pause/resume, seek, mute, manual volume, cache, 429 recovery")


if __name__ == "__main__":
    with sync_playwright() as pw:
        context = pw.chromium.launch_persistent_context("", headless=True, channel="chromium", args=[
            f"--disable-extensions-except={DIST}", f"--load-extension={DIST}",
            "--autoplay-policy=no-user-gesture-required", "--host-resolver-rules=MAP * ~NOTFOUND"
        ])
        try:
            run(context)
        finally:
            context.close()
