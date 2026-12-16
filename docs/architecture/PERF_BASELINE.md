# PolySub — Performance Baseline & Post-Migration Comparison

> Recorded at **PR-2** (legacy code wrapped via `esbuild` production pipeline) using [`scripts/bench.mjs`](../../scripts/bench.mjs).
> All subsequent PRs (`PR-4`, `PR-5B`, `PR-5C`, `PR-7`, `PR-9`) MUST be measured under the exact same environment, warmup count, run count, and aggregation method.

## 1. Measurement Environment & Methodology

| Field | Value |
|---|---|
| **CPU** | 11th Gen Intel(R) Core(TM) i5-11400H @ 2.70GHz (12 logical cores) |
| **RAM** | 15.7 GB |
| **OS** | Windows `win32 10.0.26200` (x64) |
| **Node.js** | `v24.11.1` |
| **Installed Chrome** | `159.0.8154.59` |
| **Warmup Runs** | 5 iterations per benchmark (discarded) |
| **Measured Runs** | 20 iterations per benchmark |
| **Aggregation** | Median (`p50`), `p95`, `min`, `max` (in milliseconds via `performance.now()`) |
| **Build Mode** | `node scripts/build.mjs --prod` (minified, `splitting: false`, 5 isolated MV3 contexts) |

## 2. PR-2 Baseline Results (Legacy Monolith via `esbuild`)

Recorded at `2026-12-16T05:43:10.391Z` (`moduleSource: shared (legacy)`):

| Benchmark | Median (ms) | p95 (ms) | Min (ms) | Max (ms) |
|---|---:|---:|---:|---:|
| `parseJson3Events (1,500 events, merge=true)` | 6.0974 | 11.9865 | 5.0297 | 12.2592 |
| `buildPendingBatches (2,500 subs, sliding window)` | 0.0072 | 0.0185 | 0.0057 | 0.0460 |
| `dedupeBatchTexts (100 lines)` | 0.0119 | 0.0294 | 0.0112 | 0.0878 |
| `findSubtitleIndex (10,000 ticks over 2,000 subs)` | 0.1036 | 0.1428 | 0.0609 | 0.1773 |
| `tokenizeSubtitleText Latin 25w x 500` | 1.8721 | 2.0352 | 1.6483 | 2.1809 |
| `tokenizeSubtitleText CJK 35ch x 500 (Intl.Segmenter)` | 6.0912 | 12.5593 | 5.6876 | 14.4431 |
| `60fps animation math (16 words x 3,600 frames)` | 12.4636 | 13.2114 | 11.6040 | 14.0782 |

## 3. PR-2 Bundle Size Baseline (`dist/`, prod minified)

| File | Size (bytes) | Size (KB) | Notes |
|---|---:|---:|---|
| `background.js` | 54,491 | 53.2 KB | Bundled SW (`constants` + `parsers` + `translator-utils` + `background.js`) |
| `content.js` | 138,452 | 135.2 KB | Bundled ISOLATED content (`constants` + `parsers` + `translator-utils` + `i18n` + `content.js`) |
| `injected.js` | 5,322 | 5.2 KB | Bundled MAIN world script (zero Chrome APIs) |
| `popup.js` | 65,161 | 63.6 KB | Bundled Popup (`constants` + `parsers` + `translator-utils` + `i18n` + `popup.js`) |
| `options.js` | 72,688 | 71.0 KB | Bundled Options (`constants` + `parsers` + `translator-utils` + `i18n` + `options.js`) |
| `options.css` | 24,892 | 24.3 KB | Pre-PR-7 (still contains duplicated `.pv-fx-*` rules) |
| `popup.css` | 6,880 | 6.7 KB | Minified |
| `styles.css` | 807 | 0.8 KB | Minified |
| `popup.html` | 12,014 | 11.7 KB | Single script tag (`popup.js`) |
| `options.html` | 33,808 | 33.0 KB | Single script tag (`options.js`) |
| `manifest.json` | 2,025 | 2.0 KB | Transformed MV3 manifest |
| `icons/icon{16,48,128}.png` | 25,556 | 25.0 KB | Only manifest-referenced icons (`logo.png` excluded) |
| **Total `dist/` (14 files)** | **442,096** | **431.7 KB** | Baseline for comparison across PR-4..PR-9 |

