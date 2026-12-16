import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");

const WARMUP_RUNS = 5;
const MEASURED_RUNS = 20;

async function loadModules() {
  const srcParsers = path.join(ROOT, "src/core/parsers/index.js");
  const srcUtils = path.join(ROOT, "src/core/translator-utils.js");
  if (fs.existsSync(srcParsers) && fs.existsSync(srcUtils)) {
    const parsers = await import("file:///" + srcParsers.replace(/\\/g, "/"));
    const utils = await import("file:///" + srcUtils.replace(/\\/g, "/"));
    return { parsers, utils, source: "src/core" };
  }
  const parsers = require(path.join(ROOT, "shared/parsers.js"));
  const utils = require(path.join(ROOT, "shared/translator-utils.js"));
  return { parsers, utils, source: "shared (legacy)" };
}

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  const median = n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const p95 = sorted[Math.min(n - 1, Math.ceil(n * 0.95) - 1)];
  return {
    medianMs: Number(median.toFixed(4)),
    p95Ms: Number(p95.toFixed(4)),
    minMs: Number(sorted[0].toFixed(4)),
    maxMs: Number(sorted[n - 1].toFixed(4))
  };
}

function bench(name, fn) {
  for (let i = 0; i < WARMUP_RUNS; i++) fn();
  const samples = [];
  for (let i = 0; i < MEASURED_RUNS; i++) {
    const t0 = performance.now();
    fn();
    samples.push(performance.now() - t0);
  }
  return { name, ...summarize(samples) };
}

function buildJson3Fixture(count = 1500) {
  const events = [];
  for (let i = 0; i < count; i++) {
    const start = i * 2100;
    events.push({
      tStartMs: start,
      dDurationMs: 2000,
      segs: [
        { utf8: i % 10 === 0 ? "[Music] Hello" : "Learning", tOffsetMs: 0 },
        { utf8: " a new", tOffsetMs: 320 },
        { utf8: " language opens", tOffsetMs: 680 },
        { utf8: " worlds.", tOffsetMs: 1120 }
      ]
    });
  }
  return { events };
}

function buildSubsFixture(count = 2500) {
  return Array.from({ length: count }, (_, i) => ({
    startMs: i * 1800,
    endMs: i * 1800 + 1650,
    text: `Subtitle line number ${i % 40} with repeated chorus cadence`,
    trans: "",
    phonetic: ""
  }));
}

