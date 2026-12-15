# PolySub

Chromium Manifest V3 browser extension for bilingual subtitles, instant contextual word/phrase lookup, synced lyrics, AI translation, and smooth subtitle visual effects on **YouTube** (`/watch`, `/shorts`, `/live`, `/embed`) and **Bilibili**.

## Features

- **Dual Subtitles & Smart Translation:** Sliding-window batch translation with IndexedDB persistent cache, multi-provider support (Google, Bing/Microsoft, MyMemory, Gemini, Groq, Ollama Local, OpenAI/OpenRouter Custom), and automatic fallback with exponential backoff.
- **Word & Phrase Lookup:** Shadow DOM fullscreen-safe dictionary popup, CJK `Intl.Segmenter` tokenization, CJK phonetics (`showPhonetic`), vocabulary bookmarking, and text-to-speech.
- **Synced Lyrics & AI Subtitles:** Multi-source lyrics lookup (LRCLIB, SimpMusic, LyricsPlus, Kugou), local `.SRT`/`.VTT` import/export, and Whisper speech-to-text.
- **Subtitle Effects & Customization:** 15+ smooth GPU-flicker-free word effects (*Lyric Glow, Karaoke Sweep, Pop/Float, Pill Highlight, Underline Glow, Spotlight Blur, Aurora Gradient, Ocean Wave, Liquid Ribbon, Soundwave Equalizer, Jelly Bounce, Starlight Drift, Neon Pulse Wave, Bass Impact*), 3 container styles (*Solid, Glassmorphism, Cinema Stroke*), 5 line transitions (*Off, Slide-Up, Fade Silk, Cascade Wave, Letter Expand*), draggable overlay, and pop-out floating control window.
- **Keyboard Shortcuts (UniKey-safe):** Instant seek between subtitle lines, loop current line, auto-pause shadowing mode, and customizable keybinds with a UniKey-friendly preset.

## Installation (Load Unpacked)

1. Open `chrome://extensions` or `brave://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this repository folder.

## Testing

Requires Node.js 18+ (zero external dependencies):

```bash
npm test
```

## Git Workflow

This repository follows a clean Git Flow + Conventional Commits convention:

- `main` — Production / stable branch
- `develop` — Integration branch for completed features
- Feature / fix branches: `feature/<name>`, `fix/<name>`, `refactor/<name>`, `docs/<name>`, `test/<name>`
- Commit format: `<type>(<scope>): <description>` (e.g., `feat(overlay): add Bass Impact effect`)

## License

MIT License — see [LICENSE](LICENSE).
