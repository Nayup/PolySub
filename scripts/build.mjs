import * as esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const firefox = process.argv.includes("--firefox");
const DIST = path.join(ROOT, firefox ? "dist-firefox" : "dist");

const isProd = process.argv.includes("--prod");
const isWatch = process.argv.includes("--watch");

const notices = ["PRIVACY.txt", "THIRD_PARTY_NOTICES.txt", "LICENSE"];
const licenses = ["ipa-dict-MIT.txt", "GPL-3.0.txt", "CC-BY-SA-4.0.txt", "cmudict.txt"];

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function transformManifest() {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
  if (!Array.isArray(raw.content_scripts)) {
    throw new Error("manifest.json missing content_scripts array");
  }

  if (firefox) {
    // Use an event page for the local Firefox MV3 build. Never reuse another add-on's ID.
    raw.background = { scripts: [raw.background.service_worker] };
    raw.browser_specific_settings = { gecko: { id: "polysub-internal@local.invalid", strict_min_version: "140.0" } };
  }

  let mainCount = 0;
  let isolatedCount = 0;

  raw.content_scripts = raw.content_scripts.map((entry) => {
    if (entry.world === "MAIN") {
      mainCount++;
      return { ...entry, js: ["injected.js"] };
    }
    if (Array.isArray(entry.js) && entry.js.includes("content.js")) {
      isolatedCount++;
      return { ...entry, js: ["content.js"] };
    }
    return entry;
  });

  if (mainCount !== 1 || isolatedCount !== 1) {
    throw new Error(`Expected exactly 1 MAIN and 1 ISOLATED content_script entry, found MAIN=${mainCount}, ISOLATED=${isolatedCount}`);
  }

  fs.writeFileSync(path.join(DIST, "manifest.json"), JSON.stringify(raw, null, 2) + "\n", "utf8");
  return raw;
}

function transformHtml(filename, bundleScriptName) {
  const src = fs.readFileSync(path.join(ROOT, filename), "utf8");
  // Strip legacy sequential shared/i18n script tags now bundled into the entry IIFE
  const cleaned = src
    .replace(/^\s*<script\s+src="shared\/[^"]+"><\/script>\s*\r?\n/gm, "")
    .replace(/^\s*<script\s+src="i18n\.js"><\/script>\s*\r?\n/gm, "");

  const scriptMatches = [...cleaned.matchAll(/<script\b[^>]*>/gi)];
  if (scriptMatches.length !== 1 || !cleaned.includes(`<script src="${bundleScriptName}"></script>`)) {
    throw new Error(`${filename} must contain strictly 1 script tag (<script src="${bundleScriptName}"></script>), found ${scriptMatches.length}`);
  }
  fs.writeFileSync(path.join(DIST, filename), cleaned, "utf8");
}

function copyManifestIcons(manifest) {
  const iconPaths = new Set([
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {})
  ]);
  for (const rel of iconPaths) {
    const src = path.join(ROOT, rel);
    const dst = path.join(DIST, rel);
    if (!fs.existsSync(src)) throw new Error(`Missing manifest icon: ${rel}`);
    ensureDir(path.dirname(dst));
    fs.copyFileSync(src, dst);
  }
}

function copyIpaDataAssets() {
  const srcDir = path.join(ROOT, "assets", "ipa");
  if (!fs.existsSync(srcDir)) return;
  const dstDir = path.join(DIST, "data");
  ensureDir(dstDir);
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".tsv.gz")) {
      fs.copyFileSync(path.join(srcDir, entry.name), path.join(dstDir, entry.name));
    }
  }
}

function copyStaticAssets() {
  ensureDir(DIST);
  const manifest = transformManifest();
  transformHtml("popup.html", "popup.js");
  transformHtml("options.html", "options.js");
  copyManifestIcons(manifest);
  copyIpaDataAssets();
  for (const file of notices) fs.copyFileSync(path.join(ROOT, file), path.join(DIST, file));
  ensureDir(path.join(DIST, "licenses"));
  for (const file of licenses) fs.copyFileSync(path.join(ROOT, "docs/licenses", file), path.join(DIST, "licenses", file));
}

function cleanDist() {
  if (fs.existsSync(DIST)) {
    fs.rmSync(DIST, { recursive: true, force: true });
  }
  ensureDir(DIST);
}

function printSizeReport() {
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push({ rel: path.relative(DIST, full).replace(/\\/g, "/"), bytes: fs.statSync(full).size });
    }
  }
  walk(DIST);
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  let total = 0;
  for (const f of files) total += f.bytes;
  console.log(`\n[build] mode=${isProd ? "prod" : "dev"} files=${files.length} total=${(total / 1024).toFixed(1)} KB`);
  for (const f of files) {
    console.log(`  ${f.rel.padEnd(24)} ${(f.bytes / 1024).toFixed(1).padStart(7)} KB`);
  }
}

const jsOptions = {
  bundle: true,
  format: "iife",
  target: firefox ? ["firefox140"] : ["chrome116"],
  platform: "browser",
  splitting: false,
  minify: isProd,
  legalComments: isProd ? "none" : "inline",
  sourcemap: isProd ? false : "inline",
  charset: "utf8",
  logLevel: "warning",
  loader: { ".css": "text", ".png": "dataurl" },
  entryPoints: {
    background: path.join(ROOT, "src/entries/background.js"),
    injected: path.join(ROOT, "src/entries/injected.js"),
    content: path.join(ROOT, "src/entries/content.js"),
    popup: path.join(ROOT, "src/entries/popup.js"),
    options: path.join(ROOT, "src/entries/options.js")
  },
  outdir: DIST
};

const cssOptions = {
  loader: { ".svg": "dataurl" },
  bundle: true,
  minify: isProd,
  legalComments: isProd ? "none" : "inline",
  charset: "utf8",
  logLevel: "warning",
  entryPoints: {
    styles: path.join(ROOT, "styles.css"),
    popup: path.join(ROOT, "popup.css"),
    options: path.join(ROOT, "options.css")
  },
  outdir: DIST
};

async function run() {
  cleanDist();
  copyStaticAssets();

  if (isWatch) {
    const [jsCtx, cssCtx] = await Promise.all([esbuild.context(jsOptions), esbuild.context(cssOptions)]);
    await Promise.all([jsCtx.watch(), cssCtx.watch()]);
    let refresh;
    const changed = () => {
      clearTimeout(refresh);
      refresh = setTimeout(() => {
        try {
          copyStaticAssets();
          console.log("[build] updated static assets");
        } catch (err) { console.error("[build] static assets", err.message); }
      }, 120);
    };
    for (const file of ["manifest.json", "popup.html", "options.html", ...notices]) {
      fs.watchFile(path.join(ROOT, file), { interval: 300 }, changed);
    }
    for (const dir of ["assets/ipa", "icons", "docs/licenses"]) fs.watch(path.join(ROOT, dir), changed);
    console.log("[build] watching for changes...");
    return;
  }

  await Promise.all([esbuild.build(jsOptions), esbuild.build(cssOptions)]);
  printSizeReport();
}

run().catch((err) => {
  console.error("[build] failed:", err);
  process.exit(1);
});
