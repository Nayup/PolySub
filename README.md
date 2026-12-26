# PolySub

Chromium Manifest V3 browser extension for bilingual subtitles, instant contextual word/phrase lookup, synced lyrics, AI translation, and smooth subtitle visual effects on **YouTube** (`/watch`, `/shorts`, `/live`, `/embed`) and **Bilibili**.

[UI walkthrough, design decisions and test coverage (Vietnamese)](docs/audit/UI_REDESIGN.md) · [Subtitle lookup](docs/assets/ui/dict.png) · [Settings](docs/assets/ui/overview.png)

## Features

- **Dual Subtitles & Smart Translation:** Sliding-window batch translation with IndexedDB persistent cache, multi-provider support (Google, Bing/Microsoft, MyMemory, Gemini, Groq, Ollama Local, OpenAI/OpenRouter Custom), and automatic fallback with exponential backoff.
- **AI dubbing** reads timed captions with system, local or cloud voices in the selected video frame. [Hướng dẫn thuyết minh bằng tiếng Việt](docs/AI_DUBBING.md)
- **Word & Phrase Lookup:** Shadow DOM fullscreen-safe dictionary popup, CJK `Intl.Segmenter` tokenization, CJK phonetics (`showPhonetic`), vocabulary bookmarking, and text-to-speech.
- **Synced Lyrics & AI Subtitles:** Multi-source lyrics lookup (LRCLIB, SimpMusic, LyricsPlus, Kugou), local `.SRT`/`.VTT` import/export, and Whisper speech-to-text.
- **Subtitle Effects & Customization:** 15+ smooth GPU-flicker-free word effects (*Lyric Glow, Karaoke Sweep, Pop/Float, Pill Highlight, Underline Glow, Spotlight Blur, Aurora Gradient, Ocean Wave, Liquid Ribbon, Soundwave Equalizer, Jelly Bounce, Starlight Drift, Neon Pulse Wave, Bass Impact*), 4 container styles (*Solid, Classic frosted glass, Mint frosted glass, Cinema Stroke*), 5 line transitions (*Off, Slide-Up, Fade Silk, Cascade Wave, Letter Expand*), draggable overlay, and pop-out floating control window.
- **Keyboard Shortcuts (UniKey-safe):** Instant seek between subtitle lines, loop current line, auto-pause shadowing mode, and customizable keybinds with a UniKey-friendly preset.

## Playback and recovery

- Turning PolySub off stops automatic translation and Whisper recording across tabs. Switching it back on resumes subtitles. Restart Whisper manually to record again.
- With only the original subtitle layer enabled, you can still request a full translation from the download panel.
- A selected track, imported subtitle file or synced lyrics stay selected until you change the source or video. If the overlay has no replacement line, native captions remain available.
- The YouTube track picker remembers a manual choice while captions load, including when you reopen the popup. If YouTube returns empty captions, PolySub can request the public watch-page transcript in the chosen language. On multilingual videos it checks the returned text and skips ambiguous tracks, including automatic captions when a creator track exists in the same language.
- **Backup & Restore** previews changes before applying them. A supplied vocabulary list or lyrics offset map replaces the corresponding collection. Missing settings, including omitted API keys, keep their current values. Exported backups omit API keys by default.
- PolySub keeps one local recovery copy of the data replaced by the last successful import. Use **Restore data from before the last import** to review and undo it. Recovery also replaces the previous recovery copy.

## Architecture

PolySub uses a **Modular Feature-based Architecture** with 3 Registries (Site Adapters, Translation/Lyrics Providers, Visual Effects), a Thin Chrome MV3 Platform Layer (including a Single-Writer Storage Coordinator in the Service Worker), and `esbuild` bundling 5 isolated MV3 execution contexts into `dist/`:

- `src/core/` — Pure domain logic, constants, wire message contracts, parsers, timing, backup sanitization (zero DOM/Chrome dependencies)
- `src/i18n/` — Localization dictionaries (`vi`, `en`, `zh`)
- `src/platform/` — Thin Chrome MV3 wrappers (`storage`, `storage-coordinator`, `messaging`, `permissions`, `sender-auth`, `idb-cache`)
- `src/providers/` — Translation provider registry, Lyrics sources, Whisper ASR client, HTTP speech synthesis, HTTP retry client
- `src/adapters/` — Isolated YouTube & Bilibili adapters (MAIN world hooks + ISOLATED content adapters)
- `src/effects/` — Consolidated CSS (`effects.css`) + effect registry + 60fps wave animator shared by Shadow DOM overlay and Options preview
- `src/features/` — Feature controllers (`overlay`, `translation`, `lookup`, `asr`, `dubbing`, `shortcuts`, `popup`, `options`, `ui-shared`)
- `src/entries/` — Thin composition roots (`background.js`, `injected.js`, `content.js`, `popup.js`, `options.js`)

