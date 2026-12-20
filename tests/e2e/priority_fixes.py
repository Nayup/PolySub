"""Run after npm run build with Python Playwright and its Chromium installed.
Uses a fresh temporary profile. All players, audio and provider responses are fixtures.
"""
import base64
import io
import os
import json
import wave
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

DIST = Path(os.environ.get("POLYSUB_TEST_DIST", Path(__file__).resolve().parents[2] / "dist"))
VID = "dQw4w9WgXcQ"
WATCH = f"https://www.youtube.com/watch?v={VID}"
EMBED = f"https://www.youtube.com/embed/{VID}"


def player_html():
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setparams((1, 1, 8000, 0, "NONE", ""))
        wav.writeframes(bytes([128]) * 8000 * 60)
    audio = base64.b64encode(buf.getvalue()).decode()
    return f"""<html><body>
        <div id="movie_player" class="bpx-player-video-area" style="position:relative;height:420px">
          <video muted preload="auto" class="html5-main-video" src="data:audio/wav;base64,{audio}"></video>
          <div class="ytp-caption-window-container">Native captions</div>
          <div class="ytp-right-controls"></div>
        </div></body></html>"""


def captions(page, prefix, lang="en", video_id=VID):
    events = [dict(tStartMs=i * 3000, dDurationMs=2600, segs=[dict(utf8=f"{prefix} {i}.")]) for i in range(8)]
    page.evaluate("msg => postMessage(msg, location.origin)", dict(
        type="LT_TIMEDTEXT_DATA", videoId=video_id, lang=lang, data=dict(events=events)))


def check_shorts(ctx, options, popup_for):
    # Shorts keeps the ordinary watch player at 0 even while the Short plays.
    # The reel in this layout has no is-active marker.
    url = f"https://www.youtube.com/shorts/{VID}"
    html = player_html() + """
        <ytd-reel-video-renderer></ytd-reel-video-renderer>
        <script>
        const watch = document.getElementById("movie_player");
        const player = watch.cloneNode(true);
        watch.hidden = true;
        player.id = "shorts-player";
        document.querySelector("ytd-reel-video-renderer").append(player);
        player.getPlayerResponse = () => ({
          videoDetails:{videoId:location.pathname.split("/").pop()},
          captions:{playerCaptionsTracklistRenderer:{captionTracks:[{languageCode:"en"}]}}
        });
        player.setOption = () => fetch("/api/timedtext?lang=en");
        </script>"""
    events = [dict(tStartMs=i * 600, dDurationMs=600, segs=[dict(utf8=f"Short {i}.")]) for i in range(30)]
    page = ctx.new_page()
    page.route(url, lambda r: r.fulfill(content_type="text/html", body=html))
    page.route("**/api/timedtext?*", lambda r: r.fulfill(json=dict(events=events)))
    page.goto(url)
    video = page.locator("#shorts-player video")
    overlay = page.locator("#shorts-player .lt-overlay-orig")
    expect(overlay).to_have_text("Short 0.")
    tab = options.evaluate("async url => (await chrome.tabs.query({url}))[0].id", url)
    popup = popup_for(tab)
    popup.set_viewport_size(dict(width=425, height=460))
    active = popup.locator('.lt-sub-item.active[aria-current="true"]')

    def check(index):
        expect(active).to_have_attribute("data-index", str(index))
        expect(overlay).to_have_text(f"Short {index}.")
        expect(active.locator(".lt-sub-orig")).to_have_text(f"Short {index}.")

    check(0)
    video.evaluate("v => v.play()")
    for index in (1, 2, 3):
        check(index)
    video.evaluate("v => v.pause()")
    for index in (14, 4, 1):
        video.evaluate("(v,i) => v.currentTime = i * 0.6 + 0.1", index)
        check(index)
        assert video.evaluate("v => v.paused")
    popup.locator('.lt-sub-item[data-index="2"]').click()
    check(3)
    video.evaluate("v => { v.pause(); v.currentTime = 12.1; }")
    check(20)
    expect(active).to_be_in_viewport()
    assert page.locator("#movie_player video").evaluate("v => v.paused && v.currentTime === 0")

    # Replace the video without changing the URL. The old clock must stop driving the list.
    video.evaluate("""v => {
        window.oldVideo = v;
        v.replaceWith(v.cloneNode());
    }""")
    check(0)
    page.evaluate("() => oldVideo.currentTime = 6.1")
    video.evaluate("v => v.currentTime = 3.1")
    check(5)
    popup.close()
    page.close()
    print("Shorts caption selection, playback, paused seeks, popup follow and replacement passed")


