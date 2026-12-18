"""Real MediaRecorder with synthetic audio. Whisper responses and permissions are fixtures."""
import base64
import io
import math
import wave
from priority_fixes import DIST, WATCH, player_html, sync_playwright


def run(ctx):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setparams((1, 1, 8000, 0, "NONE", ""))
        wav.writeframes(bytes(128 + round(68 * math.sin(i * 2*math.pi*440/8000)) for i in range(8000)) * 60)
    html = player_html()
    html = html[:html.index("base64,")+7] + base64.b64encode(buf.getvalue()).decode() + html[html.index('"></video>'):]
    ctx.route("https://**/*", lambda r: r.fulfill(content_type="text/html", body=html) if r.request.url == WATCH else r.abort())
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    sw.evaluate("""()=>{
      chrome.permissions.contains=async()=>true;
      self.fetch=async (url, opts)=>{
        if(!url.startsWith("http://localhost:8000/")) throw Error("blocked");
        const file=opts.body.get("file");
        if(delay===0)self.saved.push(Array.from(new Uint8Array(await file.arrayBuffer())));
        const n=calls.push([performance.now(),file.size]);
        const latency=delay;
        await new Promise(r=>setTimeout(r,latency));
        return Response.json({segments:[{text:"part "+n,start:0,end:5}]});
      };
    }""")
    opts = ctx.new_page()
    opts.goto(sw.url.rsplit("/", 1)[0] + "/options.html")
    opts.evaluate("""()=>chrome.storage.local.set({ltAppearance:{showOrig:true,showTrans:false},
         ltSettings:{enabled:true,whisperMode:'local',whisperLang:'en'}})""")
    p = ctx.new_page()
    p.goto(WATCH)
    p.wait_for_function("(window.v=document.querySelector('video')).readyState>=2")
    tab = opts.evaluate("async url => (await chrome.tabs.query({url}))[0].id", WATCH)

    def send(kind="GET_STATE"):
        return opts.evaluate("([id,type])=>chrome.tabs.sendMessage(id,{type},{frameId:0})", [tab,kind])

    def wait_for(condition, timeout=6000):
        from time import monotonic
        until = monotonic()+timeout/1000
        while monotonic() < until:
            if opts.evaluate("s=>"+condition,send()):
                return
            opts.wait_for_timeout(100)
        raise AssertionError((condition,send(),sw.evaluate("calls")))

    for rate in (.5, 1, 2):
        for delay in (0, 2000, 8000):
            sw.evaluate("d=>{self.calls=[];self.saved=[];self.delay=d}",delay)
            p.evaluate("rate=>{v.pause();v.currentTime=0;v.playbackRate=rate}",rate)
            p.wait_for_function("!v.seeking")
            send("TOGGLE_AI_ASR")
            wait_for("s.aiAsrActive")
            assert not send()["subtitles"], send()["subtitles"]
            p.evaluate("()=>v.play()")
            # Two independent WebM streams, including a final partial chunk on pause.
            p.wait_for_function("rate=>v.currentTime>6*rate",arg=rate)
            p.evaluate("()=>v.pause()")
            wait_for("s.subtitles.length>=2", max(6000, delay*2+3000))
            subs = send()["subtitles"]
            calls = sw.evaluate("calls")
            assert len(calls)==2 and min(c[1] for c in calls)>1000, (calls,subs,send()["statusMsg"])
            assert [s["text"] for s in subs]==["part 1","part 2"], subs
            assert abs(subs[0]["endMs"] - subs[0]["startMs"] - 4800*rate) < 450*rate, subs
            gap = subs[1]["startMs"]-subs[0]["endMs"]
            assert 0 <= gap < 100, subs
            if delay == 0:
                decoded=opts.evaluate("""async files=>{
                  const ctx=new OfflineAudioContext(1,1,48000);
                  return await Promise.all(files.map(async f=>{
                    const data=await ctx.decodeAudioData(new Uint8Array(f).buffer);
                    const samples=data.getChannelData(0);
                    const first=samples.findIndex(x=>Math.abs(x)>0.01);
                    let last=samples.length-1;
                    while(last>=0&&Math.abs(samples[last])<=0.01)last--;
                    return [data.duration,first/48,(samples.length-1-last)/48];
                  }))
                }""",sw.evaluate('saved'))
                print("Decoded [duration s, leading/trailing quiet ms]", decoded,
                      "media ms", [(i["startMs"],i["endMs"]) for i in subs])
                assert all(0<=part[1] and part[0]>0 for part in decoded)
            print("rate",rate,"delay",delay,"boundary gap ms",gap,"bytes", [c[1] for c in calls])
            send("TOGGLE_AI_ASR")
            wait_for("!s.aiAsrActive")
    sw.evaluate("()=>{self.calls=[];self.delay=0}")
    send("TOGGLE_AI_ASR")
    wait_for("s.aiAsrActive")
    p.evaluate("()=>v.play()")
    p.wait_for_function("v.currentTime>13")
    p.evaluate("()=>v.currentTime=25")
    p.wait_for_function("v.currentTime>27")
    p.evaluate("()=>v.pause()")
    wait_for("s.subtitles.length===1")
    assert send()["subtitles"][0]["startMs"]>=24900
    send("TOGGLE_AI_ASR")
    print("seek discarded partial audio")


if __name__ == "__main__":
    with sync_playwright() as pw:
        with pw.chromium.launch_persistent_context("", headless=True, channel="chromium", args=[
            f"--disable-extensions-except={DIST}", f"--load-extension={DIST}", "--mute-audio",
            # Isolate the synthetic media clock from the host audio device.
            # MediaRecorder still captures the video element's real stream.
            "--disable-audio-output",
            "--autoplay-policy=no-user-gesture-required", "--host-resolver-rules=MAP * ~NOTFOUND"
        ]) as context:
            run(context)
