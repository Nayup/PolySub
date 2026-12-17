"""Reproducible Chromium CPU sample. Run against the installed production dist."""
from math import ceil
from statistics import median
from priority_fixes import DIST, WATCH, VID, player_html, sync_playwright


def run(ctx):
    ctx.route("https://**/*", lambda r: r.fulfill(content_type="text/html", body=player_html())
              if r.request.url == WATCH else r.abort())
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    opts = ctx.new_page()
    opts.goto(sw.url.rsplit("/", 1)[0] + "/options.html")
    opts.evaluate("()=>chrome.storage.local.set({ltAppearance:{showOrig:true,showTrans:false}})")
    p = ctx.new_page()
    p.goto(WATCH)
    p.wait_for_function("document.querySelector('video').readyState >= 2")
    tab = opts.evaluate("async url => (await chrome.tabs.query({url}))[0].id", WATCH)
    def send(msg):
        return opts.evaluate("([id,msg])=>chrome.tabs.sendMessage(id,msg,{frameId:0})", [tab, msg])
    def load(text):
        assert send(dict(type="LOAD_CUSTOM_SUBS", rawText=text, sourceLang="en"))["success"]
    load("1\n00:00:00,000 --> 00:00:03,000\n"+" ".join(["hello"]*42))
    cdp = ctx.new_cdp_session(p)
    cdp.send("Performance.enable")
    def task():
        return next(i["value"] for i in cdp.send("Performance.getMetrics")["metrics"] if i["name"] == "TaskDuration")
    for rate in (1, 4):
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": rate})
        for mode in ("none", "ripple"):
            opts.evaluate("""glowMode=>chrome.storage.local.set({ltAppearance:{
                 glowMode,showOrig:true,showTrans:false,glowV2Migrated:true}})""", mode)
            p.locator(".lt-overlay-orig .lt-word").nth(41).wait_for(state="attached", timeout=4000)
            samples = []
            for _ in range(5):
                p.evaluate("()=>{window.v=document.querySelector('video'); v.currentTime=0}")
                p.wait_for_function("!v.seeking")
                start = task()
                p.evaluate("()=>v.play()")
                p.wait_for_function("v.currentTime>=1.7")
                p.evaluate("()=>v.pause()")
                samples.append(round((task()-start)*1000, 1))
            print(rate, mode, "TaskDuration ms median/p95", median(samples), sorted(samples)[ceil(.95*len(samples))-1])
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
    for n in (100, 2000, 10000):
        def ts(i):
            return f"{i//3600:02}:{i//60%60:02}:{i%60:02},000"
        load("\n\n".join(f"{i+1}\n{ts(i)} --> {ts(i+1)}\nSample {i}" for i in range(n)))
        cdp.send("HeapProfiler.collectGarbage")
        stats = opts.evaluate("""async id=>{const s=await chrome.tabs.sendMessage(id,{type:'GET_STATE'},{frameId:0});
            return [s.subtitles.length,new Blob([JSON.stringify(s)]).size]}""", tab)
        assert stats[0] == n
        print("cues / snapshot bytes / JS heap bytes", *stats, cdp.send("Runtime.getHeapUsage")["usedSize"])
    opts.bring_to_front()
    opts.locator('[data-tab="vocab"]').click()
    for n in (100, 5000):
        opts.evaluate("""n=>chrome.storage.local.set({ltSavedWords:Array.from({length:n},
            (_,i)=>({word:'test'+i,savedAt:Date.now()+i}))})""", n)
        opts.wait_for_function("n=>document.querySelector('#vocab-count').textContent.startsWith(n+' ')", arg=n)
        print("vocab / descendants", n, opts.locator("#vocab-list *").count())
        assert opts.locator(".vocab-item").count()<=50
        opts.locator("#vocab-search").fill("test"+str(n-1))
        opts.get_by_text("test"+str(n-1), exact=True).wait_for()
        opts.locator("#vocab-search").fill("")


if __name__ == "__main__":
    with sync_playwright() as pw:
        with pw.chromium.launch_persistent_context("", headless=True, channel="chromium", args=[
            f"--disable-extensions-except={DIST}", f"--load-extension={DIST}",
            "--autoplay-policy=no-user-gesture-required", "--host-resolver-rules=MAP * ~NOTFOUND"
        ]) as context:
            print(context.browser.version)
            run(context)