## Build & Installation (Load Unpacked)

Use Node.js 24 for the build and test suite.

```bash
npm install
npm run build
```

Then load the generated `dist/` directory in Chrome / Brave / Edge:

1. Open `chrome://extensions` or `brave://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/` folder.

### AI dubbing

Load the unpacked build, open a video with timed captions or import SRT/VTT, then click the speaker icon in the popup and choose **Start**. The selected frame owns playback. Voice preferences are shared. Switching TTS services stops narration in other frames until activated again. Narration requests translations even if the translation layer is hidden. Live Whisper and untimed DOM captions are excluded.

In **AI dubbing**, select a system voice installed for the target language, or configure a provider. Save, then preview. The regular mode lowers original audio while speaking. Replace silences the entire original mix including music. Custom sets both speaking and idle levels relative to the player. Muting the video also mutes narration. The system voice driver depends on installed voices, caps volume at 100%, and resumes from the last reported word when available. Clips synthesized by HTTP services use pitch-preserving media playback with Web Audio gain. Late phrases are skipped to keep time with the video.

* Local TTS accepts an OpenAI-compatible HTTP endpoint such as `http://127.0.0.1:8000/v1/audio/speech`. Enter the model and voice IDs from your own server. The optional server check calls `/v1/models`. A server can support synthesis even when discovery is unavailable.
* Google Cloud TTS, Azure AI Speech, ElevenLabs and the legacy OpenAI Speech endpoint use your own provider accounts. Keys stay in extension session storage. Re-enter them after restarting the browser. Provider billing and limits apply, including previews. The legacy OpenAI option uses the existing Speech API and may stop working when the provider retires it.
* The audio cache stores compressed responses only, up to 50 MB and 1,000 entries by default, with a seven-day read limit. Set the size to zero to bypass disk caching. Clear cached clips in the translation provider settings. See `PRIVACY.txt` for data flows.
* After building, run `python -B tests/e2e/dubbing.py` to exercise playback and a simulated local endpoint in a temporary Chromium profile. No API keys or paid services are required.

### Temporary Firefox build

Run `npm run build:firefox`. In Firefox, go to `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and open `dist-firefox/manifest.json`. This unsigned MV3 build uses an event page and a local test ID. The Chromium build keeps its service worker and manifest.

For the optional offline Firefox UI test, install Python Playwright and Selenium, then run `python -B tests/e2e/firefox_ui.py`. Set `FIREFOX_BINARY` and `GECKODRIVER` for local executables or use Selenium Manager. The test uses a disposable profile and geckodriver's `--allow-system-access` flag to open extension pages.

## Development & Verification

```bash
npm run build       # Production minified build -> dist/
npm run build:dev   # Development build with inline sourcemaps -> dist/
npm run watch       # Incremental rebuild on file changes
npm run check       # Static architecture & security boundary checks
npm run bench       # Hot-path performance benchmark + dist/ size report
npm test            # Full pipeline: build + boundary check + unit/integration/security tests
```

To exercise the internal ZIP after the Node suite, install Python Playwright 1.60.0 and Chromium (`python -m playwright install chromium`) and run `npm run test:e2e`. The scripts use temporary profiles, controlled network responses and synthetic audio. Run `python -B tests/e2e/performance.py` separately on an idle machine. Run `node scripts/build-ipa-dict.mjs --verify` for the online dictionary reproduction check.

Read [the privacy notice](PRIVACY.txt) before testing with personal content. Ollama and custom loopback translation block cloud fallback and online helpers by default. Check the configured endpoints for both translation and Whisper. In the popup, use Up and Down to choose a line, Enter to seek or Right to focus a word in the video with original subtitles enabled. Move between words with Left and Right. Enter opens lookup and Escape closes it.

## Git Workflow

This repository follows a clean Git Flow + Conventional Commits convention:

- `main` — Production / stable branch
- `develop` — Integration branch for completed features
- Feature / fix branches: `feature/<name>`, `fix/<name>`, `refactor/<name>`, `docs/<name>`, `test/<name>`
- Commit format: `<type>(<scope>): <description>` (e.g., `feat(overlay): add Bass Impact effect`)

## License

Project code uses the [MIT license](LICENSE). The [third-party data notices](THIRD_PARTY_NOTICES.txt) list separate terms for both IPA dictionaries. External distribution is pending review.