function runWaveAnimationFrameBatch(wordCount = 16, frames = 3600) {
  const fakeStyles = Array.from({ length: wordCount }, () => ({ transform: "", p: "" }));
  let sink = 0;
  for (let f = 0; f < frames; f++) {
    const tSec = f * (1 / 60);
    const activeWordIdx = Math.floor((f / 20) % wordCount);
    const floatPos = activeWordIdx + ((f % 20) / 20);
    const modeIdx = f % 4;
    if (modeIdx === 0) {
      // karaoke
      fakeStyles[activeWordIdx].p = `${(((f % 20) / 20) * 100).toFixed(1)}%`;
    } else {
      for (let i = 0; i < wordCount; i++) {
        const dist = i - floatPos;
        const crest = -4.8 * Math.exp(-0.55 * dist * dist);
        if (modeIdx === 1) {
          const y = Math.sin(tSec * 3.1 - i * 0.62) * 3.8 + crest;
          fakeStyles[i].transform = `translate(0px, ${y.toFixed(2)}px)`;
          sink += y;
        } else if (modeIdx === 2) {
          const phase = tSec * 2.7 - i * 0.56;
          const y = Math.sin(phase) * 4.4 + crest * 0.9;
          const x = Math.cos(phase) * 2.1;
          const rot = Math.cos(phase) * 3.4;
          fakeStyles[i].transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${rot.toFixed(2)}deg)`;
          sink += rot;
        } else {
          const phase = tSec * 2.2 - i * 0.68;
          const x = Math.sin(phase) * 2.4;
          const y = Math.sin(phase * 2) * 2.4 + crest * 0.45;
          fakeStyles[i].transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
          sink += x + y;
        }
      }
    }
  }
  return sink;
}

function getDistSizes() {
  if (!fs.existsSync(DIST)) return null;
  const sizes = {};
  let total = 0;
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const rel = path.relative(DIST, full).replace(/\\/g, "/");
        const bytes = fs.statSync(full).size;
        sizes[rel] = bytes;
        total += bytes;
      }
    }
  }
  walk(DIST);
  return { totalBytes: total, files: sizes };
}

async function main() {
  const { parsers, utils, source } = await loadModules();
  const json3 = buildJson3Fixture(1500);
  const subs2500 = buildSubsFixture(2500);
  const subs2000 = subs2500.slice(0, 2000);
  const batch100 = subs2500.slice(0, 100).map((s) => s.text);
  const latinLine = "Learning a new language opens up a whole new world of culture, stories, and connections every single day you listen carefully to native speakers.";
  const cjkLine = "学习一门新的语言能够为我们打开一个充满文化故事和深刻交流的全新世界让我们每天都在进步";

  const results = [
    bench("parseJson3Events (1,500 events, merge=true)", () => parsers.parseJson3Events(json3, true)),
    bench("buildPendingBatches (2,500 subs, sliding window)", () => parsers.buildPendingBatches(subs2500, 1200, 15, { windowAhead: 32, windowBehind: 12 })),
    bench("dedupeBatchTexts (100 lines)", () => utils.dedupeBatchTexts(batch100)),
    bench("findSubtitleIndex (10,000 ticks over 2,000 subs)", () => {
      let cur = -1;
      for (let t = 0; t < 10000; t++) {
        cur = parsers.findSubtitleIndex(subs2000, (t * 360) % 3600000, cur);
      }
    }),
    bench("tokenizeSubtitleText Latin 25w x 500", () => {
      for (let i = 0; i < 500; i++) parsers.tokenizeSubtitleText(latinLine, "en");
    }),
    bench("tokenizeSubtitleText CJK 35ch x 500 (Intl.Segmenter)", () => {
      for (let i = 0; i < 500; i++) parsers.tokenizeSubtitleText(cjkLine, "zh-CN");
    }),
    bench("60fps animation math (16 words x 3,600 frames)", () => runWaveAnimationFrameBatch(16, 3600))
  ];

  const report = {
    recordedAt: new Date().toISOString(),
    moduleSource: source,
    environment: {
      cpu: os.cpus()[0]?.model || "unknown",
      cpuCores: os.cpus().length,
      totalRamGb: Number((os.totalmem() / (1024 ** 3)).toFixed(1)),
      platform: `${os.platform()} ${os.release()} (${os.arch()})`,
      nodeVersion: process.version,
      warmupRuns: WARMUP_RUNS,
      measuredRuns: MEASURED_RUNS,
      aggregation: "median (p50), p95, min, max"
    },
    benchmarks: results,
    distSizes: getDistSizes()
  };

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log(`=== PolySub Performance Benchmark (${source}) ===`);
  console.log(`Env: ${report.environment.cpu} (${report.environment.cpuCores} cores), ${report.environment.totalRamGb} GB RAM, ${report.environment.platform}, Node ${report.environment.nodeVersion}`);
  console.log(`Runs: ${WARMUP_RUNS} warmup + ${MEASURED_RUNS} measured\n`);
  for (const r of results) {
    console.log(`${r.name.padEnd(54)} median=${String(r.medianMs).padStart(7)}ms  p95=${String(r.p95Ms).padStart(7)}ms  [min=${r.minMs}, max=${r.maxMs}]`);
  }
  if (report.distSizes) {
    console.log(`\ndist/ total: ${(report.distSizes.totalBytes / 1024).toFixed(1)} KB`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
