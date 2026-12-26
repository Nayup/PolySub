"""Optional test. Run npm run build:firefox, install Selenium, Python Playwright and Firefox,
and point GECKODRIVER to a local driver, or let Selenium Manager find one.
The temporary Firefox profile uses an offline HTTP fixture for the player.
"""
import json
import os
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
import uuid

from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.support.ui import Select, WebDriverWait
from priority_fixes import player_html

PACKAGE = Path(__file__).resolve().parents[2] / "dist-firefox"
PLAYER = "http://www.bilibili.com/video/BV1xx411c7mD"


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # Firefox also checks for updates. Never forward those requests.
        pass

    def do_GET(self):
        if self.path != PLAYER:
            self.send_error(404)
            return
        html = b"<!doctype html>" + player_html().replace("ytp-right-controls", "bpx-player-control-bottom-right").encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.send_header("Content-Length", str(len(html)))
        self.end_headers()
        self.wfile.write(html)


def check(driver, base):
    def at(selector):
        return driver.find_element(By.CSS_SELECTOR, selector)

    wait = WebDriverWait(driver, 6)
    driver.get(base + "options.html")
    wait.until(lambda _: at("#pv-orig").text)
    Select(at("#opt-theme")).select_by_value("classic")
    wait.until(lambda _: at("body").get_attribute("class") == "theme-classic")
    at("[data-tab=appearance]").click()
    for style, blur in (("glass", 14), ("glass-mint", 18)):
        Select(at("#ap-box-style")).select_by_value(style)
        wait.until(lambda _: f"blur({blur}px)" in at("#preview-overlay").value_of_css_property("backdrop-filter"))
    at("#ap-show-phonetic").click()
    Select(at("#ap-ipa-accent")).select_by_value("en-GB")
    wait.until(lambda _: "kɑː" in at("#preview-overlay").text)
    at("#ap-show-trans").click()
    wait.until(lambda _: not at("#pv-trans").is_displayed())
    for width in (410, 768, 1280):
        driver.set_window_size(width, 850)
        for target in ("overview", "dubbing", "providers", "prompts", "srt", "vocab", "backup", "appearance"):
            at('[data-tab="' + target + '"]').click()
            assert driver.execute_script("return document.documentElement.scrollWidth <= innerWidth"), (width, target)
    driver.get(base + "popup.html?floating=1")
    wait.until(lambda _: "theme-classic" in at("body").get_attribute("class"))
    for panel in ("appearance", "lyrics", "download", "dubbing"):
        at("#btn-" + panel).click()
        assert at("#" + panel + "-panel").is_displayed()
        at("[data-close=" + panel + "]").click()
    print("Firefox layout, panels, storage, accent and theme passed")
    popup = driver.current_window_handle
    driver.switch_to.new_window("tab")
    player = driver.current_window_handle
    driver.get(PLAYER)
    wait.until(lambda _: at("#lt-player-toggle-btn").is_displayed())
    driver.switch_to.window(popup)
    driver.get(base + "options.html#srt")
    wait.until(lambda _: at("#srt-target-tab").get_attribute("value"))
    Select(at("#srt-src-lang")).select_by_value("en")
    at("#srt-raw-text").send_keys("1\n00:00:00,000 --> 00:00:09,000\n<< Water in the car. >>")
    at("#btn-apply-srt").click()
    wait.until(lambda _: "1" in at("#srt-status").text)
    driver.switch_to.window(player)
    overlay = at("#polysub-overlay-host").shadow_root
    wait.until(lambda _: "kɑː" in overlay.find_element(By.CSS_SELECTOR, ".lt-overlay-phonetic").text)
    assert overlay.find_element(By.CSS_SELECTOR, ".lt-overlay-orig").text == "Water in the car."
    frame = overlay.find_element(By.CSS_SELECTOR, "#lt-overlay")
    assert "blur(18px)" in frame.value_of_css_property("backdrop-filter")
    print("Firefox content script, glass styles, local subtitle import and IPA passed")


if __name__ == "__main__":
    gecko_id = json.loads((PACKAGE / "manifest.json").read_text())["browser_specific_settings"]["gecko"]["id"]
    uid = str(uuid.uuid4())
    options = webdriver.FirefoxOptions()
    if os.environ.get("FIREFOX_BINARY"):
        options.binary_location = os.environ["FIREFOX_BINARY"]
    options.add_argument("-headless")
    options.set_preference("extensions.webextensions.uuids", json.dumps({gecko_id: uid}))
    with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        options.set_preference("dom.security.https_first", False)
        options.set_preference("network.proxy.type", 1)
        for protocol in ("http", "ssl"):
            options.set_preference("network.proxy." + protocol, "127.0.0.1")
            options.set_preference("network.proxy." + protocol + "_port", server.server_port)
        try:
            # Firefox 162 requires this for WebDriver navigation to moz-extension: pages.
            service = Service(os.environ.get("GECKODRIVER"), service_args=["--allow-system-access"])
            with webdriver.Firefox(options=options, service=service) as browser:
                print(browser.capabilities["browserVersion"])
                # Load the actual unpacked build as in about:debugging. Selenium otherwise creates a temporary ZIP.
                addon = browser.execute("INSTALL_ADDON", {"path": str(PACKAGE), "temporary": True})
                assert addon["value"] == gecko_id
                check(browser, "moz-extension://" + uid + "/")
        finally:
            server.shutdown()
