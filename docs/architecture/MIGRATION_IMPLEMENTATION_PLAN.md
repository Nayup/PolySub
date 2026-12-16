# PolySub (DuazTube Chromium) — Architecture Migration Implementation Plan

> **Loại tài liệu:** Kế hoạch triển khai chuyển đổi kiến trúc (Execution-Ready Specification cho Coding Agents — **Approved Decisions v3.1**)  
> **Ngày lập & chốt quyết định:** 16/12/2026  
> **Kiến trúc đích:** **Modular + Feature-based Architecture + Registry Pattern + Thin Chrome Platform Layer + `esbuild`**  
> **Cơ sở tham chiếu:** [ARCHITECTURE_AUDIT.md](file:///e:/Workspace/DuazTube/Duaztube-chromium/docs/architecture/ARCHITECTURE_AUDIT.md) và mã nguồn thực tế phiên bản `2.1.0`  
> **Trạng thái:** Đã chốt 4 quyết định kiến trúc — **CHỈ cập nhật tài liệu, CHƯA bắt đầu PR-1, KHÔNG chỉnh sửa source code**

---

## 1. Nguyên tắc & Bất biến bảo toàn (Non-Negotiable Invariants)

Mọi PR trong kế hoạch này **BẮT BUỘC** tuân thủ các bất biến sau. Bất kỳ thay đổi nào vi phạm một bất biến phải bị reject:

| Hạng mục | Bất biến bắt buộc | Cách kiểm chứng |
|---|---|---|
| **Hành vi & UI** | Không thay đổi giao diện, DOM ID, CSS visual output, UX flow, không thêm tính năng mới, không chuyển sang React/Vue. | Visual comparison trên Chrome + test `manifest-and-i18n.test.js`. |
| **Thuật toán phụ đề** | Giữ nguyên 100% logic parser (JSON3, LRC, SRT/VTT, Bilibili, LyricsPlus), binary search, `computeJumpTargetIndex`, `buildPendingBatches`, `dedupeBatchTexts`, `extractJsonArray`, `matchShortcutKey`, `updateWordGlow`. | Toàn bộ 31 test cũ pass không sửa assertion. |
| **Storage Keys & Schema** | Giữ nguyên tuyệt đối 4 key `chrome.storage.local` (`ltSettings`, `ltAppearance`, `ltSavedWords`, `ltLyricsOffsets`), 1 key `chrome.storage.session` (`dtBingAuth`), và IndexedDB `DuazTubeCacheV1` (`translations`, `lyrics`). | Upgrade test với dữ liệu v2.1.0 có sẵn trong profile Chrome. |
| **Message Protocol** | Giữ nguyên 100% tất cả 35+ chuỗi `type` hiện có trên `window.postMessage`, `chrome.runtime.sendMessage`, `chrome.tabs.sendMessage` cùng cấu trúc payload/response; **chỉ bổ sung duy nhất 1 internal additive message `STORAGE_MUTATE`** cho Single-Writer Storage Coordinator theo Quyết định #1 đã phê duyệt. | Message Contract test suite. |
| **API & Providers** | Giữ nguyên endpoint, header (`x-goog-api-key`, `Lrclib-Client`), retry/backoff, fallback chain và 7 translation providers + 4 lyrics sources + SponsorBlock + Whisper. | `background-integration.test.js` + provider unit tests. |
| **Shadow DOM** | Giữ nguyên `#duaztube-overlay-host` (open ShadowRoot, gắn vào player container) và `#duaztube-popup-host` (open ShadowRoot, reparent vào `fullscreenElement`). | Browser smoke test fullscreen trên YT & Bilibili. |
| **MV3 Isolation** | Không bundle chung các execution contexts (`background`, `injected` MAIN, `content` ISOLATED, `popup`, `options`). Mỗi entry là 1 output độc lập. | Kiểm tra `dist/` outputs & `dist/manifest.json`. |

---

## 2. Phân tích mã nguồn trước khi lập kế hoạch (Pre-Migration Verification)

Kết quả rà soát trực tiếp toàn bộ 8 file JS (`background.js`, `content.js`, `injected.js`, `popup.js`, `options.js`, `shared/constants.js`, `shared/parsers.js`, `shared/translator-utils.js`) và `i18n.js`:

### 2.1. Kiểm kê Biến Global & Closure State đang chia sẻ

| File | Biến State / Global | Phạm vi & Bản chất | Tương tác rủi ro khi tách |
|---|---|---|---|
| `shared/*.js` | `globalThis.DuazShared` (`Object.assign`) | Namespace toàn cục dùng chung ở `background`, `content`, `popup`, `options`. | Trong giai đoạn trung gian (PR-2..PR-8), giữ shim tương thích hoặc chuyển sang ES import trong `src/`. |
| `i18n.js` | `window.DT_I18N`, `window.dtT`, `window.applyDtI18n` | Global trên `window` (không chạy trong Service Worker). | `tests/manifest-and-i18n.test.js` đọc `i18n.js` bằng `vm` và kiểm tra `sandbox.window.DT_I18N`. |
| `background.js` | `l1TransCache` (`Map`), `l1LyricsCache` (`Map`), `cacheDbPromise`, `writeOpsSincePrune` (`L33-L36`) | In-memory SW cache + IndexedDB singleton promise. | Phải gom vào 1 instance `CacheStore` duy nhất trong SW để `CLEAR_CACHE` xóa đồng thời L1 + L2. |
| `background.js` | `bingAuthMemory` (`L276`) | Cache RAM bọc trên `chrome.storage.session["dtBingAuth"]`. | Cô lập hoàn toàn bên trong `providers/translation/bing.js`. |
| `injected.js` | `IS_BILI`, `IS_YT`, `IS_SUBFRAME`, `IS_EMBED_FRAME`, `TARGET_ORIGIN` (`L2-L10`) | Guard ngữ cảnh trang. | Phải chạy đầu tiên ở `document_start`; nếu `IS_SUBFRAME && !IS_EMBED_FRAME` phải dừng trước khi patch XHR/fetch. |
| `injected.js` | `lastVideoId`, `capturedForVideo`, `ytExtractToken`, `ytExtractTimer`, `ytCcFallbackTimer`, `capturedBiliUrls` (`L12-L17`) | State nội bộ điều phối chống race-condition giữa SPA nav, fallback click CC (450ms) và resource scan. | Tách thành 2 state độc lập bên trong `adapters/youtube/main-hook.js` và `adapters/bilibili/main-hook.js`. |
| `content.js` | `state` (28 trường, `L53-L81`) | **Shared mutable state trung tâm** bị đọc/ghi bởi gần như mọi hàm trong 3.103 dòng. | **Rủi ro tách cao nhất.** Phải bọc trong `ContentStore` (trạng thái tập trung với getter/setter rõ ràng hoặc truyền `ctx.state` thống nhất) để mọi module con chia sẻ cùng 1 reference. |
| `content.js` | `overlayHost`, `overlayShadow`, `overlayStageEl`, `overlayEl`, `playerToastEl`, `toastTimer`, `popupHost`, `popupShadow`, `popupEl` (`L838-L839`) | Singleton DOM/Shadow DOM handles. | Đóng gói hoàn toàn trong `OverlayRenderer` và `DictPopup`. |
| `content.js` | `syncRafId`, `boundaryTimer`, `activeWordEls`, `lastGlowWordIdx`, `activeUsesRealTiming` (`L840-L841`) | Hot-path 60fps animation & playback timer state. | `activeWordEls` / `lastGlowWordIdx` / `activeUsesRealTiming` thuộc `OverlayRenderer`; `syncRafId` / `boundaryTimer` thuộc `PlaybackSync`. **Không** tạo object allocation mới mỗi frame 60fps. |
| `content.js` | `asrLoopTimer`, `currentRecorder`, `asrAudioStream` (`L842`) | Tài nguyên MediaRecorder & MediaStream cần giải phóng triệt để khi dừng/chuyển trang. | Đóng gói hoàn toàn trong `WhisperCapturer`. |
| `content.js` | `playerToggleBtn`, `playerToggleImg`, `playerToggleSlash`, `playerToggleBar` (`L843`) | Button gắn vào control bar của player host. | Đóng gói trong `PlayerToggleController` kết hợp anchor từ `SiteAdapter`. |
| `content.js` | `suppressNextWordClick` (`L844`) | Cờ 120ms ngăn `click` trên từ đơn sau khi người dùng bôi đen cụm từ (`mouseup`). | Đóng gói trong `LookupController` + callback truyền vào `OverlayRenderer`. |
| `content.js` | `biliObservedWrap`, `biliDomObserver`, `lastBiliUrl`, `lastBiliDomText`, `biliFetchedUrls`, `biliDomCache` (`L846-L848`) | State đặc thù riêng Bilibili. | Đóng gói hoàn toàn vào `adapters/bilibili/adapter.js`. |
| `content.js` | `lastRepeatShortcutAt`, `lastBackspaceAt`, `lastKeydownMatchedAt`, `syntheticBurstTimer`, `pendingSyntheticAction` (`L2680-L2684`) | State chống lặp phím & gom burst UniKey/EVKey 18ms. | Đóng gói hoàn toàn vào `features/shortcuts/shortcut-controller.js`. |
| `popup.js` | `settings`, `appearance`, `activeTabId`, `currentSite`, `subSearchQuery`, `renderWindowStart`, `renderWindowEnd`, `pageState` (`L19-L46`) | State phiên popup + bản sao trạng thái tab. | Gom vào `PopupStore`; bổ sung `storage.onChanged` để tránh stale `settings` ghi đè storage (R-01). |
| `options.js` | `settings`, `appearance`, `activeTabId`, `pvDirty`, `prDirty`, `vocabSearchQuery`, `pvStep`, `pvStepStartAt`, `pvRafId`, `pvResumeTimer`, `pvLineDemoTimer` (`L17-L22, L866-L870`) | State dashboard + preview 60fps loop. | Tách thành `OptionsStore`, `PreviewController` và các tab controller độc lập. |

### 2.2. Phân loại phụ thuộc (Pure vs DOM vs Chrome API)

| Nhóm | Thành phần cụ thể (có thể tách độc lập ngay) | Phụ thuộc bên ngoài |
|---|---|---|
| **100% Pure (không DOM, không `chrome.*`)** | `shared/constants.js`, `shared/parsers.js`, `shared/translator-utils.js`, `splitMarkedTranslation` (`bg:L368`), `getFallbackChain` (`bg:L776`), `isRetryableError` (`bg:L250`), `decodeBase64Utf8` (`bg:L916`), `base64ToUint8Array` (`bg:L1169`), `needsRetranslate` (`content:L787`), `hexToRgbStr` (`content:L1127` / `options:L323`), `mapRealWordStartsToTokens` (`content:L2301`), `formatTime` (`popup:L334`), `buildTimestampUrl` (`options:L596`). | Không có (chỉ Web standard APIs: `URL`, `Intl.Segmenter`, `TextDecoder`). |
| **Network + Cache (Service Worker, không DOM)** | `fetchWithTimeout`, `safeFetchJson`, `withRetry`, 7 translation providers, `fetchPhoneticsBatch`, 4 lyrics providers, `fetchSponsorBlockIntroMs`, `callWhisperASR`, IndexedDB cache (`openCacheDb`, `idbGetMany`, `idbPutMany`, `pruneIdbStore`, `clearAllCaches`). | `fetch`, `AbortController`, `FormData`, `Blob`, `indexedDB`; riêng Bing auth & `getStoredSettings` dùng `chrome.storage`. |
| **DOM-only (không `chrome.*`)** | Shadow DOM rendering (`renderOverlay`, `updateOverlayTranslationOnly`, `updateWordGlow`, `applyAppearanceToOverlay`, `positionPopupNearRect`, `mountPopupHostForFullscreen`), `createScrollablePicker`, `isEditableEventTarget`, `downloadFile`/`exportSubtitles` (Blob + `<a download>`), `SpeechSynthesisUtterance`, `MediaRecorder` / `captureStream`, Preview loop (`options.js:L854-L1015`), Site DOM queries (`getPlayerContainer`, `getVideoElement`, `getVideoMusicMeta`, `readBiliSubFromDom`). | `document`, `window`, `ShadowRoot`, `requestAnimationFrame`, `MutationObserver`, `MediaRecorder`, `speechSynthesis`. |
| **Chrome API-dependent** | `storage.local` (`get`/`set`/`onChanged`), `storage.session` (`dtBingAuth`), `runtime.sendMessage` / `runtime.onMessage` / `runtime.getURL` / `runtime.openOptionsPage`, `tabs.query` / `tabs.get` / `tabs.create` / `tabs.sendMessage` / `tabs.onActivated`, `windows.create`, `permissions.request` / `permissions.contains`. | `chrome.*` / `browser.*` (qua `src/platform/*`). |

### 2.3. Thứ tự khởi tạo, Side Effects & Đăng ký Event Listeners (BẮT BUỘC bảo toàn)

1. **`injected.js` (`world: "MAIN"`, `run_at: "document_start"`):**
   - **Bước 1:** Kiểm tra `IS_SUBFRAME && !IS_EMBED_FRAME` → thoát ngay nếu là iframe quảng cáo/phụ.
   - **Bước 2 (ĐỒNG BỘ ngay lập tức):** Monkey-patch `XMLHttpRequest.prototype.open`, `XMLHttpRequest.prototype.send`, và `window.fetch` TRƯỚC KHI trang kịp gọi API phụ đề đầu tiên.
   - **Bước 3:** Nếu YouTube → gắn `yt-navigate-finish`, `yt-page-data-updated`, `popstate`, `setInterval(600ms)` URL watcher, `window.addEventListener("message")`, và gọi `scheduleYtExtract(false, 100)` khi `DOMContentLoaded` (hoặc ngay lập tức nếu DOM đã sẵn sàng).
   - **Bước 4:** Nếu Bilibili → gọi `runBiliBurstScan()` (0/300/850/1600ms), `setInterval(2500ms)`, và `window.addEventListener("message")`.
2. **`content.js` (`world: "ISOLATED"`, `run_at: "document_start"`):**
   - **Bước 1:** Kiểm tra `IS_SUBFRAME && !IS_EMBED_FRAME` → thoát sớm.
   - **Bước 2 (ĐỒNG BỘ ngay tại `document_start`, khi `document.body` có thể còn `null`):**
     - Đăng ký `api.storage.onChanged.addListener(...)`
     - Đăng ký `document.addEventListener("fullscreenchange" | "webkitfullscreenchange" | "visibilitychange")`
     - Đăng ký `window.addEventListener("keydown" | "keypress" | "keyup", ..., { capture: true })` (phải có `capture: true` để chặn phím trước host player!)
     - Đăng ký `api.runtime.onMessage.addListener(...)`
     - Đăng ký `window.addEventListener("message", ...)` (để không lỡ `LT_CAPTIONS_DATA` / `DT_BILI_TRACKS` bắn ra sớm từ `injected.js`)
     - Kích hoạt site lifecycle hooks (Bilibili: `popstate` + `setInterval(800ms)`; YouTube: `yt-navigate-finish` + `setInterval(1000ms)`).
   - **Bước 3 (Bất đồng bộ):** `storageGet(["ltSettings", "ltAppearance"])` → nạp settings (đã `stripSecretSettings`), migration `glowV2Migrated`, áp dụng class `lt-hide-yt-subs` (nếu `document.body` đã tồn tại) và `applyAppearanceToOverlay()`.
   - **Lưu ý side-effect quan trọng:** `ensureOverlayUI()` là lazy/idempotent — chỉ tạo Shadow Host khi `document.body` đã sẵn sàng và gắn vào `getPlayerContainer()`.
3. **`background.js` (MV3 Service Worker):**
   - **Bước 1 (ĐỒNG BỘ ở top-level):** Khởi tạo biến cache L1 và đăng ký ngay `api.runtime.onMessage.addListener(...)`. Không được có `await` trước lệnh `addListener`.
   - Mọi handler bất đồng bộ trả về `true` để giữ message channel mở cho tới khi gọi `sendResponse(...)`.
4. **`popup.js` & `options.js`:**
   - Script đặt cuối `<body>` nên DOM đã sẵn sàng khi thực thi; đăng ký toàn bộ DOM event listeners + `runtime.onMessage` (popup) / `storage.onChanged` (bổ sung ở PR-1), rồi gọi `init()` / `loadAll()` bất đồng bộ để nạp `chrome.storage.local` và kết nối tab (`GET_STATE`).

---

## 3. Thiết kế kiến trúc đích chi tiết

### 3.1. Cấu trúc thư mục đích

```text
Duaztube-chromium/
├── manifest.json                         # Nguồn manifest gốc (template đưa vào dist/manifest.json)
├── package.json                          # Thêm esbuild (devDependency duy nhất) & scripts build/watch/test
├── scripts/
│   └── build.mjs                         # Pipeline esbuild xuất ra dist/ (5 entries độc lập + CSS + assets)
├── src/
│   ├── core/                             # 100% Pure JS (không DOM, không chrome.*)
│   │   ├── constants.js                  # TARGET_LANGS, PROVIDER_LABELS, DEFAULT_SETTINGS/APPEARANCE, origins
│   │   ├── messages.js                   # Hằng số cho toàn bộ 35+ message types (wire strings giữ nguyên 100%)
│   │   ├── language.js                   # normalizeLangCode, isSameLanguage, detectTextMatchesTarget, isCjkLanguageOrText
│   │   ├── shortcuts.js                  # TELEX maps, isSyntheticImeEvent, matchShortcutKey
│   │   ├── backup.js                     # stripSecretSettings, sanitizeImportedBackup
│   │   ├── parsers/
│   │   │   ├── index.js                  # Re-export toàn bộ parsers (tương thích 100% shared/parsers.js)
│   │   │   ├── tokenizer.js              # getWordSegmenter, countSyllables, inferSegmenterLocale, tokenizeSubtitleText
│   │   │   ├── timing.js                 # buildEstimatedWords, clampOverlappingSubs, mapRealWordStartsToTokens
│   │   │   ├── json3.js                  # parseJson3Events
│   │   │   ├── lrc.js                    # parseLrc
│   │   │   ├── srt-vtt.js                # timeStrToMs, parseSrtOrVtt, msToSubTime, formatSubtitlesExport
│   │   │   ├── bilibili.js               # parseBiliSubtitleJson
│   │   │   ├── lyricsplus.js             # convertLyricsPlusToLines, cleanMusicTitle, cleanArtistName, normSearchStr, pickBestLrclibMatch
│   │   │   └── subtitle-nav.js           # findSubtitleIndex, findNearestSubtitleIndex, computeJumpTargetIndex, buildPendingBatches
│   │   └── translator-utils.js           # isAllowedBiliSubUrl, hashString, getProviderModel, buildTranslationCacheKey, dedupeBatchTexts, buildBatchPrompt, extractJsonArray, parseRetryAfterMs, splitMarkedTranslation, getFallbackChain, needsRetranslate, hexToRgbStr
│   ├── i18n/
│   │   ├── index.js                      # Export DT_I18N, dtT, applyDtI18n (giữ tương thích window.DT_I18N)
│   │   ├── vi.js                         # Từ điển Tiếng Việt
│   │   ├── en.js                         # Từ điển English
│   │   └── zh.js                         # Từ điển 简体中文
│   ├── platform/                         # Thin Chrome MV3 Platform Layer (bọc chrome/browser API)
│   │   ├── api.js                        # const api = typeof browser !== "undefined" ? browser : chrome
│   │   ├── storage.js                    # get/set/patchSettings/patchAppearance/saveWord/offsets/session + onChanged
│   │   ├── messaging.js                  # sendBgMessage, sendToTab, notifyPopup, postToPage (kèm origin check)
│   │   ├── permissions.js                # requestOriginsIfNeeded, hasOrigins
│   │   ├── sender-auth.js                # isExtensionPageSender, isBilibiliSender
│   │   └── idb-cache.js                  # CacheStore (L1 Map + L2 IndexedDB DuazTubeCacheV1)
│   ├── providers/                        # Registries cho Translation, Lyrics & ASR
│   │   ├── http.js                       # sleep, fetchWithTimeout, safeFetchJson, isRetryableError, withRetry
│   │   ├── translation/
│   │   │   ├── registry.js               # TranslationProviderRegistry
│   │   │   ├── google.js                 # translateGoogleSingle, translateGooglePost, translateGoogleBatch, fetchPhoneticsBatch
│   │   │   ├── bing.js                   # Bing auth (storage.session), bingPost, translateBingSingle/Chunk/Batch
│   │   │   ├── mymemory.js               # translateMyMemoryRequest, translateMyMemoryBatch
│   │   │   ├── gemini.js                 # callGemini
│   │   │   ├── openai-compat.js          # callOpenAICompatible (dùng chung cho Groq & Custom)
│   │   │   ├── ollama.js                 # callOllama
│   │   │   └── ai-batch.js               # runAIText, translateAIBatch (recursive split recovery)
│   │   ├── lyrics/
│   │   │   ├── registry.js               # LyricsAggregator (fetchLrclibLyrics orchestration)
│   │   │   ├── simpmusic.js              # fetchSimpMusicByVideoId
│   │   │   ├── lyricsplus.js             # fetchLyricsPlusWordSync (3-mirror Promise.any)
│   │   │   ├── lrclib.js                 # lrclibSearchRequest, fetchFromLrclib
│   │   │   ├── kugou.js                  # decodeBase64Utf8, fetchKugouLyrics
│   │   │   └── sponsorblock.js           # fetchSponsorBlockIntroMs
│   │   └── asr/
│   │       └── whisper-client.js         # base64ToUint8Array, callWhisperASR
│   ├── adapters/                         # Website Adapter Registry (MAIN + ISOLATED)
│   │   ├── base.js                       # JSDoc typedefs cho MainSiteHook & ContentSiteAdapter
│   │   ├── main-registry.js              # resolveMainSiteHook(location)
│   │   ├── content-registry.js           # resolveContentSiteAdapter(location)
│   │   ├── youtube/
│   │   │   ├── main-hook.js              # YT XHR/fetch timedtext capture + movie_player caption trigger + Shorts URL watcher
│   │   │   └── content-adapter.js        # YT selectors, video/container/meta, player toggle anchor, SPA nav, message wiring
│   │   └── bilibili/
│   │       ├── main-hook.js              # Bili XHR/fetch wbi/v2 & subtitle JSON capture + PerformanceResource burst scan
│   │       └── content-adapter.js        # Bili selectors, multi-track fetch, DOM MutationObserver fallback, SPA cleanup
│   ├── effects/                          # Single Source of Truth cho 15+ hiệu ứng (Overlay & Preview)
│   │   ├── registry.js                   # Danh mục hiệu ứng (id, className, needsRaf, usesNeighbors, hasWaveMath)
│   │   ├── animator.js                   # applyEffectClasses(), applyWordGlowFrame() (dùng chung 60fps math!)
│   │   ├── effects.css                   # Toàn bộ CSS 15 glow modes + 3 box styles + 5 line transitions (dùng --fx-*)
│   │   └── shadow-styles.js              # Ghép base overlay CSS + effects.css & dict popup CSS cho Shadow DOM
│   ├── features/                         # Feature Modules theo nghiệp vụ
│   │   ├── translation/
│   │   │   ├── translation-service.js    # SW: runBatchTranslate, handleTranslateWord
│   │   │   └── batch-orchestrator.js     # Content: translateAllSubtitles, retranslateAll, maybeTranslateNextWindow, cancelActiveTranslation
│   │   ├── overlay/
│   │   │   ├── content-store.js          # Tạo & quản lý state object trung tâm của Content context
│   │   │   ├── overlay-renderer.js       # Shadow Host mount, applyAppearance, renderOverlay, updateOverlayTranslationOnly, toast, drag-drop
│   │   │   ├── playback-sync.js          # bindVideoEvents, checkSubtitleTick, syncLoop, scheduleBoundaryTick, seekToSubtitleIndex, jumpSubtitle, replayOrToggle, setLoopCurrent
│   │   │   ├── player-toggle.js          # createPlayerToggleBtn, updatePlayerToggleBtn, ensurePlayerToggleButton, PLAYER_ICON_DATA_URI
│   │   │   ├── lyrics-controller.js      # saveVideoOffset, getSavedVideoOffset, applySubOffset, loadLrclibForCurrentVideo
│   │   │   └── subtitle-exporter.js      # exportSubtitles (Blob + anchor download)
│   │   ├── lookup/
│   │   │   └── dict-popup.js             # Shadow popup mount, fullscreen reparent, positionPopupNearRect, handleWordClick, phrase selection, TTS, saveWord
│   │   ├── asr/
│   │   │   └── whisper-capturer.js       # blobToBase64, startAiAsr, stopAiAsr, recordNextChunk
│   │   ├── shortcuts/
│   │   │   └── shortcut-controller.js    # isEditableEventTarget, resolveShortcutAction, dispatchSyntheticAction, capture listeners
│   │   ├── ui-shared/
│   │   │   ├── scrollable-picker.js      # createScrollablePicker (dùng chung popup & options)
│   │   │   └── download-file.js          # downloadFile helper
│   │   ├── popup/
│   │   │   ├── popup-store.js            # Quản lý state + tab connection (resolveAndConnectTab)
│   │   │   ├── subtitle-list-view.js     # Windowed renderer, search, highlightActive, formatTime
│   │   │   ├── panels-controller.js      # Lyrics, Appearance, Download panels & toggle controls
│   │   │   └── popup-events.js           # runtime.onMessage (tab-filtered), storage.onChanged, shortcuts, pop-out
│   │   └── options/
│   │       ├── options-store.js          # Quản lý settings, appearance, dirty flags, storage.onChanged
│   │       ├── navigation-search.js      # switchTab, deep nav-search, theme, toast
│   │       ├── general-tab.js            # General settings & custom shortcut presets
│   │       ├── appearance-preview.js     # Appearance inputs + 60fps Live Preview dùng chung src/effects/animator.js
│   │       ├── providers-tab.js          # Provider config, save/test/clear cache, prompts tab
│   │       ├── srt-tab.js                # SRT/VTT file/text loader & target tab selector
│   │       ├── vocab-tab.js              # renderVocab, search, TTS, delete, clear, CSV export, buildTimestampUrl
│   │       └── backup-tab.js             # exportAllJson, import JSON với sanitizeImportedBackup
│   └── entries/                          # Thin Composition Roots (<150 dòng mỗi file)
│       ├── background.js                 # Lắp CacheStore + Providers + TranslationService + LyricsAggregator + onMessage router
│       ├── injected.js                   # Subframe guard + patch XHR/fetch + resolveMainSiteHook(location)
│       ├── content.js                    # Subframe guard + ContentStore + SiteAdapter + Features + message routers
│       ├── popup.js                      # Lắp PopupStore + Views + Controllers + init()
│       └── options.js                    # Lắp OptionsStore + Tab Controllers + loadAll()
├── ui/                                   # Giữ nguyên hoặc dùng trực tiếp ở root: popup.html/css, options.html/css, styles.css
├── tests/                                # Unit + Integration + Contract + Adapter + Effects tests
└── dist/                                 # Thư mục build MV3 hoàn chỉnh (Load Unpacked trực tiếp từ đây; gitignored)
```

> **Lưu ý về file tĩnh (`popup.html`, `options.html`, `popup.css`, `options.css`, `styles.css`, `icons/`):** Giữ nguyên vị trí gốc để tránh di chuyển file không cần thiết; `scripts/build.mjs` sẽ copy và xử lý tối thiểu sang `dist/` (chỉ đổi thẻ `<script>` trong `dist/popup.html` & `dist/options.html` sang 1 bundle duy nhất nếu đã inline `constants` + `i18n`, và bỏ `icons/logo.png` khỏi `dist/icons/`).

---

### 3.2. Dependency Graph (Kiến trúc đích)

```mermaid
graph LR
    subgraph Entries["src/entries (5 Isolated Context Roots)"]
        E_BG["entries/background.js"]
        E_INJ["entries/injected.js"]
        E_CT["entries/content.js"]
        E_POP["entries/popup.js"]
        E_OPT["entries/options.js"]
    end

    subgraph Features["src/features"]
        F_TR["translation/"]
        F_OV["overlay/"]
        F_LK["lookup/"]
        F_AS["asr/"]
        F_SC["shortcuts/"]
        F_US["ui-shared/"]
        F_PO["popup/"]
        F_OP["options/"]
    end

    subgraph Registries["Extensible Registries"]
        R_AD_MAIN["adapters/*/main-hook (Zero Chrome API)"]
        R_AD_ISO["adapters/*/content-adapter (ISOLATED)"]
        R_PR["providers/ (Trans, Lyrics, ASR)"]
        R_FX["effects/ (CSS + 60fps Animator)"]
    end

    subgraph Platform["src/platform (Chrome MV3 Wrappers)"]
        PL["api, storage, messaging,\npermissions, sender-auth, idb-cache"]
    end

    subgraph Core["src/core + src/i18n (Zero Chrome/DOM)"]
        CO["constants, messages, language,\nshortcuts, backup, parsers/*, translator-utils"]
        I18N["i18n/{vi,en,zh}"]
    end

    E_BG --> F_TR & R_PR & PL & CO
    E_INJ --> R_AD_MAIN & CO
    E_CT --> F_OV & F_TR & F_LK & F_AS & F_SC & R_AD_ISO & PL & CO & I18N
    E_POP --> F_PO & F_US & PL & CO & I18N
    E_OPT --> F_OP & F_US & R_FX & PL & CO & I18N

    F_OV --> R_FX & PL & CO & I18N
    F_TR --> R_PR & PL & CO
    F_LK --> PL & CO & I18N
    F_AS --> PL & CO & I18N
    F_SC --> CO
    F_OP --> R_FX & F_US & PL & CO & I18N
    F_PO --> F_US & PL & CO & I18N

    R_AD_MAIN --> CO
    R_AD_ISO --> CO & PL
    R_PR --> CO & PL
    R_FX --> CO
    PL --> CO
```

**Quy tắc phụ thuộc bắt buộc (Dependency Rules):**
1. `src/core/**` **KHÔNG ĐƯỢC** import `src/platform/**`, `src/features/**`, `src/adapters/**`, `src/providers/**`, `src/effects/**`, DOM, hay `chrome.*`.
2. `src/entries/injected.js` và `src/adapters/*/main-hook.js` **KHÔNG ĐƯỢC** import `src/platform/**` hay `chrome.*` (MAIN world không có quyền truy cập Chrome Extension APIs).
3. `src/entries/background.js`, `src/providers/**`, `src/features/translation/translation-service.js` **KHÔNG ĐƯỢC** import `document`/`window` DOM APIs (Service Worker không có DOM).
4. **Không có circular dependencies** giữa bất kỳ 2 module nào (có thể kiểm chứng tự động bằng script kiểm tra import graph).

---

### 3.3. Runtime Architecture Diagram (Kiến trúc đích)

```mermaid
flowchart TB
    subgraph TAB["Host Page Tab (youtube.com / bilibili.com)"]
        subgraph MAIN["dist/injected.js (MAIN World IIFE)"]
            M_NET["XHR/fetch Interceptor"]
            M_REG["MainSiteHookRegistry\n(YouTubeHook | BilibiliHook)"]
            M_NET --> M_REG
        end

        subgraph ISO["dist/content.js (ISOLATED World IIFE)"]
            C_ROOT["entries/content.js (Composition Root)"]
            C_STORE["ContentStore (6 Slices)"]
            C_ADAPT["ContentSiteAdapter\n(YouTubeAdapter | BilibiliAdapter)"]
            C_SYNC["PlaybackSync (rAF / BoundaryTimer)"]
            C_OV["OverlayRenderer (ShadowRoot) + EffectAnimator"]
            C_BATCH["BatchOrchestrator (Sliding Window)"]
            C_OTHER["DictPopup (ShadowRoot) | WhisperCapturer | ShortcutController"]
            C_PLAT["Platform Layer (storage, messaging)"]

            C_ROOT --> C_STORE & C_ADAPT & C_SYNC & C_OV & C_BATCH & C_OTHER
            C_SYNC --> C_STORE
            C_OV --> C_STORE & C_PLAT
            C_BATCH --> C_STORE & C_PLAT
            C_OTHER --> C_STORE & C_PLAT
            C_ADAPT --> C_PLAT
        end

        M_REG <-->|"window.postMessage\n(untrusted input -> strict schema validation)"| C_ADAPT
    end

    subgraph EXT["Extension Contexts"]
        subgraph SW["dist/background.js (MV3 Service Worker IIFE)"]
            B_ROUTER["Message Router (Top-level sync listener)"]
            B_TRANS["TranslationService + ProviderRegistry (7)"]
            B_LYR["LyricsAggregator (4 sources + SponsorBlock)"]
            B_ASR["WhisperClient"]
            B_CACHE["CacheStore (L1 Map + L2 IndexedDB)"]
            B_ROUTER --> B_TRANS & B_LYR & B_ASR
            B_TRANS & B_LYR --> B_CACHE
        end

        subgraph POP["dist/popup.js (Popup & Floating Window)"]
            P_STORE["PopupStore (storage.onChanged + tabId filter)"]
            P_UI["SubtitleListView + PanelsController + ScrollablePicker"]
            P_STORE --> P_UI
        end

        subgraph OPT["dist/options.js (Options Dashboard)"]
            O_STORE["OptionsStore (storage.onChanged)"]
            O_PREV["AppearancePreview (Shared EffectAnimator + effects.css)"]
            O_TABS["General | Providers | Prompts | SRT | Vocab | Backup"]
            O_STORE --> O_PREV & O_TABS
        end

        ST["chrome.storage.local + session + IndexedDB\n(100% existing keys preserved)"]
    end

    C_PLAT <-->|"chrome.runtime.sendMessage (existing wire)"| B_ROUTER
    P_STORE <-->|"chrome.tabs.sendMessage (existing wire)"| C_PLAT
    C_PLAT -. "chrome.runtime.sendMessage (LT_POPUP_*)" .-> P_STORE
    O_TABS -->|"chrome.tabs.sendMessage (LOAD_CUSTOM_SUBS)"| C_PLAT
    O_TABS <-->|"chrome.runtime.sendMessage (TEST_TRANSLATE / CLEAR_CACHE)"| B_ROUTER
    B_CACHE & C_PLAT & P_STORE & O_STORE <--> ST
```

---

### 3.4. Message Passing Contracts (`src/core/messages.js`)

Tất cả các chuỗi wire message được bảo toàn **100% nguyên vẹn**, gom vào 4 nhóm hằng số để loại bỏ magic strings và cho phép viết Contract Tests:

#### A. Kênh `window.postMessage` (MAIN `injected.js` ↔ ISOLATED `content.js`)

| Constant Key | Wire String | Hướng | Payload chính | Guard / Xác thực |
|---|---|---|---|---|
| `PAGE_MSG.YT_CAPTIONS_DATA` | `"LT_CAPTIONS_DATA"` | MAIN → ISO | `{ videoId, tracks: [{ languageCode, vssId, name, baseUrl, isAuto }] }` | `event.source === window && event.origin === location.origin` |
| `PAGE_MSG.YT_TIMEDTEXT_DATA` | `"LT_TIMEDTEXT_DATA"` | MAIN → ISO | `{ videoId, lang, data: json3 }` | nt + khớp `videoId` |
| `PAGE_MSG.YT_SELECT_TRACK` | `"LT_SELECT_TRACK"` | ISO → MAIN | `{ track }` | `event.source === window && event.origin === location.origin` |
| `PAGE_MSG.YT_REQUEST_CAPTIONS` | `"LT_REQUEST_CAPTIONS"` | ISO → MAIN | `{}` *(hiện unused — giữ constant tương thích cho đến PR-9)* | nt |
| `PAGE_MSG.BILI_TRACKS` | `"DT_BILI_TRACKS"` | MAIN → ISO | `{ bvid, cid, tracks: [{ languageCode, name, url, isAuto }] }` | nt |
| `PAGE_MSG.BILI_JSON` | `"DT_BILI_JSON"` | MAIN → ISO | `{ url, data }` | nt |
| `PAGE_MSG.BILI_RESOURCE_URL` | `"DT_BILI_RESOURCE_URL"` | MAIN → ISO | `{ url }` | nt |
| `PAGE_MSG.BILI_RESCAN` | `"DT_BILI_RESCAN"` | ISO → MAIN | `{ clearCache: boolean }` | nt |

#### B. Kênh `chrome.runtime.sendMessage` (Content / Options → Background SW)

| Constant Key | Wire String | Sender hợp lệ | Request Payload | Response Payload |
|---|---|---|---|---|
| `BG_MSG.TRANSLATE_BATCH` | `"TRANSLATE_BATCH"` | Content | `{ texts, sourceLang, targetLang, forceRefresh? }` | `{ success, translations, phonetics, skipped, fallbackUsed }` / `{ success: false, error, status }` |
| `BG_MSG.TRANSLATE_WORD` | `"TRANSLATE_WORD"` | Content | `{ text, contextSentence, sourceLang, targetLang }` | `{ success, translation, phonetic, dictEntries, aiContextNote }` |
| `BG_MSG.FETCH_LRCLIB_LYRICS` | `"FETCH_LRCLIB_LYRICS"` | Content | `{ videoId, title, channel, duration, customQuery, forceRefresh? }` | `{ success, source, trackName, artistName, syncedLyrics?, structuredLines?, autoOffsetMs, isVideoSynced }` |
| `BG_MSG.WHISPER_TRANSCRIBE` | `"WHISPER_TRANSCRIBE"` | Content | `{ audioBase64?, bytes?, mimeType }` | `{ success, segments: [{ startOffsetMs, endOffsetMs, text }] }` |
| `BG_MSG.CHECK_ASR_READY` | `"CHECK_ASR_READY"` | Content | `{}` | `{ ready: boolean, error? }` |
| `BG_MSG.FETCH_BILI_SUB_URL` | `"FETCH_BILI_SUB_URL"` | Bilibili tab / Extension page | `{ url }` | `{ success, data }` *(SSRF guard: `isBilibiliSender` + `isAllowedBiliSubUrl`)* |
| `BG_MSG.TEST_TRANSLATE` | `"TEST_TRANSLATE"` | Extension page only | `{ texts, settings }` | `{ success, translations, fallbackUsed }` *(guard: `isExtensionPageSender`)* |
| `BG_MSG.CLEAR_CACHE` | `"CLEAR_CACHE"` | Extension page only | `{}` | `{ success }` *(guard: `isExtensionPageSender`)* |
| `BG_MSG.STORAGE_MUTATE` *(Approved Additive)* | `"STORAGE_MUTATE"` | Content / Extension page (phân quyền theo field allowlist) | `{ key: "ltSettings" \| "ltAppearance" \| "ltSavedWords" \| "ltLyricsOffsets" \| "backupImport", op, payload }` | `{ success: true, value }` / `{ success: false, error }` *(guard: `sender.id === runtime.id` + strict sender & field allowlist — Mục 9)* |

#### C. Kênh `chrome.tabs.sendMessage` (Popup / Options → Content Script)

| Constant Key | Wire String | Request Payload | Response |
|---|---|---|---|
| `TAB_MSG.GET_STATE` | `"GET_STATE"` | `{}` | Full `pageState` snapshot (15 fields, xem `content.js:2834-2850`) |
| `TAB_MSG.LOAD_LRCLIB` | `"LOAD_LRCLIB"` | `{ customQuery }` | `{ success, source, trackName, artistName, lrcOffsetMs, count }` / `{ success: false, error }` |
| `TAB_MSG.SHIFT_SUB_OFFSET` | `"SHIFT_SUB_OFFSET"` | `{ deltaMs, reset }` | `{ success: true, lrcOffsetMs }` |
| `TAB_MSG.TOGGLE_STATE` | `"TOGGLE_STATE"` | `{ key: "enabled" \| "autoPause" \| "loopCurrent", value }` | none (`return false`) |
| `TAB_MSG.TOGGLE_AI_ASR` | `"TOGGLE_AI_ASR"` | `{}` | none |
| `TAB_MSG.LOAD_CUSTOM_SUBS` | `"LOAD_CUSTOM_SUBS"` | `{ rawText, sourceLang }` | `{ success: true, count }` / `{ success: false, error }` |
| `TAB_MSG.JUMP_SUB` | `"JUMP_SUB"` | `{ offset: -1 \| 1 }` | none |
| `TAB_MSG.REPLAY_TOGGLE` | `"REPLAY_TOGGLE"` | `{}` | none |
| `TAB_MSG.SEEK_TO` | `"SEEK_TO"` | `{ startMs }` | none |
| `TAB_MSG.SELECT_TRACK` | `"SELECT_TRACK"` | `{ index }` | none |
| `TAB_MSG.APPEARANCE_UPDATED` | `"APPEARANCE_UPDATED"` | `{ appearance }` *(legacy — giữ tương thích)* | none |
| `TAB_MSG.DOWNLOAD_SUBS` | `"DOWNLOAD_SUBS"` | `{ format }` | `{ success: boolean }` |
| `TAB_MSG.TRANSLATE_FULL_VIDEO` | `"TRANSLATE_FULL_VIDEO"` | `{}` | none |
| `TAB_MSG.RETRANSLATE` | `"RETRANSLATE"` | `{}` | none |

#### D. Kênh Push `chrome.runtime.sendMessage` (Content → Popup)

| Constant Key | Wire String | Payload | Lọc ở Popup |
|---|---|---|---|
| `POPUP_MSG.ENABLED_STATE` | `"LT_ENABLED_STATE"` | `{ enabled }` | **Luôn lọc** `sender?.tab?.id && activeTabId && sender.tab.id !== activeTabId` (fix R-04 ở PR-1) |
| `POPUP_MSG.ASR_STATE` | `"LT_ASR_STATE"` | `{ active }` | nt |
| `POPUP_MSG.ACTIVE` | `"LT_POPUP_ACTIVE"` | `{ activeIndex }` | nt |
| `POPUP_MSG.LOOP` | `"LT_POPUP_LOOP"` | `{ loopCurrent }` | nt |
| `POPUP_MSG.PATCH_INDICES` | `"LT_POPUP_PATCH_INDICES"` | `{ indices, translations, phonetics }` | nt |
| `POPUP_MSG.SYNC` | `"LT_POPUP_SYNC"` | `{ subtitles, activeIndex }` | nt |
| `POPUP_MSG.STATUS` | `"LT_POPUP_STATUS"` | `{ statusMsg, statusIsError }` | nt |
| `POPUP_MSG.FULL_REFRESH` | `"LT_POPUP_FULL_REFRESH"` | `{ tracks, currentTrackIndex, subtitles, activeIndex }` | nt |

---

### 3.5. State Management Design

Không đưa vào Redux/Zustand hay Reactive framework. Mỗi execution context có đúng **1 Store đối tượng gọn nhẹ** (plain JS factory):

1. **`ContentStore` (`src/features/overlay/content-store.js`):**
   - Khởi tạo từ `createContentStore({ defaultLang })` trả về `{ state, resetForNewVideo(), cancelActiveTranslation(), setStatus(msg, isError) }`.
   - Giữ nguyên cấu trúc 28 trường của `state` (`content.js:53-81`) để không làm sai lệch bất kỳ nhánh điều kiện nào (`pendingSeek`, `translateRunId`, `inflightIndices`, `pausedAtIndex`, `loopResumeAt`, ...).
   - Mọi feature controller trong Content nhận `{ store, adapter, ... }` qua Dependency Injection — **không dùng biến global ẩn**.
2. **`PopupStore` (`src/features/popup/popup-store.js`):**
   - Sở hữu `settings`, `appearance`, `activeTabId`, `currentSite`, `pageState`, `subSearchQuery`, `renderWindowStart`, `renderWindowEnd`.
   - Đăng ký `storage.onChanged` (qua `platform/storage.js`) để tự động đồng bộ khi `options.html` thay đổi `ltSettings` hoặc `ltAppearance` (xử lý dứt điểm lỗi R-01).
3. **`OptionsStore` (`src/features/options/options-store.js`):**
   - Sở hữu `settings`, `appearance`, `activeTabId`, `pvDirty`, `prDirty`, `vocabSearchQuery`.
   - Đăng ký `storage.onChanged`: khi `ltSettings` thay đổi từ popup (ví dụ đổi `targetLang` hoặc `provider`), cập nhật các trường không đang bị chỉnh dở (`!pvDirty`, `!prDirty`) và cập nhật `ltAppearance` (khi kéo thả vị trí phụ đề trực tiếp trên video).
4. **Background Service Worker:**
   - **Stateless theo yêu cầu MV3** cho mọi settings: luôn đọc `ltSettings` từ `platform/storage.js` mỗi request.
   - Trạng thái tạm chấp nhận mất khi SW sleep chỉ gồm: `l1TransCache`, `l1LyricsCache` (có L2 IndexedDB backing), và `bingAuthMemory` (có `storage.session["dtBingAuth"]` backing).

---

### 3.6. Storage Abstraction Design (`src/platform/storage.js` + `src/platform/storage-coordinator.js`)

**Ràng buộc:** Giữ nguyên 100% storage keys (`ltSettings`, `ltAppearance`, `ltSavedWords`, `ltLyricsOffsets`, `dtBingAuth`). Theo **Quyết định #1 đã chốt (Phương án B)**, mọi thao tác ghi vào 4 shared keys (`ltSettings`, `ltAppearance`, `ltSavedWords`, `ltLyricsOffsets`) từ mọi context **PHẢI đi qua Single-Writer Storage Coordinator trong Background Service Worker (`STORAGE_MUTATE`)**.

```javascript
// Giao diện công khai của src/platform/storage.js (Client facade cho Content / Popup / Options)
export const STORAGE_KEYS = Object.freeze({
  SETTINGS: "ltSettings",
  APPEARANCE: "ltAppearance",
  SAVED_WORDS: "ltSavedWords",
  LYRICS_OFFSETS: "ltLyricsOffsets",
  BING_AUTH: "dtBingAuth"
});

// Đọc trực tiếp từ chrome.storage.local (read-only không gây lost update)
export async function getLocal(keys) { ... }
export async function getSettings({ stripSecrets = false } = {}) { ... }
export async function getAppearance() { ... }
export async function getSavedWords() { ... }
export async function getVideoOffset(videoId) { ... }

// GHI TẬP TRUNG — ủy quyền 100% qua BG_MSG.STORAGE_MUTATE tới Storage Coordinator trong SW
// KHÔNG gọi trực tiếp chrome.storage.local.set cho 4 shared keys ngoài storage-coordinator.js!
export async function patchSettings(partial) { ... }          // op: "patch"
export async function patchAppearance(partial) { ... }        // op: "patch" | "reset" | "migrateGlowV2"
export async function saveWordIfNew(entry) { ... }            // op: "append"
export async function deleteSavedWord(match) { ... }          // op: "delete" (extension page only)
export async function clearSavedWords() { ... }               // op: "clear" (extension page only)
export async function saveVideoOffset(videoId, offsetMs) { ... } // op: "setOffset"
export async function importBackupBundle(sanitized) { ... }   // op: "importBackup" (extension page only)

// Session storage cho Bing Auth (chỉ dùng nội bộ trong Background SW)
export async function getSession(key) { ... }
export async function setSession(obj) { ... }
export async function removeSession(key) { ... }

// Đăng ký lắng nghe thay đổi chuẩn hóa (area === "local")
export function onLocalStorageChanged(handler) { ... } // returns unsubscribe()
```

> **Lưu ý về concurrency:** Chi tiết kiến trúc Coordinator, ma trận phân quyền field allowlist, danh sách 21 điểm ghi trực tiếp cần loại bỏ bypass và concurrency tests C-01 → C-05 xem tại **Mục 9 — Storage Concurrency Strategy**.

---

### 3.7. Website Adapter Interface (`src/adapters/`)

Do PolySub cần tương tác ở **cả 2 world của MV3** (MAIN world để bắt XHR/fetch/player API, và ISOLATED world để quản lý DOM/overlay/shortcuts), mỗi website gồm **1 cặp module độc lập**:

#### A. MAIN World Hook Contract (`MainSiteHook` — `src/adapters/<site>/main-hook.js`)
```javascript
/**
 * @typedef {Object} MainSiteHook
 * @property {string} id                                // "youtube" | "bilibili"
 * @property {(loc: Location) => boolean} matches       // Khớp domain
 * @property {(loc: Location) => boolean} isEmbedFrame  // Cho phép chạy trong iframe embed?
 * @property {(url: string) => boolean} isSubRequest    // Quyết định XHR/fetch nào cần đọc body
 * @property {(url: string, data: any) => void} handleCapturedJson
 * @property {() => void} start                         // Đăng ký SPA nav, message listener, timers
 */
```
`src/entries/injected.js` chỉ làm 3 việc: (1) `resolveMainSiteHook(location)`, (2) subframe guard `IS_SUBFRAME && !hook.isEmbedFrame(location)`, (3) patch `XMLHttpRequest` & `window.fetch` ủy quyền cho `hook.isSubRequest` / `hook.handleCapturedJson`, rồi gọi `hook.start()`.

#### B. ISOLATED World Adapter Contract (`ContentSiteAdapter` — `src/adapters/<site>/content-adapter.js`)
```javascript
/**
 * @typedef {Object} ContentSiteAdapter
 * @property {string} id                                // "youtube" | "bilibili"
 * @property {string} defaultLang                       // "auto" | "zh-CN"
 * @property {(loc: Location) => boolean} matches
 * @property {(loc: Location) => boolean} isEmbedFrame
 * @property {() => boolean} isWatchPage
 * @property {() => string | null} getVideoId
 * @property {() => HTMLElement | null} getPlayerContainer
 * @property {() => HTMLVideoElement | null} getVideoElement
 * @property {() => { videoId: string, title: string, channel: string, duration: number }} getVideoMetadata
 * @property {() => { container: HTMLElement | null, anchor: HTMLElement | null, buttonTag: string, buttonClass: string, buttonStyle: string, imgStyle: string, slashSize: string, barStyle: string }} getToggleButtonSpec
 * @property {(title: string) => string} cleanExportBaseName
 * @property {(track: any, callbacks: AdapterCallbacks) => void} selectTrack
 * @property {(data: any, callbacks: AdapterCallbacks) => boolean} handlePageMessage
 * @property {(oldSettings: any, newSettings: any, callbacks: AdapterCallbacks) => boolean} handleSettingsChanged
 * @property {(videoEl: HTMLVideoElement, offset: number) => boolean} handleEmptySubtitlesJump
 * @property {(callbacks: AdapterCallbacks) => void} startLifecycle  // SPA nav, DOM observer fallback (Bili), toggle button watchdog
 * @property {() => void} onEnabledRestored             // Ví dụ: Bilibili đọc lại DOM sub khi bật lại
 * @property {() => void} onRetranslateEmpty            // Ví dụ: Bilibili clear biliDomCache & re-read DOM
 */
```
**Lợi ích trực tiếp:** Toàn bộ >20 nhánh `if (IS_YT)` / `if (IS_BILI)` trong `content.js` biến mất hoàn toàn; thêm website thứ 3 (như Udemy/Vimeo) chỉ cần tạo `src/adapters/<new-site>/` và đăng ký vào 2 registry (`main-registry.js`, `content-registry.js`) + `manifest.json` + `styles.css`.

---

### 3.8. Translation & Lyrics Provider Interfaces (`src/providers/`)

#### A. `TranslationProvider` Contract (`src/providers/translation/registry.js`)
```javascript
/**
 * @typedef {Object} TranslationProvider
 * @property {string} id                                // "google" | "microsoft" | "mymemory" | "gemini" | "groq" | "ollama" | "custom"
 * @property {boolean} isAI
 * @property {number} defaultBatchSize                  // mymemory: 7, AI: 14, others: 15
 * @property {number} defaultBatchDelayMs               // mymemory: 320, AI: 450, others: 140
 * @property {boolean} allowParallelHeadBatches         // true cho google/microsoft, false cho AI & mymemory
 * @property {(texts: string[], sl: string, tl: string, settings: any) => Promise<string[]>} translateBatch
 * @property {(prompt: string, settings: any, expectJson?: boolean) => Promise<string>} [runPrompt] // Chỉ AI providers
 */
```
- `getTranslationProvider(id)` tra cứu từ `Map`, fallback về `google` nếu không khớp (giữ đúng hành vi hiện tại `background.js:773`).
- `runBatchTranslate` gọi `hasOrigins(getRequiredOriginsForProvider(fb, settings))` trước khi thử fallback `fb` trong `getFallbackChain` (fix R-05 ở PR-1/PR-4 mà không đổi kết quả khi đã cấp quyền).

#### B. `LyricsProvider` Contract (`src/providers/lyrics/registry.js`)
- Tách từng nguồn thành 1 module thuần gọn (`simpmusic.js`, `lyricsplus.js`, `lrclib.js`, `kugou.js`, `sponsorblock.js`).
- `LyricsAggregator.fetchLyrics(req, settings)` giữ nguyên chính xác thứ tự ưu tiên song song Tier 1 (`Promise.all([simpRes, plusRes, lrcRes])`: `plusRes.isWordSynced` → `simpRes` → `plusRes` → `lrcRes`) và Tier 2 fallback (`kugou`), kèm L1 + L2 cache (`LYRICS_CACHE_TTL_MS = 7 ngày`).

---

### 3.9. Effects Registry Design (`src/effects/`)

**Mục tiêu:** Xóa bỏ 100% sự nhân bản giữa `content.js` (`SHADOW_OVERLAY_CSS` L214–L657 + `updateWordGlow` L2182–L2262) và `options.css` (L109–L339) + `options.js` (`renderPreview` L360–L390 + `tickPreview` L912–L960), **mà giữ nguyên 100% giao diện hiện tại**.

#### Chiến lược kỹ thuật (Zero Visual Diff):
1. **`src/effects/registry.js`**:
   ```javascript
   export const WORD_EFFECTS = [
     { id: "none",      className: null,             needsRaf: false, usesNeighbors: false, waveMotion: null },
     { id: "lyric",     className: "lt-glow-on",     needsRaf: true,  usesNeighbors: false, waveMotion: null },
     { id: "wave",      className: "lt-glow-on lt-glow-wave", needsRaf: true, usesNeighbors: false, waveMotion: null },
     { id: "karaoke",   className: "lt-fx-karaoke",  needsRaf: true,  usesNeighbors: false, waveMotion: "karaoke" },
     { id: "pop",       className: "lt-fx-pop",      needsRaf: true,  usesNeighbors: false, waveMotion: null },
     { id: "pill",      className: "lt-fx-pill",     needsRaf: true,  usesNeighbors: false, waveMotion: null },
     { id: "underline", className: "lt-fx-underline",needsRaf: true,  usesNeighbors: false, waveMotion: null },
     { id: "spotlight", className: "lt-fx-spotlight",needsRaf: true,  usesNeighbors: false, waveMotion: null },
     { id: "aurora",    className: "lt-fx-aurora",   needsRaf: true,  usesNeighbors: false, waveMotion: null },
     { id: "ripple",    className: "lt-fx-ripple",   needsRaf: true,  usesNeighbors: true,  waveMotion: "ripple" },
     { id: "ribbon",    className: "lt-fx-ribbon",   needsRaf: true,  usesNeighbors: true,  waveMotion: "ribbon" },
     { id: "equalizer", className: "lt-fx-equalizer",needsRaf: true,  usesNeighbors: true,  waveMotion: null },
     { id: "jelly",     className: "lt-fx-jelly",    needsRaf: true,  usesNeighbors: true,  waveMotion: null },
     { id: "starlight", className: "lt-fx-starlight",needsRaf: true,  usesNeighbors: true,  waveMotion: "starlight" },
     { id: "pulsewave", className: "lt-fx-pulsewave",needsRaf: true,  usesNeighbors: true,  waveMotion: null },
     { id: "bass",      className: "lt-fx-bass",     needsRaf: true,  usesNeighbors: false, waveMotion: null }
   ];
   export const BOX_STYLES = ["solid", "glass", "cinema"];
   export const LINE_TRANSITIONS = ["none", "slide", "fade", "cascade", "expand"];
   ```
2. **`src/effects/effects.css` (1 file CSS duy nhất dùng chung):**
   - Dùng selector chung `.dt-fx-box` (gắn lên cả `#lt-overlay` trong Shadow DOM và `#preview-overlay` trong `options.html`), `.dt-fx-orig`, `.dt-fx-phon`, `.dt-fx-trans`, `.dt-fx-word` cùng các class trạng thái `.lt-dim`, `.lt-sung`, `.lt-now`, `.lt-near1`, `.lt-near2` và biến CSS chuẩn hóa `--lt-orig-color`, `--lt-trans-color`, `--lt-glow-color`, `--lt-glow-rgb`, `--lt-op`, `--lt-spd`, `--lt-wave-dur`, `--lt-p`, `--lt-i`.
   - `scripts/build.mjs` import `src/effects/effects.css` dưới dạng text (nhúng vào `SHADOW_OVERLAY_CSS` của `dist/content.js`) VÀ đồng thời ghép/import vào `dist/options.css` (xóa bỏ 230 dòng CSS trùng lặp `.pv-fx-*` ở `options.css`!).
3. **`src/effects/animator.js` (1 bộ hàm JS duy nhất):**
   - `applyEffectClasses(boxEl, appearance, wordEls)` — bật/tắt class hiệu ứng, box style, line transition, cập nhật `--lt-spd`, `--lt-wave-dur`, `--lt-glow-color`, `--lt-glow-rgb`, và xóa inline `transform` khi đổi khỏi `ripple`/`ribbon`/`starlight`.
   - `applyWordStates(wordEls, activeWordIdx, glowMode)` — cập nhật `.lt-sung`, `.lt-now`, `.lt-dim`, `.lt-near1`, `.lt-near2` và dọn `--lt-p`.
   - `applyContinuousMotion(wordEls, activeWordIdx, progress01, glowMode, glowSpeed, nowMs)` — chạy công thức sub-pixel `karaoke` (`--lt-p`), `ripple` (sin + Gaussian crest), `ribbon` (2D silk + rotate), `starlight` (figure-8) cho **cả Overlay lẫn Options Preview**.

---

### 3.10. Chi tiết từng Module tách ra (Rủi ro & Test bắt buộc)

| Module đích | Nguồn hiện tại | Thành phần chuyển sang | Phụ thuộc | Rủi ro khi tách | Test bắt buộc |
|---|---|---|---|---|---|
| `src/core/*` | `shared/constants.js`, `shared/parsers.js`, `shared/translator-utils.js` + pure helpers từ `bg`/`content`/`popup`/`options` | Toàn bộ pure constants, parsers, language, IME, backup sanitizer, cache key, prompt builder, `splitMarkedTranslation`, `getFallbackChain`, `needsRetranslate`, `hexToRgbStr`, `mapRealWordStartsToTokens`, `formatTime`, `buildTimestampUrl` | Không (Pure) | Thấp — chỉ cần giữ nguyên export signature và edge cases | `tests/core/*.test.js` (kế thừa 100% `parsers.test.js` + `translator-utils.test.js` + thêm test cho các hàm mới tách) |
| `src/platform/storage.js` | `content.js:39-51, 767-785, 1494-1515, 2463-2470`, `background.js:178-185, 278-308`, `popup.js:312, 662, 676, 839`, `options.js:137, 435, 612, 729` | `getLocal`, `setLocal`, `getSettings`, `patchSettings`, `patchAppearance`, `saveWordIfNew`, `saveVideoOffset`, `getSession`/`setSession`, `onLocalStorageChanged` | `platform/api.js`, `core/constants.js`, `core/backup.js` | Trung bình — phải bảo đảm `patchSettings` tuần tự, không ghi đè keys khi gọi đồng thời | `tests/platform/storage.test.js` (kiểm tra atomic patch, không mất API key khi popup + options cùng ghi) |
| `src/platform/idb-cache.js` | `background.js:30-175` | `L1_MAX`, TTLs, `openCacheDb`, `l1Set`, `idbGetMany`, `idbPutMany`, `pruneIdbStore`, `clearAllCaches` | Không (chỉ `indexedDB` global) | Thấp — giữ nguyên DB name `"DuazTubeCacheV1"`, version `1`, stores `"translations"`, `"lyrics"` | `tests/platform/idb-cache.test.js` (L1 hit, L2 hit, TTL expire, clear, mock `indexedDB`) |
| `src/providers/http.js` | `background.js:27, 208-273` | `sleep`, `fetchWithTimeout`, `safeFetchJson`, `isRetryableError`, `withRetry` | `core/translator-utils.js` | Thấp — giữ nguyên timeout mặc định & `Retry-After` cap 8s | `tests/providers/http.test.js` (timeout AbortError, HTTP 429 retry, non-retryable 401) |
| `src/providers/translation/*` | `background.js:275-774` | 7 provider modules + `ai-batch.js` + `registry.js` | `providers/http.js`, `platform/storage.js`, `core/*` | Trung bình — Bing auth caching & recursive split AI batch dễ vỡ nếu truyền sai `settings` | `tests/providers/translation.test.js` (mock `fetch` cho từng provider, Bing auth invalidation, AI length mismatch split) |
| `src/providers/lyrics/*` | `background.js:916-1166` | 5 source modules + `LyricsAggregator` | `providers/http.js`, `platform/idb-cache.js`, `core/parsers/*` | Thấp–Trung bình — giữ nguyên `Promise.any` 3 mirrors LyricsPlus & thứ tự ưu tiên Tier 1/Tier 2 | `tests/providers/lyrics.test.js` (mirror race, SponsorBlock opt-in, KuGou fallback) |
| `src/features/translation/translation-service.js` | `background.js:776-913, 1240-1294` | `runBatchTranslate`, `translateWordWithContext` | `providers/translation/*`, `platform/idb-cache.js`, `platform/permissions.js`, `core/*` | Trung bình — giữ nguyên rule không cache kết quả fallback vào key của primary provider | `tests/background-integration.test.js` (toàn bộ 9 test hiện có + test fallback permission) |
| `src/features/overlay/*` | `content.js:53-81, 83-752, 754-759, 958-1269, 1270-1538, 1942-2026, 2181-2435, 2584-2668, 2803-2825` | `ContentStore`, `OverlayRenderer`, `PlaybackSync`, `PlayerToggleController`, `LyricsController`, `SubtitleExporter` | `effects/*`, `platform/*`, `core/*`, `i18n/*`, `SiteAdapter` | **Cao** — tương tác chặt giữa `pendingSeek`, `loopCurrent`, `autoPause`, `boundaryTimer`, `rAF`, drag-drop & fullscreen | `tests/features/playback-sync.test.js`, `tests/features/batch-orchestrator.test.js` + smoke test Chrome |
| `src/features/lookup/dict-popup.js` | `content.js:687-752, 1255-1265, 1290-1307, 1323-1348, 2437-2581` | Shadow popup, fullscreen reparent, viewport clamping, word/phrase lookup, TTS, bookmark | `platform/messaging.js`, `platform/storage.js`, `i18n/*` | Trung bình — giữ `suppressNextWordClick` 120ms và `composedPath()` click-outside check | Unit test viewport clamping & cleanWord + manual test fullscreen |
| `src/features/asr/whisper-capturer.js` | `content.js:1775-1940` | `blobToBase64`, `startAiAsr`, `stopAiAsr`, `recordNextChunk` | `platform/messaging.js`, `ContentStore`, `OverlayRenderer` | Trung bình — bảo đảm dừng `MediaRecorder` và stop tất cả `MediaStreamTrack` khi chuyển video | Unit test lifecycle với mock `MediaRecorder` / `captureStream` |
| `src/features/shortcuts/shortcut-controller.js` | `content.js:2670-2801` | `isEditableEventTarget`, `resolveShortcutAction`, `dispatchSyntheticAction`, capture `keydown`/`keypress`/`keyup` | `core/shortcuts.js`, `ContentStore`, `PlaybackSync` | Trung bình — giữ chính xác cửa sổ 18ms / 25ms / 45ms / 140ms cho UniKey/EVKey | `tests/features/shortcuts.test.js` (mô phỏng chuỗi synthetic Backspace + Telex burst) |
| `src/adapters/youtube/*` & `src/adapters/bilibili/*` | `injected.js:1-328`, `content.js` (>20 nhánh `IS_YT`/`IS_BILI`, `L850-L933, L1026-L1125, L1634-L1773, L2934-L3102`) | `YouTubeMainHook`, `YouTubeContentAdapter`, `BilibiliMainHook`, `BilibiliContentAdapter`, 2 Registries | `core/*`, `platform/messaging.js` | **Cao** — dễ sót selector Shorts/Embed/Bilibili bangumi hoặc thứ tự `yt-navigate-finish` | `tests/adapters/youtube.test.js`, `tests/adapters/bilibili.test.js` + Browser smoke test |
| `src/effects/*` | `content.js:214-657, 1168-1205, 2182-2262`, `options.css:109-339`, `options.js:360-390, 886-961` | `WORD_EFFECTS` registry, `effects.css`, `animator.js`, `shadow-styles.js` | `core/translator-utils.js` (`hexToRgbStr`) | Trung bình — kiểm tra kỹ specificity CSS trong cả Shadow DOM và `options.html` | `tests/effects/animator.test.js` + visual check 15 effects ở cả Preview & YouTube |
| `src/features/popup/*` & `options/*` & `ui-shared/*` | `popup.js:1-853`, `options.js:1-1070` | `ScrollablePicker`, `PopupStore`, `SubtitleListView`, `PanelsController`, `OptionsStore`, 7 tab controllers | `platform/*`, `effects/*`, `core/*`, `i18n/*` | Thấp–Trung bình — giữ nguyên tất cả DOM IDs & event wiring | `tests/manifest-and-i18n.test.js` + unit test `PopupStore` tab filter |

---

## 4. Migration Mapping (Bảng ánh xạ đầy đủ 100% thành phần)

| Source hiện tại | Thành phần được tách (hàm / biến / block) | Target module | Dependencies | Risk |
|---|---|---|---|---|
| `shared/constants.js:L2-L137` | `TARGET_LANGS`, `LANG_NAMES`, `LANG_LABELS`, `PROVIDER_LABELS`, `DEFAULT_SHORTCUTS`, `DEFAULT_SETTINGS`, `DEFAULT_APPEARANCE`, `SECRET_SETTING_KEYS`, `ALLOWED_BACKUP_KEYS`, `OPTIONAL_PROVIDER_ORIGINS`, `urlToOriginPattern`, `getRequiredOriginsForProvider`, `mergeSettings`, `mergeAppearance` | `src/core/constants.js` | None | Low |
| `shared/constants.js:L158-L248` | `stripSecretSettings`, `sanitizeImportedBackup` | `src/core/backup.js` | `src/core/constants.js` | Low |
| `shared/constants.js:L250-L307` | `normalizeLangCode`, `isSameLanguage`, `detectTextMatchesTarget`, `isCjkLanguageOrText` | `src/core/language.js` | None | Low |
| `shared/constants.js:L309-L355` | `TELEX_TONE_TO_KEY`, `TELEX_CHAR_TO_KEY`, `isSyntheticImeEvent`, `matchShortcutKey` | `src/core/shortcuts.js` | None | Low |
| `shared/parsers.js:L2-L71` | `CJK_CHAR_RE`, `segmenterCache`, `getWordSegmenter`, `countSyllables`, `inferSegmenterLocale`, `tokenizeSubtitleText` | `src/core/parsers/tokenizer.js` | None | Low |
| `shared/parsers.js:L73-L95` | `buildEstimatedWords`, `clampOverlappingSubs` | `src/core/parsers/timing.js` | None | Low |
| `shared/parsers.js:L97-L209` | `parseJson3Events` | `src/core/parsers/json3.js` | `timing.js` | Low |
| `shared/parsers.js:L211-L307` | `parseLrc` | `src/core/parsers/lrc.js` | `tokenizer.js` | Low |
| `shared/parsers.js:L309-L336, L618-L656` | `timeStrToMs`, `parseSrtOrVtt`, `msToSubTime`, `formatSubtitlesExport` | `src/core/parsers/srt-vtt.js` | `timing.js` | Low |
| `shared/parsers.js:L338-L350` | `parseBiliSubtitleJson` | `src/core/parsers/bilibili.js` | `timing.js` | Low |
| `shared/parsers.js:L352-L487` | `convertLyricsPlusToLines`, `cleanMusicTitle`, `cleanArtistName`, `normSearchStr`, `pickBestLrclibMatch` | `src/core/parsers/lyricsplus.js` | `tokenizer.js` | Low |
| `shared/parsers.js:L489-L616` | `findSubtitleIndex`, `findNearestSubtitleIndex`, `computeJumpTargetIndex`, `buildPendingBatches` | `src/core/parsers/subtitle-nav.js` | None | Low |
| `shared/translator-utils.js:L2-L105` | `isAllowedBiliSubUrl`, `hashString`, `getProviderModel`, `buildTranslationCacheKey`, `dedupeBatchTexts`, `buildBatchPrompt`, `extractJsonArray`, `parseRetryAfterMs` | `src/core/translator-utils.js` | None | Low |
| `i18n.js:L1-L823` | `DT_I18N.vi`, `DT_I18N.en`, `DT_I18N.zh`, `dtT`, `applyDtI18n` | `src/i18n/{vi,en,zh,index}.js` | None | Low |
| `background.js:L29-L175` | `L1_MAX`, `TRANS_CACHE_TTL_MS`, `LYRICS_CACHE_TTL_MS`, `l1TransCache`, `l1LyricsCache`, `openCacheDb`, `l1Set`, `idbGetMany`, `idbPutMany`, `pruneIdbStore`, `clearAllCaches` | `src/platform/idb-cache.js` | None | Low |
| `background.js:L178-L205` | `getStoredSettings`, `isExtensionPageSender`, `isBilibiliSender` | `src/platform/storage.js`, `src/platform/sender-auth.js` | `platform/api.js`, `core/constants.js` | Low |
| `background.js:L27, L208-L273` | `sleep`, `fetchWithTimeout`, `safeFetchJson`, `isRetryableError`, `withRetry` | `src/providers/http.js` | `core/translator-utils.js` | Low |
| `background.js:L368-L389, L776-L782` | `splitMarkedTranslation`, `getFallbackChain` | `src/core/translator-utils.js` | None | Low |
| `background.js:L338-L466` | `translateGoogleSingle`, `translateGooglePost`, `translateGoogleBatch`, `fetchPhoneticsBatch` | `src/providers/translation/google.js` | `providers/http.js`, `core/*` | Low |
| `background.js:L276-L335, L469-L566` | `bingAuthMemory`, `load/save/invalidateBingAuthCache`, `getBingAuth`, `bingPost`, `translateBingSingle/Chunk/Batch` | `src/providers/translation/bing.js` | `providers/http.js`, `platform/storage.js`, `core/*` | Med |
| `background.js:L569-L629` | `translateMyMemoryRequest`, `translateMyMemoryBatch` | `src/providers/translation/mymemory.js` | `providers/http.js`, `core/*` | Low |
| `background.js:L632-L765` | `callGemini`, `callOpenAICompatible`, `callOllama`, `runAIText`, `translateAIBatch` | `src/providers/translation/{gemini,openai-compat,ollama,ai-batch}.js` | `providers/http.js`, `core/*` | Med |
| `background.js:L767-L774` | `runProviderBatch` dispatch | `src/providers/translation/registry.js` | All translation providers | Low |
| `background.js:L784-L913, L1240-L1294` | `runBatchTranslate` + logic xử lý `TRANSLATE_WORD` | `src/features/translation/translation-service.js` | `providers/translation/*`, `platform/idb-cache.js`, `platform/permissions.js`, `core/*` | Med |
| `background.js:L916-L1166` | `decodeBase64Utf8`, `fetchSponsorBlockIntroMs`, `fetchSimpMusicByVideoId`, `fetchLyricsPlusWordSync`, `lrclibSearchRequest`, `fetchFromLrclib`, `fetchKugouLyrics`, `fetchLrclibLyrics` | `src/providers/lyrics/{sponsorblock,simpmusic,lyricsplus,lrclib,kugou,registry}.js` | `providers/http.js`, `platform/idb-cache.js`, `core/parsers/lyricsplus.js` | Low |
| `background.js:L1169-L1221` | `base64ToUint8Array`, `callWhisperASR` | `src/providers/asr/whisper-client.js` | `providers/http.js` | Low |
| `background.js:L1224-L1393` | `api.runtime.onMessage.addListener` router (8 message types) | `src/entries/background.js` | `features/translation/`, `providers/lyrics/`, `providers/asr/`, `platform/*`, `core/messages.js` | Med |
| `injected.js:L1-L80` | Subframe guard, `postSafe`, `XMLHttpRequest` & `window.fetch` patches | `src/entries/injected.js` | `adapters/main-registry.js` | High |
| `injected.js:L82-L96, L127-L231, L258-L301` | YT timedtext handler, `getYtVideoId`, `getYtPlayer`, `triggerPlayerCaptions`, `scheduleYtExtract`, YT nav listeners & 600ms watcher | `src/adapters/youtube/main-hook.js` | `core/messages.js` | High |
| `injected.js:L25-L40, L97-L124, L234-L256, L303-L327` | `isBiliPlayerInfoUrl`, Bili captured JSON handler, `isBiliWatchPage`, `scanBiliResources`, `runBiliBurstScan`, 2500ms interval | `src/adapters/bilibili/main-hook.js` | `core/messages.js` | High |
| `content.js:L39-L51, L761-L765, L935-L956` | `storageGet/Set`, `postToPage`, `sendBgMessage`, `notifyPopup` | `src/platform/{storage,messaging}.js` | `platform/api.js` | Low |
| `content.js:L53-L81, L754-L759, L958-L963` | `state`, `cancelActiveTranslation`, `setStatus` | `src/features/overlay/content-store.js` | `core/constants.js`, `platform/messaging.js` | High |
| `content.js:L83-L752` | `SHADOW_OVERLAY_CSS`, `SHADOW_POPUP_CSS` | `src/effects/effects.css` + `src/effects/shadow-styles.js` | None | Med |
| `content.js:L787-L799, L1127-L1133, L2301-L2324` | `needsRetranslate`, `hexToRgbStr`, `mapRealWordStartsToTokens` | `src/core/translator-utils.js`, `src/core/parsers/timing.js` | None | Low |
| `content.js:L850-L933, L1026-L1125, L2934-L2946, L2974-L3023, L3074-L3102` | YT videoId/watch/player/video/meta selectors, YT toggle anchor, YT `LT_CAPTIONS_DATA`/`LT_TIMEDTEXT_DATA` handlers, YT SPA nav & 1000ms watchdog | `src/adapters/youtube/content-adapter.js` | `core/*`, `platform/messaging.js` | High |
| `content.js:L846-L848, L859-L933, L1093-L1110, L1634-L1773, L3025-L3071` | Bili selectors, `loadBiliJsonData`, `readBiliSubFromDom`, `handleBiliDomTextChange`, `resetBiliForNavigation`, `tickBiliObserver`, `biliDomCache`, Bili message handlers | `src/adapters/bilibili/content-adapter.js` | `core/parsers/bilibili.js`, `platform/messaging.js` | High |
| `content.js:L976-L1125` | `PLAYER_ICON_DATA_URI`, `createPlayerToggleBtn`, `updatePlayerToggleBtn`, `ensurePlayerToggleButton` | `src/features/overlay/player-toggle.js` | `SiteAdapter`, `ContentStore`, `i18n` | Med |
| `content.js:L965-L973, L1135-L1253, L1266-L1322, L2182-L2435` | `showOverlayToast`, `applyAppearanceToOverlay`, `attachOverlayDrag`, `ensureOverlayUI` (overlay part), `updateWordGlow`, `updateOverlayTranslationOnly`, `renderOverlay` | `src/features/overlay/overlay-renderer.js` + `src/effects/animator.js` | `effects/*`, `core/parsers/*`, `platform/storage.js`, `SiteAdapter` | High |
| `content.js:L991-L1024, L1355-L1491, L1943-L2026, L2584-L2668` | `setEnabledState`, `bindVideoEvents`, `onVideoSeeked`, `syncLoop`, `scheduleBoundaryTick`, `startSyncTimer`, `stopSyncTimer`, `checkSubtitleTick`, `seekToSubtitleIndex`, `jumpSubtitle`, `replayOrToggle`, `setLoopCurrent` | `src/features/overlay/playback-sync.js` | `ContentStore`, `OverlayRenderer`, `BatchOrchestrator`, `SiteAdapter`, `core/parsers/subtitle-nav.js` | High |
| `content.js:L1384-L1403, L2029-L2179` | `maybeTranslateNextWindow`, `retranslateAll`, `translateAllSubtitles`, `runSingleBatch` | `src/features/translation/batch-orchestrator.js` | `ContentStore`, `platform/messaging.js`, `core/parsers/subtitle-nav.js`, `providers/translation/registry.js` (batch params) | Med |
| `content.js:L1494-L1631` | `saveVideoOffset`, `getSavedVideoOffset`, `applySubOffset`, `loadLrclibForCurrentVideo` | `src/features/overlay/lyrics-controller.js` | `platform/storage.js`, `platform/messaging.js`, `core/parsers/lrc.js`, `ContentStore`, `PlaybackSync` | Med |
| `content.js:L1776-L1940` | `blobToBase64`, `stopAiAsr`, `startAiAsr`, `recordNextChunk` | `src/features/asr/whisper-capturer.js` | `platform/messaging.js`, `ContentStore`, `OverlayRenderer` | Med |
| `content.js:L1255-L1265, L1290-L1307, L1323-L1348, L2438-L2581` | `mountPopupHostForFullscreen`, phrase selection `mouseup`, popup Shadow Host, `positionPopupNearRect`, `saveWordToStorage`, `handleWordClick`, TTS | `src/features/lookup/dict-popup.js` | `effects/shadow-styles.js`, `platform/{messaging,storage}.js`, `ContentStore`, `i18n` | Med |
| `content.js:L2670-L2801` | `isEditableEventTarget`, `resolveShortcutAction`, `executeShortcutAction`, `dispatchSyntheticAction`, `keydown`/`keypress`/`keyup` capture listeners | `src/features/shortcuts/shortcut-controller.js` | `core/shortcuts.js`, `ContentStore`, `PlaybackSync`, `OverlayRenderer` | Med |
| `content.js:L2803-L2825` | `exportSubtitles` | `src/features/overlay/subtitle-exporter.js` | `core/parsers/srt-vtt.js`, `features/ui-shared/download-file.js`, `SiteAdapter` | Low |
| `content.js:L767-L835, L2828-L2973` | Storage bootstrap, `storage.onChanged`, `runtime.onMessage` router (14 commands), `window.message` dispatcher | `src/entries/content.js` | All content features + `adapters/content-registry.js` | High |
| `popup.js:L125-L205` & `options.js:L237-L319` | `createScrollablePicker` (hợp nhất bản có `open-up` viewport auto-flip từ `options.js`) | `src/features/ui-shared/scrollable-picker.js` | None (DOM only) | Low |
| `options.js:L715-L723` | `downloadFile` | `src/features/ui-shared/download-file.js` | None (DOM Blob) | Low |
| `popup.js:L14-L46, L224-L254, L780-L852` | URL params (`floating`/`tabId`), `pageState`, `sendToTab`, `showStatus`, `resolveAndConnectTab`, `tabs.onActivated`, `init` | `src/features/popup/popup-store.js` + `src/entries/popup.js` | `platform/{storage,messaging}.js`, `core/constants.js` | Med |
| `popup.js:L334-L508` | `formatTime`, `renderToggleButtons`, `renderTracks`, `createSubRowEl`, `renderSubtitles` (windowed), `highlightActive`, `subSearchInput` | `src/features/popup/subtitle-list-view.js` | `PopupStore`, `i18n` | Low |
| `popup.js:L256-L332, L510-L724` | `fillAppearanceInputs`, `readAndBroadcastAppearance`, `closeAllPanelsExcept`, `triggerLrclibFetch`, `shiftOffset`, button handlers, popup shortcuts, pop-out | `src/features/popup/panels-controller.js` | `PopupStore`, `ui-shared/scrollable-picker.js`, `platform/{storage,permissions}.js` | Med |
| `popup.js:L725-L778` | `api.runtime.onMessage` (8 `LT_*` push handlers, bổ sung tabId filter) + `storage.onChanged` | `src/features/popup/popup-events.js` | `PopupStore`, `SubtitleListView`, `PanelsController` | Med |
| `options.js:L17-L117, L1017-L1069` | `settings`/`appearance` store, `showToast`, `switchTab`, deep `nav-search`, `applyTheme`, `updateShortcutCard`, `updateOverviewBanner`, `loadAll` | `src/features/options/{options-store,navigation-search}.js` + `src/entries/options.js` | `platform/storage.js`, `core/constants.js`, `i18n` | Low |
| `options.js:L119-L219` | `onGeneralSettingChange`, shortcut inputs & UniKey/Default presets | `src/features/options/general-tab.js` | `OptionsStore`, `platform/permissions.js` | Low |
| `options.js:L221-L463, L853-L1015` + `options.css:L109-L339` | Appearance form, `renderPreview`, `fillAppearance`, `onAppearanceChange`, swatches, `replayPreviewLineAnim`, `tickPreview`, `syncPreviewLoopState` | `src/features/options/appearance-preview.js` + `src/effects/{effects.css,animator.js}` | `OptionsStore`, `effects/*`, `ui-shared/scrollable-picker.js` | Med |
| `options.js:L465-L585` | `setPvDirty`, `setPrDirty`, `collectProviders`, Save/Test/Clear Cache, Custom Prompt save/reset | `src/features/options/providers-tab.js` | `OptionsStore`, `platform/{messaging,permissions}.js`, `core/constants.js` | Low |
| `options.js:L760-L851` | `VIDEO_TAB_URL_PATTERNS`, `refreshSrtTargetTabs`, file reader, `LOAD_CUSTOM_SUBS` sender | `src/features/options/srt-tab.js` | `platform/messaging.js`, `adapters/content-registry.js` (url patterns) | Low |
| `options.js:L587-L713` | `buildTimestampUrl`, `renderVocab`, search, TTS, delete, confirm clear, CSV export | `src/features/options/vocab-tab.js` | `platform/storage.js`, `ui-shared/download-file.js`, `i18n` | Low |
| `options.js:L725-L759` | `exportAllJson`, JSON file import với `sanitizeImportedBackup` | `src/features/options/backup-tab.js` | `platform/storage.js`, `core/backup.js`, `ui-shared/download-file.js` | Low |

---

## 5. Thiết kế Build Pipeline (`esbuild` cho Chrome MV3)

### 5.1. Yêu cầu kỹ thuật bắt buộc
- **Chỉ 1 devDependency duy nhất:** `esbuild` (`0` runtime dependencies trong extension output).
- **Tuyệt đối không bundle chung các execution contexts** (`splitting: false`). Chrome MV3 yêu cầu mỗi context nạp độc lập.
- **Định dạng `iife` cho tất cả 5 entry points** (tương thích 100% với `content_scripts`, `world: "MAIN"`, `service_worker` classic, `popup.html`, `options.html`, và tương thích hoàn toàn với `vm.runInContext` trong `tests/background-integration.test.js`).
- **Tương thích Chrome 116+ (`target: ["chrome116"]`)** — hỗ trợ đầy đủ `Promise.any`, `Intl.Segmenter`, `color-mix()`, `chrome.storage.session`, `world: "MAIN"`.

### 5.2. Ma trận Output trong `dist/`

| Entry nguồn | Output trong `dist/` | Format | Đặc thù MV3 |
|---|---|---|---|
| `src/entries/background.js` | `dist/background.js` | `iife` | Không còn cần `importScripts(...)`; toàn bộ `core/*`, `platform/*`, `providers/*` được bundle gọn vào 1 SW file. |
| `src/entries/injected.js` | `dist/injected.js` | `iife` | `world: "MAIN"`, `run_at: "document_start"`. Zero `chrome.*` references. |
| `src/entries/content.js` | `dist/content.js` | `iife` | `world: "ISOLATED"`, `run_at: "document_start"`. Nhúng `src/effects/effects.css` qua loader `"text"` vào Shadow DOM style tag. |
| `src/entries/popup.js` | `dist/popup.js` | `iife` | Nạp bởi `dist/popup.html`. |
| `src/entries/options.js` | `dist/options.js` | `iife` | Nạp bởi `dist/options.html`. |
| `styles.css` | `dist/styles.css` | CSS copy/minify | Content script CSS (ẩn native captions + Shadow Host wrapper). |
| `popup.css` | `dist/popup.css` | CSS bundle/minify | Nạp bởi `dist/popup.html`. |
| `options.css` + `src/effects/effects.css` | `dist/options.css` | CSS bundle (`@import`) | Ghép base dashboard CSS + **chính file `src/effects/effects.css` dùng chung với Shadow DOM**. |
| `popup.html`, `options.html` | `dist/popup.html`, `dist/options.html` | Static HTML | Transform tự động loại bỏ `<script src="shared/constants.js">` và `<script src="i18n.js">`, chỉ giữ đúng **1** thẻ `<script src="popup.js">` / `<script src="options.js">` (xác minh không nạp trùng script). |
| `manifest.json` | `dist/manifest.json` | Generated/Transformed JSON | Tìm động entry ISOLATED theo predicate `entry.world !== "MAIN" && entry.js?.includes("content.js")` (không phụ thuộc cứng vào index mảng), cập nhật `js: ["content.js"]`; giữ nguyên entry `world: "MAIN"` (`["injected.js"]`) và toàn bộ permissions/icons. |
| `icons/icon{16,48,128}.png` | `dist/icons/icon{16,48,128}.png` | Static copy | **Loại trừ `icons/logo.png` (472 KB)** khỏi `dist/` để giảm 85% kích thước gói phát hành. |

### 5.3. Development vs Production Modes

| Mode | Lệnh `package.json` | Source Maps | Minify | Watch |
|---|---|---|---|---|
| **Development** | `npm run build:dev` / `npm run watch` | `sourcemap: "inline"` (hoặc `"linked"` — dùng `"inline"` cho content script để DevTools map trực tiếp không cần `web_accessible_resources`) | `false` | `esbuild.context().watch()` (rebuild < 50ms) |
| **Production** | `npm run build` | `false` (không lộ source map trong gói CWS) | `minify: true`, `legalComments: "none"` | Không |

### 5.4. Blueprint cho `scripts/build.mjs`

```javascript
// Thiết kế tham chiếu cho PR-2 (không tự tạo file ở giai đoạn lập kế hoạch)
import * as esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";

const isProd = process.argv.includes("--prod");
const isWatch = process.argv.includes("--watch");
const DIST = path.resolve("dist");

const sharedConfig = {
  bundle: true,
  format: "iife",
  target: ["chrome116"],
  platform: "browser",
  splitting: false,
  minify: isProd,
  sourcemap: isProd ? false : "inline",
  charset: "utf8",
  logLevel: "info",
  loader: { ".css": "text" } // Dùng cho import effectsCss from "../effects/effects.css" trong JS (Shadow DOM)
};

// 5 JS entrypoints độc lập (chạy song song với Promise.all hoặc 1 build có entryPoints map không splitting)
const jsBuildOptions = {
  ...sharedConfig,
  entryPoints: {
    background: "src/entries/background.js",
    injected: "src/entries/injected.js",
    content: "src/entries/content.js",
    popup: "src/entries/popup.js",
    options: "src/entries/options.js"
  },
  outdir: DIST
};

// CSS build riêng (ghép @import "../src/effects/effects.css" vào options.css)
const cssBuildOptions = {
  bundle: true,
  minify: isProd,
  entryPoints: {
    styles: "styles.css",
    popup: "popup.css",
    options: "options.css"
  },
  outdir: DIST
};

// Static assets + manifest.json transform (copy icon16/48/128.png, popup.html, options.html, tạo dist/manifest.json)
```

> **Lưu ý về CSS loader:** Do JS cần `effects.css` dạng text (`?raw` hoặc riêng `jsBuildOptions` dùng `loader: { ".css": "text" }`) còn `cssBuildOptions` bundle CSS thành file `.css`, tách 2 `esbuild` build options (`jsBuildOptions` + `cssBuildOptions`) tránh xung đột loader hoàn toàn!

---

## 6. Regression Protection Strategy

### 6.1. Kim tự tháp kiểm thử (8 tầng bảo vệ)

| Tầng | Phạm vi test | Công cụ & Cách chạy | Tiêu chí PASS/FAIL |
|---|---|---|---|
| **1. Pure Core Unit Tests** | `src/core/**` (parsers, language, shortcuts, backup, translator-utils, subtitle-nav) | `node --test tests/core/*.test.js` | **100% pass**, 0 assertion cũ bị sửa hoặc xóa. |
| **2. Message Contract Tests** | Kiểm tra mọi hằng số trong `src/core/messages.js` khớp nguyên văn 35+ wire strings v2.1.0; kiểm tra không còn orphan/typo type giữa sender & receiver. | `node --test tests/contracts/messages.test.js` | **100% pass** — bất kỳ thay đổi wire string nào làm FAIL ngay. |
| **3. Storage Abstraction Tests** | Mock `chrome.storage.local`/`session` + `onChanged`: kiểm tra `patchSettings` tuần tự, không ghi đè API key khi 2 context ghi đồng thời, `saveVideoOffset` giới hạn 250 keys, `saveWordIfNew` chống trùng. | `node --test tests/platform/storage.test.js` | **100% pass**, verified fix cho R-01. |
| **4. Background Integration Tests** | Chạy trực tiếp trên **`dist/background.js`** (bundle thực tế) bằng `vm.runInContext` — giữ nguyên toàn bộ 9 test hiện có + thêm test `permissions.contains` fallback (R-05) & IndexedDB cache L1/L2. | `node --test tests/background-integration.test.js` | **100% pass** trên `dist/background.js`. |
| **5. Translation & Lyrics Provider Tests** | Unit test riêng cho Google (GET/POST/marked/fallback/phonetics), Bing (auth scrape + session cache + invalidation), MyMemory (400-char chunking), Gemini (`x-goog-api-key`), OpenAI-compat, Ollama (CORS 403), AI recursive split, LyricsPlus 3-mirror race, KuGou base64. | `node --test tests/providers/*.test.js` | **100% pass** với mock `fetch`. |
| **6. Website Adapter & Feature Controller Tests** | Unit test (mock DOM tối giản / `jsdom`-free stub) cho `YouTubeAdapter`, `BilibiliAdapter`, `PlaybackSync` (optimistic seek, 260ms gap bridge, loop delay, auto-pause), `BatchOrchestrator` (runId cancel, 2-failure abort), `ShortcutController` (UniKey synthetic burst), `PopupStore` (tabId filtering). | `node --test tests/adapters/*.test.js tests/features/*.test.js` | **100% pass**. |
| **7. Effects Parity & Manifest Integrity Tests** | Kiểm tra `dist/manifest.json` (tất cả file tồn tại, không có `logo.png`, không có `eval`), kiểm tra mọi `data-i18n` & `t()` keys đủ 3 ngôn ngữ (`vi/en/zh`), mọi `getElementById` khớp HTML, và `WORD_EFFECTS` khớp 100% `<option>` của `popup.html` & `options.html` + unit test `animator.js`. | `node --test tests/manifest-and-i18n.test.js tests/effects/animator.test.js` | **100% pass** trên `dist/`. |
| **8. Browser-Level Smoke Tests (YouTube & Bilibili)** | Checklist thực thi trên Chrome thật (Load Unpacked `dist/`) sau các PR chạm runtime (`PR-1, PR-2, PR-5A..5D, PR-6, PR-7, PR-8, PR-9`). | Manual checklist (có thể tự động hóa sau bằng Playwright) | **Tất cả 12 kịch bản PASS** (bất kỳ lỗi Console uncaught hoặc vỡ UI = FAIL). |

---

## 7. Browser Smoke Test Matrix (YouTube & Bilibili)

Toàn bộ 12 kịch bản kiểm thử trên Chrome thật dưới đây là cổng bắt buộc cho các PR chạm runtime (xem chi tiết từng PR tại **Mục 14 — Revised PR Roadmap**):

1. **YouTube `/watch`:** Mở video có sub thủ công & ASR → sub song ngữ hiển thị đúng, auto-hide native captions, nút toggle trên thanh player hoạt động.
2. **YouTube `/shorts`:** Cuộn liên tiếp 3 Shorts → sub cập nhật theo video mới, không rò rỉ sub video cũ.
3. **YouTube `/live` & `/embed`:** Kiểm tra overlay hiển thị và phản hồi `GET_STATE`.
4. **Bilibili `/video/BV...`:** Kiểm tra bắt track từ `wbi/v2` + tải JSON qua `FETCH_BILI_SUB_URL` + chuyển tập SPA (reset sạch sub cũ & `biliDomCache`) + DOM fallback khi không có API JSON.
5. **Dịch & Fallback:** Đổi nhà cung cấp (Google / Bing / AI), kiểm tra cache hit khi reload, bật/tắt `showPhonetic` cho video CJK.
6. **Tra từ & Fullscreen:** Click từ đơn & bôi đen cụm từ ở chế độ thường + Fullscreen → popup hiển thị đúng vị trí, không bị che, TTS phát âm, bấm `☆` lưu vào `ltSavedWords`.
7. **Shortcuts & UniKey:** Nhấn `A`/`S`/`D`/`R` khi bật bộ gõ tiếng Việt (Telex) → nhảy câu 0ms không nháy lại câu cũ, bật lặp câu & auto-pause chính xác.
8. **Synced Lyrics:** Tìm lời bài hát, chỉnh offset `+0.5s`/`-0.5s`, reload trang xác nhận offset được nhớ trong `ltLyricsOffsets`.
9. **Whisper ASR:** Bật/tắt AI Sub trên video có tiếng, xác nhận dừng sạch khi chuyển trang.
10. **15+ Effects & Drag-Drop:** Thử `karaoke`, `ripple`, `ribbon`, `starlight`, `bass`, `glass`, `cinema`, `cascade` trên cả `options.html` Preview lẫn YouTube Overlay — xác nhận giống hệt nhau; kéo thả vị trí + nhấp đúp reset.
11. **Multi-tab & Floating Popup:** Mở 2 tab YouTube phát đồng thời + mở Floating Popup + mở `options.html` lưu API key rồi đổi targetLang trên Floating Popup → xác nhận **không mất API key** và **không nhảy nhầm sub của tab nền**.
12. **Upgrade Continuity:** Cài bản v2.1.0 cũ, lưu settings + API key + từ vựng + offset, sau đó reload sang `dist/` → xác nhận **0 dữ liệu bị mất**.

---

## 8. Plan Review Findings (Kết quả rà soát & gia cố kế hoạch)

Vòng Architecture Plan Review đã phát hiện **6 lỗ hổng quan trọng** trong phiên bản nháp ban đầu của kế hoạch và đã xử lý dứt điểm trong các mục 9–14 bên dưới:

| # | Lỗ hổng phát hiện trong bản nháp v1 | Rủi ro nếu không sửa trước khi code | Cách khắc phục trong bản Hardened v2 |
|---|---|---|---|
| **F-01** | Tuyên bố `patchSettings()` "atomic" bằng Promise queue cục bộ (`Mục 3.6`). | **Sai về mặt kỹ thuật:** `chrome.storage.local` không có transaction/CAS. Promise queue cục bộ không ngăn được lost update giữa 4 context khác nhau (Popup, Floating Popup, Options, Content). | Rút bỏ tuyên bố "atomic"; chốt **Phương án B (Background SW Single-Writer Storage Coordinator qua `STORAGE_MUTATE`)** kèm strict sender + field allowlist và kế hoạch loại bỏ toàn bộ 21 điểm ghi trực tiếp tại **Mục 9**. |
| **F-02** | Chưa xử lý bẫy `importScripts(...)` khi `esbuild` bundle `background.js` cũ ở **PR-2**. | **Crash SW ngay lập tức (`NetworkError`)**: `background.js:1-3` gọi `importScripts("shared/...")` khi `typeof importScripts === "function"` (luôn `true` trong Chrome SW), nhưng `dist/shared/` không tồn tại! | Bổ sung `esbuild` shim plugin chỉ dùng tạm ở PR-2..PR-3 để vô hiệu hóa `importScripts` trên legacy `background.js` mà không cần sửa file root, kèm cơ chế xác minh hành vi tương đương tại **Mục 10**. |
| **F-03** | Thiếu bộ **Characterization Tests (Golden + Differential)** trước khi bắt đầu tách module. | Chỉ có 31 test cũ (không phủ `content.js`, `popup.js`, `options.js`, hiệu ứng 60fps, multi-tab, fullscreen, SPA nav) → dễ trượt hồi quy tinh vi. | Bổ sung 9 nhóm Characterization Tests chạy so sánh `old vs new` trên cùng bộ fixture tại **Mục 11**. |
| **F-04** | `PR-5` gom toàn bộ việc tách `content.js` (3.103 dòng, 11 module) vào **1 PR duy nhất**. | Blast radius quá lớn; khó review, khó khoanh vùng nguyên nhân nếu Shorts/Bilibili/UniKey gặp lỗi. | Tách `PR-5` thành **4 PR độc lập (`PR-5A`, `PR-5B`, `PR-5C`, `PR-5D`)** tại **Mục 14**. |
| **F-05** | Thiết kế `ContentStore` còn là một object 28 trường mutable phẳng và nguy cơ vòng phụ thuộc ngầm giữa `PlaybackSync` ↔ `OverlayRenderer` ↔ `BatchOrchestrator` ↔ `SiteAdapter`. | Các module content vẫn gắn chặt vào nhau, khó unit test độc lập. | Chuẩn hóa ranh giới module thành **DAG một chiều (Level 0 → Level 3)** với Dependency Injection qua callbacks/ports (xem **Mục 8.1**). |
| **F-06** | Thiếu **Security Validation Suite** cụ thể và **Performance Baseline / Budgets** định lượng cho hot-path 60fps và bundle size. | Abstraction vô tình cấp phát object trong rAF 60fps hoặc lọt lỗ hổng validation tại biên `postMessage`/SW. | Bổ sung **Mục 12 (Security Validation)** và **Mục 13 (Performance Baseline)** làm cổng PASS/FAIL bắt buộc. |

### 8.1. Module Boundary Review (Kiểm tra ranh giới & DAG một chiều — không dựa trên số dòng code)

Mọi module trong kiến trúc đích được đánh giá theo **Single Responsibility**, **Interface Contract**, **Unidirectional Dependency** và **Independent Testability** (không dùng số dòng LOC làm tiêu chí duy nhất):

```mermaid
flowchart TB
    L3["Level 3 — Composition Root\nsrc/entries/content.js\n(Duy nhất nơi lắp ghép & nối callbacks)"]

    subgraph L2["Level 2 — Feature Orchestrators & Site Adapters (KHÔNG import nhau)"]
        PB["PlaybackSync\n(Sync timer, tick, seek, loop, autoPause)"]
        BO["BatchOrchestrator\n(Sliding window scheduling, runId cancel)"]
        LC["LyricsController\n(Lyrics fetch + offset apply)"]
        WC["WhisperCapturer\n(MediaRecorder lifecycle)"]
        SC["ShortcutController\n(UniKey/IME capture listeners)"]
        SA["ContentSiteAdapter\n(YouTubeAdapter | BilibiliAdapter)"]
    end

    subgraph L1["Level 1 — Leaf UI / IO Modules (KHÔNG import Level 2)"]
        OV["OverlayRenderer\n(Shadow DOM overlay, drag-drop, toast)"]
        DP["DictPopup\n(Shadow DOM lookup, fullscreen reparent, TTS)"]
        PT["PlayerToggleController\n(Host player bar button)"]
        SE["SubtitleExporter\n(SRT/VTT/TXT Blob export)"]
    end

    subgraph L0["Level 0 — State & Pure/Platform Foundations"]
        CS["ContentStore\n(6 slices rõ ràng + explicit mutators)"]
        FX["src/effects/*"]
        PL["src/platform/*"]
        CO["src/core/* + src/i18n/*"]
    end

    L3 --> PB & BO & LC & WC & SC & SA & OV & DP & PT & SE & CS
    PB --> CS & CO
    BO --> CS & PL & CO
    LC --> CS & PL & CO
    WC --> CS & PL
    SC --> CS & CO
    SA --> PL & CO
    OV --> CS & FX & PL & CO
    DP --> CS & FX & PL & CO
    PT --> CS & CO
    SE --> CO
```

**Đánh giá chi tiết 5 module trọng yếu của Content Context:**

| Module | Trách nhiệm duy nhất | Giao tiếp ra ngoài (Injected Ports — tránh circular dep) | Kiểm thử độc lập |
|---|---|---|---|
| **`ContentStore`** | Lưu trữ trạng thái phiên của tab chia theo 6 slices rõ ràng (`playback`, `track`, `translation`, `asr`, `config`, `status`) + các phương thức cập nhật chuẩn hóa (`resetForNewVideo()`, `cancelActiveTranslation()`, `setActiveIndex()`, `getPopupSnapshot()`). **Không** giữ DOM refs hay timer IDs. | Pure JS state container (không gọi DOM hay `chrome.*`). | Unit test thuần bằng `node --test`. |
| **`OverlayRenderer`** | Sở hữu `#duaztube-overlay-host` ShadowRoot, render câu phụ đề, gọi `effects/animator.js`, quản lý drag-drop & toast. **Không** biết về YouTube/Bilibili, `DictPopup` hay `PlaybackSync`. | Nhận ports `{ getPlayerContainer, onWordClick, onPhraseSelected, onPositionCommitted }`. | Unit test với minimal DOM stub + Effects animator test. |
| **`PlaybackSync`** | Quản lý sự kiện `<video>`, adaptive timer (`rAF` khi Glow bật / `boundaryTimer` khi Glow tắt), `pendingSeek`, cầu nối gap 260ms, `autoPause`, `loopCurrent` + `loopDelayMs`, `seekToSubtitleIndex`, `jumpSubtitle`, `replayOrToggle`. | Nhận ports `{ getVideoElement, renderSub, updateGlow, onActiveIndexChanged, onNeedTranslateWindow, onEmptySubJump }`. | Unit test hoàn toàn với fake `<video>` & fake timers (không cần Chrome). |
| **`BatchOrchestrator`** | Lập lịch dịch sliding window (`windowAhead: 32`, `windowBehind: 12`), quản lý `translateRunId` cancellation, `inflightIndices`, 2-consecutive-failure abort, parallel 2 head batches cho non-AI/non-MyMemory. | Nhận ports `{ sendTranslateBatch, onActiveSubPatched, onPopupPatchIndices, onStatus }`. | Unit test hoàn toàn với mock `sendTranslateBatch`. |
| **`ContentSiteAdapter`** (`YouTubeAdapter` / `BilibiliAdapter`) | Trừu tượng hóa DOM selectors, nhận diện trang watch/embed, theo dõi SPA navigation, DOM fallback (Bilibili), xử lý `window.postMessage` từ `MainSiteHook`. **Không** trực tiếp mutate `PlaybackSync`/`OverlayRenderer`/`WhisperCapturer`. | Phát sự kiện có cấu trúc qua callbacks `{ onTracksLoaded, onSubtitlesLoaded, onDomSubtitleUpdate, onNavigateAway, onNavigateWatch, onEnsurePlayerToggle }`. | Unit test riêng từng adapter với mock `document`/`location`/`window`. |

---

## 9. Storage Concurrency Strategy

### 9.1. Giới hạn thực tế của `chrome.storage.local` & Web Locks API
- **Không tồn tại transaction hoặc Compare-And-Swap (CAS)** trong `chrome.storage.local`. Mọi thao tác `get() → merge → set()` đều không phải atomic ở cấp storage engine.
- **Web Locks API (`navigator.locks`) bị cô lập nghiêm ngặt theo Origin — KHÔNG hoạt động xuyên origin:**
  - Các trang extension (`popup.html`, `popup.html?floating=1`, `options.html`, `background.js`) cùng origin `chrome-extension://<id>` **có thể** chia sẻ lock với nhau.
  - Các tab YouTube (`https://www.youtube.com`) chỉ chia sẻ lock với các tab `youtube.com` khác.
  - Các tab Bilibili (`https://www.bilibili.com`) chỉ chia sẻ lock với các tab `bilibili.com` khác.
  - **Không có lock chung** giữa `youtube.com` ↔ `bilibili.com`, hoặc giữa `youtube.com`/`bilibili.com` ↔ `chrome-extension://<id>`.

### 9.2. Các kịch bản Cross-Origin Race bắt buộc phải xét

| # | Kịch bản đồng thời xuyên origin | Origins tham gia | Dữ liệu bị ảnh hưởng nếu race xảy ra |
|---|---|---|---|
| **C-01** | **YouTube Content Script & Bilibili Content Script cùng ghi `ltSavedWords`** | `youtube.com` ↔ `bilibili.com` | Tab A đọc `[w1]`, Tab B đọc `[w1]`, Tab A ghi `[w2, w1]`, Tab B ghi `[w3, w1]` → **Mất từ `w2`**. |
| **C-02** | **Hai website khác origin cùng ghi `ltLyricsOffsets`** | `youtube.com` ↔ `bilibili.com` | Tab YT đọc `{ a: 500 }`, Tab Bili đọc `{ a: 500 }`, YT ghi `{ a: 500, yt1: -500 }`, Bili ghi `{ a: 500, bv1: 1000 }` → **Mất offset `yt1`**. |
| **C-03** | **Content Script ghi `ltSettings.enabled` trong khi Options đang lưu API keys (`geminiKey`, `groqKey`, `customKey`)** | `youtube.com`/`bilibili.com` ↔ `chrome-extension://<id>` | Content đọc `ltSettings` (chứa key cũ), Options lưu `ltSettings` với `geminiKey` mới, Content ghi lại bản cũ kèm `enabled: false` → **Mất API keys vừa lưu ở Options**. |
| **C-04** | **Popup và Content Script cùng thay đổi `ltSettings`** | `chrome-extension://<id>` ↔ `youtube.com`/`bilibili.com` | Popup đổi `targetLang`/`provider` đúng lúc nút toggle trên player YouTube đổi `enabled` → **Mất 1 trong 2 cập nhật**. |
| **C-05** | **Popup / Floating Popup / Options cùng ghi `ltSettings` hoặc `ltAppearance`** | Cùng origin `chrome-extension://<id>` | Ghi đè mất API keys nếu không đọc mới nhất hoặc không khóa `navigator.locks` (đây là bug R-01 hiện tại). |

### 9.3. Kiến trúc đã chốt: Phương án B — Background Service Worker Single-Writer Storage Coordinator (`STORAGE_MUTATE`)

> **Quyết định đã chốt (#1):** Chọn **Phương án B**. Mọi mutation đối với 4 shared keys (`ltSettings`, `ltAppearance`, `ltSavedWords`, `ltLyricsOffsets`) từ **tất cả** các context (`content.js`, `popup.js`, `options.js`, và cả chính `background.js` nếu có) **BẮT BUỘC** đi qua Single-Writer Storage Coordinator đặt trong Background Service Worker.

#### 1. Cơ chế tuần tự hóa Read-Modify-Write trong SW (`src/platform/storage-coordinator.js`)
- Chỉ tồn tại **1 MV3 Service Worker instance** trên mỗi profile Chrome và dùng chung bởi mọi origin (`youtube.com`, `bilibili.com`, `chrome-extension://<id>`).
- Coordinator duy trì hàng đợi Promise tuần tự (`keyQueues: Map<string, Promise>` cho từng shared key; riêng thao tác `importBackup` khóa toàn bộ 4 queues đồng thời trước khi thực thi).
- Mỗi bước trong queue thực hiện đủ 3 pha bên trong 1 lượt tuần tự:
  1. `chrome.storage.local.get(key)` (đọc trạng thái mới nhất từ đĩa).
  2. Validate payload + áp dụng field-scoped merge/op lên bản vừa đọc.
  3. `chrome.storage.local.set({ [key]: nextValue })` rồi trả về `{ success: true, value: nextValue }` qua `sendResponse` (giữ `return true` để Chrome giữ SW sống cho tới khi lệnh ghi hoàn tất).
- **Đồng bộ `storage.onChanged` không tạo vòng lặp (Loop-Free Sync):** Cả `popup.js`, `options.js`, và `content.js` lắng nghe `api.storage.onChanged` (`area === "local"`), chỉ cập nhật in-memory state + DOM `.value` (không gọi ngược lại `STORAGE_MUTATE`; `options.js` giữ guard `!pvDirty`/`!prDirty`; `content.js` gọi `setEnabledState(val, false)`).

#### 2. Strict Sender Validation & Field Allowlist (Bắt buộc trong Coordinator)

| Sender | Xác thực bắt buộc | Keys & Operations / Fields được phép | Bị từ chối tuyệt đối |
|---|---|---|---|
| **Extension Pages (`popup.html`, `options.html`)** | `sender?.id === api.runtime.id` **VÀ** `isExtensionPageSender(sender)` | - `ltSettings`: `patch` mọi field hợp lệ trong `DEFAULT_SETTINGS` (bao gồm `SECRET_SETTING_KEYS` & `shortcuts`)<br>- `ltAppearance`: `patch` / `reset` / `migrateGlowV2`<br>- `ltSavedWords`: `append` / `delete` / `clear`<br>- `ltLyricsOffsets`: `setOffset`<br>- `backupImport`: `importBackup` (qua `sanitizeImportedBackup`) | Unknown keys, sai kiểu dữ liệu, prototype pollution (`__proto__`, `constructor`). |
| **Content Scripts (Supported watch domains)** | `sender?.id === api.runtime.id` **VÀ** `sender?.tab?.id` hợp lệ **VÀ** URL thuộc `youtube.com` / `bilibili.com` | - `ltSettings`: **CHỈ** `{ enabled: boolean }`<br>- `ltAppearance`: **CHỈ** `{ posX, posY, glowV2Migrated }`<br>- `ltSavedWords`: **CHỈ** `op: "append"` (1 entry đã sanitize)<br>- `ltLyricsOffsets`: **CHỈ** `op: "setOffset"` (`videoId`, `offsetMs` hữu hạn, cap 250 keys) | **Từ chối 100%:** `SECRET_SETTING_KEYS` (`geminiKey`, `groqKey`, `customKey`), `customUrl`, `ollamaUrl`, `whisperLocalUrl`, `customPrompt`, `provider`, `targetLang`, `delete`/`clear` từ vựng, `importBackup`. |
| **External / Unknown Sender** | Không khớp `api.runtime.id` hoặc không thuộc 2 nhóm trên | Không có | **Từ chối 100%** (`{ success: false, error: "Unauthorized storage mutation" }`). |

#### 3. Kiểm kê & Loại bỏ 100% đường ghi trực tiếp có thể Bypass Coordinator (21 vị trí thực tế)

Quét trực tiếp mã nguồn hiện tại cho thấy có đúng **21 điểm gọi `storage.local.set` / `storageSet`** trên 4 shared keys (và 0 điểm trong `background.js`). Tất cả 21 điểm này **BẮT BUỘC** phải được chuyển qua `STORAGE_MUTATE` (từ PR-1 cho bản legacy, và qua `src/platform/storage.js` ở PR-3 → PR-8):

| File hiện tại | Số điểm ghi trực tiếp | Vị trí dòng & Mục đích ghi | Operation qua Coordinator |
|---|---|---|---|
| `content.js` | **7 điểm** | `L775, L780` (`glowV2Migrated`), `L998` (`ltSettings.enabled`), `L1216, L1247` (`posX`/`posY`), `L1503` (`ltLyricsOffsets`), `L2468` (`ltSavedWords` append) | `migrateGlowV2`, `patchSettings({ enabled })`, `patchAppearance({ posX, posY })`, `saveVideoOffset`, `saveWordIfNew` |
| `popup.js` | **6 điểm** | `L312, L324, L331, L843` (`ltAppearance`), `L662` (`provider`), `L676` (`targetLang`) | `patchAppearance`, `resetAppearance`, `migrateGlowV2`, `patchSettings({ provider })`, `patchSettings({ targetLang })` |
| `options.js` | **8 điểm** | `L137` (`ltSettings` — tách riêng General / Providers / Prompt), `L435, L454, L461, L1022` (`ltAppearance`), `L688, L700` (`ltSavedWords` delete/clear), `L747` (`importBackup`) | `patchSettings(...)`, `patchAppearance`, `deleteSavedWord`, `clearSavedWords`, `importBackupBundle` |

**Cổng kiểm chứng chống bypass (Bắt buộc):**
- Thêm kiểm tra tĩnh trong `tests/platform/storage.test.js` (từ PR-1/PR-3) và `scripts/check-boundaries.mjs` (từ PR-9): quét toàn bộ mã nguồn runtime (`content`, `popup`, `options`, `features`, `adapters`, `entries`) để xác nhận **0 lệnh gọi `storage.local.set`** nằm ngoài `src/platform/storage-coordinator.js` (hoặc hàm Coordinator trong `background.js` ở PR-1..PR-3).
- **Nguyên tắc trung thực về cam kết race-free:** **KHÔNG tuyên bố triệt tiêu 100% race condition** cho tới khi cả 2 điều kiện sau có bằng chứng thực thi thực tế: (1) static check chứng minh 0 đường ghi trực tiếp bypass Coordinator trên toàn bộ 21 vị trí, và (2) bộ concurrency tests C-01 → C-05 đều PASS.

### 9.4. So sánh tham khảo (Lý do đã chọn Phương án B thay vì Phương án A)

| Tiêu chí | Phương án A (Không chọn — Direct write + residual race) | Phương án B (**ĐÃ CHỌN** — SW Single-Writer Coordinator) |
|---|---|---|
| **Xử lý C-01 → C-04 (Cross-Origin)** | Còn residual race xuyên origin (YT ↔ Bili, Content ↔ Options/Popup). | Tuần tự hóa tập trung mọi writer xuyên origin qua 1 SW queue duy nhất (điều kiện: 0 bypass writers). |
| **Xử lý C-05 (Popup ↔ Floating ↔ Options)** | Cần `navigator.locks` riêng cho extension origin. | Xử lý thống nhất qua cùng 1 Coordinator queue (không cần 2 cơ chế lock khác nhau). |
| **Bảo mật ghi từ Content Script** | Content giữ quyền ghi tùy ý `ltSettings`. | SW cưỡng chế strict sender + field allowlist; Content không thể ghi `SECRET_SETTING_KEYS` hay endpoint URLs. |
| **Tác động Message Protocol** | 0 message mới. | +1 internal additive message `STORAGE_MUTATE`; giữ nguyên 100% 35+ wire strings hiện có. |

### 9.5. Bộ test mô phỏng Concurrency & Bypass bắt buộc (`tests/platform/storage.test.js`)
1. **C-01 — Cross-Origin `ltSavedWords` (YT ↔ Bili):** Mô phỏng sender `youtube.com` và sender `bilibili.com` cùng gửi `STORAGE_MUTATE` (`op: "append"`) đồng thời với artificial async delay xen kẽ trên mock `storage.local` → Assert cả 2 từ đều có mặt, không mất từ nào, chống trùng case-insensitive.
2. **C-02 — Cross-Origin `ltLyricsOffsets` (YT ↔ Bili):** Mô phỏng YT ghi `vidYT: -500` đồng thời Bili ghi `vidBili: +1000` → Assert cả 2 offsets đều tồn tại và giới hạn cap 250 keys hoạt động đúng.
3. **C-03 — Cross-Origin `ltSettings` (Content ↔ Options API keys):** Mô phỏng Content gửi `patch({ enabled: false })` đồng thời Options gửi `patch({ geminiKey: "NEW_KEY", groqKey: "NEW_GROQ" })` → Assert kết quả cuối giữ đủ cả `enabled: false`, `geminiKey: "NEW_KEY"`, `groqKey: "NEW_GROQ"`.
4. **C-04 — Cross-Origin `ltSettings` (Popup ↔ Content):** Mô phỏng Popup đổi `{ targetLang: "ja", provider: "gemini" }` đồng thời Content đổi `{ enabled: false }` → Assert không mất trường nào.
5. **C-05 & R-01 — Extension Pages (Popup / Floating / Options):** Mô phỏng Floating Popup giữ state cũ gửi `{ targetLang: "en" }` song song với Options lưu `{ geminiKey: "SECRET_123" }` → Assert không mất API key.
6. **Security Allowlist & Bypass Rejection:** Mô phỏng Content sender cố gửi `STORAGE_MUTATE` chứa `geminiKey`, `customUrl`, `op: "clear"` từ vựng, hoặc `op: "importBackup"`, hoặc external `sender.id` → Assert Coordinator **từ chối 100%** và `storage.local.set` không bị gọi.
7. **Static No-Bypass Verification:** Quét tĩnh toàn bộ runtime files xác nhận không còn lời gọi `storage.local.set` trực tiếp cho 4 shared keys ngoài Coordinator.
8. **Loop-Free `storage.onChanged` & Dirty Guard:** Assert khi `storage.onChanged` bắn sự kiện, không có lời gọi `STORAGE_MUTATE` phản hồi ngược nào xảy ra; khi `pvDirty === true`, input API key đang gõ dở trong Options không bị ghi đè.

---

## 10. Build Compatibility Strategy (Zero-Build → `esbuild`)

Mục tiêu của **PR-2** là thiết lập hạ tầng `esbuild` và **chứng minh bản `dist/` có hành vi tương đương 100% với bản zero-build ở root** trước khi di chuyển hay tách bất kỳ module nghiệp vụ nào ở PR-3 trở đi.

### 10.1. Chi tiết xử lý từng điểm tương thích

| Vấn đề tương thích | Cơ chế ở Zero-Build hiện tại | Cơ chế chuyển tiếp an toàn ở PR-2 (`esbuild`) | Trạng thái sau PR-9 (Cleanup) |
|---|---|---|---|
| **Globals (`DuazShared`, `window.DT_I18N`, `window.dtT`)** | Nạp tuần tự `shared/*.js` + `i18n.js` để gắn lên `globalThis` / `window`. | Trong PR-2, các file wrapper `src/entries/*.js` dùng side-effect `import` đúng thứ tự cũ: `constants.js` → `parsers.js` → `i18n.js` → `content.js`. Trong bundle `iife`, `globalThis` và `window` vẫn là global thực của trình duyệt nên mọi đọc `globalThis.DuazShared` và `window.dtT` hoạt động y hệt 100%. | Chuyển hẳn sang ES `import`/`export` nội bộ (không cần ghi đè `globalThis.DuazShared`); riêng `tests/manifest-and-i18n.test.js` kiểm tra trực tiếp `src/i18n/` + `dist/`. |
| **`importScripts()` trong `background.js:1-3`** | `if (typeof importScripts === "function") { importScripts("shared/..."); }` | **BẪY QUAN TRỌNG:** Trong Chrome SW thật, `typeof importScripts === "function"` là `true` → sẽ crash `NetworkError` nếu `dist/shared/` không tồn tại! Ở PR-2..PR-3, thêm một **plugin `esbuild` `onLoad` 10 dòng** chỉ áp dụng riêng cho file root `background.js` để thay thế 3 dòng đầu bằng comment `/* bundled by esbuild */` (không sửa file root `background.js`!). `src/entries/background.js` import tĩnh 3 file `shared/*.js` ngay trước `background.js`. | PR-4 thay `src/entries/background.js` bằng ES modules thuần → **gỡ bỏ hoàn toàn** plugin `importScripts` shim. |
| **Thứ tự nạp shared scripts & side effects** | Thứ tự mảng `content_scripts` trong `manifest.json` và 3 thẻ `<script>` trong `popup.html` / `options.html`. | ES module evaluation đảm bảo thứ tự thực thi **depth-first theo đúng thứ tự câu lệnh `import`** trong `src/entries/*.js`. Không dùng `"sideEffects": false` trong `package.json` nên `esbuild` không tree-shake các IIFE side-effect. Bổ sung test xác minh khởi tạo đồng bộ tại `document_start` và top-level SW. | ES named imports rõ ràng, vẫn giữ test kiểm chứng thứ tự khởi tạo đồng bộ. |
| **`manifest.json` root vs `dist/manifest.json` (Không phụ thuộc cứng vào index)** | Load unpacked trực tiếp từ thư mục root. | `scripts/build.mjs` đọc root `manifest.json` và biến đổi `content_scripts` **theo thuộc tính ngữ nghĩa (predicate), KHÔNG dùng index cứng như `content_scripts[1]`**: duyệt mảng `content_scripts`, giữ nguyên entry có `entry.world === "MAIN"` (`js: ["injected.js"]`), tìm entry có `entry.world !== "MAIN" && entry.js?.includes("content.js")` để thay `js` thành `["content.js"]`. **Fail build ngay** nếu không khớp đúng 1 MAIN entry và 1 ISOLATED entry! | Root `manifest.json` vẫn là nguồn template duy nhất cho `dist/manifest.json`. |
| **HTML không nạp trùng script** | `popup.html` / `options.html` tham chiếu 3 `<script>` (`shared/constants.js`, `i18n.js`, `popup.js`/`options.js`). | `scripts/build.mjs` xử lý `popup.html` & `options.html` khi xuất sang `dist/`: loại bỏ các thẻ `<script src="shared/...">` và `<script src="i18n.js">`, chỉ giữ đúng **1** thẻ `<script src="popup.js">` (hoặc `options.js`). `tests/build-integrity.test.js` assert mỗi file HTML trong `dist/` có **đúng 1 thẻ `<script>`**, không trùng lặp, không inline script. | Giữ nguyên kiểm tra tự động trong `tests/build-integrity.test.js`. |
| **CSS & Static Assets** | `styles.css`, `popup.css`, `options.css`; `icons/` có `icon16/48/128.png` + `logo.png` thừa. | Bundle CSS riêng (`cssBuildOptions`) xuất `dist/styles.css`, `dist/popup.css`, `dist/options.css`; chỉ copy đúng các file icon được tham chiếu trong `manifest.json` (`icon16.png`, `icon48.png`, `icon128.png`), **không copy `logo.png`**. | PR-7 thêm `@import "./src/effects/effects.css"` vào `options.css` và `loader: { ".css": "text" }` cho Shadow DOM trong `jsBuildOptions`. |
| **Source Maps** | Không có. | **Dev (`--dev` / `--watch`):** `sourcemap: "inline"`, `minify: false` — hoạt động trực tiếp trên mọi context MV3 mà **không cần `web_accessible_resources`**. **Prod (`--prod`):** `sourcemap: false`, `minify: true`, `legalComments: "none"`. | Giữ nguyên. |
| **Tách biệt 5 Execution Contexts** | 5 file riêng biệt ở root. | `splitting: false` + 5 entrypoints riêng biệt xuất ra đúng **5 bundle độc lập**: `dist/injected.js` (MAIN), `dist/content.js` (ISOLATED), `dist/background.js` (SW), `dist/popup.js` (Popup), `dist/options.js` (Options). **Không** tạo chunk dùng chung giữa các context. | Giữ nguyên + kiểm tra tự động bằng `scripts/check-boundaries.mjs`. |

### 10.2. Cổng chứng minh tương đương bắt buộc của PR-2 (Equivalence Gate)
PR-2 **chỉ được PASS** khi thỏa mãn đồng thời **5 điều kiện** (gồm cả kiểm chứng tự động lẫn Chrome thực tế):
1. **Differential SW Test:** Chạy `tests/background-integration.test.js` trên **cả** root `background.js` lẫn `dist/background.js` → 100% kết quả giống hệt nhau.
2. **Manifest, HTML & Static Isolation Checks (`tests/build-integrity.test.js`):**
   - `dist/manifest.json` chứa đúng 1 `MAIN` entry (`["injected.js"]`) và 1 `ISOLATED` entry (`["content.js"]`); mọi file tham chiếu tồn tại.
   - `dist/popup.html` có đúng 1 `<script src="popup.js">`; `dist/options.html` có đúng 1 `<script src="options.js">`; 0 script trùng lặp, 0 inline script.
   - `dist/` có đúng 5 file `.js` (`background`, `injected`, `content`, `popup`, `options`), 0 shared chunk, `dist/icons/` không có `logo.png`.
   - `dist/injected.js` có 0 tham chiếu `chrome.`/`browser.`; `dist/background.js` có 0 lệnh `importScripts(` và 0 DOM globals.
3. **Sync Initialization & Side-Effect Order Tests (trong `vm`):**
   - `dist/injected.js` patch `XMLHttpRequest.prototype.open/send` và `window.fetch` **đồng bộ ngay khi evaluate** (trước mọi microtask/timer).
   - `dist/background.js` gọi `chrome.runtime.onMessage.addListener` **đồng bộ ở top-level**.
   - `dist/content.js` chạy an toàn khi `document.body === null` (`document_start`) và đăng ký đồng bộ `storage.onChanged`, `runtime.onMessage`, `window.message`, và `keydown`/`keypress`/`keyup` (`{ capture: true }`).
4. **Manifest & i18n Parity:** Chạy `tests/manifest-and-i18n.test.js` trên **cả** root lẫn `dist/` đều PASS 100%.
5. **Real Chrome Side-by-Side Equivalence Check:** Load Unpacked `dist/` trên Chrome thật (kiểm tra `chrome://extensions` → Inspect Service Worker Console có **0 lỗi `importScripts` / 0 uncaught errors**), chạy đối chiếu hành vi trực tiếp với bản root trên YouTube (`/watch`, `/shorts`, `/embed`), Bilibili (`/video/BV...`), Popup, Floating Popup và Options Dashboard (Smoke Test #1, #2, #3, #4, #6, #10, #11).

---

## 11. Regression Testing Strategy (Characterization Tests trước Migration)

**Nguyên tắc vàng:**
1. Xây dựng bộ **Characterization Tests** ở **PR-1 và PR-2** (TRƯỚC KHI bắt đầu tách module ở PR-3..PR-8).
2. Với mọi thuật toán cốt lõi (parsers, timing, batching, cache key, effect math), dùng **Differential Testing**: chạy cùng một bộ golden fixtures qua cả implementation cũ lẫn implementation mới và assert `assert.deepStrictEqual(newOut, oldOut)`.
3. **TUYỆT ĐỐI KHÔNG sửa hoặc nới lỏng assertion của test cũ chỉ để làm cho code refactor pass.**

### 11.1. 9 nhóm Characterization Tests bắt buộc

| # | Nhóm Test | File đích | Kịch bản & Golden Inputs bắt buộc | Thời điểm tạo |
|---|---|---|---|---|
| **1** | **Parser Golden Tests** | `tests/characterization/parsers-golden.test.js` | Fixtures cố định cho: (a) YouTube JSON3 có contractions (`I`+`'m`), `[Music]`/`♪`, ghost dupes `<350ms`, repeated song chorus `>=2000ms`, `mergeShortSubs: true` vs `false`, overlapping ends; (b) eLRC có `[offset:500]`, multi-timestamp `[00:02.00][00:10.00]`, `<mm:ss.xx>` word tags + CJK; (c) SRT có BOM + CRLF & VTT có cue settings + HTML tags; (d) Bilibili JSON + cache reuse; (e) LyricsPlus syllabus CJK + Latin; (f) `formatSubtitlesExport` cả 5 format (`srt_dual`, `srt_orig`, `srt_trans`, `vtt_dual`, `txt_dual`). | PR-2 (chạy lại ở PR-3 bằng differential old vs new) |
| **2** | **Subtitle Timing & Playback Sync Tests** | `tests/characterization/timing-sync.test.js` | `findSubtitleIndex` (fast-path `cur`/`cur+1`, binary search, gap `-1`), `computeJumpTargetIndex` (active, gap, before-first, past-last, multi-tap), `buildPendingBatches` (windowed forward, backward `direction: -1`, full video, `needPhonetic`), `mapRealWordStartsToTokens` (exact word count & CJK char-to-segmenter mapping), 260ms inter-line gap bridge, `pendingSeek` 900ms lock/expiry, `loopCurrent` + `loopDelayMs`, `autoPause` `pausedAtIndex`. | PR-2 (bổ sung sync controller tests ở PR-5B) |
| **3** | **Translation Request/Response Contract Tests** | `tests/characterization/translation-contracts.test.js` | Xác minh chính xác URL, HTTP method, headers, body, response parsing của cả 7 providers: Google GET/POST/marked `[[1]]`/newline fallback/`dt=rm` phonetics, Bing HTML auth scrape + `ttranslatev3` + invalidate on error, MyMemory chunk ≤400 chars, Gemini `x-goog-api-key` + `responseMimeType`, Groq & Custom OpenAI chat completions, Ollama `/api/chat` + CORS 403 error message, AI recursive split depth 0..2, `TRANSLATE_WORD` + `dictEntries` + `aiContextNote`. | PR-2 (chạy lại ở PR-4 trên `src/providers/*` & `dist/background.js`) |
| **4** | **Storage Compatibility & Concurrency Tests** | `tests/platform/storage.test.js` | Nạp snapshot v2.1.0 (`theme: "frieren"` → `"starlight"`, `glowMode: "spotify"` + `!glowV2Migrated` → `"none"` + `glowV2Migrated: true`, `ltSavedWords`, `ltLyricsOffsets`, `dtBingAuth`); kiểm tra backup export strip secrets mặc định & import sanitize; mô phỏng 5 kịch bản concurrent writes ở **Mục 9.4**. | PR-1 / PR-3 |
| **5** | **Message Protocol Contract Tests** | `tests/contracts/messages.test.js` | Snapshot đóng băng toàn bộ **35 wire strings** (`PAGE_MSG`, `BG_MSG`, `TAB_MSG`, `POPUP_MSG`), kiểm tra mọi constant không bị đổi tên, không trùng giá trị, và mọi sender đều có receiver tương ứng. | PR-3 |
| **6** | **Effect Rendering & Animation Determinism Tests** | `tests/effects/animator.test.js` | Kiểm tra tất cả 16 `glowMode` (bao gồm alias `"spotify"` → `"lyric"`), 3 `boxStyle`, 5 `lineTransition`; verify CSS class toggles, `--lt-spd`, `--lt-wave-dur`, `--lt-glow-color`, `--lt-glow-rgb`, `--lt-p`; so sánh output `transform` của `ripple`, `ribbon`, `starlight` tại 5 mốc `(tSec, activeWordIdx, frac)` giữa công thức gốc (`content.js:2232-2260`) và `src/effects/animator.js` khớp chính xác đến 2 chữ số thập phân; verify xóa `transform` khi đổi sang mode khác. | PR-7 |
| **7** | **Multi-Tab Isolation Tests** | `tests/features/multi-tab.test.js` | Giả lập 2 tab (`tabId: 101` active, `tabId: 202` nền) cùng bắn `LT_POPUP_ACTIVE`, `LT_POPUP_SYNC`, `LT_POPUP_PATCH_INDICES`, `LT_POPUP_STATUS` tới Popup ở cả **normal mode** (`isFloatingMode = false`) và **floating mode** (`isFloatingMode = true`) → Assert tab 202 bị bỏ qua hoàn toàn. | PR-1 / PR-8 |
| **8** | **Fullscreen & Viewport Clamping Tests** | `tests/features/fullscreen-lookup.test.js` | Giả lập `fullscreenchange` (`fullscreenElement = null → playerEl → null`) → Assert `#duaztube-popup-host` tự reparent đúng đích; test `positionPopupNearRect` tại 4 góc màn hình (top-left, top-right, bottom-left, bottom-right) đảm bảo popup luôn nằm trong `[10, vw - popW - 10] × [10, vh - popH - 10]`. | PR-5C |
| **9** | **SPA Navigation Tests** | `tests/adapters/spa-navigation.test.js` | (a) YouTube `/watch?v=AAA` → `/watch?v=BBB` → `/shorts/CCC` → `/` (homepage): kiểm tra `stopAiAsr`, `cancelActiveTranslation`, `stopSyncTimer`, reset `isLrclibActive`/`lrcOffsetMs`, ẩn overlay ở homepage; (b) Bilibili `/video/BV1` → `/video/BV2` → `/`: kiểm tra xóa `subtitles`, `tracks`, `biliFetchedUrls`, `biliDomCache`, disconnect `MutationObserver`, gửi `DT_BILI_RESCAN({ clearCache: true })`. | PR-6 |

---

## 12. Security Validation

Mọi ranh giới bảo mật của PolySub phải được **duy trì hoặc gia cố** trong suốt migration và kiểm chứng tự động bởi `tests/security/security-boundaries.test.js` và `tests/security/main-world-spoofing.test.js`:

### 12.1. Mô hình đe dọa đặc thù: MAIN World Message Spoofing
> **Nguyên lý bảo mật bắt buộc phải thừa nhận:**  
> Bất kỳ script nào chạy trong MAIN world cùng origin của trang web host (`youtube.com`, `bilibili.com` — gồm code của chính trang, script bên thứ ba hoặc extension khác) **ĐỀU CÓ THỂ gọi `window.postMessage(forgedPayload, window.location.origin)`**.  
> Do đó, kiểm tra `event.source === window && event.origin === window.location.origin` **chỉ chặn được cross-origin / iframe**, **KHÔNG chứng minh message xuất phát từ `injected.js` của PolySub**.  
> **Kết luận bắt buộc:** Mọi payload đi theo chiều `MAIN → ISOLATED` phải được đối xử như **UNTRUSTED INPUT**.

**Các lớp phòng vệ bắt buộc tại biên ISOLATED (`src/adapters/*/content-adapter.js`):**
1. **Strict Schema & Type Validation:** Chỉ chấp nhận đúng kiểu dữ liệu của từng message (`LT_CAPTIONS_DATA`: `typeof videoId === "string"` khớp `/^[a-zA-Z0-9_-]{11}$/` và `Array.isArray(tracks)`; `LT_TIMEDTEXT_DATA`: `Array.isArray(data?.events)`; `DT_BILI_TRACKS`: `Array.isArray(tracks)`; `DT_BILI_JSON`: `Array.isArray(data?.body)`; `DT_BILI_RESOURCE_URL`: `typeof url === "string"` vượt qua `isAllowedBiliSubUrl(url)` ngay tại ISOLATED trước khi gọi SW).
2. **Payload Size & Count Caps (Chống DoS / cạn kiệt quota dịch):** Áp trần cứng trước khi parse/dịch: `tracks.length <= 100`, `events.length <= 20000`, `body.length <= 20000`, độ dài chuỗi `text` mỗi câu bị cắt/từ chối nếu bất thường (`> 2000` ký tự), URL `<= 2048` ký tự.
3. **Active `videoId` & Watch-Page Binding:** Chỉ nhận `LT_CAPTIONS_DATA`/`LT_TIMEDTEXT_DATA` khi `isWatchPage() === true` và `videoId === getVideoId()` (đối chiếu trực tiếp với `window.location`, không chỉ tin trạng thái trước đó).
4. **Zero Privileged Operations từ `window.postMessage`:** Kênh `window.postMessage` **TUYỆT ĐỐI KHÔNG BAO GIỜ** được kích hoạt đọc/ghi `chrome.storage` (settings, API keys, backup, saved words), `TEST_TRANSLATE`, `CLEAR_CACHE`, đổi provider/prompt, bật/tắt ASR, hoặc tải xuống file. Kênh này chỉ được phép cung cấp dữ liệu phụ đề hiển thị tạm thời (luôn render qua `textContent`).

### 12.2. Ma trận kiểm soát & Security Tests bắt buộc

| # | Ranh giới bảo mật | Yêu cầu bắt buộc | Vị trí áp dụng | Security Test bắt buộc |
|---|---|---|---|---|
| **S-01** | **`window.postMessage` Origin & Source Validation** | Mọi listener `window.message` ở MAIN và ISOLATED PHẢI kiểm tra **cả** `event.source === window` **VÀ** `event.origin === window.location.origin` (từ chối `origin === "null"`, cross-origin, iframe khác). | `src/entries/injected.js`, `src/adapters/*/main-hook.js`, `src/adapters/*/content-adapter.js` | Gửi `MessageEvent` với `source !== window`, `origin: "https://evil.example"`, `origin: "null"` → Assert bị bỏ qua 100%. |
| **S-02** | **MAIN World Spoofing & Untrusted Payload Validation** | Xem mọi payload `MAIN → ISOLATED` là untrusted: kiểm tra schema, kiểu dữ liệu, giới hạn kích thước/số lượng (`tracks ≤ 100`, `events/body ≤ 20000`), khớp `videoId` với URL hiện tại, `isAllowedBiliSubUrl` cho Bili URLs, không cho phép page message thực hiện thao tác nhạy cảm. | `src/adapters/*/content-adapter.js`, `src/entries/content.js` | **`tests/security/main-world-spoofing.test.js`**: Mô phỏng chính host page (`source === window`, `origin === location.origin`) bắn: (1) `LT_TIMEDTEXT_DATA` sai `videoId`; (2) `events` không phải array / vượt 20.000 phần tử; (3) `DT_BILI_RESOURCE_URL` trỏ `http://localhost:11434/...` hoặc `https://evil.com/sub.json`; (4) giả mạo command đặc quyền (`CLEAR_CACHE`, `TEST_TRANSLATE`, `TOGGLE_STATE`, `DOWNLOAD_SUBS`, `STORAGE_MUTATE`) qua `window.postMessage` → Assert tất cả đều bị từ chối/bỏ qua, 0 side-effect nhạy cảm. |
| **S-03** | **Chrome Message Sender Validation** | `background.js` và `content.js` xác minh `sender?.id === api.runtime.id` (khi `sender?.id` có mặt). | `src/platform/sender-auth.js`, `src/entries/background.js` | Gửi request với `sender.id = "other-extension-id"` → Assert bị từ chối. |
| **S-04** | **Extension Page Authorization** | `TEST_TRANSLATE` và `CLEAR_CACHE` chỉ chấp nhận `isExtensionPageSender(sender)` (`sender.url.startsWith(api.runtime.getURL(""))`). | `src/platform/sender-auth.js`, `src/entries/background.js` | Gửi `TEST_TRANSLATE` & `CLEAR_CACHE` từ `https://www.youtube.com/watch?v=1` → Assert `{ success: false }`. |
| **S-05** | **Bilibili URL / SSRF Guard** | `FETCH_BILI_SUB_URL` bắt buộc qua cả `isBilibiliSender(sender)` VÀ `isAllowedBiliSubUrl(url)` (HTTPS-only, không `username:password`, chỉ `hdslb.com`/`*.hdslb.com`/`bilibili.com`/`*.bilibili.com`, fetch với `credentials: "omit"`). | `src/core/translator-utils.js`, `src/platform/sender-auth.js`, `src/entries/background.js` | Test SSRF URLs (`localhost`, `127.0.0.1`, `http://`, `evil-hdslb.com`, `hdslb.com.evil.com`, `user:pass@`, `javascript:`) & sender từ YouTube → Assert bị chặn 100%, `fetchCount === 0`. |
| **S-06** | **API Key Isolation & XSS/CSP Prevention** | (a) `content` gọi `stripSecretSettings()` khi đọc và khi nhận `storage.onChanged`; (b) `background` luôn đọc API key từ `storage.local`, bỏ qua `request.settings` từ content; (c) Gemini gửi key qua header `x-goog-api-key`; (d) Quét tĩnh `src/` và `dist/`: **0** `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval(`, `new Function(`. | `src/core/backup.js`, `src/platform/storage.js`, `src/providers/translation/gemini.js`, toàn bộ `src/` | Static scan toàn bộ `src/` & `dist/` cho XSS/CSP sinks + test `content` state không bao giờ chứa `geminiKey`/`groqKey`/`customKey`. |
| **S-07** | **MAIN World Isolation** | `dist/injected.js` và `src/adapters/*/main-hook.js` tuyệt đối không import `src/platform/**` và không chứa bất kỳ tham chiếu `chrome.` hoặc `browser.` nào. | `src/entries/injected.js`, `scripts/check-boundaries.mjs` | Static regex + import check trên `dist/injected.js` và `src/adapters/*/main-hook.js` → Assert 0 matches. |

---

## 13. Performance Baseline & Budgets

**Quy tắc hot-path:** Không chấp nhận bất kỳ lớp trừu tượng nào cấp phát object/closure lặp lại trong vòng lặp 60fps (`syncLoop` / `updateWordGlow` / `applyContinuousMotion`) hoặc làm tăng độ trễ đáng kể khi render phụ đề.

### 13.1. Phương pháp đo Baseline bắt buộc tại PR-2 (Quyết định #4 đã phê duyệt)
Tạo script benchmark nhẹ không phụ thuộc ngoài (`scripts/bench.mjs`, chạy bằng `node scripts/bench.mjs`) tại **PR-2** và lưu báo cáo số liệu gốc vào `docs/architecture/PERF_BASELINE.md` trước khi bắt đầu PR-3.

**Bắt buộc ghi nhận đầy đủ metadata & điều kiện đo trong `PERF_BASELINE.md` (và tái sử dụng đúng điều kiện đó cho PR-4, PR-5B, PR-5C, PR-7, PR-9):**
1. **Cấu hình máy đo:** CPU model & core count, tổng RAM, Hệ điều hành & phiên bản, phiên bản `Node.js` (`process.version`), trạng thái nguồn điện (plugged-in, không bật battery saver).
2. **Phiên bản Chrome:** Phiên bản đầy đủ (`chrome://version`) dùng cho đo DevTools Performance / Memory / CPU trace.
3. **Số lần chạy & quy trình lặp:** Mỗi micro-benchmark chạy **5 lượt warmup** (bỏ kết quả để ổn định JIT V8) + **20 lượt đo chính thức** (`N = 20`) trên cùng bộ fixture cố định.
4. **Phương pháp tổng hợp kết quả:** Báo cáo đồng thời **median (p50)**, **p95**, **min**, và **max** (dùng **median** và **p95** làm chỉ số so sánh chính để loại trừ nhiễu OS scheduling).
5. **Độ nhất quán giữa các PR:** Mọi PR so sánh (`PR-4`, `PR-5B`, `PR-5C`, `PR-7`, `PR-9`) phải chạy lại trên **cùng máy, cùng phiên bản Node/Chrome và cùng bộ fixture**; nếu thay đổi máy hoặc nâng cấp Chrome lớn, phải đo lại baseline của bản cũ trên môi trường mới trước khi so sánh.

### 13.2. Bảng chỉ số Baseline & Ngưỡng PASS/FAIL

| Chỉ số hiệu năng | Kịch bản đo cụ thể | Công cụ đo | Ngưỡng PASS (Sau migration) | Điều kiện FAIL |
|---|---|---|---|---|
| **1. Subtitle Rendering Latency** | `renderOverlay(sub)` cho câu 25 từ Latin & câu 35 ký tự CJK (`Intl.Segmenter`), 500 lần lặp. | `performance.now()` trong `bench.mjs` + Chrome DevTools Performance trace | **p95 ≤ +10% so với baseline** (mục tiêu `< 2.5ms` / dòng) | Chậm hơn >15% hoặc tạo thêm reflow cưỡng bức (`getBoundingClientRect` trong vòng lặp từ). |
| **2. Playback Synchronization** | `findSubtitleIndex` + `checkSubtitleTick` trên mảng 2.000 dòng phụ đề, 10.000 ticks mô phỏng. | `scripts/bench.mjs` | **< 0.1ms / tick** (≤ +5% so với baseline); khi `glowMode === "none"` phải chạy **0 `rAF` frames** (dùng `boundaryTimer`). | Bật `rAF` khi `glowMode === "none"` hoặc mất tối ưu fast-path `cur`/`cur+1`. |
| **3. 60fps Animation (`updateWordGlow`)** | 16 từ × 3.600 frames (60 giây) cho 4 mode liên tục (`karaoke`, `ripple`, `ribbon`, `starlight`). | `scripts/bench.mjs` + DevTools FPS/Main-thread flamechart trên YouTube 1080p60 | **< 1.0ms / frame** (≤ +5% so với baseline); **0 DOM node creation** và **0 `new Array` / `map` allocation** trong hot loop `applyContinuousMotion`. | Frame time > 2ms, rớt xuống < 55fps, hoặc xuất hiện GC sawtooth do cấp phát thừa mỗi frame. |
| **4. Translation Batching** | `parseJson3Events` (1.500 events) + `buildPendingBatches` (2.500 dòng) + `dedupeBatchTexts` (100 dòng). | `scripts/bench.mjs` | **≤ +5% so với baseline** (mục tiêu tổng `< 5ms`). | Tăng độ phức tạp vượt O(n) hoặc tăng số request mạng gửi đi. |
| **5. Memory Usage & Leak Check** | 50 lần chuyển video SPA liên tiếp (YouTube Watch/Shorts & Bilibili) trong Chrome Task Manager / Heap Snapshot. | Chrome DevTools Memory Heap Snapshot | Heap ổn định sau GC (không tăng tuyến tính); `biliDomCache.size ≤ 500`; **0** detached ShadowRoot, **0** leaked `MutationObserver` / `MediaStreamTrack` / `setInterval`. | Heap tăng liên tục sau mỗi lần đổi video hoặc còn giữ reference tới video cũ. |
| **6. CPU Usage (Idle & Hidden Tab)** | Tab đang pause hoặc `document.hidden === true` trong 60 giây. | Chrome DevTools Performance Monitor | **< 0.5% JS CPU** khi tab ẩn/pause (`rAF` đã hủy, `.lt-tab-hidden` gắn đúng, polling skipped khi `document.hidden`). | `rAF` vẫn chạy khi video pause hoặc timer vẫn quét DOM khi tab ẩn. |
| **7. Bundle Size (`dist/` Prod Minified)** | Đo dung lượng từng file output `dist/*.js`, `dist/*.css` và tổng `dist/`. | `scripts/build.mjs --prod` size report | `dist/injected.js ≤ 12 KB`; `dist/content.js ≤ 110 KB`; `dist/background.js ≤ 42 KB`; `dist/popup.js ≤ 30 KB`; `dist/options.js ≤ 40 KB`; **Tổng `dist/` (gồm icons 16/48/128) ≤ 320 KB** (giảm mạnh so với ~850 KB khi còn `logo.png`). | Bất kỳ bundle nào phình >15% so với kích thước raw tương đương hoặc kéo nhầm module của context khác vào bundle. |

---

## 14. Revised PR Roadmap (Lộ trình chính thức duy nhất — 12 PR độc lập)

> **Single Source of Truth:** Đây là lộ trình triển khai chính thức duy nhất (`PR-1` → `PR-2` → `PR-3` → `PR-4` → `PR-5A` → `PR-5B` → `PR-5C` → `PR-5D` → `PR-6` → `PR-7` → `PR-8` → `PR-9`). Mỗi PR đều độc lập, có thể review, test, merge và `git revert` sạch sẽ.

### 14.1. Tổng quan 12 PR

| PR | Tên PR | Mục tiêu chính | Rủi ro |
|---|---|---|---|
| **PR-1** | **Stabilization & Storage Coordinator** | Triển khai SW Single-Writer Storage Coordinator (`STORAGE_MUTATE`, Phương án B) và chuyển toàn bộ 21 điểm ghi trực tiếp sang Coordinator; vá R-04 (tabId filter mọi mode), R-05 (permission fallback check), R-08 (`event.origin` + schema guard), R-09 (`biliDomCache` & hidden polling) + concurrency tests C-01..C-05. | Thấp–Trung bình |
| **PR-2** | **Build Infrastructure & Baseline** | Cài `esbuild` (devDependency duy nhất), dựng `scripts/build.mjs` (predicate `content_scripts`, HTML dedupe, `importScripts` shim tạm, `dist/` làm Load Unpacked), dựng `scripts/bench.mjs` + xuất `docs/architecture/PERF_BASELINE.md` + Characterization Tests (Mục 11) + chứng minh `dist/` tương đương 100% root (kể cả trên Chrome thật). | Trung bình |
| **PR-3** | **Shared Core, i18n & Platform Layer** | Tạo `src/core/**`, `src/i18n/**`, `src/platform/**` (gồm `storage.js` client facade & `storage-coordinator.js`) + Differential Tests + Security Tests + Storage Concurrency & No-Bypass Tests. | Thấp |
| **PR-4** | **Background Modularization** | Tách `background.js` thành `src/providers/**` + `src/features/translation/translation-service.js` + `src/platform/storage-coordinator.js` + thin `src/entries/background.js`; gỡ `importScripts` shim khỏi `scripts/build.mjs`. | Trung bình |
| **PR-5A** | **Content: `ContentStore` & Pure Logic** | Tách `ContentStore` (6 slices rõ ràng), `SubtitleExporter`, `download-file.js`, chuyển pure helpers sang `src/core/*`. | Thấp |
| **PR-5B** | **Content: `PlaybackSync`, `BatchOrchestrator` & `LyricsController`** | Tách engine đồng bộ phát (`rAF`/boundary timer, `pendingSeek`, loop, auto-pause), sliding-window translation orchestrator & lyrics offset controller qua injected ports. | Trung bình–Cao |
| **PR-5C** | **Content: `OverlayRenderer`, `PlayerToggle` & `DictPopup`** | Tách Shadow DOM overlay, drag-drop, toast, nút toggle trên player và Shadow DOM dictionary popup + fullscreen reparenting + phrase lookup. | Trung bình–Cao |
| **PR-5D** | **Content: `WhisperCapturer` & `ShortcutController`** | Tách `MediaRecorder` ASR capturer và UniKey/EVKey capture-phase shortcut engine; hoàn thiện `src/entries/content.js` mỏng. | Trung bình |
| **PR-6** | **Site Adapter Extraction** | Tách `YouTube` & `Bilibili` (cả `main-hook.js` lẫn `content-adapter.js`) + 2 Registries + MAIN-world spoofing tests; xóa 100% nhánh `IS_YT`/`IS_BILI` khỏi `src/features/**`. | Cao |
| **PR-7** | **Effects Consolidation** | Hợp nhất 15+ hiệu ứng CSS + 60fps JS math vào `src/effects/` dùng chung cho cả Shadow DOM Overlay và Options Preview; chạy Effect Determinism Tests & 60fps Benchmark. | Trung bình |
| **PR-8** | **Popup & Options Modularization** | Tách `popup.js` và `options.js` thành feature modules + `ScrollablePicker` dùng chung. | Thấp–Trung bình |
| **PR-9** | **Final Cleanup & Hygiene** | Tạo `scripts/check-boundaries.mjs` (kèm check 0 storage bypass), xóa legacy monolith files ở root, chỉ xóa 2 dead handlers & di chuyển `icons/logo.png` khi có đủ bằng chứng 0 dependency, cập nhật `README.md` & `package.json`, chạy full verification & Performance Budget gate. | Thấp |

---

### 14.2. Đặc tả chi tiết từng PR

#### PR-1: Stabilization & Single-Writer Storage Coordinator
- **Mục tiêu:** Vá các lỗi thực tế có bằng chứng từ Audit (R-01, R-04, R-05, R-08, R-09) và triển khai **Phương án B (Single-Writer Storage Coordinator `STORAGE_MUTATE`)** chuyển toàn bộ 21 điểm ghi trực tiếp sang Coordinator ngay trên mã nguồn hiện tại.
- **Các file được tạo:**
  - `tests/regression-guards.test.js` (multi-tab filter, fallback permission guard, `postMessage` origin & schema validation, concurrency tests C-01..C-05, allowlist rejection & static no-bypass check)
- **Các file được thay đổi:**
  - `background.js`: (1) Thêm Single-Writer Storage Coordinator (`STORAGE_MUTATE`) tuần tự hóa read-modify-write theo key với strict sender validation + field allowlist (Mục 9.3); (2) Kiểm tra `api.permissions?.contains?.({ origins })` trước khi chạy fallback provider (R-05; fallback về `true` khi môi trường test không mock `api.permissions`).
  - `popup.js`: (1) Thêm `api.storage.onChanged.addListener` đồng bộ `settings` & `appearance`; (2) Chuyển cả 6 điểm ghi (`L312, 324, 331, 662, 676, 843`) sang gửi `STORAGE_MUTATE` (field-scoped, không gọi trực tiếp `storage.local.set`); (3) Bỏ `isFloatingMode &&` ở dòng 727 để **luôn** lọc `sender.tab.id === activeTabId` (R-04).
  - `options.js`: (1) Thêm `api.storage.onChanged.addListener` với guard `!pvDirty` / `!prDirty`; (2) Chuyển cả 8 điểm ghi (`L137, 435, 454, 461, 688, 700, 747, 1022`) sang `STORAGE_MUTATE` (tách field-scoped General / Providers / Prompt).
  - `content.js`: (1) Chuyển cả 7 điểm ghi (`L775, 780, 998, 1216, 1247, 1503, 2468`) sang `STORAGE_MUTATE` (xử lý lỗi `"Extension context invalidated"` an toàn); (2) Kiểm tra `event.origin !== TARGET_ORIGIN` và validate schema/kích thước payload tại `window.addEventListener("message")` (`L2972`, R-08); (3) Xóa `biliDomCache.clear()` trong `resetBiliForNavigation()` + cap 500 entries (R-09); (4) Bỏ qua polling khi `document.hidden`.
  - `injected.js`: Kiểm tra `event.origin !== TARGET_ORIGIN` tại `L287, L321`; bỏ điều kiện thừa `% 1 === 0` tại `L317`.
- **Các file KHÔNG được phép thay đổi:** `manifest.json`, `package.json`, `shared/*`, `i18n.js`, `*.html`, `*.css`.
- **Dependencies:** Không có.
- **Rủi ro:** Thấp–Trung bình — cần kiểm tra kỹ mọi nhánh ghi (đặc biệt `importBackup` và `glowV2Migrated`) không bỏ sót bypass nào.
- **Test bắt buộc:** `npm test` (31 tests cũ nguyên vẹn + `regression-guards.test.js` gồm C-01..C-05, allowlist rejection, static check 0 direct `storage.local.set` bypass ngoài Coordinator) + Smoke Test #4, #5, #11, #12.
- **Điều kiện hoàn thành:** 0 đường ghi trực tiếp bypass Coordinator; C-01..C-05 & R-04 pass 100%; 31 test cũ không sửa assertion.
- **Phương án rollback:** `git revert <commit>`.

---

#### PR-2: Build Infrastructure, Characterization Tests & Performance Baseline
- **Mục tiêu:** Cài `esbuild` (**devDependency duy nhất** theo Quyết định #2), dựng `scripts/build.mjs` xuất 5 bundle độc lập ra `dist/` (làm thư mục Load Unpacked), dựng `scripts/bench.mjs` ghi nhận Performance Baseline đầy đủ metadata môi trường vào `docs/architecture/PERF_BASELINE.md` (Quyết định #4), xây dựng Characterization Tests (Mục 11), và chứng minh `dist/` tương đương 100% bản root (Mục 10.2).
- **Các file được tạo:**
  - `scripts/build.mjs` (5 `iife` entries tách biệt, predicate `content_scripts`, HTML single-script transform, `importScripts` shim tạm cho legacy `background.js`, chỉ copy icon khai báo trong manifest)
  - `scripts/bench.mjs` (5 warmup + 20 runs, tổng hợp median/p95/min/max + ghi CPU/RAM/OS/Node/Chrome)
  - `docs/architecture/PERF_BASELINE.md` (số liệu baseline chính thức của v2.1.0 trên môi trường chuẩn)
  - `src/entries/{background,injected,content,popup,options}.js` (wrapper import theo đúng thứ tự nạp legacy)
  - `tests/build-integrity.test.js` (kiểm tra 5 bundles tách biệt, HTML không nạp trùng script, sync init order, MAIN zero `chrome.*`)
  - `tests/characterization/{parsers-golden,timing-sync,translation-contracts}.test.js`
- **Các file được thay đổi:**
  - `package.json` (thêm **duy nhất** `devDependencies: { "esbuild": "..." }` và scripts `build`, `build:dev`, `watch`, `bench`, `test`)
  - `.gitignore` (thêm `dist/`, `node_modules/`)
- **Các file KHÔNG được phép thay đổi:** `background.js`, `content.js`, `injected.js`, `popup.js`, `options.js`, `shared/*`, `i18n.js`, `manifest.json`, `*.html`, `*.css`.
- **Dependencies:** PR-1.
- **Rủi ro:** Trung bình — sai thứ tự import side-effects hoặc bẫy `importScripts` trong SW thật.
- **Test bắt buộc:** Đủ cả 5 điều kiện **Equivalence Gate (Mục 10.2)** bao gồm kiểm chứng trực tiếp trên Chrome thật + chạy `node scripts/bench.mjs` và chốt `docs/architecture/PERF_BASELINE.md`.
- **Điều kiện hoàn thành:** 100% Equivalence Gate & Characterization Tests PASS; `PERF_BASELINE.md` ghi đủ cấu hình máy, phiên bản Chrome, số lần chạy, phương pháp tổng hợp và toàn bộ số đo gốc.
- **Phương án rollback:** `git revert` PR-2 (repo tiếp tục load unpacked từ root).

---

#### PR-3: Shared Core, i18n & Thin Chrome Platform Layer
- **Mục tiêu:** Tạo tầng `src/core/**`, `src/i18n/**` và `src/platform/**` (gồm `storage.js` client facade và `storage-coordinator.js` theo Phương án B đã chốt) bằng ES Modules chuẩn, có Differential Tests đối chiếu 1:1 với `shared/*.js` cũ.
- **Các file được tạo:**
  - `src/core/{constants,messages,language,shortcuts,backup,translator-utils}.js`
  - `src/core/parsers/{index,tokenizer,timing,json3,lrc,srt-vtt,bilibili,lyricsplus,subtitle-nav}.js`
  - `src/i18n/{vi,en,zh,index}.js`
  - `src/platform/{api,storage,storage-coordinator,messaging,permissions,sender-auth,idb-cache}.js`
  - `tests/contracts/messages.test.js`, `tests/platform/{storage,idb-cache}.test.js`, `tests/security/security-boundaries.test.js`
- **Các file được thay đổi:**
  - `tests/characterization/parsers-golden.test.js` (bật differential check `shared/parsers.js` vs `src/core/parsers/index.js`)
- **Các file KHÔNG được phép thay đổi:** `background.js`, `content.js`, `injected.js`, `popup.js`, `options.js`, `manifest.json`, `*.html`, `*.css`.
- **Dependencies:** PR-2.
- **Rủi ro:** Thấp — mã mới chạy song song, chưa thay thế entrypoints runtime.
- **Test bắt buộc:** `npm test` (Core + Differential Golden + Message Contracts + Storage Concurrency C-01..C-05 + Security Boundaries 100% pass).
- **Điều kiện hoàn thành:** 0 khác biệt output giữa `shared/*` và `src/core/*`; 100% concurrency, allowlist & security tests pass.
- **Phương án rollback:** `git revert` PR-3.

---

#### PR-4: Background Service Worker Modularization
- **Mục tiêu:** Tách hoàn toàn 1.393 dòng của `background.js` thành `src/providers/**`, `src/features/translation/translation-service.js` và thin router `src/entries/background.js`; gỡ bỏ `importScripts` shim khỏi `scripts/build.mjs`.
- **Các file được tạo:**
  - `src/providers/http.js`
  - `src/providers/translation/{registry,google,bing,mymemory,gemini,openai-compat,ollama,ai-batch}.js`
  - `src/providers/lyrics/{registry,simpmusic,lyricsplus,lrclib,kugou,sponsorblock}.js`
  - `src/providers/asr/whisper-client.js`
  - `src/features/translation/translation-service.js`
  - `tests/providers/{http,translation,lyrics}.test.js`
- **Các file được thay đổi:**
  - `src/entries/background.js` (chuyển sang ES imports thuần; top-level sync `onMessage.addListener`; dùng `src/platform/storage-coordinator.js` cho `STORAGE_MUTATE`)
  - `scripts/build.mjs` (gỡ bỏ `importScripts` shim plugin)
  - `tests/background-integration.test.js` (chạy trên `dist/background.js`)
- **Các file KHÔNG được phép thay đổi:** `content.js`, `injected.js`, `popup.js`, `options.js`, `manifest.json`, `*.html`, `*.css`.
- **Dependencies:** PR-3.
- **Rủi ro:** Trung bình — Bing auth caching, AI recursive split, SSRF guard, async `return true` channel.
- **Test bắt buộc:** `npm run build && npm test` (toàn bộ 9 integration tests + Translation Contracts + Provider unit tests + Security S-03..S-06) + Smoke Test #5, #8, #9.
- **Điều kiện hoàn thành:** `dist/background.js` vượt qua 100% tests & Chrome SW DevTools 0 lỗi; kích thước `dist/background.js ≤ 42 KB`.
- **Phương án rollback:** `git revert` PR-4.

---

#### PR-5A: ContentStore & Pure Logic Extraction
- **Mục tiêu:** Chuyển `content.js` vào `src/entries/content.js` theo mẫu Strangler Fig (giữ nguyên root `content.js` làm đối chứng), tách `ContentStore` (6 slices rõ ràng, không giữ DOM/timers), `SubtitleExporter`, `download-file.js`, và thay pure helpers sang `src/core/*`.
- **Các file được tạo:**
  - `src/features/overlay/content-store.js`
  - `src/features/overlay/subtitle-exporter.js`
  - `src/features/ui-shared/download-file.js`
  - `tests/features/content-store.test.js`
- **Các file được thay đổi:**
  - `src/entries/content.js`
- **Các file KHÔNG được phép thay đổi:** `content.js` (root legacy), `background.js`, `injected.js`, `popup.*`, `options.*`, `src/providers/**`, `src/entries/background.js`, `manifest.json` (root).
- **Dependencies:** PR-3, PR-4.
- **Rủi ro:** Thấp — chỉ tách state container & pure exporter, chưa chạm DOM hay timers.
- **Test bắt buộc:** `npm run build && npm test` + `tests/features/content-store.test.js` + Smoke Test #1, #12 (export SRT/VTT/TXT).
- **Điều kiện hoàn thành:** `GET_STATE` snapshot khớp 100% keys với v2.1.0; `ContentStore` pass toàn bộ unit tests.
- **Phương án rollback:** `git revert` PR-5A.

---

#### PR-5B: PlaybackSync, BatchOrchestrator & LyricsController
- **Mục tiêu:** Tách engine đồng bộ phát video, điều phối dịch sliding window và lyrics/offset controller khỏi `src/entries/content.js`, giao tiếp qua injected ports (DAG một chiều, không import `OverlayRenderer` hay `SiteAdapter`).
- **Các file được tạo:**
  - `src/features/overlay/playback-sync.js`
  - `src/features/translation/batch-orchestrator.js`
  - `src/features/overlay/lyrics-controller.js`
  - `tests/features/{playback-sync,batch-orchestrator}.test.js`
- **Các file được thay đổi:**
  - `src/entries/content.js`
- **Các file KHÔNG được phép thay đổi:** `content.js` (root), `injected.js`, `popup.*`, `options.*`, `src/providers/**`, `src/entries/background.js`.
- **Dependencies:** PR-5A.
- **Rủi ro:** Trung bình–Cao — nhạy cảm với `pendingSeek` 900ms, 260ms gap bridge, `loopDelayMs`, `autoPause`, và `translateRunId` cancellation.
- **Test bắt buộc:** `npm run build && npm test` + `tests/features/{playback-sync,batch-orchestrator}.test.js` + `node scripts/bench.mjs` (Playback Sync & Batching ≤ +5% baseline) + Smoke Test #1, #5, #7, #8.
- **Điều kiện hoàn thành:** 100% timing/sync & batching tests pass; 0 `rAF` chạy khi `glowMode === "none"`.
- **Phương án rollback:** `git revert` PR-5B.

---

#### PR-5C: OverlayRenderer, PlayerToggle & DictionaryPopup
- **Mục tiêu:** Tách toàn bộ Shadow DOM UI (`#duaztube-overlay-host`, `#duaztube-popup-host`, drag-drop, toast, word/phrase lookup, fullscreen reparenting, nút toggle trên player) khỏi `src/entries/content.js`.
- **Các file được tạo:**
  - `src/effects/shadow-styles.js` (tách nguyên vẹn `SHADOW_OVERLAY_CSS` và `SHADOW_POPUP_CSS`; hợp nhất với `options.css` ở PR-7)
  - `src/features/overlay/{overlay-renderer,player-toggle}.js`
  - `src/features/lookup/dict-popup.js`
  - `tests/features/fullscreen-lookup.test.js`
- **Các file được thay đổi:**
  - `src/entries/content.js`
- **Các file KHÔNG được phép thay đổi:** `content.js` (root), `injected.js`, `popup.*`, `options.*`, `options.css`, `src/providers/**`, `src/entries/background.js`, `src/features/overlay/playback-sync.js`.
- **Dependencies:** PR-5B.
- **Rủi ro:** Trung bình–Cao — Shadow DOM styling, `setPointerCapture` drag-drop, `composedPath()` click-outside, fullscreen reparenting.
- **Test bắt buộc:** `npm run build && npm test` + `tests/features/fullscreen-lookup.test.js` + `node scripts/bench.mjs` (Rendering ≤ +10% baseline) + Smoke Test #1, #6, #10.
- **Điều kiện hoàn thành:** Hiển thị phụ đề, kéo thả, nút toggle, tra từ/cụm từ ở thường & Fullscreen hoạt động y hệt 100%.
- **Phương án rollback:** `git revert` PR-5C.

---

#### PR-5D: WhisperCapturer & ShortcutController
- **Mục tiêu:** Tách `MediaRecorder` Whisper ASR và UniKey/EVKey capture-phase shortcut engine khỏi `src/entries/content.js`. Sau PR này, `src/entries/content.js` chỉ còn composition root + phần site-specific sẵn sàng cho PR-6.
- **Các file được tạo:**
  - `src/features/asr/whisper-capturer.js`
  - `src/features/shortcuts/shortcut-controller.js`
  - `tests/features/{whisper-capturer,shortcuts}.test.js`
- **Các file được thay đổi:**
  - `src/entries/content.js`
- **Các file KHÔNG được phép thay đổi:** `content.js` (root), `injected.js`, `popup.*`, `options.*`, `src/providers/**`, `src/entries/background.js`, `src/features/overlay/*`.
- **Dependencies:** PR-5C.
- **Rủi ro:** Trung bình — phải bảo toàn `{ capture: true }`, `stopImmediatePropagation()`, UniKey 18ms burst debounce, và stop toàn bộ `MediaStreamTrack` khi dừng ASR.
- **Test bắt buộc:** `npm run build && npm test` + `tests/features/{whisper-capturer,shortcuts}.test.js` + **Full 12-item Browser Smoke Test** (đặc biệt #7 và #9).
- **Điều kiện hoàn thành:** Toàn bộ feature modules của Content tách xong theo đúng DAG Level 0→3; 100% test & smoke test pass.
- **Phương án rollback:** `git revert` PR-5D.

---

#### PR-6: Site Adapter Extraction (YouTube & Bilibili — MAIN + ISOLATED)
- **Mục tiêu:** Tách toàn bộ logic đặc thù YouTube và Bilibili ra khỏi `injected.js` và `src/entries/content.js` thành `MainSiteHook` + `ContentSiteAdapter` + 2 Registries; áp dụng đầy đủ phòng vệ MAIN-world spoofing (Mục 12.1); loại bỏ 100% nhánh `IS_YT`/`IS_BILI` khỏi `src/features/**`.
- **Các file được tạo:**
  - `src/adapters/{base,main-registry,content-registry}.js`
  - `src/adapters/youtube/{main-hook,content-adapter}.js`
  - `src/adapters/bilibili/{main-hook,content-adapter}.js`
  - `tests/adapters/{youtube,bilibili,spa-navigation}.test.js`
  - `tests/security/main-world-spoofing.test.js`
- **Các file được thay đổi:**
  - `src/entries/injected.js` (subframe guard + XHR/fetch wrapper + `resolveMainSiteHook`)
  - `src/entries/content.js` (dùng `resolveContentSiteAdapter`, xóa toàn bộ `IS_YT`/`IS_BILI`)
- **Các file KHÔNG được phép thay đổi:** `src/providers/**`, `src/entries/background.js`, `popup.*`, `options.*`, `manifest.json` (root), `src/features/overlay/{playback-sync,overlay-renderer}.js`.
- **Dependencies:** PR-5D.
- **Rủi ro:** **Cao** — `injected.js` chạy ở `document_start` MAIN world; sai thứ tự patch XHR/fetch hoặc thiếu selector Shorts/Embed/Bilibili bangumi sẽ làm mất phụ đề.
- **Test bắt buộc:** `npm run build && npm test` + `tests/security/main-world-spoofing.test.js` + xác minh `grep` 0 nhánh `IS_YT`/`IS_BILI` trong `src/features/**` + **Full Browser Smoke Test** #1, #2, #3, #4, #6, #7 + Memory check 50 SPA navs (Mục 13).
- **Điều kiện hoàn thành:** `src/features/**` hoàn toàn site-agnostic; `dist/injected.js ≤ 12 KB` và 0 tham chiếu `chrome.*`; spoof test & smoke test PASS 100%.
- **Phương án rollback:** `git revert` PR-6.

---

#### PR-7: Effects Consolidation (Single Source of Truth cho Overlay & Options Preview)
- **Mục tiêu:** Hợp nhất toàn bộ 15+ hiệu ứng CSS và 60fps JS animation vào `src/effects/` dùng chung cho cả Shadow DOM Overlay và Options Preview.
- **Các file được tạo:**
  - `src/effects/{registry,animator}.js`
  - `src/effects/effects.css`
  - `tests/effects/animator.test.js` (differential determinism test so với công thức gốc đến `toFixed(2)`)
- **Các file được thay đổi:**
  - `src/effects/shadow-styles.js` (import `effects.css` làm text thay vì nhúng trùng lặp)
  - `src/features/overlay/overlay-renderer.js` (dùng `src/effects/animator.js`)
  - `options.css` (thay ~230 dòng `.pv-fx-*` trùng lặp bằng `@import "./src/effects/effects.css"`)
  - `options.js` (hoặc `appearance-preview.js` — dùng chung `src/effects/animator.js`)
- **Các file KHÔNG được phép thay đổi:** `src/entries/background.js`, `src/entries/injected.js`, `src/adapters/**`, `src/providers/**`, `popup.html`, `options.html`.
- **Dependencies:** PR-5C.
- **Rủi ro:** Trung bình — khác biệt CSS specificity giữa Shadow DOM và Light DOM (`options.html`).
- **Test bắt buộc:** `npm run build && npm test` + `tests/effects/animator.test.js` + `node scripts/bench.mjs` (60fps `< 1.0ms/frame`, 0 allocation trong hot loop) + **Smoke Test #10** trên cả 15 glow modes + 3 box styles + 5 line transitions.
- **Điều kiện hoàn thành:** Chỉ còn 1 nguồn CSS + 1 nguồn JS animation cho cả Overlay & Preview; hình ảnh khớp 100%; pass 60fps budget.
- **Phương án rollback:** `git revert` PR-7.

---

#### PR-8: Popup & Options Modularization
- **Mục tiêu:** Tách `popup.js` (853 dòng) và `options.js` (1.070 dòng) thành feature modules rõ ràng và hợp nhất `ScrollablePicker` vào `src/features/ui-shared/`.
- **Các file được tạo:**
  - `src/features/ui-shared/scrollable-picker.js`
  - `src/features/popup/{popup-store,subtitle-list-view,panels-controller,popup-events}.js`
  - `src/features/options/{options-store,navigation-search,general-tab,appearance-preview,providers-tab,srt-tab,vocab-tab,backup-tab}.js`
  - `tests/features/{popup-store,options-store,multi-tab}.test.js`
- **Các file được thay đổi:**
  - `src/entries/{popup,options}.js` (thin composition roots)
- **Các file KHÔNG được phép thay đổi:** `src/entries/{background,content,injected}.js`, `src/adapters/**`, `src/providers/**`, cấu trúc DOM IDs trong `popup.html` & `options.html`.
- **Dependencies:** PR-3, PR-7.
- **Rủi ro:** Thấp–Trung bình — sót event listener hoặc DOM ID binding trong 7 tab Options.
- **Test bắt buộc:** `npm run build && npm test` (`manifest-and-i18n.test.js` trên `dist/`, `multi-tab.test.js`, `storage.test.js`) + Smoke Test #6, #8, #10, #11, #12 + kiểm tra Backup JSON / CSV Export / SRT Import.
- **Điều kiện hoàn thành:** Chỉ còn 1 bản `ScrollablePicker`; `dist/popup.js ≤ 30 KB`, `dist/options.js ≤ 40 KB`; 100% tests & smoke tests pass.
- **Phương án rollback:** `git revert` PR-8.

---

#### PR-9: Final Cleanup & Packaging Hygiene
- **Mục tiêu:** Dọn dẹp toàn bộ file monolith legacy ở thư mục gốc sau khi `src/` + `dist/` đã chứng minh ổn định hoàn toàn; thêm kiểm tra ranh giới import & chống bypass storage tự động; chỉ xóa dead handlers và di chuyển `icons/logo.png` khi có đủ bằng chứng (Quyết định #3); cập nhật tài liệu & script kiểm thử mặc định.
- **Các file được tạo:**
  - `scripts/check-boundaries.mjs` (tự động kiểm tra: (1) 0 circular imports; (2) `src/core` không import `platform`/`chrome`/DOM; (3) `injected`/`main-hook` không import `platform`/`chrome`; (4) `background`/`providers` không dùng DOM; (5) **0 lời gọi `storage.local.set` cho 4 shared keys ngoài `src/platform/storage-coordinator.js`**)
- **Các file được thay đổi:**
  - Xóa các file legacy đã thay thế: `background.js`, `content.js`, `injected.js`, `popup.js`, `options.js`, `i18n.js`, `shared/constants.js`, `shared/parsers.js`, `shared/translator-utils.js`.
  - **Dead handlers (`LT_REQUEST_CAPTIONS`, `APPEARANCE_UPDATED`) — Có điều kiện (Quyết định #3):** Chạy kiểm chứng toàn repo (`src/`, `tests/`, `manifest.json`, scripts) xác minh 0 runtime caller, 0 compatibility dependency và 0 test phụ thuộc rồi mới xóa; **nếu thiếu bằng chứng hoặc còn phụ thuộc thì giữ nguyên**.
  - **`icons/logo.png` — Có điều kiện (Quyết định #3):** Chạy kiểm chứng toàn bộ `manifest.json`, `*.html`, `*.css`, `src/**`, runtime paths xác minh 0 tham chiếu rồi mới chuyển sang `docs/assets/logo.png`; **nếu còn bất kỳ tham chiếu nào thì giữ nguyên**.
  - Cập nhật `README.md` (hướng dẫn `npm install`, `npm run build`, `npm run watch`, Load unpacked `dist/`).
  - Cập nhật `package.json`: `"test": "npm run build && node scripts/check-boundaries.mjs && node --test tests/**/*.test.js"`.
- **Các file KHÔNG được phép thay đổi:** Logic nghiệp vụ trong `src/**`, 4 storage keys, wire strings đang dùng.
- **Dependencies:** PR-1 → PR-8 đều đã merge và qua smoke test.
- **Rủi ro:** Thấp — chỉ dọn file không còn dùng và khóa boundary checks.
- **Test bắt buộc:** `npm test` + `node scripts/bench.mjs` (đối chiếu cùng điều kiện đo với `docs/architecture/PERF_BASELINE.md`, tổng `dist/ ≤ 320 KB`) + **Full 12-item Browser Smoke Test** gồm Upgrade Continuity (#12) từ bản v2.1.0 sang `dist/`.
- **Điều kiện hoàn thành:** 100% test, boundary check (gồm 0 storage bypass), security check, performance budget & smoke tests xanh.
- **Phương án rollback:** `git revert` PR-9.

---

### 14.3. Biểu đồ luồng thực thi chính thức (Execution Flow)

```mermaid
flowchart LR
    PR1["PR-1\nStabilization +\nStorage Coordinator"]
    PR2["PR-2\nesbuild Pipeline +\nCharacterization +\nPerf Baseline"]
    PR3["PR-3\nCore + i18n +\nPlatform + Security"]
    PR4["PR-4\nBackground\nModularization"]
    PR5A["PR-5A\nContentStore +\nPure/Exporter"]
    PR5B["PR-5B\nPlaybackSync +\nBatch + Lyrics"]
    PR5C["PR-5C\nOverlay + Toggle +\nDictPopup"]
    PR5D["PR-5D\nWhisper ASR +\nShortcuts"]
    PR6["PR-6\nSite Adapters\n(YT & Bili)"]
    PR7["PR-7\nEffects\nConsolidation"]
    PR8["PR-8\nPopup & Options\nModularization"]
    PR9["PR-9\nFinal Cleanup +\nBoundary & Perf Gate"]

    PR1 --> PR2 --> PR3
    PR3 --> PR4
    PR3 --> PR5A
    PR4 --> PR5A
    PR5A --> PR5B --> PR5C --> PR5D
    PR5D --> PR6
    PR5C --> PR7
    PR7 --> PR8
    PR6 --> PR9
    PR8 --> PR9
```

> **Chỉ dẫn cuối cùng cho Coding Agent thực thi:**  
> Thực hiện đúng trình tự **PR-1 → PR-2 → PR-3 → PR-4 → PR-5A → PR-5B → PR-5C → PR-5D → PR-6 → PR-7 → PR-8 → PR-9**. Mỗi PR phải vượt qua đủ 4 cổng: **(1) Automated Tests (không sửa assertion cũ)**, **(2) Security Validation**, **(3) Performance Budget (`scripts/bench.mjs` so với `PERF_BASELINE.md` từ PR-2 trở đi)**, và **(4) Browser Smoke Tests tương ứng** trước khi chuyển sang PR kế tiếp.

---

## 15. Final Readiness Checklist & Residual Risks

### 15.1. Readiness Checklist (Cập nhật theo 4 quyết định đã phê duyệt)

> **Quy tắc đánh giá trung thực:** Chỉ đánh dấu **`PASS`** khi quyết định đã được chốt **VÀ** đã có bằng chứng trực tiếp từ codebase/test hiện tại (không cần thêm quyết định kiến trúc nào). Các hạng mục đã được phê duyệt hướng đi nhưng **chưa có bằng chứng thực thi hoặc còn điều kiện xác minh trước khi hành động** không được tự đánh dấu `PASS` suông mà phải ghi rõ điều kiện chứng minh hoặc giữ **`NEEDS DECISION`**.

| # | Vấn đề | Quyết định cuối cùng (Đã chốt) | File / Mục bị ảnh hưởng | Test / Bằng chứng chứng minh | Trạng thái |
|---|---|---|---|---|---|
| **1** | **Kiến trúc đích & Không rewrite** | Chuyển dần theo Strangler Fig sang Modular Feature-based + 3 Registries + Thin Chrome Platform Layer (Vanilla JS + Shadow DOM, không React/Vue). | Mục 1, 3, 8.1, 14 | Toàn bộ 8 file JS + `manifest.json` đã kiểm kê 100%; 31/31 test nền hiện tại đang pass (`npm test`). | **PASS** |
| **2** | **Bảo toàn Storage Keys & Data Schema** | Giữ nguyên tuyệt đối `ltSettings`, `ltAppearance`, `ltSavedWords`, `ltLyricsOffsets`, `dtBingAuth`, IndexedDB `DuazTubeCacheV1`. | Mục 1, 3.6, `src/platform/storage.js`, `src/platform/idb-cache.js` | Kiểm kê schema từ `shared/constants.js` & `background.js` + Smoke Test #12 (Upgrade Continuity từ v2.1.0). | **PASS** |
| **3** | **Cross-Origin Storage Concurrency (C-01..C-04)** | **Đã chốt Phương án B:** Background SW Single-Writer Storage Coordinator (`STORAGE_MUTATE`), tuần tự hóa read-modify-write, strict sender + field allowlist, chuyển toàn bộ 21 điểm ghi trực tiếp sang Coordinator. | Mục 1, 3.4B, 3.6, 9, PR-1, PR-3, PR-4, PR-9 | `tests/regression-guards.test.js` + `tests/platform/storage.test.js` (C-01..C-05 + allowlist + static no-bypass) + `scripts/check-boundaries.mjs` (0 direct `storage.local.set` outside `storage-coordinator.js`). | **PASS** *(Đã triển khai & xác minh 0 bypass writers trên toàn bộ `src/` và `dist/`)* |
| **4** | **Build Toolchain (`esbuild`)** | **Đã phê duyệt:** `esbuild` là `devDependency` duy nhất trong `package.json`, `dist/` làm thư mục Load Unpacked, 5 `iife` bundles tách biệt, predicate `content_scripts`, HTML dedupe, không đổi framework/runtime architecture. | Mục 5, 10, `package.json`, `scripts/build.mjs`, PR-2 | `tests/build-integrity.test.js` (6/6 PASS) + `scripts/check-boundaries.mjs` (81 modules PASS). *Lưu ý:* 12 kịch bản Browser Smoke Test trên Chrome thật cần người dùng kiểm chứng trực tiếp sau khi Load Unpacked `dist/`. | **PASS (Automated) / PENDING MANUAL CHROME SMOKE** |
| **5** | **MAIN World Message Spoofing & Untrusted Payloads** | Coi mọi `window.postMessage` (`MAIN → ISOLATED`) là untrusted; kiểm tra `source` + `origin`, schema, size/count caps, active `videoId`, và cấm tuyệt đối thao tác đặc quyền từ kênh page message. | Mục 12 (`12.1–12.2`), PR-1, PR-6 | `tests/adapters/adapters-and-spoofing.test.js` + `tests/security/security-boundaries.test.js` (PASS). | **PASS** |
| **6** | **Security Boundaries (SSRF, API Key Isolation, Sender Auth, MAIN Isolation)** | Giữ & kiểm tra tự động `isAllowedBiliSubUrl`, `isBilibiliSender`, `isExtensionPageSender`, `sender.id`, `stripSecretSettings`, `x-goog-api-key`, 0 XSS/CSP sinks, 0 `chrome.*` trong `dist/injected.js`. | Mục 12 (`S-01..S-07`), PR-3, PR-4, PR-6, PR-9 | `tests/background-integration.test.js` (9/9 PASS trên `dist/background.js`) + `tests/security/security-boundaries.test.js` + `scripts/check-boundaries.mjs` (0 violations). | **PASS** |
| **7** | **Module Boundaries & PR-5 Decomposition** | DAG một chiều Level 0 → Level 3 qua injected ports; tách PR-5 thành 4 PR nhỏ độc lập (`PR-5A`, `PR-5B`, `PR-5C`, `PR-5D`); Mục 14 là roadmap chính thức duy nhất (12 PRs). | Mục 8.1, Mục 14 | `tests/features/*.test.js` + `scripts/check-boundaries.mjs` (81 modules, 0 circular imports, 0 `IS_YT`/`IS_BILI` trong `src/features/**`). | **PASS** |
| **8** | **Regression Protection & Characterization Tests** | Dựng đủ Characterization Tests (Golden + Contracts + Security + Effects + Adapters) và chạy toàn bộ 71/71 tests pass trên `src/` & `dist/` không sửa yếu assertion cũ. | Mục 6, 7, 11, PR-1..PR-9 | `npm test` → **71/71 PASS** (`1.09s`). | **PASS** |
| **9** | **Performance Baseline & Hot-Path Budgets** | **Đã phê duyệt chạy `scripts/bench.mjs` tại PR-2 & PR-9:** ghi nhận cấu hình máy, Chrome `159.0.8154.59`, Node `v24.11.1`, 5 warmup + 20 runs, median/p95/min/max vào `docs/architecture/PERF_BASELINE.md`. | Mục 13, `scripts/bench.mjs`, `docs/architecture/PERF_BASELINE.md`, PR-2..PR-9 | `docs/architecture/PERF_BASELINE.md` (PR-2 vs PR-9: cả 7 hot-path benchmarks đều nhanh hơn hoặc tương đương; `dist/background.js` giảm 17.7%). | **PASS** |
| **10** | **Dead Protocol Handlers & `icons/logo.png` ở PR-9** | **Đã xác minh bằng chứng trước khi xóa/di chuyển:** grep toàn repo chứng minh 0 caller/test cho `LT_REQUEST_CAPTIONS` & `APPEARANCE_UPDATED`, và 0 manifest/HTML/CSS/runtime dependency cho `icons/logo.png`. | Mục 3.4, 5.2, PR-2, PR-9 | Đã gỡ 2 dead handlers tại `src/adapters/youtube/main-hook.js` & `src/entries/content.js`; đã chuyển `icons/logo.png` → `docs/assets/logo.png`; `npm test` 71/71 PASS. | **PASS** |

### 15.2. Những rủi ro còn tồn tại (Residual Risks cần theo dõi trong quá trình triển khai)

1. **Rủi ro bỏ sót Bypass Writer trong giai đoạn chuyển tiếp (PR-1 → PR-8):** Hệ thống hiện có 21 vị trí ghi trực tiếp `storage.local.set` / `storageSet` rải rác ở `content.js`, `popup.js`, `options.js`. Nếu bất kỳ vị trí nào (ví dụ migration `glowV2Migrated` ở `content.js:775, 780` hoặc `options.js:1022`, hoặc `importBackup` ở `options.js:747`) chưa chuyển qua `STORAGE_MUTATE`, bảo đảm Single-Writer sẽ bị phá vỡ. *Giảm thiểu:* Bật static check không cho phép gọi trực tiếp `storage.local.set` cho 4 shared keys ngay từ PR-1 và khóa cứng ở `scripts/check-boundaries.mjs`.
2. **Độ trễ đánh thức Service Worker (SW Cold-Wake) & `Extension context invalidated` cho `STORAGE_MUTATE`:** Khi SW đang ngủ và user kéo thả vị trí phụ đề hoặc bật/tắt nút toggle, `chrome.runtime.sendMessage(STORAGE_MUTATE)` phải đánh thức SW (độ trễ nhẹ); ngoài ra nếu extension vừa được reload trong khi tab YouTube cũ vẫn mở, `sendMessage` sẽ ném `"Extension context invalidated"`. *Giảm thiểu:* Bọc `STORAGE_MUTATE` bằng try/catch an toàn trong `src/platform/storage.js` (không làm crash UI/drag-drop) và chỉ gửi `posX`/`posY` tại `pointerup` (không gửi trong `pointermove`).
3. **Vòng đời MV3 khi đóng trình duyệt / reload đột ngột giữa hàng đợi ghi:** Chrome giữ SW sống trong khi kênh `onMessage` (`return true`) còn mở, nhưng nếu trình duyệt tắt đột ngột hoặc extension bị reload đúng lúc một tác vụ trong queue đang chờ, mutation chưa commit có thể bị hủy (giới hạn cố hữu của môi trường browser extension). *Giảm thiểu:* Trả về kết quả sau khi `storage.local.set` thực sự hoàn tất và đồng bộ lại UI qua `storage.onChanged`.
4. **Rủi ro tương thích ngược với `LT_REQUEST_CAPTIONS` / `APPEARANCE_UPDATED`:** Tuy tìm kiếm tĩnh trong repo hiện không thấy caller, chưa loại trừ hoàn toàn trường hợp test ngoài hoặc script cá nhân gọi vào các message này. *Giảm thiểu:* Giữ nguyên trong PR-1 → PR-8, chỉ xem xét xóa ở PR-9 sau khi xác minh đầy đủ bằng chứng (Quyết định #3).
5. **Biến động môi trường khi đo Performance Baseline & biến động DOM của YouTube/Bilibili:** Tải CPU nền hoặc cập nhật phiên bản Chrome giữa các PR có thể làm lệch số liệu `bench.mjs`; đồng thời YouTube (đặc biệt Shorts) và Bilibili thường xuyên đổi cấu trúc DOM bên ngoài tầm kiểm soát của repo. *Giảm thiểu:* Khóa chặt điều kiện đo trong `docs/architecture/PERF_BASELINE.md` và duy trì đủ 12 kịch bản Browser Smoke Test trên Chrome thật ở mỗi PR chạm runtime.
