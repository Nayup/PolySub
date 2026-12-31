"""Interactive design regression checks on the packaged extension, with no external traffic."""
from playwright.sync_api import expect
from priority_fixes import DIST, WATCH, player_html, sync_playwright


def check_glow_colors(opt, pop, preview, overlay):
    modes = opt.locator("#ap-glow-mode")
    choices = modes.evaluate("el => Array.from(el.options, o => o.value).filter(v => v !== 'none')")
    opt.bring_to_front()
    for mode in choices:
        modes.select_option(mode, force=True)
        expect(pop.locator("#app-glow-mode")).to_have_value(mode)
        for picker, color, rgb in (
            (pop.locator("#app-glow-color"), "#fb4285", "rgb(251, 66, 133)"),
            (opt.locator("#ap-glow-color"), "#26b3fe", "rgb(38, 179, 254)"),
        ):
            picker.evaluate("""(el, color) => {
                el.value = color;
                el.dispatchEvent(new Event('input', {bubbles:true}));
            }""", color)
            for frame in (preview, overlay):
                expect(frame).to_have_css("--lt-glow-color", color)
                # Karaoke sweeps a colored copy over the dim base text.
                for word in (frame.locator(".lt-now:not(.lt-phonetic-word)"), frame.locator(".lt-phonetic-word.lt-now")):
                    expect(word).to_have_css("color", rgb, pseudo="before" if mode == "karaoke" else None)
    modes.select_option("none", force=True)
    expect(overlay.locator(".lt-now")).to_have_count(0)
    print(f"Custom colors on original and phonetic words passed in all {len(choices)} glow modes")