def check_korean_track(ctx, options, popup_for):
    # Simulate the watch page at t=11 with both Korean tracks. The player
    # returns HTTP 200 with no timedtext, but its public transcript is available.
    video_id = "SEywQdBW8W4"
    url = f"https://www.youtube.com/watch?v={video_id}&t=11s"
    page = ctx.new_page()
    html = player_html() + """
        <ytd-watch-metadata><ytd-video-description-transcript-section-renderer>
        <div id="primary-button"><ytd-button-renderer></ytd-button-renderer></div>
        </ytd-video-description-transcript-section-renderer></ytd-watch-metadata>
        <script>
        const player = document.querySelector('#movie_player');
        const videoId = new URL(location.href).searchParams.get('v');
        const captionTracks = [{languageCode:'en', vssId:'.en'}, {languageCode:'ko', vssId:'.ko'},
          {languageCode:'ko', kind:'asr', vssId:'a.ko'}];
        player.getPlayerResponse = () => ({videoDetails:{videoId},
          captions:{playerCaptionsTracklistRenderer:{captionTracks}}});
        player.getOption = (_, key, opts) => opts.includeAsr ? captionTracks.map(t => ({
          languageCode:t.languageCode, kind:t.kind || '', vss_id:t.vssId, displayName:t.vssId
        })) : [];
        player.setOption = (_, key, track) => {
          player.dataset.track = track.displayName;
          fetch('/api/timedtext?lang=' + track.languageCode + '&kind=' + track.kind);
        };
        window.ytcfg = {get: () => 'test'};
        document.querySelector('ytd-button-renderer').data = {command:{showEngagementPanelEndpoint:{
          identifier:{tag:'PAmodern_transcript_view'}, globalConfiguration:{params:'test'}}}};
        </script>"""
    locales = []

    def panel(route):
        locales.append(route.request.post_data_json["context"]["client"].get("hl"))
        marker = dict(item=dict(timelineItemViewModel=dict(contentItems=[
            dict(transcriptSegmentViewModel=dict(simpleText=">> 안녕하세요 <<"))])),
            onTap=dict(innertubeCommand=dict(watchEndpoint=dict(videoId=video_id, startTimeSeconds=10))))
        section = dict(itemSectionRenderer=dict(contents=[dict(macroMarkersPanelItemViewModel=marker)]))
        content = dict(sectionListRenderer=dict(contents=[section]))
        route.fulfill(json=dict(content=dict(engagementPanelSectionListRenderer=dict(content=content)),
                                frameworkUpdates=dict(entityBatchUpdate=dict(mutations=[]))))

    page.route(url, lambda r: r.fulfill(content_type="text/html", body=html))
    page.route("**/api/timedtext?*", lambda r: r.fulfill(status=200, body=""))
    page.route("**/youtubei/v1/get_panel", panel)
    page.goto(url)
    page.wait_for_function("document.querySelector('video').readyState >= 2")
    page.locator("video").evaluate("v => v.currentTime = 11")
    expect(page.locator("#movie_player")).to_have_attribute("data-track", ".en")
    tab = options.evaluate("async url => (await chrome.tabs.query({url}))[0].id", url)
    popup = popup_for(tab, floating=False)
    popup.locator("#track-select").select_option("1")
    expect(page.locator("#movie_player")).to_have_attribute("data-track", ".ko")
    popup.close()
    page.locator("video").click()
    captions(page, "Late English", "en", video_id)
    popup = popup_for(tab, floating=False)
    expect(popup.locator("#track-select")).to_have_value("1")
    expect(page.locator("#lt-overlay .lt-overlay-orig")).to_have_text("안녕하세요")
    expect(popup.locator("#track-select")).to_have_value("1")
    expect(popup.locator(".lt-sub-orig").first).to_have_text("안녕하세요")
    assert locales == ["ko"]
    popup.locator("#track-select").select_option("2")
    expect(page.locator("#movie_player")).to_have_attribute("data-track", "a.ko")
    popup.close()
    page.close()
    print("YouTube Korean selection survives a player click, popup reopen and empty timedtext")