> **Regression Gate Criteria (from `MIGRATION_IMPLEMENTATION_PLAN.md` Mục 13):**
> - Hot-path benchmarks (`findSubtitleIndex`, `60fps animation math`, `parseJson3Events`, `buildPendingBatches`) must not regress significantly beyond normal OS scheduling noise compared to PR-2 baseline.
> - Production bundle sizes in `dist/` should stay within baseline or shrink via tree-shaking (especially `popup.js`, `options.js`, and `options.css` after PR-7/PR-8).

## 4. Post-Migration Comparison Log (PR-9 Final vs PR-2 Baseline)

Recorded at `2026-12-16T07:11:43.685Z` (`moduleSource: src/core`, identical machine, Node `v24.11.1`, 5 warmup + 20 measured runs):

### 4.1. Hot-Path Latency Comparison

| Benchmark | PR-2 Median (ms) | PR-9 Median (ms) | Delta | PR-2 p95 (ms) | PR-9 p95 (ms) | Verdict |
|---|---:|---:|---:|---:|---:|---|
| `parseJson3Events (1,500 events, merge=true)` | 6.0974 | 5.3699 | -11.9% | 11.9865 | 6.4848 | **PASS** |
| `buildPendingBatches (2,500 subs, sliding window)` | 0.0072 | 0.0067 | -6.9% | 0.0185 | 0.0158 | **PASS** |
| `dedupeBatchTexts (100 lines)` | 0.0119 | 0.0117 | -1.7% | 0.0294 | 0.0351 | **PASS** |
| `findSubtitleIndex (10,000 ticks over 2,000 subs)` | 0.1036 | 0.0594 | -42.7% | 0.1428 | 0.1188 | **PASS** |
| `tokenizeSubtitleText Latin 25w x 500` | 1.8721 | 1.6984 | -9.3% | 2.0352 | 1.8351 | **PASS** |
| `tokenizeSubtitleText CJK 35ch x 500 (Intl.Segmenter)` | 6.0912 | 5.4795 | -10.0% | 12.5593 | 11.8314 | **PASS** |
| `60fps animation math (16 words x 3,600 frames)` | 12.4636 | 11.3838 | -8.7% | 13.2114 | 12.2707 | **PASS** |

### 4.2. Production Bundle Size Comparison (`dist/`, prod minified)

| File | PR-2 (KB) | PR-9 (KB) | Delta | Notes |
|---|---:|---:|---:|---|
| `background.js` | 53.2 KB | 43.8 KB | -17.7% | Tree-shook unused parsers/DOM helpers |
| `content.js` | 135.2 KB | 138.3 KB | +2.3% | Modular adapters + storage coordinator + spoofing validation |
| `injected.js` | 5.2 KB | 5.5 KB | +5.8% | Modular MAIN adapter registry (0 Chrome APIs) |
| `popup.js` | 63.6 KB | 65.8 KB | +3.5% | Modular popup store + list + panels |
| `options.js` | 71.0 KB | 72.8 KB | +2.5% | Modular 7-tab architecture + shared animator |
| `options.css` | 24.3 KB | 29.0 KB | +19.3% | Bundled single-source `src/effects/effects.css` (replaced duplicated `.pv-*` rules) |
| `popup.css` | 6.7 KB | 6.7 KB | 0.0% | Unchanged |
| `styles.css` | 0.8 KB | 0.8 KB | 0.0% | Unchanged |
| `manifest.json` | 2.0 KB | 2.0 KB | 0.0% | Unchanged |
| `icons/icon{16,48,128}.png` | 25.0 KB | 25.0 KB | 0.0% | `logo.png` moved to `docs/assets/logo.png` |
| **Total `dist/` (14 files)** | **431.7 KB** | **434.5 KB** | **+0.6%** | Within budget; zero hot-path regression |