def run(ctx):
    errors = []
    ctx.on("weberror", lambda e: errors.append(str(e.error)))
    ctx.set_default_timeout(6000)
    ctx.route("https://**/*", lambda r: r.fulfill(content_type="text/html", body=player_html())
              if r.request.url == WATCH else r.abort())
    worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    root = worker.url.rsplit("/", 1)[0]
    worker.evaluate("""async () => {
      await chrome.storage.local.set({
        ltSettings: {uiLang:"en", theme:"starlight", provider:"google"},
        ltAppearance: {appearanceVersion:3, showOrig:true, showTrans:true}
      });
      const native = fetch;
      self.fetch = async (url, options) => {
        if (url.startsWith("chrome-extension:")) return native(url, options);
        const u = new URL(url);
        if (u.hostname === "clients5.google.com")
          return Response.json(new URLSearchParams(options.body).getAll("q").map(() => "Bản dịch"));
        if (u.hostname === "translate.googleapis.com")
          return Response.json([[["Bản dịch",u.searchParams.get("q")]],null,"en"]);
        throw Error("unexpected request");
      };
    }""")
    opt = ctx.new_page()
    opt.goto(root + "/options.html")
    pop = ctx.new_page()
    pop.set_viewport_size(dict(width=320, height=475))
    pop.goto(root + "/popup.html?floating=1")
    expect(pop.locator(".lt-welcome a")).to_have_count(2)
    expect(pop.locator("#btn-replay")).to_be_disabled()
    opt.locator("#opt-theme").select_option("classic")
    expect(pop.locator("body.theme-classic")).to_have_count(1)
    opt.locator("#edit-style").click()
    expect(opt.locator("#ap-show-orig")).to_be_focused()
    opt.locator("#ap-show-phonetic").check()
    opt.locator("#sample-language").select_option("zh")
    expect(opt.locator("#pv-phonetic")).to_contain_text("Jīnwǎn")
    opt.locator("#ap-ipa-accent").select_option("en-GB")
    expect(opt.locator("#pv-phonetic")).to_contain_text("kɑː")
    search = opt.locator("#nav-search")
    search.fill("not-a-setting")
    expect(opt.locator("#nav-empty")).to_be_visible()
    search.fill("Ollama")
    expect(opt.locator("#tab-providers .search-hit").first).to_be_visible()
    search.fill("")
    for panel in ("lyrics", "download", "appearance"):
        trigger = pop.locator("#btn-" + panel)
        trigger.press("Enter")
        expect(trigger).to_have_attribute("aria-expanded", "true")
        expect(pop.locator("[data-close=" + panel + "]")).to_be_focused()
        for w in (320, 390, 425, 600):
            pop.set_viewport_size(dict(width=w, height=475))
            assert pop.evaluate("""() => [document.body,document.querySelector('.lt-panel:not([hidden])')]
                .every(el => el.scrollWidth <= el.clientWidth + 1)"""), (panel, w)
        if panel == "appearance":
            picker = pop.locator(".dt-picker-trigger")
            picker.press("ArrowDown")
            pop.keyboard.press("End")
            pop.keyboard.press("Enter")
            expect(pop.locator("#app-glow-mode")).to_have_value("bass")
            expect(opt.locator("#ap-glow-mode")).to_have_value("bass")
            picker.press("Enter")
            pop.keyboard.press("Escape")
            expect(picker).to_be_focused()
            expect(pop.locator("#appearance-panel")).to_be_visible()
            picker.press("Enter")
            pop.keyboard.press("Home")
            pop.keyboard.press("Enter")
            expect(opt.locator("#ap-glow-mode")).to_have_value("none")
        pop.keyboard.press("Escape")
        expect(trigger).to_be_focused()
        expect(trigger).to_have_attribute("aria-expanded", "false")
    print("Panel focus, keyboard picker, preview, responsive controls and sync passed")

    p = ctx.new_page()
    p.set_viewport_size(dict(width=390, height=500))
    p.goto(WATCH)
    p.wait_for_function("document.querySelector('video').readyState>=2")
    tab = opt.evaluate("async url => (await chrome.tabs.query({url}))[0].id", WATCH)
    toggle = pop.locator("#btn-replay")
    expect(toggle).to_be_enabled()
    expect(toggle).to_have_accessible_name("Play")
    play_path = toggle.locator("path").get_attribute("d")
    video = p.locator("video")
    toggle.click()
    expect(toggle).to_have_accessible_name("Pause")
    expect(video).to_have_js_property("paused", False)
    pause_path = toggle.locator("path").get_attribute("d")
    assert pause_path and play_path and play_path != pause_path
    # A new popup gets its icon from the player even with no captions.
    regular = ctx.new_page()
    regular.goto(root + f"/popup.html?tabId={tab}")
    button = regular.locator("#btn-replay")
    expect(button).to_have_accessible_name("Pause")
    expect(button.locator("path")).to_have_attribute("d", pause_path)
    button.click()
    expect(video).to_have_js_property("paused", True)
    for control in (toggle, button):
        expect(control).to_have_accessible_name("Play")
        expect(control.locator("path")).to_have_attribute("d", play_path)
    regular.close()
    pop.keyboard.press("s")
    expect(toggle).to_have_accessible_name("Pause")
    video.evaluate("v => v.pause()")
    expect(toggle).to_have_accessible_name("Play")
    video.evaluate("v => v.play()")
    expect(toggle.locator("path")).to_have_attribute("d", pause_path)
    video.evaluate("v => {v.pause(); v.currentTime = 0;}")
    expect(toggle.locator("path")).to_have_attribute("d", play_path)
    print("Play and pause icons track clicks, shortcuts, reopening and native playback")
    phrase = "We walked along the river"
    result = opt.evaluate("""([id,rawText]) => chrome.tabs.sendMessage(id,
        {type:"LOAD_CUSTOM_SUBS",sourceLang:"en",rawText},{frameId:0})""",
        [tab, "1\n00:00:00,000 --> 00:00:09,000\n<< " + phrase + ". >>"])
    assert result["success"]
    expect(p.locator(".lt-overlay-trans")).to_have_text("Bản dịch")
    opt.locator('[data-tab="appearance"]').click()
    pop.locator("#btn-appearance").click()
    panel_style = pop.locator("#app-box-style")
    settings_style = opt.locator("#ap-box-style")
    preview = opt.locator("#preview-overlay")
    overlay = p.locator("#lt-overlay")
    check_glow_colors(opt, pop, preview, overlay)
    for style, blur, radius in (("glass", 14, 10), ("glass-mint", 18, 12)):
        selector = panel_style if style == "glass" else settings_style
        selector.select_option(style)
        expect(settings_style).to_have_value(style)
        expect(panel_style).to_have_value(style)
        for frame in (preview, overlay):
            expect(frame).to_have_css("border-radius", f"{radius}px")
            assert f"blur({blur}px)" in frame.evaluate("e => getComputedStyle(e).backdropFilter")
            image = frame.evaluate("e => getComputedStyle(e).backgroundImage")
            assert ("linear-gradient" in image) == (style == "glass-mint")
        assert preview.evaluate("e => getComputedStyle(e).background") == overlay.evaluate(
            "e => getComputedStyle(e).background")
    opt.reload()
    expect(settings_style).to_have_value("glass-mint")
    panel_style.select_option("glass")
    expect(overlay).to_have_css("padding", "9px 20px")
    panel_style.select_option("solid")
    for frame in (preview, overlay):
        expect(frame).to_have_css("backdrop-filter", "none")
    pop.locator("[data-close=appearance]").click()
    print("Both frosted glass styles, persistence, player and preview sync passed")
    p.locator(".lt-overlay-orig").hover()
    lookup = p.locator(".lt-lookup-line")
    lookup.click()
    expect(p.locator("#lt-dict-popup strong")).to_have_text(phrase)
    expect(p.locator("#lt-dict-popup.theme-classic")).to_be_in_viewport(ratio=1)
    p.get_by_role("button", name="Save word").click()
    expect(p.get_by_role("button", name="Remove saved word")).to_be_visible()
    p.keyboard.press("Escape")
    expect(lookup).to_be_focused()
    opt.goto(root + "/options.html#vocab")
    expect(opt.locator(".vocab-word")).to_have_text(phrase)
    opt.locator("#btn-study").click()
    expect(opt.locator(".vocab-reveal")).to_be_visible()
    expect(opt.locator(".vocab-mean")).to_be_hidden()
    opt.locator(".vocab-reveal").click()
    expect(opt.locator(".vocab-mean")).to_have_text("Bản dịch")
    opt.locator("#btn-clear-vocab").click()
    opt.keyboard.press("Escape")
    expect(opt.locator(".vocab-item")).to_have_count(1)
    opt.locator("#btn-clear-vocab").click()
    opt.locator("#confirm-accept").click()
    expect(opt.locator(".vocab-empty")).to_be_visible()
    expect(opt.locator("#btn-clear-vocab")).to_be_disabled()
    print("Sentence lookup, saving, review, cancel and clear passed")

    p.locator("#movie_player").evaluate("el => el.style.height='210px'")
    for pos in (10, 90):
        opt.evaluate("""async pos => chrome.storage.local.set({ltAppearance:{
          ...(await chrome.storage.local.get('ltAppearance')).ltAppearance,
          origSize:60, posX:pos, posY:pos }})""", pos)
        p.wait_for_function("""pos => document.querySelector('#polysub-overlay-host').shadowRoot
          .querySelector('#lt-overlay-stage').style.getPropertyValue('--lt-pos-x') === pos+'cqw'""", arg=pos)
        player = p.locator("#movie_player").bounding_box()
        overlay = p.locator("#lt-overlay").bounding_box()
        tools = p.locator(".lt-study-tools").bounding_box()
        assert overlay["x"] >= player["x"] - 1 and tools["y"] >= player["y"] - 1
        for axis, size in (("x", "width"), ("y", "height")):
            assert overlay[axis] + overlay[size] <= player[axis] + player[size] + 1, overlay
    p.close()
    expect(pop.locator("#btn-replay")).to_be_disabled()
    expect(pop.locator(".lt-welcome")).to_be_visible()
    assert not errors, errors
    print("Small player and dragged multi-line subtitles passed")


if __name__ == "__main__":
    with sync_playwright() as pw:
        with pw.chromium.launch_persistent_context("", headless=True, channel="chromium", args=[
            f"--disable-extensions-except={DIST}", f"--load-extension={DIST}",
            "--autoplay-policy=no-user-gesture-required", "--host-resolver-rules=MAP * ~NOTFOUND"
        ]) as context:
            run(context)