def run(ctx):
    ctx.set_default_timeout(5000)
    errors = []
    ctx.on("weberror", lambda err: errors.append(str(err.error)))
    ctx.on("console", lambda msg: print("Console:", msg.text[:300]) if msg.type == "error" else None)
    html = player_html()

    def route(r):
        url = r.request.url
        if url == "https://www.youtube.com/":
            r.fulfill(content_type="text/html", body=f'<iframe src="{EMBED}"></iframe><iframe src="{EMBED}"></iframe>')
        elif url in (WATCH, EMBED) or url.startswith("https://www.bilibili.com/video/"):
            r.fulfill(content_type="text/html", body=html)
        else:
            r.abort()

    ctx.route("https://**/*", route)
    worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    extension = worker.url.rsplit("/", 1)[0]
    worker.evaluate("""() => {
      self.batches = [];
      self.pending = {};
      const nativeFetch = self.fetch;
      self.fetch = async (url, opts) => {
        if (url.startsWith("chrome-extension:")) return nativeFetch(url, opts);
        if (url.startsWith("https://clients5.google.com/")) {
          const lines = new URLSearchParams(opts.body).getAll("q");
          batches.push(lines);
          return Response.json(lines.map(x => "Mock " + x));
        }
        if (url.startsWith("https://aisubtitle.hdslb.com/")) {
          const lang = url.split("/").pop().split(".")[0];
          return new Promise(resolve => {
            pending[lang] = () => resolve(Response.json({body:[{from:0,to:4,content:lang}]}));
          });
        }
        throw new Error("Unexpected network request");
      };
    }""")
    options = ctx.new_page()
    options.goto(extension + "/options.html")
    options.evaluate("""() => chrome.storage.local.set({
        ltSavedWords:[{word:"preserve", savedAt:100}], ltLyricsOffsets:{vid:500},
        ltSettings:{enabled:false, uiLang:"en", targetLang:"vi", geminiKey:"dummy", mergeShortSubs:false},
        ltAppearance:{glowV2Migrated:true, showOrig:true, showTrans:true}
    })""")
    options.locator('[data-tab="backup"]').click()
    review = options.locator("#confirm-dialog")
    accept = options.locator("#confirm-accept")

    def upload(data):
        options.locator("#file-import").set_input_files(dict(
            name="backup.json", mimeType="application/json", buffer=data.encode()))
        options.wait_for_timeout(150)

    def stored():
        return options.evaluate("() => chrome.storage.local.get(null)")

    for bad in ('{', '{"ltSavedWords":[{}]}', '{"ltSavedWords":[],"ltAppearance":false}'):
        upload(bad)
        assert stored()["ltSavedWords"][0]["word"] == "preserve" and not review.is_visible()
    with options.expect_download() as download:
        options.locator("#btn-export-json").click()
    backup = json.loads(download.value.path().read_text(encoding="utf-8"))
    assert backup["ltLyricsOffsets"] == {"vid": 500} and "geminiKey" not in backup["ltSettings"]
    upload('{"ltSavedWords":[]}')
    review.wait_for(state="visible")
    assert review.locator("button[value=cancel]").evaluate("el => el === document.activeElement")
    options.keyboard.press("Escape")
    review.wait_for(state="hidden")
    assert stored()["ltSavedWords"]
    upload('{"ltSavedWords":[],"ltSettings":{"targetLang":"fr"},"ltLyricsOffsets":{"vid":-500}}')
    # The target language updates after the storage write, for both restore and undo.
    target = options.locator("#opt-target-lang")
    accept.click()
    expect(target).to_have_value("fr")
    restored = stored()
    assert not restored["ltSavedWords"] and restored["ltSettings"]["geminiKey"] == "dummy"
    assert restored["ltLyricsOffsets"] == {"vid": -500}
    options.locator("#btn-undo-import").click()
    accept.click()
    expect(target).to_have_value("vi")
    undone = stored()
    assert undone["ltSavedWords"][0]["word"] == "preserve"
    assert undone["ltLyricsOffsets"] == {"vid": 500} and not undone["ltSettings"]["enabled"]
    assert undone["ltSettings"]["geminiKey"] == "dummy"
    print("A01 invalid, cancel, replace, undo and export passed")

    page = ctx.new_page()
    page.goto(WATCH)
    page.wait_for_function("document.querySelector('video').readyState >= 1")
    tab_id = options.evaluate("async url => (await chrome.tabs.query({url}))[0].id", WATCH)

    def send(kind="GET_STATE", **kw):
        return options.evaluate("([id,msg]) => chrome.tabs.sendMessage(id,msg,{frameId:0})",
                                [tab_id, dict(type=kind, **kw)])

    def popup_for(tab, floating=True):
        popup = ctx.new_page()
        popup.goto(extension + f"/popup.html?floating={int(floating)}&tabId={tab}")
        popup.wait_for_timeout(300)
        return popup

    def layers(**flags):
        options.evaluate("a => chrome.storage.local.set({ltAppearance:{...a,glowV2Migrated:true}})", flags)
        page.wait_for_timeout(100)

    def native_visible():
        return page.locator(".ytp-caption-window-container").is_visible()

    def overlay_text():
        return page.locator("#lt-overlay").text_content()

    captions(page, "Disabled")
    assert not send()["enabled"]
    assert not send("TRANSLATE_FULL_VIDEO")["success"]
    assert not send("TOGGLE_AI_ASR")["success"]
    popup = popup_for(tab_id)
    assert worker.evaluate("batches.length") == 0 and native_visible()
    popup.locator("#btn-enable").click()
    page.wait_for_function("document.body.classList.contains('lt-hide-yt-subs')")
    page.wait_for_timeout(400)
    assert worker.evaluate("batches.map(xs => xs.length)") == [5, 3]
    assert send()["activeIndex"] == 0 and "Disabled 0." in overlay_text()
    popup.locator("#btn-enable").click()
    page.wait_for_timeout(150)
    captions(page, ">> While off")
    page.wait_for_timeout(250)
    assert not send()["enabled"] and native_visible() and worker.evaluate("batches.length") == 2
    popup.locator("#btn-enable").click()
    page.wait_for_timeout(350)
    assert worker.evaluate("batches.map(xs => xs.length)") == [5, 3, 5, 3], (
        worker.evaluate("batches"), send()["enabled"], send()["statusMsg"], send()["subtitles"][0])
    assert worker.evaluate("batches.flat().includes('While off 0.')")
    assert not worker.evaluate("batches.flat().some(line => line.includes('>>'))")
    print("A02 startup OFF, toggles and marker-free translation passed")

    popup.locator("#btn-next").click()
    page.wait_for_timeout(150)
    assert send()["activeIndex"] == 1
    popup.locator("#btn-replay").click()
    page.wait_for_timeout(150)
    assert page.locator("video").evaluate("v => v.paused")
    popup.locator("#btn-prev").click()
    page.wait_for_timeout(150)
    assert send()["activeIndex"] == 0
    page.locator("video").evaluate("v => {v.pause(); v.currentTime=0}")
    print("A03 popup Next, Pause, Prev passed")

    layers(showOrig=True, showTrans=False)
    assert not send("LOAD_CUSTOM_SUBS", rawText="invalid")["success"]
    assert not send("LOAD_CUSTOM_SUBS", rawText="bad --> 00:00:01,000\nInvalid")["success"]
    assert "While off 0." in overlay_text()
    assert send("LOAD_CUSTOM_SUBS", rawText="1\n00:00:14,000 --> 00:00:17,000\nImported")["success"]
    options.evaluate("""async () => chrome.storage.local.set({
        ltSettings:{...(await chrome.storage.local.get("ltSettings")).ltSettings,mergeShortSubs:true}
    })""")
    captions(page, "Late")
    page.wait_for_timeout(200)
    assert send()["subtitles"][0]["text"] == "Imported" and send()["activeIndex"] == -1
    assert not overlay_text() and native_visible()
    assert send("LOAD_CUSTOM_SUBS", rawText="1\n00:00:00,000 --> 00:00:03,000\nActive")["success"]
    assert "Active" in overlay_text() and not native_visible()
    page.evaluate("""() => {
        history.pushState({}, '', '/watch?v=XXXXXXXXXXX');
        dispatchEvent(new Event("yt-navigate-finish"));
    }""")
    assert not overlay_text() and native_visible() and not send()["subtitles"]
    print("A04 + A05 paused SRT, merge, late response and navigation passed")

    page.evaluate("""() => {
        history.pushState({}, '', '/watch?v=dQw4w9WgXcQ');
        dispatchEvent(new Event("yt-navigate-finish"));
    }""")
    options.evaluate("""async () => chrome.storage.local.set({
        ltSettings:{...(await chrome.storage.local.get("ltSettings")).ltSettings,targetLang:'en'}
    })""")
    layers(showOrig=False, showTrans=True)
    captions(page, "Same")
    page.wait_for_timeout(350)
    assert send()["activeIndex"] == 0 and native_visible() and not overlay_text()
    page.locator(".ytp-caption-window-container").evaluate("node => node.textContent = ''")
    # Native CC can disappear before the current cue ends, without a new response.
    page.locator("#lt-overlay .lt-overlay-orig").wait_for()
    assert "Same 0." in overlay_text() and not native_visible()
    captions(page, "No native CC")
    page.locator("#lt-overlay .lt-overlay-orig").wait_for()
    assert "No native CC 0." in overlay_text()
    page.locator(".ytp-caption-window-container").evaluate("node => node.textContent = 'Native captions'")
    captions(page, "Same")
    layers(showOrig=False, showTrans=False, showPhonetic=True)
    page.wait_for_timeout(600)
    assert native_visible() or overlay_text()
    layers(showOrig=True, showTrans=False)
    page.bring_to_front()
    page.evaluate("() => document.querySelector('#movie_player').requestFullscreen()")
    page.wait_for_function("!!document.fullscreenElement")
    assert "Same 0." in overlay_text() and not native_visible()
    page.evaluate("() => document.exitFullscreen()")
    print("A05 same-language fallback, IPA and fullscreen passed")

    # Removing only the extension host must not leave both layers hidden.
    page.locator("#polysub-overlay-host").evaluate("node => node.remove()")
    page.locator("#lt-overlay .lt-overlay-orig").wait_for()
    assert "Same 0." in overlay_text()

    def at(seconds):
        page.locator("video").evaluate("""(v, sec) => new Promise(resolve => {
            v.addEventListener('seeked', () => resolve(), {once:true});
            v.currentTime = sec;
        })""", seconds)

    layers(showOrig=True, showTrans=False, glowMode="lyric", glowSpeed=2)
    page.evaluate("""msg => postMessage(msg, location.origin)""", dict(
        type="LT_TIMEDTEXT_DATA", videoId=VID, lang="en", data=dict(events=[
            dict(tStartMs=1000, dDurationMs=4000, segs=[
                dict(utf8="one two"), dict(utf8=" three", tOffsetMs=2000),
                dict(utf8=" four", tOffsetMs=3000)])
        ])))
    active_word = page.locator(".lt-overlay-orig .lt-now")
    for rate, second, expected in [(1, 1.8, "one"), (1.5, 2.99, "two"), (1.5, 3.01, "three"),
                                   (0.75, 4.05, "four"), (0.75, 1.4, "one")]:
        page.locator("video").evaluate("(v,r) => v.playbackRate = r", rate)
        at(second)
        assert active_word.text_content() == expected, (second, active_word.text_content())
    layers(showOrig=False, showTrans=False, showPhonetic=True, glowMode="lyric", glowSpeed=0.5)
    phon_words = page.locator(".lt-overlay-phonetic .lt-word")
    phon_words.nth(3).wait_for()
    at(3.01)
    assert page.locator(".lt-overlay-phonetic .lt-now").text_content() == phon_words.nth(2).text_content()
    at(2.99)
    assert page.locator(".lt-overlay-phonetic .lt-now").text_content() == phon_words.nth(1).text_content()
    layers(showOrig=True, showTrans=False, glowMode="lyric", glowSpeed=1)
    at(1.5)
    page.locator("video").evaluate("v => { v.playbackRate = 1.5; return v.play(); }")
    page.wait_for_function("""() => document.querySelector('#polysub-overlay-host').shadowRoot
        .querySelector('.lt-overlay-orig .lt-now')?.textContent === 'three'""")
    played = page.locator("video").evaluate("v => { v.pause(); return v.currentTime; }")
    assert 3 <= played < 4, played
    print("Overlay recovery and word timing (original and IPA) passed")

    layers(showOrig=True, showTrans=False)
    fast = "\n\n".join(f"{i+1}\n00:00:01,{i}00 --> 00:00:01,900\nFast {i}" for i in range(4))
    assert send("LOAD_CUSTOM_SUBS", rawText=fast)["count"] == 4
    for i in [0, 1, 2, 3, 1]:
        at(1.02 + i / 10)
        assert f"Fast {i}" in overlay_text()
    print("Rapid cues and backward seeking passed")

    popup.close()
    host = ctx.new_page()
    host.goto("https://www.youtube.com/")
    frames = host.frames[1:]
    assert len(frames) == 2
    for frame in frames:
        frame.wait_for_function("document.querySelector('video').readyState >= 1")
        captions(frame, "Embed")
    embed_id = options.evaluate("async () => (await chrome.tabs.query({url:'https://www.youtube.com/'}))[0].id")
    floating = popup_for(embed_id)
    floating.locator("#btn-next").click()
    host.wait_for_timeout(200)
    times = [f.locator("video").evaluate("v => v.currentTime") for f in frames]
    assert min(times) == 0 and 3 <= max(times) < 6, times
    winner = times.index(max(times))
    other = frames[1 - winner].locator("video")
    host.locator("iframe").nth(winner).evaluate("frame => frame.remove()")
    floating.locator("#btn-next").click()
    floating.locator("#status-banner").wait_for(state="visible")
    assert other.evaluate("v => v.currentTime") == 0
    floating.locator("#btn-next").click()
    frames[1 - winner].wait_for_function("document.querySelector('video').currentTime >= 3")
    assert other.evaluate("v => v.currentTime") < 6
    print("A03 two embedded players and reconnect without replay passed")
    floating.close()
    host.close()

    bili = ctx.new_page()
    bili.goto("https://www.bilibili.com/video/BV1xx411c7mD")
    bili.evaluate("""() => {
        const wrap = document.createElement("div");
        wrap.className = "bpx-player-subtitle-wrap";
        const text = document.createElement("span");
        text.className = "bpx-player-subtitle-panel-text";
        text.textContent = ">> DOM line <<";
        wrap.appendChild(text);
        document.querySelector("#movie_player").appendChild(wrap);
    }""")
    bili.wait_for_function("document.body.classList.contains('lt-hide-yt-subs')")
    assert "DOM line" in bili.locator("#lt-overlay").text_content()
    bili.locator(".bpx-player-subtitle-panel-text").evaluate("node => node.textContent = ''")
    bili.wait_for_function("!document.body.classList.contains('lt-hide-yt-subs')")
    assert not bili.locator("#lt-overlay").text_content()
    bili.evaluate("""() => postMessage({
        type:"DT_BILI_TRACKS",
        tracks:["zh","en"].map(languageCode => ({
            languageCode, name:languageCode,
            url:"https://aisubtitle.hdslb.com/bfs/subtitle/" + languageCode + ".json"
        }))
    }, location.origin)""")
    tab_id = options.evaluate("async () => (await chrome.tabs.query({url:'*://*.bilibili.com/video/*'}))[0].id")
    regular = popup_for(tab_id, floating=False)
    regular.locator("#track-select").select_option("1")
    bili.wait_for_timeout(200)
    worker.evaluate("() => { pending.en(); pending.zh(); }")
    bili.wait_for_timeout(200)
    assert send()["subtitles"][0]["text"] == "en" and send()["currentTrackIndex"] == 1
    assert bili.locator("#lt-overlay .lt-overlay-orig").text_content() == "en"
    print("A03 + A04 + A05 regular popup, Bilibili DOM and reversed JSON responses passed")
    regular.close()
    check_korean_track(ctx, options, popup_for)
    check_shorts(ctx, options, popup_for)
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
