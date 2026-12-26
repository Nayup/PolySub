import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "src");
const DIST = path.join(ROOT, "dist");

const errors = [];

function walkJs(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJs(full));
    else if (entry.name.endsWith(".js")) out.push(full);
  }
  return out;
}

function rel(p) {
  return path.relative(ROOT, p).replace(/\\/g, "/");
}

const srcFiles = walkJs(SRC);
const graph = new Map();

for (const file of srcFiles) {
  const code = fs.readFileSync(file, "utf8");
  const imports = [];
  const importRe = /(?:import|export)\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/g;
  let m;
  while ((m = importRe.exec(code)) !== null) {
    const spec = m[1];
    if (spec.startsWith(".")) {
      const resolved = path.resolve(path.dirname(file), spec);
      if (resolved.endsWith(".js")) imports.push(resolved);
    }
  }
  graph.set(file, imports);

  const r = rel(file);

  // Rule (b): src/core/** must be 100% pure (zero platform/DOM/chrome/browser imports or globals)
  if (r.startsWith("src/core/")) {
    for (const dep of imports) {
      const dr = rel(dep);
      if (!dr.startsWith("src/core/")) {
        errors.push(`[Core Purity] ${r} imports non-core module ${dr}`);
      }
    }
    if (/\b(?:chrome|browser|document|window|HTMLElement)\b/.test(code)) {
      errors.push(`[Core Purity] ${r} references browser/DOM/extension global`);
    }
  }

  // Rule (c): MAIN world (injected.js + main-hook.js + main-registry.js) must have zero chrome/browser/platform access
  if (r === "src/entries/injected.js" || r.endsWith("/main-hook.js") || r === "src/adapters/main-registry.js") {
    for (const dep of imports) {
      const dr = rel(dep);
      if (dr.startsWith("src/platform/")) {
        errors.push(`[MAIN Isolation] ${r} imports platform module ${dr}`);
      }
    }
    if (/\b(?:chrome|browser)\.(?:runtime|storage|tabs|permissions|windows)\b/.test(code)) {
      errors.push(`[MAIN Isolation] ${r} references Chrome/Browser extension API`);
    }
  }

  // Rule (d): Background SW & providers must have zero DOM references
  if (r === "src/entries/background.js" || r.startsWith("src/providers/")) {
    if (/\b(?:document|window|HTMLElement|localStorage)\b/.test(code)) {
      errors.push(`[SW Purity] ${r} references DOM/window API`);
    }
  }

  // Rule (e): Content features must have zero site-specific IS_YT / IS_BILI branching
  if (r.startsWith("src/features/")) {
    if (/\b(?:IS_YT|IS_BILI)\b/.test(code)) {
      errors.push(`[Adapter Boundary] ${r} contains IS_YT / IS_BILI branching`);
    }
    const isContentFeature =
      r.startsWith("src/features/overlay/") ||
      r.startsWith("src/features/translation/") ||
      r.startsWith("src/features/lookup/") ||
      r.startsWith("src/features/asr/") ||
      r.startsWith("src/features/dubbing/") ||
      r.startsWith("src/features/shortcuts/");
    if (isContentFeature && /(?:youtube\.com|bilibili\.com|ytp-|bpx-player)/.test(code)) {
      errors.push(`[Adapter Boundary] Content feature ${r} contains site-specific hostname or selector`);
    }
  }

  // Rule (f): Zero direct storage.local.set outside src/platform/storage-coordinator.js
  if (r !== "src/platform/storage-coordinator.js") {
    if (/storage\.local\.set\b/.test(code)) {
      errors.push(`[Single-Writer Storage] ${r} calls storage.local.set directly (must use STORAGE_MUTATE)`);
    }
  }

  // Rule (g): Zero unsafe DOM sinks or dynamic eval in src/**
  if (/\b(?:innerHTML|outerHTML|insertAdjacentHTML|eval\s*\(|new\s+Function\s*\()/.test(code)) {
    errors.push(`[Security] ${r} uses forbidden sink (innerHTML/eval/new Function)`);
  }
}

// Rule (a): Zero circular dependencies across src/** (DFS cycle detection)
const WHITE = 0;
const GRAY = 1;
const BLACK = 2;
const color = new Map();
const stack = [];

function dfs(node) {
  color.set(node, GRAY);
  stack.push(node);
  for (const next of graph.get(node) || []) {
    const c = color.get(next) || WHITE;
    if (c === GRAY) {
      const idx = stack.indexOf(next);
      const cycle = [...stack.slice(idx), next].map(rel).join(" -> ");
      errors.push(`[Circular Dependency] ${cycle}`);
    } else if (c === WHITE && graph.has(next)) {
      dfs(next);
    }
  }
  stack.pop();
  color.set(node, BLACK);
}

for (const file of srcFiles) {
  if ((color.get(file) || WHITE) === WHITE) dfs(file);
}

// Also verify dist/*.js has zero unsafe sinks and zero direct storage.local.set in content/popup/options/injected
if (fs.existsSync(DIST)) {
  for (const name of ["background.js", "content.js", "injected.js", "popup.js", "options.js"]) {
    const fp = path.join(DIST, name);
    if (!fs.existsSync(fp)) continue;
    const code = fs.readFileSync(fp, "utf8");
    if (/\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/.test(code)) {
      errors.push(`[Security] dist/${name} contains forbidden HTML sink`);
    }
    if (name !== "background.js" && /storage\.local\.set\b/.test(code)) {
      errors.push(`[Single-Writer Storage] dist/${name} contains direct storage.local.set`);
    }
  }
}

if (errors.length > 0) {
  console.error(`[check-boundaries] FAILED with ${errors.length} violation(s):`);
  for (const e of errors) console.error("  - " + e);
  process.exit(1);
}

console.log(`[check-boundaries] PASS (${srcFiles.length} modules verified, 0 circular deps, 0 boundary/security violations)`);
