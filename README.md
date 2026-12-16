# PolySub

Chromium Manifest V3 browser extension for bilingual subtitles, instant contextual word/phrase lookup, synced lyrics, AI translation, and smooth subtitle visual effects on **YouTube** (`/watch`, `/shorts`, `/live`, `/embed`) and **Bilibili**.

## Features

- **Dual Subtitles & Smart Translation:** Sliding-window batch translation with IndexedDB persistent cache, multi-provider support (Google, Bing/Microsoft, MyMemory, Gemini, Groq, Ollama Local, OpenAI/OpenRouter Custom), and automatic fallback with exponential backoff.
- **Word & Phrase Lookup:** Shadow DOM fullscreen-safe dictionary popup, CJK `Intl.Segmenter` tokenization, CJK phonetics (`showPhonetic`), vocabulary bookmarking, and text-to-speech.
- **Synced Lyrics & AI Subtitles:** Multi-source lyrics lookup (LRCLIB, SimpMusic, LyricsPlus, Kugou), local `.SRT`/`.VTT` import/export, and Whisper speech-to-text.
- **Subtitle Effects & Customization:** 15+ smooth GPU-flicker-free word effects (*Lyric Glow, Karaoke Sweep, Pop/Float, Pill Highlight, Underline Glow, Spotlight Blur, Aurora Gradient, Ocean Wave, Liquid Ribbon, Soundwave Equalizer, Jelly Bounce, Starlight Drift, Neon Pulse Wave, Bass Impact*), 3 container styles (*Solid, Glassmorphism, Cinema Stroke*), 5 line transitions (*Off, Slide-Up, Fade Silk, Cascade Wave, Letter Expand*), draggable overlay, and pop-out floating control window.
- **Keyboard Shortcuts (UniKey-safe):** Instant seek between subtitle lines, loop current line, auto-pause shadowing mode, and customizable keybinds with a UniKey-friendly preset.

## Architecture

PolySub uses a **Modular Feature-based Architecture** with 3 Registries (Site Adapters, Translation/Lyrics Providers, Visual Effects), a Thin Chrome MV3 Platform Layer (including a Single-Writer Storage Coordinator in the Service Worker), and `esbuild` bundling 5 isolated MV3 execution contexts into `dist/`:

- `src/core/` — Pure domain logic, constants, wire message contracts, parsers, timing, backup sanitization (zero DOM/Chrome dependencies)
- `src/i18n/` — Localization dictionaries (`vi`, `en`, `zh`)
- `src/platform/` — Thin Chrome MV3 wrappers (`storage`, `storage-coordinator`, `messaging`, `permissions`, `sender-auth`, `idb-cache`)
- `src/providers/` — Translation provider registry, Lyrics sources, Whisper ASR client, HTTP retry client
- `src/adapters/` — Isolated YouTube & Bilibili adapters (MAIN world hooks + ISOLATED content adapters)
- `src/effects/` — Consolidated CSS (`effects.css`) + effect registry + 60fps wave animator shared by Shadow DOM overlay and Options preview
- `src/features/` — Feature controllers (`overlay`, `translation`, `lookup`, `asr`, `shortcuts`, `popup`, `options`, `ui-shared`)
- `src/entries/` — Thin composition roots (`background.js`, `injected.js`, `content.js`, `popup.js`, `options.js`)

## Build & Installation (Load Unpacked)

Requires Node.js 18+:

```bash
npm install
npm run build
```

Then load the generated `dist/` directory in Chrome / Brave / Edge:

1. Open `chrome://extensions` or `brave://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/` folder.

## Development & Verification

```bash
npm run build       # Production minified build -> dist/
npm run build:dev   # Development build with inline sourcemaps -> dist/
npm run watch       # Incremental rebuild on file changes
npm run check       # Static architecture & security boundary checks
npm run bench       # Hot-path performance benchmark + dist/ size report
npm test            # Full pipeline: build + boundary check + unit/integration/security tests
```

## Git Workflow

This repository follows a clean Git Flow + Conventional Commits convention:

- `main` — Production / stable branch
- `develop` — Integration branch for completed features
- Feature / fix branches: `feature/<name>`, `fix/<name>`, `refactor/<name>`, `docs/<name>`, `test/<name>`
- Commit format: `<type>(<scope>): <description>` (e.g., `feat(overlay): add Bass Impact effect`)

## License

MIT License — see [LICENSE](LICENSE).
