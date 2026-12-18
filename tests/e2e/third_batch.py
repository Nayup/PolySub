"""Run after npm test. Isolated Chromium, no live providers or saved downloads."""
from playwright.sync_api import expect, sync_playwright
from priority_fixes import DIST, WATCH, player_html


def run(ctx):
    errors = []
    ctx.set_default_timeout(6000)
    ctx.on("weberror", lambda error: errors.append(str(error.error)))
    html = player_html()
    ctx.route("https://**/*", lambda r: r.fulfill(content_type="text/html", body=html)
              if r.request.url == WATCH else r.abort())
    worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    root = worker.url.rsplit("/", 1)[0]
    worker.evaluate("""() => {
      self.calls = [];
      self.fetch = async (url, opts) => {
        const u = new URL(url);
        if (u.hostname === "clients5.google.com") {
          const rows = new URLSearchParams(opts.body).getAll("q");
          calls.push(rows);
          return Response.json(rows.map(s => s === "Waiting" ? {} : "Done " + s));
        }
        if (u.hostname !== "translate.googleapis.com") throw Error("Unexpected network");
        const text = u.searchParams.get("q");
        calls.push([text]);
        return Response.json([[["Done " + text, text]]]);
      };
    }""")
    opt = ctx.new_page()
    opt.goto(root + "/options.html")
    opt.evaluate("""() => chrome.storage.local.set({
      ltSettings: {enabled:true, provider:'google', uiLang:'en', targetLang:'vi', fallbackProvider:'none'},
      ltAppearance: {showOrig:true, showTrans:true, showPhonetic:false, glowV2Migrated:true}
    })""")
    opt.reload()
    page = ctx.new_page()
    page.goto(WATCH)
    page.wait_for_function("document.querySelector('video').readyState >= 1")
    tid = opt.evaluate("async url => (await chrome.tabs.query({url}))[0].id", WATCH)

    def send(kind="GET_STATE", **params):
        return opt.evaluate("([id,msg]) => chrome.tabs.sendMessage(id,msg,{frameId:0})",
                            [tid, dict(type=kind, **params)])

    popup = ctx.new_page()
    popup.goto(root + f"/popup.html?floating=1&tabId={tid}")
    popup.wait_for_function("document.querySelector('#translator-select').value === 'google'")
    expect(opt.locator("#pv-provider option")).to_have_count(7)
    expect(popup.locator("#translator-select option")).to_have_count(7)
    popup.wait_for_timeout(250)

    # Delay messages until both forms have made edits based on the same old settings.
    for form in [opt, popup]:
        form.evaluate("""() => {
          const send = chrome.runtime.sendMessage.bind(chrome.runtime);
          window.pending = [];
          chrome.runtime.sendMessage = (msg,...args) => {
            if (msg.type==='STORAGE_MUTATE' && msg.key==='ltAppearance') {
              pending.push([msg.payload, () => send(msg,...args)]);
              return;
            }
            return send(msg,...args);
          }
        }""")

    def change(form, selector, value):
        form.locator(selector).evaluate("""(node, value) => {
            node.value = value;
            node.dispatchEvent(new Event('change',{bubbles:true}));
        }""", value)
        return form.evaluate("pending.map(([patch])=>patch)")

    assert change(opt, "#ap-orig-size", "36") == [dict(origSize=36)]
    assert change(popup, "#app-trans-size", "30") == [dict(transSize=30)]
    for form in [opt, popup]:
        form.evaluate("pending.pop()[1]()")
    # Wait until each form reflects the edit made in the other one.
    expect(opt.locator("#ap-trans-size")).to_have_value("30")
    expect(popup.locator("#app-orig-size")).to_have_value("36")
    appearance = opt.evaluate("() => chrome.storage.local.get('ltAppearance')")["ltAppearance"]
    assert appearance["origSize"] == 36 and appearance["transSize"] == 30
    print("A28 provider lists and simultaneous Options/popup edits passed")

    srt = ("bad --> 00:00:05,000\nInvalid\n\n00:00:00,100 --> 00:00:02,000\nWaiting\n\n"
           "00:00:00,000 --> 00:00:00,130\nOne\n\n00:00:00,000 --> 00:00:00,200\nTwo")
    assert send("LOAD_CUSTOM_SUBS", rawText=srt, sourceLang="en")["count"] == 2
    expect(page.locator(".lt-overlay-orig")).to_have_text("One Two")
    expect(page.locator(".lt-overlay-trans")).to_have_text("Done One Two")
    for at, label in [(0.15, "Waiting"), (0.04, "One Two"), (0.15, "Waiting")]:
        page.evaluate("t=>document.querySelector('video').currentTime=t", at)
        expect(page.locator(".lt-overlay-orig")).to_have_text(label)
    assert send()["subtitles"][1]["transError"]
    print("A16 equal timestamps, malformed start and rapid seeks passed")

    downloads = []
    page.on("download", lambda d: downloads.append(d.suggested_filename))
    popup.locator("#btn-download").click()
    popup.locator("#dl-format").select_option("srt_trans")
    expect(popup.locator("#dl-progress")).to_contain_text("1/2 translated")
    expect(popup.locator("#dl-progress")).to_contain_text("1 failed")
    popup.locator("#btn-do-download").click()
    expect(popup.locator("#dl-review")).to_contain_text("1 of 2")
    assert not downloads
    with page.expect_download() as result:
        popup.locator("#btn-download-partial").click()
    content = result.value.path().read_text(encoding="utf-8-sig")
    assert "Done One Two" in content and "Waiting" not in content and "Invalid" not in content
    popup.locator("#btn-download").click()
    popup.locator("#btn-translate-full").click()
    expect(popup.locator("#dl-progress")).to_contain_text("2/2 translated")
    assert worker.evaluate("calls") == [["One Two", "Waiting"], ["Waiting"]]
    for fmt in ["srt_trans", "srt_orig", "srt_dual", "txt_dual", "vtt_dual"]:
        if not popup.locator("#dl-format").is_visible():
            popup.locator("#btn-download").click()
        popup.locator("#dl-format").select_option(fmt)
        with page.expect_download() as result:
            popup.locator("#btn-do-download").click()
        file = result.value
        assert file.suggested_filename.endswith("." + fmt.split("_")[0])
        content = file.path().read_text(encoding="utf-8-sig")
        assert ("Done Waiting" in content) == (fmt != "srt_orig")
        assert ("\nWaiting\n" in "\n" + content + "\n") == (fmt != "srt_trans")
        expect(popup.locator("#download-panel")).to_be_hidden()
    print("A09 + A14 malformed row, partial consent, retry only missing and all five downloads passed")

    def same_lang(label):
        return send("LOAD_CUSTOM_SUBS",rawText=f"00:00:00,000 --> 00:00:04,000\n{label}",sourceLang="vi")

    same_lang("Old")
    expect(page.locator(".lt-overlay-orig")).to_have_text("Old")
    expect(popup.locator("#sub-list")).to_contain_text("Old")
    popup.locator("#btn-download").click()
    popup.locator("#dl-format").select_option("srt_trans")
    expect(popup.locator("#dl-progress")).to_contain_text("1 skipped")
    popup.locator("#btn-do-download").click()
    expect(popup.locator("#dl-review")).to_contain_text("No translations")
    expect(popup.locator("#btn-download-partial")).to_be_hidden()
    draft = send("DOWNLOAD_SUBS", format="srt_dual")
    assert draft["needsConfirmation"]
    same_lang("New")
    assert send("DOWNLOAD_SUBS", format="srt_dual", reviewId=draft["reviewId"])["stale"]
    assert len(downloads) == 6
    assert not errors, errors
    print("A14 same language, no translated rows and stale review rejection passed")

    opt.locator('[data-tab="providers"]').click()
    opt.locator("#pv-ollama-model").fill("model-in-draft")
    popup.evaluate("""async () => chrome.storage.local.set({
       ltSettings:{...(await chrome.storage.local.get("ltSettings")).ltSettings,groqModel:"other-tab"}
    })""")
    opt.wait_for_timeout(120)
    opt.locator("#btn-save-providers").click()
    opt.locator("#pv-unsaved-badge").wait_for(state="hidden")
    saved = opt.evaluate("async()=> (await chrome.storage.local.get('ltSettings')).ltSettings")
    assert saved["groqModel"] == "other-tab" and saved["ollamaModel"] == "model-in-draft"
    print("A28 provider drafts keep edits made in another tab")

    worker.evaluate("""() => {
      chrome.permissions.contains = async () => true;
      self.fetch = async url => {
        if (url.includes("sponsor.ajay.app")) return Response.json([{category:"music_offtopic",segment:[0,3]}]);
        if (url.includes("lyricsplus")) return Response.json({lyrics:[
          {time:1000,duration:2400,text:"One two",syllabus:[{time:1000,text:"One "},{time:1800,text:"two"}]}
        ]});
        return Response.json([]);
      }
    }""")
    opt.evaluate("""async () => chrome.storage.local.set({
       ltSettings:{...(await chrome.storage.local.get("ltSettings")).ltSettings,enableSponsorBlock:true},
       ltAppearance:{showOrig:true,showTrans:false,showPhonetic:false,glowMode:"lyric",glowV2Migrated:true}
    })""")
    page.evaluate("document.title='Artist - Test song'")
    page.wait_for_timeout(100)
    assert send("LOAD_LRCLIB")["lrcOffsetMs"] == 3000
    assert send()["subtitles"][0]["words"][1]["startMs"] == 4800
    popup.locator("#btn-lyrics").click()
    popup.locator("#btn-off-reset").click()
    expect(popup.locator("#val-lrc-offset")).to_have_text("0.0s")
    assert send("LOAD_LRCLIB")["lrcOffsetMs"] == 0
    assert send()["subtitles"][0]["words"][1]["startMs"] == 1800
    popup.locator("#btn-off-auto").click()
    expect(popup.locator("#val-lrc-offset")).to_have_text("+3.0s")
    assert send("LOAD_LRCLIB")["lrcOffsetMs"] == 3000
    assert send()["subtitles"][0]["words"][1]["startMs"] == 4800
    assert not errors, errors
    print("A29 manual zero, automatic timing, word anchors and lyrics reload passed")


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
