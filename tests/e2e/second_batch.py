"""Run after npm test. Chromium loads dist, with isolated settings and local fixtures."""
from playwright.sync_api import expect, sync_playwright
from priority_fixes import DIST, VID, WATCH, captions, player_html


def install_permission_fixture(page):
    page.evaluate("""() => {
      window.access = "deny";
      window.requests = [];
      chrome.permissions.request = async ({origins}) => {
        requests.push(origins);
        if (access === "throw") throw Error("host check failed");
        return access !== "deny";
      };
      chrome.permissions.contains = async () => access === "allow";
      window.sent = [];
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = (m, cb) => {
        sent.push(m.type);
        if (m.type === 'STORAGE_MUTATE' && window.offline) return cb(null);
        return send(m, cb);
      };
    }""")


def run(ctx):
    ctx.set_default_timeout(5500)
    errors = []
    ctx.on("weberror", lambda err: errors.append(str(err.error)))
    html = player_html()
    ctx.route("https://**/*", lambda r: r.fulfill(content_type="text/html", body=html)
              if r.request.url == WATCH or "www.bilibili.com/video/" in r.request.url else r.abort())
    worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    root = worker.url.rsplit("/", 1)[0]
    worker.evaluate("""() => {
      const save = chrome.storage.local.set.bind(chrome.storage.local);
      chrome.storage.local.set = async data => {
        if (self.quota) throw Error("QUOTA_BYTES quota exceeded");
        return save(data);
      };
      const original = self.fetch;
      self.google = [];
      self.fetch = async (url, opts) => {
        if (url.startsWith("chrome-extension:")) return original(url, opts);
        const u = new URL(url);
        const tl = u.searchParams.get("tl");
        if (u.hostname === "clients5.google.com") {
          const lines = new URLSearchParams(opts.body).getAll("q");
          google.push([tl, lines.length]);
          return Response.json(lines.map(s=>tl+" "+s));
        }
        if (u.hostname !== "translate.googleapis.com") throw Error("unexpected network call");
        const text = u.searchParams.get("q");
        google.push([tl, 1]);
        if (self.delay === text) await new Promise(resolve => { self.release = resolve; });
        const result = [[[tl+" "+text, text, null, "reading"]], null, "en"];
        result[13] = [[["This is a complete sample sentence."]]];
        return Response.json(result);
      };
    }""")
    opt = ctx.new_page()
    opt.goto(root + "/options.html")
    opt.evaluate("""() => chrome.storage.local.set({
        ltSettings:{enabled:true,uiLang:'en',provider:'google',targetLang:'vi',mergeShortSubs:false},
        ltAppearance:{showOrig:true,showTrans:false,showPhonetic:false,glowV2Migrated:true}
    })""")
    opt.reload()
    opt.wait_for_function("document.querySelector('#opt-ui-lang').value === 'en'")
    install_permission_fixture(opt)

    def stored():
        return opt.evaluate("() => chrome.storage.local.get(null)")

    def read_toast(text):
        opt.wait_for_function("text => document.querySelector('#toast.show')?.textContent.includes(text)", arg=text)

    def patch(fields):
        opt.evaluate("""async patch => chrome.storage.local.set({
          ltSettings:{...(await chrome.storage.local.get('ltSettings')).ltSettings,...patch}
        })""", fields)

    opt.locator("#opt-sponsorblock").select_option("true")
    read_toast("denied")
    assert not stored()["ltSettings"].get("enableSponsorBlock")
    opt.locator("#opt-fallback-provider").select_option("microsoft")
    opt.wait_for_function("document.querySelector('#opt-fallback-provider').value === 'auto'")
    opt.locator('[data-tab="providers"]').click()
    opt.locator("#pv-provider").select_option("microsoft")
    opt.locator("#btn-save-providers").click()
    assert opt.locator("#pv-unsaved-badge").is_visible()
    assert opt.evaluate("requests.at(-1)") == ["https://www.bing.com/*"]
    assert stored()["ltSettings"]["provider"] == "google"
    opt.evaluate("access='throw'")
    opt.locator("#btn-test-provider").click()
    read_toast("verify")
    opt.evaluate("access='partial'")
    opt.locator("#btn-test-provider").click()
    read_toast("denied")
    assert "TEST_TRANSLATE" not in opt.evaluate("sent")
    opt.evaluate("access='allow'")
    opt.locator("#btn-save-providers").click()
    opt.locator("#pv-unsaved-badge").wait_for(state="hidden")
    assert stored()["ltSettings"]["provider"] == "microsoft"
    denied = opt.evaluate("""async () => {
        const send = m => chrome.runtime.sendMessage(m);
        return Promise.all([
          send({type:'CHECK_ASR_READY'}), send({type:'FETCH_LRCLIB_LYRICS',videoId:'video'}),
          send({type:'TEST_TRANSLATE',settings:{provider:'microsoft'}}),
          send({type:'TRANSLATE_BATCH',sourceLang:'en',targetLang:'vi',texts:['test']})
        ]);
    }""")
    assert all("permission" in r.get("error", "").lower() for r in denied), denied
    assert not worker.evaluate("google.length")
    patch(dict(provider="google"))
    page = ctx.new_page()
    page.goto(WATCH)
    page.wait_for_function("document.querySelector('video').readyState >= 1")
    tid = opt.evaluate("async url => (await chrome.tabs.query({url}))[0].id", WATCH)
    popup = ctx.new_page()
    popup.goto(root + f"/popup.html?floating=1&tabId={tid}")
    popup.wait_for_timeout(300)
    install_permission_fixture(popup)
    popup.evaluate("""() => {
      const send = chrome.tabs.sendMessage.bind(chrome.tabs);
      chrome.tabs.sendMessage = (tab, m, ...args) => { sent.push(m.type); return send(tab,m,...args); };
    }""")
    popup.locator("#translator-select").select_option("microsoft")
    popup.wait_for_function("document.querySelector('#translator-select').value==='google'")
    popup.locator("#btn-ai-asr").click()
    popup.locator("#btn-lyrics").click()
    popup.locator("#btn-lrc-search").click()
    popup.locator("#lrc-query").press("Enter")
    popup.wait_for_timeout(120)
    assert not set(popup.evaluate("sent")) & {"LOAD_LRCLIB", "TOGGLE_AI_ASR", "STORAGE_MUTATE"}
    assert len(popup.evaluate("requests")) == 5
    popup.close()
    print("A13 denial, exception, partial grant, grant and revocation passed")

    opt.locator("#pv-ollama-model").fill("draft-model")
    worker.evaluate("self.quota=true")
    opt.locator("#btn-save-providers").click()
    read_toast("Storage is full")
    assert opt.locator("#pv-unsaved-badge").is_visible()
    assert "ollamaModel" not in stored()["ltSettings"] or stored()["ltSettings"]["ollamaModel"] != "draft-model"
    opt.evaluate("offline=true")
    opt.locator("#btn-save-providers").click()
    read_toast("Lost connection")
    assert opt.locator("#pv-ollama-model").input_value() == "draft-model"
    worker.evaluate("self.quota=false")
    opt.evaluate("offline=false")
    opt.locator("#btn-save-providers").click()
    opt.locator("#pv-unsaved-badge").wait_for(state="hidden")
    assert stored()["ltSettings"]["ollamaModel"] == "draft-model"
    captions(page, "hello")
    page.locator(".lt-overlay-orig .lt-word").first.click()
    star = page.locator("#lt-dict-popup .lt-popup-actions button").first
    star.wait_for()
    worker.evaluate("self.quota=true")
    star.click()
    page.locator("#lt-dict-popup [role=status]").get_by_text("Storage is full").wait_for()
    assert star.text_content() == "☆" and not stored().get("ltSavedWords")
    worker.evaluate("self.quota=false")
    star.click()
    page.locator("#lt-dict-popup").get_by_text("★").wait_for()
    assert stored()["ltSavedWords"][0]["word"] == "hello"
    print("A15 save acknowledgements, quota, disconnect, draft and retry passed")
    page.close()

    def layers(trans, phonetic, orig=True):
        opt.evaluate("""a => chrome.storage.local.set({ltAppearance:{...a,glowV2Migrated:true}})""",
                     dict(showOrig=orig, showTrans=trans, showPhonetic=phonetic))

    def expect_translation(tab, text):
        expect(tab.locator(".lt-overlay-trans")).to_have_text(text)

    patch(dict(provider="google", fallbackProvider="none", targetLang="vi"))
    layers(True, False)
    worker.evaluate("self.google=[]")
    page = ctx.new_page()
    page.goto(WATCH)
    page.wait_for_function("document.querySelector('video').readyState >= 1")
    tid = opt.evaluate("async url => (await chrome.tabs.query({url}))[0].id", WATCH)

    def send(kind="GET_STATE", **params):
        return opt.evaluate("([id,msg]) => chrome.tabs.sendMessage(id,msg,{frameId:0})",
                            [tid, dict(type=kind, **params)])

    captions(page, "The morning")
    expect_translation(page, "vi The morning 0.")
    page.wait_for_timeout(250)
    assert sorted(worker.evaluate("google")) == [["vi", 3], ["vi", 5]], worker.evaluate("google")
    send("RETRANSLATE")
    expect_translation(page, "vi The morning 0.")
    page.wait_for_timeout(250)
    assert sorted(worker.evaluate("google")) == [["vi", 3]] * 2 + [["vi", 5]] * 2
    page.evaluate("document.querySelector('video').currentTime = 18")
    expect_translation(page, "vi The morning 6.")
    assert len(worker.evaluate("google")) == 4
    print("A06 fresh track, intentional refresh, seek and POST sizes passed")

    worker.evaluate("self.quota=true")
    assert not send("SHIFT_SUB_OFFSET", deltaMs=500)["success"]
    assert send()["lrcOffsetMs"] == 0 and not stored().get("ltLyricsOffsets")
    worker.evaluate("self.quota=false")
    assert send("SHIFT_SUB_OFFSET", deltaMs=500)["lrcOffsetMs"] == 500
    assert stored()["ltLyricsOffsets"][VID] == 500
    assert send("SHIFT_SUB_OFFSET", reset=True)["lrcOffsetMs"] == 0
    print("A15 offset write failure, retry and reset passed")

    layers(False, True, False)
    page.locator(".lt-overlay-phonetic").wait_for()
    assert len(worker.evaluate("google")) == 4
    captions(page, "We will record a live show")
    expect(page.locator(".lt-overlay-phonetic")).to_contain_text("ɪ")
    assert not page.locator(".lt-overlay-trans").count()
    assert len(worker.evaluate("google")) == 4
    assert not any(s.get("trans") for s in send()["subtitles"])
    patch(dict(provider="microsoft"))
    layers(True, True)
    page.locator(".lt-overlay-phonetic").wait_for()
    page.wait_for_timeout(200)
    state = send()
    assert all(s.get("phonetic") and not s.get("trans") for s in state["subtitles"]), state["subtitles"][0]
    assert state["statusIsError"]
    page.close()
    print("A07 IPA-only with local dictionary, translation failure and layer changes passed")

    patch(dict(provider="google"))
    layers(True, False)
    page = ctx.new_page()
    page.goto(WATCH)
    page.wait_for_function("document.querySelector('video').readyState >= 1")
    tid = opt.evaluate("async url => (await chrome.tabs.query({url}))[0].id", WATCH)
    events = [dict(tStartMs=i * 1000, dDurationMs=900, segs=[dict(utf8=f"Seek sample {i}.")]) for i in range(52)]
    page.evaluate("m => postMessage(m, location.origin)", dict(
        type="LT_TIMEDTEXT_DATA", videoId=VID, lang="en", data=dict(events=events)))
    expect_translation(page, "vi Seek sample 0.")
    assert not send()["subtitles"][44].get("trans")
    page.evaluate("document.querySelector('video').currentTime = 44.1")
    expect_translation(page, "vi Seek sample 44.")
    page.close()
    print("A06 seeking beyond the first 32 lines passed")

    bili = ctx.new_page()
    bili.goto("https://www.bilibili.com/video/BV1xx411c7mD")
    bili.evaluate("""() => {
        const wrap = document.createElement("div");
        wrap.className = "bpx-player-subtitle-wrap";
        const text = document.createElement("span");
        text.className = "bpx-player-subtitle-panel-text";
        text.textContent = "Hello there.";
        wrap.appendChild(text);
        document.querySelector("#movie_player").appendChild(wrap);
    }""")
    line = bili.locator(".bpx-player-subtitle-panel-text")

    def show(text):
        line.evaluate("(node, value) => node.textContent=value", text)

    expect_translation(bili, "vi Hello there.")
    patch(dict(targetLang="fr"))
    expect_translation(bili, "fr Hello there.")
    show("Another line.")
    expect_translation(bili, "fr Another line.")
    show("Hello there.")
    expect_translation(bili, "fr Hello there.")
    worker.evaluate("self.delay='Wait for me.'")
    show("Wait for me.")
    bili.wait_for_timeout(200)
    assert worker.evaluate("typeof self.release === 'function'")
    worker.evaluate("self.delay=null")
    patch(dict(targetLang="vi"))
    expect_translation(bili, "vi Wait for me.")
    worker.evaluate("self.release()")
    bili.wait_for_timeout(200)
    expect_translation(bili, "vi Wait for me.")
    bili.evaluate("""() => postMessage({
      type:'DT_BILI_JSON',data:{body:[{from:0,to:4,content:'Hello there.'}]}
    }, location.origin)""")
    expect_translation(bili, "vi Hello there.")
    patch(dict(targetLang="fr"))
    expect_translation(bili, "fr Hello there.")
    worker.evaluate("self.delay='Late timeline.'; self.release=null")
    bili.evaluate("""() => postMessage({
      type:'DT_BILI_JSON',data:{body:[{from:0,to:4,content:'Late timeline.'}]}
    }, location.origin)""")
    expect(bili.locator(".lt-overlay-orig")).to_have_text("Late timeline.")
    bili.wait_for_timeout(200)
    assert worker.evaluate("typeof self.release === 'function'")
    worker.evaluate("self.delay=null")
    patch(dict(targetLang="vi"))
    expect_translation(bili, "vi Late timeline.")
    worker.evaluate("self.release()")
    bili.wait_for_timeout(200)
    expect_translation(bili, "vi Late timeline.")
    print("A10 Bilibili paused DOM, A-B-A, late DOM and JSON responses and target change passed")
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw:
        context = pw.chromium.launch_persistent_context("", headless=True, channel="chromium", args=[
            f"--disable-extensions-except={DIST}", f"--load-extension={DIST}",
            "--autoplay-policy=no-user-gesture-required", "--host-resolver-rules=MAP * ~NOTFOUND"
        ])
        try:
            print(context.browser.version)
            run(context)
        finally:
            context.close()
