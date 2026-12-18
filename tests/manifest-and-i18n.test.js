const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");

function walkJs(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJs(p));
    else if (entry.name.endsWith(".js")) out.push(p);
  }
  return out;
}

test("dist/manifest.json is valid MV3 with least-privilege host_permissions and all referenced files exist", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(DIST, "manifest.json"), "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.host_permissions.length <= 6, `Expected minimal host_permissions, found ${manifest.host_permissions.length}`);
  assert.ok(Array.isArray(manifest.optional_host_permissions) && manifest.optional_host_permissions.length >= 10);

  const filesToCheck = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.options_ui.page,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap((cs) => [...(cs.js || []), ...(cs.css || [])])
  ];
  for (const rel of filesToCheck) {
    assert.ok(fs.existsSync(path.join(DIST, rel)), `Missing file referenced in dist/manifest.json: ${rel}`);
  }
});

test("all data-i18n keys in popup.html, options.html, and src/** exist in vi, en, and zh dictionaries", async () => {
  const { DT_I18N: dicts } = await import("../src/i18n/index.js");
  assert.ok(dicts.vi && dicts.en && dicts.zh);

  const htmlFiles = ["popup.html", "options.html"];
  const missing = [];
  for (const file of htmlFiles) {
    const html = fs.readFileSync(path.join(ROOT, file), "utf8");
    const matches = html.matchAll(/data-i18n(?:-(?:placeholder|title))?="([^"]+)"/g);
    for (const m of matches) {
      const key = m[1];
      for (const lang of ["vi", "en", "zh"]) {
        if (!dicts[lang][key]) missing.push(`${file}:${lang}:${key}`);
      }
    }
  }
  for (const fullPath of walkJs(path.join(ROOT, "src"))) {
    const src = fs.readFileSync(fullPath, "utf8");
    const rel = path.relative(ROOT, fullPath);
    const matches = src.matchAll(/\bt\(\s*["']([a-z0-9_]+)["']\s*\)/g);
    for (const m of matches) {
      const key = m[1];
      for (const lang of ["vi", "en", "zh"]) {
        if (!dicts[lang][key]) missing.push(`${rel}:${lang}:${key}`);
      }
    }
  }

  assert.deepEqual(missing, [], `Missing i18n keys: ${missing.join(", ")}`);
  for (const lang of ["vi", "en", "zh"]) {
    const raw = fs.readFileSync(path.join(ROOT, "src", "i18n", `${lang}.js`), "utf8");
    assert.ok(!/duaztube/i.test(raw), `src/i18n/${lang}.js should not contain stale DuazTube branding`);
  }
});

test("every getElementById in popup and options modules exists in its corresponding HTML file", () => {
  const pairs = [
    [[path.join(ROOT, "src/entries/popup.js"), ...walkJs(path.join(ROOT, "src/features/popup"))], "popup.html"],
    [[path.join(ROOT, "src/entries/options.js"), ...walkJs(path.join(ROOT, "src/features/options"))], "options.html"]
  ];
  const missingIds = [];
  for (const [jsFiles, htmlFile] of pairs) {
    const html = fs.readFileSync(path.join(ROOT, htmlFile), "utf8");
    for (const fp of jsFiles) {
      const js = fs.readFileSync(fp, "utf8");
      const rel = path.relative(ROOT, fp);
      for (const m of js.matchAll(/getElementById\(\s*["']([^"']+)["']\s*\)/g)) {
        const id = m[1];
        if (!html.includes(`id="${id}"`)) {
          missingIds.push(`${rel} -> #${id} missing in ${htmlFile}`);
        }
      }
    }
  }
  assert.deepEqual(missingIds, [], `Missing DOM IDs: ${missingIds.join(", ")}`);
});

test("popup.html and options.html expose the exact same glowMode, boxStyle, and lineTransition options", () => {
  const popupHtml = fs.readFileSync(path.join(ROOT, "popup.html"), "utf8");
  const optionsHtml = fs.readFileSync(path.join(ROOT, "options.html"), "utf8");
  const expectedGlow = ["none", "lyric", "wave", "karaoke", "pop", "pill", "underline", "spotlight", "aurora", "ripple", "ribbon", "equalizer", "jelly", "starlight", "pulsewave", "bass"];
  const expectedBox = ["solid", "glass", "glass-mint", "cinema"];
  const expectedAnim = ["none", "slide", "fade", "cascade", "expand"];

  for (const v of expectedGlow) {
    assert.ok(popupHtml.includes(`value="${v}"`), `popup.html missing glowMode ${v}`);
    assert.ok(optionsHtml.includes(`value="${v}"`), `options.html missing glowMode ${v}`);
  }
  for (const v of expectedBox) {
    assert.ok(popupHtml.includes(`value="${v}"`), `popup.html missing boxStyle ${v}`);
    assert.ok(optionsHtml.includes(`value="${v}"`), `options.html missing boxStyle ${v}`);
  }
  for (const v of expectedAnim) {
    assert.ok(popupHtml.includes(`value="${v}"`), `popup.html missing lineTransition ${v}`);
    assert.ok(optionsHtml.includes(`value="${v}"`), `options.html missing lineTransition ${v}`);
  }
});
