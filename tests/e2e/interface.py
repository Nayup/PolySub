"""Keyboard, migration, lookup and cross-window rendering in a clean Chromium profile."""
from priority_fixes import DIST, WATCH, player_html, sync_playwright
from playwright.sync_api import expect


def check_toolbar_popup(opt, player):
    # Navigating to popup.html in a regular tab bypasses Chromium's initial
    # 25px viewport and its subsequent automatic sizing of toolbar popups.
    player.bring_to_front()
    opt.evaluate("() => chrome.action.openPopup()")
    opt.wait_for_function("""() => chrome.extension.getViews({type: "popup"})[0]
        ?.document.querySelector(".lt-sub-item")""", polling=50)
    metrics = opt.evaluate("""() => {
        const [popup] = chrome.extension.getViews({type: "popup"});
        const {body} = popup.document;
        const result = [popup.innerWidth, popup.innerHeight, body.offsetWidth, body.scrollWidth];
        popup.close();
        return result;
    }""")
    width, height, body_width, content_width = metrics
    assert (width, height) == (425, 590), metrics
    assert body_width == width and content_width <= width, metrics
    print("A23 Chromium toolbar popup", width, "x", height, "passed")


def run(ctx):
    ctx.set_default_timeout(5500)
    errors = []
    ctx.on("weberror", lambda e: errors.append(str(e.error)))
    ctx.route("https://**/*", lambda r: r.fulfill(content_type="text/html",body=player_html()) if r.request.url==WATCH else r.abort())
    worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    root = worker.url.rsplit("/",1)[0]
    worker.evaluate("""async()=>{
      await chrome.storage.local.set({ltSettings:{showPhonetic:true,uiLang:'en',theme:'frieren'}});
      self.words=[];
      const native=fetch;
      self.fetch=async(url,options)=>{
        if(url.startsWith('chrome-extension:'))return native(url,options);
        const u=new URL(url);
        if(u.hostname==='translate.googleapis.com'){
          const text=u.searchParams.get('q');
          words.push([text,u.searchParams.get('sl')]);
          if(text==='Bonjour') await new Promise(r=>setTimeout(r,350));
          return Response.json([[["Test "+text]],null,'fr']);
        }
        if(u.hostname==='clients5.google.com')return Response.json(new URLSearchParams(options.body).getAll('q').map(x=>'Test '+x));
        return Response.json({});
      };
    }""")
    p = ctx.new_page()
    p2 = ctx.new_page()
    p.goto(WATCH,wait_until="commit")
    p2.goto(WATCH)
    p.wait_for_function("document.querySelector('video').readyState>=2")
    opt = ctx.new_page()
    opt.goto(root+"/options.html")
    def read(key):
        return opt.evaluate("async k=>(await chrome.storage.local.get(k))[k]", key)
    assert read("ltAppearance")["showPhonetic"] and read("ltAppearance")["appearanceVersion"]==3
    p2.close()
    for _ in range(2):
        opt.reload()
        expect(opt.locator("#ap-show-phonetic")).to_be_checked()
    tab = opt.evaluate("async url => (await chrome.tabs.query({url}))[0].id",WATCH)
    def send(kind,**kw):
        return opt.evaluate("([id,m])=>chrome.tabs.sendMessage(id,m,{frameId:0})",[tab,dict(type=kind,**kw)])
    def load(lang, line):
        assert send("LOAD_CUSTOM_SUBS",sourceLang=lang,rawText=f"1\n00:00:00,000 --> 00:00:09,000\n{line}\n\n2\n00:00:10,000 --> 00:00:15,000\nLast line.")["success"]
    load("en","The car is fast.")
    check_toolbar_popup(opt, p)
    pop = ctx.new_page()
    # A short screen can cap the available height while the root still
    # advertises 590px. Centering the current subtitle must keep the header visible.
    pop.set_viewport_size(dict(width=425, height=390))
    pop.goto(root+f"/popup.html?tabId={tab}")
    expect(pop.locator(".lt-sub-item").first).to_be_visible()
    expect(pop.locator(".lt-header")).to_be_in_viewport(ratio=1)
    expect(pop.locator("#sub-list")).to_be_in_viewport(ratio=1)
    pop.set_viewport_size(dict(width=425, height=590))
    pop.goto(root+f"/popup.html?floating=1&tabId={tab}")
    row = pop.locator(".lt-sub-item").first
    expect(row.locator(".lt-sub-phon")).to_contain_text("kɑr")
    for width in (320, 390, 600, 425):
        pop.set_viewport_size(dict(width=width, height=590))
        sizes = pop.evaluate("() => [document.body.offsetWidth, document.body.scrollWidth]")
        assert sizes == [width, width], (width, sizes)
    search = pop.locator("#sub-search-input")
    search.fill("car")
    expect(row.locator(".lt-sub-orig mark")).to_have_text("car")
    opt.locator('[data-tab="appearance"]').click()
    opt.locator("#ap-show-phonetic").uncheck()
    expect(row.locator(".lt-sub-phon")).to_have_count(0)
    expect(search).to_be_focused()
    opt.locator("#ap-ipa-accent").select_option("en-GB")
    opt.locator("#ap-show-phonetic").check()
    expect(row.locator(".lt-sub-phon")).to_contain_text("kɑː")
    expect(opt.locator(".preview-overlay")).to_contain_text("kɑː")
    search.fill("")
    row.focus()
    row.press("ArrowDown")
    expect(pop.locator(".lt-sub-item").nth(1)).to_be_focused()
    pop.keyboard.press("Enter")
    p.wait_for_function("document.querySelector('video').currentTime>=10")
    p.evaluate("()=>{const v=document.querySelector('video');v.pause();v.currentTime=0}")
    load("fr","Bonjour monde")
    expect(row).to_contain_text("Bonjour")
    row.press("ArrowRight")
    word=p.locator(".lt-overlay-orig .lt-word").first
    expect(word).to_be_focused()
    word.press("Enter")
    save = p.locator('#lt-dict-popup button[aria-label="Save word"]')
    expect(save).to_be_focused()
    save.press("Enter")
    unsave = p.get_by_role("button",name="Remove saved word")
    expect(unsave).to_have_text("★")
    assert read("ltSavedWords")[0]["word"]=="Bonjour"
    unsave.press("Enter")
    expect(save).to_have_text("☆")
    assert read("ltSavedWords")==[]
    save.press("Enter")
    expect(unsave).to_have_text("★")
    assert read("ltSavedWords")[0]["word"]=="Bonjour"
    p.keyboard.press("Escape")
    expect(p.locator("#lt-dict-popup")).to_be_hidden()
    expect(word).to_be_focused()
    word.click()
    p.locator(".lt-overlay-orig .lt-word").nth(1).click()
    expect(p.locator("#lt-dict-popup strong").first).to_have_text("monde")
    p.wait_for_timeout(500)
    expect(p.locator("#lt-dict-popup strong").first).to_have_text("monde")
    assert ["Bonjour","fr"] in worker.evaluate("words")
    word.click()
    p.locator(".lt-close-btn").click()
    p.wait_for_timeout(500)
    expect(p.locator("#lt-dict-popup")).to_be_hidden()
    worker.evaluate("""()=>{const base=fetch;self.fetch=async (url,opts)=>{
        if(url.startsWith('https://clients5.google.com/') || new URL(url).searchParams.get('q')==='Dynamique')
          await new Promise(r=>{self.finishRows=r});
        return base(url,opts);
    }}""")
    load("fr","Dynamique")
    search.fill("Test Dynamique")
    expect(pop.locator(".lt-sub-item")).to_have_count(0)
    for _ in range(50):
        if worker.evaluate("!!self.finishRows"): break
        p.wait_for_timeout(40)
    worker.evaluate("()=>finishRows()")
    expect(row.locator(".lt-sub-trans")).to_have_text("Test Dynamique")
    expect(search).to_be_focused()
    p.emulate_media(reduced_motion="reduce")
    opt.evaluate("""async()=>chrome.storage.local.set({ltAppearance:{
      ...(await chrome.storage.local.get("ltAppearance")).ltAppearance,glowMode:"ripple"}})""")
    expect(p.locator(".lt-overlay-orig .lt-now")).to_have_count(1)
    assert word.evaluate("e=>getComputedStyle(e).transform")== "none"
    print("A17 A18 A21 A22 A24 migration, IPA, keyboard, search refresh and reduced motion passed")
    opt.bring_to_front()
    for lang in ("vi","en","zh"):
        for theme in ("classic","starlight"):
            opt.evaluate("""async ([uiLang,theme])=>chrome.storage.local.set({ltSettings:{
                ...(await chrome.storage.local.get('ltSettings')).ltSettings,uiLang,theme}})""",[lang,theme])
            expect(opt.locator("html")).to_have_attribute("lang",lang)
            for w in (195,390,768,1280):
                opt.set_viewport_size(dict(width=w,height=820))
                for section in ("overview","appearance","providers","prompts","srt","vocab","backup"):
                    opt.locator('[data-tab="'+section+'"]').click()
                    width=opt.evaluate("document.documentElement.scrollWidth")
                    assert width<=w+1, (lang,theme,w,section,width,opt.evaluate("""()=>[...document.querySelectorAll('body *')]
                      .filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>e.id||e.className).slice(0,10)"""))
    for page in (opt,pop):
        missing=page.evaluate("""()=>[...document.querySelectorAll('input,textarea,select')].filter(e=>
          e.type!=='hidden'&&!e.labels?.length&&!e.getAttribute('aria-label')&&!e.title).map(e=>e.id)""")
        assert not missing, missing
    assert not errors,errors
    print("A23 168 layout cases and form names passed")


if __name__ == "__main__":
    with sync_playwright() as pw:
        with pw.chromium.launch_persistent_context("", headless=True, channel="chromium", args=[
            f"--disable-extensions-except={DIST}", f"--load-extension={DIST}",
            "--screen-info={1920x1080}", "--window-size=1400,960",
            "--autoplay-policy=no-user-gesture-required", "--host-resolver-rules=MAP * ~NOTFOUND"
        ]) as ctx:
            run(ctx)
