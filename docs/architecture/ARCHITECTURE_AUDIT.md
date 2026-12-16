# PolySub (DuazTube Chromium) — Architecture Audit & Evolution Assessment

> **Ngày kiểm toán:** 16/12/2026  
> **Phiên bản mã nguồn:** `2.1.0` (`manifest_version: 3`, zero external dependencies)  
> **Phạm vi:** Toàn bộ repository `Duaztube-chromium` (chỉ đọc & đánh giá, không thay đổi source code hay cấu hình)  
> **Trạng thái kiểm thử hiện tại:** `npm test` — **31/31 tests pass** (`node --test tests/*.test.js`, thời gian ~1.2s)

---

## 1. Executive Summary

**PolySub** (tên kỹ thuật hiện tại trong `manifest.json` và mã nguồn là **DuazTube**) là một Chrome Extension Manifest V3 không sử dụng bundler hay thư viện bên thứ ba (zero-dependency Vanilla JS), cung cấp phụ đề song ngữ, tra từ ngữ cảnh (Shadow DOM), đồng bộ lời bài hát (multi-source lyrics), dịch AI theo cửa sổ trượt (sliding window + IndexedDB cache), hiệu ứng chữ chạy 60fps và tạo phụ đề bằng Whisper ASR trên **YouTube** (`/watch`, `/shorts`, `/live`, `/embed`) và **Bilibili**.

### Đánh giá tổng quan kiến trúc hiện tại
- **Kiến trúc thực tế:** **Hybrid Architecture** kết hợp giữa **Monolithic Context Scripts** (mỗi execution context của MV3 là một file IIFE nguyên khối lớn: `content.js` 3.103 dòng, `background.js` 1.393 dòng, `options.js` 1.070 dòng, `popup.js` 853 dòng) với một **Extracted Pure Utility Core** (`shared/*.js` ~1.193 dòng theo mô hình UMD/namespace `globalThis.DuazShared`).
- **Điểm mạnh nổi bật:** Xử lý rất bài bản các ràng buộc thực tế của MV3 (cache 2 tầng L1 Map + L2 IndexedDB sống sót qua SW termination, cô lập API keys khỏi content script, bảo vệ SSRF cho Bilibili proxy, Shadow DOM chống rò rỉ CSS và hỗ trợ fullscreen, UniKey/IME-safe shortcuts, không dùng `innerHTML`, bộ test tự động 31 cases).
- **Điểm nghẽn & rủi ro thực tế nghiêm trọng nhất:**
  1. **God Module `content.js` (3.103 dòng)** trộn lẫn 12 trách nhiệm khác nhau cùng hơn 20 nhánh `IS_YT` / `IS_BILI` rải rác — cản trở trực tiếp việc thêm website mới.
  2. **Nhân bản mã nguồn hiệu ứng & UI nghiêm trọng:** 15+ hiệu ứng phụ đề (~360 dòng CSS + ~60 dòng JS 60fps) bị copy-paste song song giữa `content.js` và `options.css`/`options.js`; danh sách hiệu ứng, ngôn ngữ, provider lặp lại ở `popup.html`, `options.html`, `shared/constants.js`.
  3. **Lỗi đồng bộ trạng thái & IPC có bằng chứng thực tế:** `popup.js` không lắng nghe `storage.onChanged` nên có nguy cơ ghi đè mất API key khi cửa sổ floating mở cùng `options.html`; `popup.js` ở chế độ thường không lọc `sender.tab.id` khi nhiều tab video chạy đồng thời; `content.js` phát `runtime.sendMessage` ở mỗi câu phụ đề làm đánh thức Service Worker không cần thiết; fallback tự động từ Google → Bing/MyMemory có thể thất bại do `optional_host_permissions` chưa từng được xin quyền.
  4. **Độ phủ kiểm thử lệch:** 0% automated test cho `content.js`, `injected.js`, `popup.js`, `options.js` (chiếm ~69% tổng dung lượng JS).

### Khuyến nghị cốt lõi
**Không rewrite từ đầu.** Hệ thống hoàn toàn khả thi để chuyển đổi an toàn theo **Incremental Refactoring / Strangler Fig Pattern** sang **Phương án B (Modular + Feature-based Architecture với Registry Pattern cho Site Adapters / Translation Providers / Visual Effects + Thin Chrome Platform Layer)**, sử dụng một bundler tối giản (ví dụ `esbuild` chỉ làm devDependency, giữ nguyên Vanilla JS + Shadow DOM, không đưa vào framework UI nặng). Lộ trình 5 giai đoạn cho phép bảo toàn 100% chức năng, giao diện, dữ liệu người dùng và hiệu năng hiện tại.

---

## 2. Current Architecture Overview

### 2.1. Phân biệt Cấu trúc thư mục vs Kiến trúc thực tế trong code

| Góc nhìn | Hiện trạng quan sát được |
|---|---|
| **Tổ chức thư mục** | Flat MV3 layout ở thư mục gốc (`background.js`, `content.js`, `injected.js`, `popup.*`, `options.*`, `i18n.js`, `styles.css`) + thư mục `shared/` (3 file) + `tests/` (4 file). |
| **Kiến trúc thực tế trong code** | **Hybrid: Monolithic Context Scripts + Functional Utility Core (`shared/`) + Cross-Context Message Passing**. |

### 2.2. Đặc trưng kiến trúc thực tế

1. **Monolithic Execution Contexts (Transaction Script / God Closure):**
   - Toàn bộ mã chạy trong mỗi bối cảnh thực thi của MV3 đều được bọc trong một IIFE duy nhất (`content.js:1-3103`, `injected.js:1-328`, `popup.js:1-853`, `options.js:1-1070`) hoặc global scope (`background.js:1-1393`).
   - Không có ranh giới module nội bộ (internal module boundary) giữa Business Logic, State Management, DOM Rendering, Site Adapter và Chrome API bên trong từng file này.
2. **Functional Utility Core (`shared/`):**
   - Ba file trong `shared/` (`constants.js`, `parsers.js`, `translator-utils.js`) được thiết kế thuần hàm (pure functions), không phụ thuộc DOM hay `chrome.*`, xuất khẩu kép qua CommonJS (`module.exports`) cho Node test và namespace toàn cục (`root.DuazShared = Object.assign(...)`) cho trình duyệt.
   - Đây là nền móng tốt của mô hình *Functional Core, Imperative Shell*, nhưng hiện mới chiếm ~14% tổng số dòng JS toàn dự án.
3. **Classic Script Loading (No ES Modules / No Build Step):**
   - `manifest.json` không khai báo `"type": "module"` cho Service Worker (`background.js:1-3` dùng `importScripts(...)`).
   - `content_scripts`, `popup.html`, `options.html` dựa vào thứ tự nạp script tuần tự để điền `globalThis.DuazShared` và `window.DT_I18N`/`window.dtT`.
4. **Event & Message-Driven Multi-Context Runtime:**
   - Giao tiếp qua 3 kênh tách biệt:
     - `window.postMessage` (MAIN world `injected.js` ↔ ISOLATED world `content.js`)
     - `chrome.runtime.sendMessage` / `chrome.tabs.sendMessage` (Content ↔ Background / Popup / Options)
     - `chrome.storage.local` + `chrome.storage.onChanged` (State propagation cho `ltSettings` và `ltAppearance`)

---

## 3. Current Project Structure

### 3.1. Cây thư mục và thống kê kích thước

```text
Duaztube-chromium/
├── manifest.json                         # (88 dòng) Cấu hình Chrome Extension MV3
├── package.json                          # (9 dòng) Script `npm test` (zero dependencies)
├── README.md                             # (38 dòng) Tài liệu dự án (thương hiệu PolySub)
├── LICENSE                               # MIT License
├── .gitignore
├── background.js                         # (1.393 dòng, 47.2 KB) MV3 Service Worker
├── content.js                            # (3.103 dòng, 121.4 KB) Content Script (ISOLATED world)
├── injected.js                           # (328 dòng, 10.8 KB) Network/Player Hook (MAIN world)
├── styles.css                            # (35 dòng, 1.1 KB) CSS ẩn sub gốc & cố định Shadow Host
├── i18n.js                               # (823 dòng, 43.1 KB) Từ điển vi/en/zh & DOM binder
├── popup.html / popup.css / popup.js     # (218 / 286 / 853 dòng) Action Popup & Floating Window
├── options.html / options.css / options.js # (552 / 437 / 1.070 dòng) Full-tab Dashboard
├── shared/
│   ├── constants.js                      # (386 dòng, 13.9 KB) Defaults, origins, lang, IME, backup sanitizer
│   ├── parsers.js                        # (685 dòng, 25.0 KB) Parsers, tokenizer, search, batcher, exporter
│   └── translator-utils.js               # (122 dòng, 5.0 KB) SSRF allowlist, cache key, prompt, JSON parser
├── tests/
│   ├── background-integration.test.js    # (309 dòng) Integration test SW qua Node `vm`
│   ├── manifest-and-i18n.test.js         # (101 dòng) Kiểm tra manifest, i18n keys, DOM IDs, effect parity
│   ├── parsers.test.js                   # (176 dòng) Unit test `shared/parsers.js`
│   └── translator-utils.test.js          # (119 dòng) Unit test `shared/translator-utils.js` & `constants.js`
└── icons/
    ├── icon16.png                        # 16×16 (735 B)
    ├── icon48.png                        # 48×48 (3.5 KB)
    ├── icon128.png                       # 128×128 (21.3 KB)
    └── logo.png                          # 1024×1005 (472.4 KB) — không tham chiếu trong manifest.json
```

### 3.2. Các Entry Points & Cấu hình Manifest V3

| Entry Point | Context MV3 | Điều kiện chạy | Script nạp kèm |
|---|---|---|---|
| `background.js` | Service Worker | Event-driven (ephemeral) | `importScripts("shared/constants.js", "shared/parsers.js", "shared/translator-utils.js")` |
| `injected.js` | Content Script (`world: "MAIN"`) | `document_start`, `all_frames: true` trên `*.youtube.com`, `*.bilibili.com` | Không (độc lập hoàn toàn) |
| `content.js` | Content Script (`world: "ISOLATED"`) | `document_start`, `all_frames: true` trên `*.youtube.com`, `*.bilibili.com` | `shared/constants.js`, `shared/parsers.js`, `i18n.js`, `styles.css` |
| `popup.html` | Extension Action Popup / Floating Popup Window | Click icon hoặc `popup.html?floating=1&tabId=...` | `shared/constants.js`, `i18n.js`, `popup.js`, `popup.css` |
| `options.html` | Extension Options Page (`open_in_tab: true`) | Mở tab cài đặt hoặc `options.html#srt` | `shared/constants.js`, `i18n.js`, `options.js`, `options.css` |

### 3.3. Quyền hạn Manifest V3 (`manifest.json:6-35`)

- **`permissions`:** `["storage", "activeTab"]` (không có `"tabs"`, `"downloads"`, `"alarms"`, `"offscreen"`).
- **`host_permissions` (5 origin tối thiểu):** `*://*.youtube.com/*`, `*://*.bilibili.com/*`, `*://*.hdslb.com/*`, `https://translate.googleapis.com/*`, `https://clients5.google.com/*`.
- **`optional_host_permissions` (17 mẫu):** Bing, MyMemory, Gemini, Groq, OpenRouter, DeepSeek, OpenAI, `localhost`, `127.0.0.1`, LRCLIB, SimpMusic, 3 mirror LyricsPlus, KuGou, SponsorBlock và wildcard `https://*/*` (cho Custom OpenAI endpoint).

### 3.4. Build System & Dependencies

- **Build system:** Không có (Load unpacked trực tiếp thư mục repo).
- **Dependencies:** `0` runtime dependencies, `0` devDependencies (`package.json:1-9`).
- **Test runner:** Built-in `node --test tests/*.test.js` (Node.js 18+).

---

## 4. Runtime Architecture Diagram

Sơ đồ dưới đây phản ánh chính xác các execution contexts, vùng lưu trữ và giao thức truyền tin trong mã nguồn hiện tại:

```mermaid
flowchart TB
    subgraph HOST["Host Tab: youtube.com / bilibili.com (Top & Embed Frames)"]
        subgraph MAIN["MAIN World"]
            INJ["injected.js\n- Monkey-patch XHR & fetch\n- Read YT movie_player API\n- Scan Bilibili PerformanceResource"]
        end

        subgraph ISO["ISOLATED World"]
            SHARED_C["shared/constants.js + parsers.js + i18n.js"]
            CONTENT["content.js (3,103 LOC)\n- Global state & playback loop\n- Shadow DOM Overlay & Dict Popup\n- 15+ Effects & Drag-Drop\n- Whisper MediaRecorder\n- UniKey Shortcuts & Player Toggle"]
            SHADOW1["ShadowRoot: #duaztube-overlay-host"]
            SHADOW2["ShadowRoot: #duaztube-popup-host"]
            CONTENT --> SHADOW1
            CONTENT --> SHADOW2
            SHARED_C -. "globalThis.DuazShared / window.dtT" .-> CONTENT
        end

        INJ <-->|"window.postMessage\nLT_* / DT_BILI_*"| CONTENT
    end

    subgraph EXT["Extension Origin (chrome-extension://...)"]
        subgraph SW["Background Service Worker"]
            SHARED_B["shared/constants.js + parsers.js + translator-utils.js"]
            BG["background.js (1,393 LOC)\n- Translation Engine (7 providers)\n- Lyrics Aggregator (4 sources + SponsorBlock)\n- Whisper ASR Proxy\n- Bilibili SSRF-safe Sub Proxy\n- L1 Map Cache"]
            SHARED_B -. "importScripts -> DuazShared" .-> BG
        end

        subgraph UI["Extension UI Pages"]
            POPUP["popup.html + popup.js\n(Action Popup & ?floating=1)"]
            OPTIONS["options.html + options.js\n(Dashboard + Live Preview + Vocab + SRT)"]
        end

        subgraph STORE["Persistence Layer"]
            SLOCAL["chrome.storage.local\nltSettings, ltAppearance,\nltSavedWords, ltLyricsOffsets"]
            SSESS["chrome.storage.session\ndtBingAuth"]
            IDB["IndexedDB: DuazTubeCacheV1\ntranslations (30d), lyrics (7d)"]
        end
    end

    subgraph NET["External Services"]
        TR_API["Google / Bing / MyMemory /\nGemini / Groq / Ollama / Custom AI"]
        LRC_API["SimpMusic / LyricsPlus /\nLRCLIB / KuGou / SponsorBlock"]
        BILI_CDN["*.hdslb.com / *.bilibili.com"]
        ASR_API["Groq Whisper / Local Whisper"]
    end

    CONTENT <-->|"chrome.runtime.sendMessage\nTRANSLATE_BATCH / TRANSLATE_WORD /\nFETCH_LRCLIB_LYRICS / WHISPER / BILI"| BG
    POPUP <-->|"chrome.tabs.sendMessage\nGET_STATE / SEEK_TO / SELECT_TRACK / ..."| CONTENT
    CONTENT -. "chrome.runtime.sendMessage\nLT_POPUP_* (broadcast)" .-> POPUP
    OPTIONS -->|"chrome.tabs.sendMessage\nLOAD_CUSTOM_SUBS"| CONTENT
    OPTIONS <-->|"chrome.runtime.sendMessage\nTEST_TRANSLATE / CLEAR_CACHE"| BG

    BG <--> IDB
    BG <--> SSESS
    BG --> SLOCAL
    CONTENT <--> SLOCAL
    POPUP <--> SLOCAL
    OPTIONS <--> SLOCAL
    SLOCAL -. "storage.onChanged" .-> CONTENT

    BG --> TR_API
    BG --> LRC_API
    BG --> BILI_CDN
    BG --> ASR_API
```

---

## 5. Dependency Graph

### 5.1. Biểu đồ phụ thuộc tĩnh & runtime giữa các module

```mermaid
graph LR
    subgraph SharedCore["Shared Pure Core (UMD / DuazShared)"]
        CONST["shared/constants.js"]
        PARSE["shared/parsers.js"]
        TRUTIL["shared/translator-utils.js"]
        I18N["i18n.js (window.DT_I18N)"]
    end

    subgraph RuntimeEntry["Runtime Entry Monoliths"]
        BG["background.js"]
        CT["content.js"]
        INJ["injected.js"]
        POP["popup.js"]
        OPT["options.js"]
    end

    subgraph Tests["Automated Test Suite"]
        T_BG["tests/background-integration.test.js"]
        T_MI["tests/manifest-and-i18n.test.js"]
        T_PA["tests/parsers.test.js"]
        T_TU["tests/translator-utils.test.js"]
    end

    BG -->|"importScripts"| CONST
    BG -->|"importScripts"| PARSE
    BG -->|"importScripts"| TRUTIL

    CT -->|"manifest load order"| CONST
    CT -->|"manifest load order"| PARSE
    CT -->|"manifest load order"| I18N

    POP -->|"script tag order"| CONST
    POP -->|"script tag order"| I18N

    OPT -->|"script tag order"| CONST
    OPT -->|"script tag order"| I18N

    INJ -. "postMessage contract (7 types)" .-> CT
    CT -. "runtime IPC contract (8 types)" .-> BG
    POP -. "tabs/runtime IPC (22 types)" .-> CT
    OPT -. "tabs/runtime IPC (3 types)" .-> CT
    OPT -. "runtime IPC (2 types)" .-> BG

    CT -. "CSS/JS effect duplication!" .- OPT
    POP -. "HTML options & picker duplication!" .- OPT

    T_BG --> BG
    T_PA --> PARSE
    T_TU --> CONST
    T_TU --> TRUTIL
    T_MI --> I18N
```

### 5.2. Phân tích chi tiết quan hệ phụ thuộc

1. **Circular Dependencies:** **Không có** vòng lặp phụ thuộc ở cấp file (`shared/*` và `i18n.js` là leaf modules hoàn toàn độc lập).
2. **Protocol / Implicit Coupling (Phụ thuộc ngầm theo chuỗi sự kiện):**
   - Hơn **35 message type strings** (`LT_*`, `DT_*`, `TRANSLATE_*`, `FETCH_*`, `GET_STATE`, ...) được viết cứng rải rác ở 5 file mà không có module contract chung.
   - Bằng chứng của sự lệch pha protocol (protocol drift):
     - `injected.js:288` lắng nghe `LT_REQUEST_CAPTIONS`, nhưng `content.js` không còn gửi message này (dead code).
     - `content.js:2949` lắng nghe `APPEARANCE_UPDATED`, nhưng `popup.js` và `options.js` đã chuyển sang dùng `storage.local.set({ ltAppearance })` (dead code).
3. **Trộn lẫn Business Logic, UI, Site Adapter và Chrome API:**
   - Trong `content.js`, không thể đổi cách render overlay hay thêm website thứ 3 mà không sửa cùng một file chứa playback loop, translation batcher, Whisper recorder và keyboard handler.
   - Trong `content.js`, nhánh `IS_YT` và `IS_BILI` xuất hiện ở **>20 vị trí** (`content.js:25-31, 68, 823, 850-933, 1026-1125, 1634-1773, 2032, 2486, 2634, 2808, 2836, 2893, 2934-2946, 2974-3102`).
   - Trong `background.js`, logic điều phối dịch (`runBatchTranslate`, `getFallbackChain`) nằm chung file với HTTP client, HTML scraper của Bing, 4 scraper lời bài hát và Whisper FormData proxy.
4. **Mức độ độc lập khi thay đổi một module (Change Blast Radius):**
   - Thay đổi thuật toán parser trong `shared/parsers.js`: **An toàn cao** (có unit test bao phủ).
   - Thêm 1 hiệu ứng phụ đề mới: Phải sửa đồng bộ **8 chỗ** (`content.js` CSS + JS, `options.css`, `options.js`, `popup.html`, `options.html`, `i18n.js` × 3 ngôn ngữ, `tests/manifest-and-i18n.test.js`).
   - Thêm 1 website mới: Phải sửa ít nhất **6 file** (`manifest.json`, `styles.css`, `injected.js`, `content.js`, `popup.js`, `options.js`).
   - Thêm 1 nhà cung cấp dịch mới: Phải sửa ít nhất **7 file** (`manifest.json`, `shared/constants.js`, `shared/translator-utils.js`, `background.js`, `popup.html`, `options.html`, `options.js`, `i18n.js`).

---

## 6. Data Flow Analysis

### 6.1. Luồng chính: Từ lấy phụ đề → Dịch → Hiển thị song ngữ

```mermaid
sequenceDiagram
    participant Page as YouTube/Bilibili Player
    participant INJ as injected.js (MAIN)
    participant CT as content.js (ISOLATED)
    participant BG as background.js (SW)
    participant Cache as L1 Map + IndexedDB
    participant API as Translation Provider
    participant UI as Shadow DOM Overlay & Popup

    Note over Page,INJ: 1. Subtitle Acquisition
    alt YouTube (/watch, /shorts, /live, /embed)
        INJ->>Page: player.getPlayerResponse() -> captionTracks
        INJ->>CT: postMessage(LT_CAPTIONS_DATA)
        INJ->>Page: player.setOption("captions", track) / click CC
        Page->>INJ: XHR/fetch /api/timedtext (intercepted)
        INJ->>CT: postMessage(LT_TIMEDTEXT_DATA, json3)
        CT->>CT: parseJson3Events(data, mergeShortSubs)
    else Bilibili (/video, /bangumi, ...)
        Page->>INJ: XHR/fetch /x/player/wbi/v2 -> tracks
        INJ->>CT: postMessage(DT_BILI_TRACKS)
        CT->>BG: sendMessage(FETCH_BILI_SUB_URL)
        BG->>CT: Bilibili JSON body (SSRF-checked)
        CT->>CT: parseBiliSubtitleJson(jsonData)
        Note over CT: Fallback: MutationObserver on native DOM subtitle
    end

    Note over CT,API: 2. Sliding-Window Batch Translation
    CT->>CT: buildPendingBatches(windowAhead:32, windowBehind:12)
    CT->>BG: sendMessage(TRANSLATE_BATCH, texts, sl, tl)
    BG->>BG: getStoredSettings() from chrome.storage.local
    BG->>BG: Skip same-lang / detectTextMatchesTarget
    BG->>Cache: Lookup L1 Map -> IndexedDB (30d TTL)
    alt Cache Miss
        BG->>BG: dedupeBatchTexts(missingTexts)
        BG->>API: runProviderBatch() + withRetry(exponential backoff)
        alt Primary Fails
            BG->>API: getFallbackChain() -> fallback provider
        end
        opt showPhonetic == true
            BG->>API: fetchPhoneticsBatch (Google dt=rm)
        end
        BG->>Cache: Persist L1 + IndexedDB (if !fallbackUsed)
    end
    BG-->>CT: { translations, phonetics, skipped, fallbackUsed }

    Note over CT,UI: 3. Sync & Render
    CT->>CT: Mutate state.subtitles[idx].trans & .phonetic
    CT->>UI: updateOverlayTranslationOnly() / renderOverlay()
    CT->>UI: notifyPopup(LT_POPUP_PATCH_INDICES)
    loop Playback Tick (rAF 60fps if Glow ON, else boundaryTimeout)
        CT->>CT: findSubtitleIndex(subs, currentMs)
        CT->>UI: renderOverlay(sub) + updateWordGlow(currentMs)
        CT->>UI: notifyPopup(LT_POPUP_ACTIVE)
    end
```

### 6.2. Phân định trách nhiệm thực tế theo thành phần

| Trách nhiệm | Thành phần đảm nhận thực tế | Bằng chứng mã nguồn |
|---|---|---|
| **Chặn & trích xuất phụ đề** | `injected.js` (MAIN world) + một phần `content.js` (DOM fallback Bilibili, SRT/VTT import, Whisper ASR) | `injected.js:43-124, 178-256`; `content.js:1634-1773, 1812-1940, 2879-2899` |
| **Phân tích & chuẩn hóa phụ đề** | `shared/parsers.js` (gọi từ `content.js` và `background.js`) | `shared/parsers.js:97-421` |
| **Lập lịch dịch & sliding window** | `content.js` (`translateAllSubtitles`, `maybeTranslateNextWindow`, `onVideoSeeked`) + `shared/parsers.js` (`buildPendingBatches`) | `content.js:1384-1423, 2056-2179` |
| **Thực thi dịch, retry, fallback, cache** | `background.js` (`runBatchTranslate`, `withRetry`, L1 + IndexedDB) | `background.js:29-175, 250-913` |
| **Quản lý trạng thái bền vững** | `chrome.storage.local` (`ltSettings`, `ltAppearance`, `ltSavedWords`, `ltLyricsOffsets`) + `chrome.storage.session` (`dtBingAuth`) — **ghi trực tiếp từ cả `popup.js`, `options.js`, `content.js`** | `content.js:767-835, 995, 1503, 2468`; `popup.js:312, 662, 676`; `options.js:137, 435, 688` |
| **Quản lý trạng thái phiên (in-memory)** | `content.js` (`state` object — source of truth cho tab video) và `popup.js` (`pageState` — bản sao đồng bộ qua `GET_STATE` & `LT_POPUP_*`) | `content.js:53-81`; `popup.js:33-46, 725-778` |
| **Render phụ đề & hiệu ứng** | `content.js` (`renderOverlay`, `updateWordGlow`, `applyAppearanceToOverlay` trên Shadow DOM) + bản sao preview trong `options.js` | `content.js:1135-1205, 2182-2435`; `options.js:335-391, 886-961` |
| **Tra từ & từ vựng** | `content.js` (click/selection, Shadow DOM dict popup, TTS, save to `ltSavedWords`) → `background.js` (`TRANSLATE_WORD` + AI context note) → `options.js` (xem/tìm/xóa/xuất CSV) | `content.js:1290-1307, 2438-2581`; `background.js:1240-1294`; `options.js:609-713` |

---

## 7. Architecture Strengths

Những điểm được thiết kế rất tốt trong mã nguồn hiện tại và **cần bảo toàn tuyệt đối** khi tiến hóa kiến trúc:

1. **Xử lý vòng đời MV3 Service Worker chuẩn xác:**
   - Cache bản dịch (TTL 30 ngày, tối đa 12.000 bản ghi) và lyrics (TTL 7 ngày) lưu 2 tầng L1 `Map` + L2 `IndexedDB` (`background.js:29-175`), không mất dữ liệu khi Chrome tắt SW sau ~30 giây nhàn rỗi.
   - Phiên xác thực Bing (`dtBingAuth`) được lưu trong `chrome.storage.session` (`background.js:278-308`).
2. **Bảo mật tốt (Defense-in-Depth):**
   - Cô lập API Keys: `content.js` xóa bỏ mọi secret key bằng `stripSecretSettings()` (`content.js:769, 815`), `background.js` luôn đọc key trực tiếp từ `storage.local` và bỏ qua payload từ content script (`background.js:1299`).
   - Gemini gửi key qua header `x-goog-api-key` thay vì query string (`background.js:647`).
   - Chống SSRF ở `FETCH_BILI_SUB_URL` bằng cả sender check lẫn strict HTTPS hostname allowlist (`isAllowedBiliSubUrl`, `background.js:1349`).
   - Không có `innerHTML` ở bất kỳ file JS nào — toàn bộ DOM dựng bằng `createElement` + `textContent`.
   - Backup JSON mặc định loại bỏ API keys và kiểm tra schema/whitelist chặt khi import (`sanitizeImportedBackup`, `shared/constants.js:166-248`).
   - Least-privilege `host_permissions` (chỉ 5 origin cốt lõi), tách 17 dịch vụ phụ sang `optional_host_permissions` (`manifest.json:10-35`).
3. **Tối ưu hiệu năng & UX thực tế cao:**
   - **Adaptive Sync Timer:** Chỉ chạy `requestAnimationFrame` 60fps khi hiệu ứng Glow đang bật; khi tắt Glow sẽ chuyển sang `scheduleBoundaryTick()` tính chính xác thời điểm câu tiếp theo để tiết kiệm CPU/pin (`content.js:1425-1491`).
   - **Paint-only / Flicker-free Shadow DOM CSS:** Cô lập hoàn toàn style khỏi host page bằng Shadow DOM, tự reparent popup vào `document.fullscreenElement` khi xem toàn màn hình (`content.js:1255-1268`).
   - **0ms Optimistic Seek (`pendingSeek`)** & **Windowed Popup List Rendering** (`popup.js:401-485`) xử lý mượt video có >2.000 dòng phụ đề.
   - **Resilient AI Translation:** Tự động dedupe các dòng trùng (điệp khúc), tự chia đôi đệ quy batch AI khi AI trả sai số dòng (`translateAIBatch`, `background.js:741-765`), tránh lệch toàn bộ phụ đề.
   - **Xử lý IME tiếng Việt (UniKey/EVKey):** Cơ chế nhận diện synthetic events + burst debouncing 18ms (`shared/constants.js:309-355`, `content.js:2713-2801`).
4. **Nền móng Pure Core + Testability (`shared/` & `tests/`):**
   - 31 test cases tự động chạy nhanh (~1.2s) không cần cài đặt package, có cả kiểm tra tính toàn vẹn của `manifest.json`, i18n keys, DOM IDs và hiệu ứng giữa popup/options.

---

## 8. Architecture Weaknesses

1. **God Module `content.js` (3.103 dòng / 121 KB):**
   - Ôm đồm 12 trách nhiệm không liên quan trực tiếp (CSS nhúng, site DOM selectors, overlay renderer, 60fps animation engine, playback sync, sliding-window translator, lyrics offset manager, Whisper MediaRecorder, dictionary popup, UniKey shortcuts, player toggle button, file exporter).
   - Chia sẻ một đối tượng `state` có 28 trường mutable + >15 biến đóng gói ở phạm vi closure, khiến mọi thay đổi đều khó khoanh vùng side-effect.
2. **Không có lớp trừu tượng Website Adapter:**
   - Logic đặc thù YouTube và Bilibili bị đan xen bằng các lệnh `if (IS_YT) ... else if (IS_BILI) ...` ở cả `injected.js`, `content.js`, `popup.js`, `options.js`, `styles.css`.
   - `injected.js` trộn cả monkey-patching mạng của YouTube lẫn Bilibili và cơ chế poll URL 600ms / 2500ms.
3. **Nhân bản mã nguồn quy mô lớn (DRY Violation) giữa Overlay & Preview, Popup & Options:**
   - Toàn bộ 15 hiệu ứng CSS (~360 dòng) và logic animation JS (~60 dòng) tồn tại 2 bản song song: `content.js` (`SHADOW_OVERLAY_CSS` + `updateWordGlow`) và `options.css` + `options.js` (`renderPreview` + `tickPreview`).
   - `createScrollablePicker()` (~80 dòng), `hexToRgbStr()`, `requestOriginsIfNeeded()`, danh sách `<option>` của glow/box/anim/providers/targetLangs bị nhân bản giữa `popup.*` và `options.*`.
4. **Quản lý trạng thái `chrome.storage.local` phân tán, thiếu Single Source of Truth:**
   - Ba context (`content.js`, `popup.js`, `options.js`) đều tự đọc/ghi toàn bộ object `ltSettings` và `ltAppearance`.
   - `popup.js` và `options.js` **không lắng nghe `storage.onChanged`**, gây lỗi ghi đè mất dữ liệu khi mở song song Floating Popup và Options Dashboard.
5. **Thiếu chuẩn hóa Message Bus & Tab Routing:**
   - `content.js` dùng `api.runtime.sendMessage` phát broadcast cho mọi `LT_POPUP_ACTIVE` (mỗi lần đổi câu phụ đề) — vừa gây nhiễu giữa nhiều tab video ở chế độ popup thường (thiếu lọc `sender.tab.id`), vừa liên tục đánh thức Service Worker `background.js` vô ích.
6. **Không có cơ chế đăng ký (Registry) cho Translation Providers & Lyrics Sources:**
   - `background.js` dùng chuỗi `if/else` cứng (`runAIText`, `runProviderBatch`, `getFallbackChain`) và hardcode thông báo lỗi/prompt bằng tiếng Việt.
7. **Không có ES Modules & Build Pipeline tối thiểu:**
   - Toàn bộ mã phụ thuộc vào thứ tự nạp file toàn cục (`DuazShared`, `window.dtT`), không có static analysis, không thể tách `content.js` thành nhiều file gọn gàng mà không phải liệt kê hàng chục file vào `manifest.json` và dùng chung global scope.
8. **Không nhất quán định danh & thương hiệu trong mã nguồn:**
   - Cùng tồn tại 3 hệ tên: `lt-*` / `LT_*` (cũ nhất), `dt-*` / `DT_*` / `DuazTube` / `DuazShared` (`manifest.json`), và `PolySub` (`README.md`, `options.html:12`).

---

## 9. Technical Debt Assessment

| Hạng mục nợ kỹ thuật | Vị trí thực tế | Mức độ tác động hiện tại | Chi phí trả nợ nếu trì hoãn |
|---|---|---|---|
| **Monolith `content.js` (3.103 dòng) + 670 dòng CSS nhúng trong JS** | `content.js:1-3103` | Trung bình — vẫn chạy ổn định nhưng khó đọc, khó review PR, không thể unit test | **Rất cao** — mỗi tính năng/website mới sẽ đẩy file lên 5.000+ dòng |
| **Nhân bản 15 hiệu ứng CSS + JS giữa Overlay và Preview** | `content.js:214-657, 2182-2262` vs `options.css:109-339`, `options.js:360-390, 886-961` | Trung bình — dễ lệch hành vi giữa xem trước và thực tế | **Cao** — tốn gấp đôi công sức cho mỗi hiệu ứng/animation mới |
| **Ghi đè `ltSettings` không nguyên tử (stale write)** | `popup.js:662, 676` (thiếu `storage.onChanged`), `content.js:995-999` | **Cao (lỗi thực tế)** — có thể xóa mất API key vừa lưu ở `options.html` nếu thao tác trên floating popup | Trung bình — càng nhiều cài đặt/sync thì xung đột càng nghiêm trọng |
| **Thiếu lọc `sender.tab.id` ở popup thường & đánh thức SW mỗi dòng sub** | `popup.js:727`, `content.js:951-956, 2021` | **Trung bình–Cao (lỗi thực tế khi mở ≥2 tab video)** | Trung bình — tăng tải CPU/SW khi thêm lịch sử/sync |
| **Fallback Google → Bing/MyMemory thiếu `optional_host_permissions`** | `manifest.json:10-20`, `shared/constants.js:120`, `background.js:780` | **Trung bình–Cao (lỗi thực tế khi Google bị 429)** | Thấp nếu sửa sớm bằng permission check / UI hint |
| **0% test tự động cho UI & Content Runtime** | `content.js`, `injected.js`, `popup.js`, `options.js` | Trung bình — regression UI/playback chỉ phát hiện khi test tay | **Rất cao** — ngăn cản refactor tự tin trong tương lai |
| **Global polling `setInterval` vĩnh viễn không dọn dẹp** | `injected.js:279, 314`, `content.js:1772, 3093` | Thấp–Trung bình — tốn chu kỳ CPU nhẹ trên mọi tab YT/Bili | Trung bình — nhân lên theo số website hỗ trợ |
| **Hardcoded i18n tiếng Việt trong `background.js` & `translator-utils.js`** | `background.js:215-1335`, `shared/translator-utils.js:70-88` | Thấp–Trung bình — người dùng EN/ZH nhận thông báo lỗi tiếng Việt | Trung bình — cản trở quốc tế hóa |
| **Dead code & asset dư thừa** | `injected.js:288`, `content.js:2949`, `icons/logo.png` (472 KB) | Thấp — gây nhiễu khi đọc code & tăng dung lượng gói CWS | Thấp |

---

## 10. Future Scalability Analysis

Đánh giá chi tiết 10 tính năng giả định trên **kiến trúc hiện tại** (trước khi tái cấu trúc):

| # | Tính năng tương lai | Khả thi trên kiến trúc hiện tại? | Module cần sửa (hiện tại) | Nguy cơ ảnh hưởng dây chuyền | Độ khó |
|---|---|---|---|---|---|
| 1 | **Hỗ trợ thêm nhiều website** (Netflix, Udemy, Coursera, Twitch, Crunchyroll...) | Khả thi nhưng **rất tốn kém & mong manh** | `manifest.json`, `styles.css`, `injected.js`, `content.js` (>20 nhánh `IS_YT`/`IS_BILI`), `popup.js`, `options.js` (`VIDEO_TAB_URL_PATTERNS`) | **Rất cao** — dễ làm vỡ YouTube/Bilibili vì dùng chung `injected.js` & `content.js` | **Rất khó** |
| 2 | **Thêm nhiều nhà cung cấp dịch thuật** (DeepL, Azure, Papago, LibreTranslate...) | Khả thi | `manifest.json`, `shared/constants.js`, `shared/translator-utils.js`, `background.js`, `popup.html`, `options.html`, `options.js`, `i18n.js` | **Trung bình** — logic fallback và `optional_host_permissions` dễ thiếu sót | **Trung bình** |
| 3 | **Thêm/mở rộng AI Translation** (Claude, streaming, ngữ cảnh liên batch, glossary, Chrome Built-in AI) | Đã có 4 AI providers; mở rộng **streaming/glossary** sẽ khó trên `sendMessage` request-response đơn | `background.js`, `shared/translator-utils.js`, `content.js` (batching), `options.*` (glossary UI) | **Cao** — streaming cần `chrome.runtime.connect` (`Port`), `sendMessage` không stream được | **Trung bình–Khó** |
| 4 | **Thêm nhiều hiệu ứng phụ đề** | Khả thi nhưng **nhân bản gấp đôi** | `content.js` (CSS + `applyAppearanceToOverlay` + `updateWordGlow`), `options.css`, `options.js` (`renderPreview` + `tickPreview`), `popup.html`, `options.html`, `i18n.js`, `tests/manifest-and-i18n.test.js` | **Trung bình** — dễ lệch preview vs thực tế hoặc rò rỉ transform style giữa các hiệu ứng | **Trung bình** |
| 5 | **Tùy chỉnh font, màu sắc, vị trí, animation nâng cao** | Khả thi với tùy chỉnh đơn giản; khó nếu thêm preset/per-site profile/font loader | `shared/constants.js`, `content.js`, `popup.html/js`, `options.html/js/css`, `i18n.js` | **Trung bình** — đồng bộ 2 form `popup` và `options` dễ bị sót trường | **Dễ–Trung bình** |
| 6 | **Quản lý từ vựng cá nhân nâng cao** (SRS/Flashcard, tags, deck, >2.000 từ) | Đã có CRUD cơ bản; mở rộng nâng cao bị giới hạn bởi `chrome.storage.local` array phẳng & `options.js` monolith | `content.js` (`saveWordToStorage`), `options.html/js/css`, `shared/constants.js` (backup sanitizer) | **Trung bình** — đọc/ghi toàn bộ mảng `ltSavedWords` mỗi lần lưu gây chậm và race condition khi nhiều tab cùng lưu | **Trung bình** |
| 7 | **Lưu lịch sử dịch / lịch sử video** | Khả thi bằng bảng mới trong IndexedDB (`DuazTubeCacheV1` v2), nhưng `background.js` đã 1.393 dòng | `background.js` (DB schema v2 + message handlers), `content.js`, `options.html/js/css`, `i18n.js` | **Trung bình** — cần nâng version IndexedDB cẩn thận để không mất cache hiện có | **Trung bình** |
| 8 | **Đồng bộ cài đặt giữa các thiết bị** (`chrome.storage.sync`) | **Rủi ro cao** nếu làm trực tiếp lên `ltSettings` hiện tại | `shared/constants.js`, `background.js`, `content.js`, `popup.js`, `options.js` | **Cao** — `storage.sync` giới hạn 8 KB/item & 100 KB tổng (không thể sync `ltSavedWords` lớn hay `ltLyricsOffsets`), và **phải tách riêng API keys** ra `storage.local` | **Khó** |
| 9 | **Hỗ trợ nhiều ngôn ngữ** (UI & target languages) | Khả thi nhưng cồng kềnh (`i18n.js` đã 823 dòng cho 3 ngôn ngữ) | `i18n.js`, `shared/constants.js`, `popup.html`, `options.html`, `background.js` (hiện hardcode tiếng Việt), `tests/manifest-and-i18n.test.js` | **Trung bình** — thêm 7 ngôn ngữ UI sẽ biến `i18n.js` thành file ~2.500 dòng nạp vào mọi tab | **Trung bình** |
| 10 | **Hệ thống plugin / extension modules** | **Không khả thi ở dạng runtime third-party JS plugin** (MV3 CSP cấm `eval` / remote code). Khả thi ở dạng **internal build-time Registry + declarative JSON config** | Toàn bộ kiến trúc (cần tách Interfaces & Registries) | **Cao** nếu không tách ranh giới module trước | **Khó** |

> **Nhận xét quan trọng về Feature #1 (Thêm website) & Feature #8 (Whisper ASR):**  
> Các nền tảng DRM như Netflix/Disney+ không cho phép `video.captureStream()` (`content.js:1832`) do mã hóa EME/Widevine — nếu mở rộng Whisper sang các site DRM sẽ cần kiến trúc `chrome.tabCapture` + `chrome.offscreen` document trong tương lai. Đồng thời, `manifest.json` hiện chỉ có `"activeTab"` chứ không có `"tabs"`, nên các site đăng ký qua `optional_host_permissions` sẽ cần cơ chế cấp quyền + inject động qua `chrome.scripting` thay vì khai báo tĩnh toàn bộ trong `content_scripts`.

---

## 11. Architecture Alternatives Comparison

### Phương án A — Giữ kiến trúc hiện tại (Monolithic Context Scripts + `shared/` UMD) & Cải thiện dần

- **Giữ nguyên:** Zero-build, load unpacked trực tiếp, 5 file runtime chính, `shared/` UMD, `node --test`.
- **Cải thiện:** Sửa ngay các lỗi thực tế (race condition `storage.local`, lọc `sender.tab.id`, tách `Port` hoặc kiểm tra popup mở trước khi gửi `LT_POPUP_*`, sửa permission fallback, xóa dead code, i18n error code cho `background.js`), tách thêm một vài file CSS/JS nạp qua `manifest.json`.
- **Ưu điểm:** Chi phí thấp nhất, rủi ro hồi quy gần bằng 0, không cần công cụ build.
- **Nhược điểm:** Không giải quyết được gốc rễ God Module `content.js` (3.103 dòng), không dùng được ES Modules chuẩn trong content script, cực kỳ vất vả khi mở rộng lên 5–10 website hoặc nhiều người cùng phát triển.

### Phương án B — Modular + Feature-based Architecture (ES Modules + Lightweight `esbuild`, Vanilla JS)

- **Cấu trúc:** Chia mã nguồn theo miền chức năng trong `src/` (`core/`, `platform/`, `adapters/`, `providers/`, `effects/`, `features/`, `entries/`), biên dịch ra `dist/` bằng **`esbuild`** (1 devDependency duy nhất, build <100ms, 0 runtime dependency).
- **Tách biệt rõ ràng:**
  - **Website Adapters** (`src/adapters/youtube/`, `src/adapters/bilibili/`, `AdapterRegistry`) tách khỏi **Subtitle Engine** (`src/core/subtitle-engine/`).
  - **Translation Providers** (`src/providers/google.js`, `bing.js`, `gemini.js`, ...) tách khỏi **Translation Engine** (cache, retry, dedupe, fallback).
  - **Visual Effects Registry** (`src/effects/`) dùng chung **một nguồn chân lý duy nhất** cho cả Shadow DOM Overlay (`content`) và Live Preview (`options`).
  - **Chrome Platform Layer** (`src/platform/chrome/`) bọc `storage` (atomic patch updates + tách `secrets`), `messaging` (typed contracts + tab routing), `permissions`.
  - **UI giữ nguyên Vanilla DOM / Shadow DOM** (không rewrite sang React/Vue/Preact) để bảo toàn 100% giao diện và hiệu năng hiện tại.
- **Ưu điểm:** Giải quyết dứt điểm mọi điểm nghẽn mở rộng; mở khóa unit test cho core/adapters/providers/effects; build cực nhanh; không mang nặng framework overhead vào content script.
- **Nhược điểm:** Thêm 1 bước build (`npm run build` / `npm run dev` watch) khi phát triển; cần chuẩn hóa cấu trúc `dist/` để Load Unpacked.

### Phương án C — Hexagonal (Ports & Adapters) + Reactive UI Framework (TypeScript + Preact/Svelte + Full State Store)

- **Cấu trúc:** Kiến trúc Clean/Hexagonal nghiêm ngặt với tầng Domain tách hoàn toàn qua Ports/Interfaces, chuyển toàn bộ code sang TypeScript, viết lại `popup`, `options` (và có thể cả overlay) bằng Preact/Svelte + Vite/CRXJS.
- **Ưu điểm:** Type safety tuyệt đối; UI dashboard phức tạp (SRS flashcards, analytics, history, themes) dễ phát triển về dài hạn khi team có ≥3 kỹ sư.
- **Nhược điểm:** Chi phí chuyển đổi rất lớn; viết lại UI làm tăng rủi ro thay đổi hành vi/giao diện hiện tại; nhiều tầng abstraction thừa đối với dự án ~10K LOC và đội ngũ nhỏ; dễ phát sinh lỗi tinh vi với Shadow DOM + 60fps animation nếu bọc qua Virtual DOM.

### Bảng so sánh tổng hợp 3 phương án

| Tiêu chí đánh giá | Phương án A (Giữ & Vá dần) | Phương án B (Modular Feature-based + `esbuild`) | Phương án C (Hexagonal + TS + UI Framework) |
|---|---|---|---|
| **Bảo toàn chức năng hiện tại** | Rất cao (99%) | **Rất cao (95–98%)** — giữ nguyên UI & engine | Trung bình–Khá (rủi ro lệch hành vi khi viết lại UI) |
| **Chi phí chuyển đổi** | Thấp (3–5 ngày) | **Trung bình (2–3 tuần, làm dần theo giai đoạn)** | Rất cao (6–10 tuần) |
| **Độ phức tạp hệ thống** | Thấp ở tooling, **cao ở code** | **Cân bằng tối ưu** (1 bundler, 0 runtime deps) | Cao (nhiều lớp abstraction + toolchain phức tạp) |
| **Khả năng mở rộng (10 features)** | Kém (tắc ở site mới, hiệu ứng, sync) | **Rất tốt** (Registry cho Site/Provider/Effect) | Xuất sắc (nhưng dư thừa ở hiện tại) |
| **Khả năng kiểm thử** | Thấp (chỉ test được `shared/` & `bg`) | **Rất tốt** (test được Adapter, Engine, Store, Provider) | Xuất sắc |
| **Giảm Technical Debt** | Thấp (chỉ xử lý bề mặt) | **Rất cao** (xử lý tận gốc God Module & duplication) | Rất cao |
| **Rủi ro phát sinh lỗi khi chuyển đổi** | Rất thấp | **Thấp** (nếu đi theo Strangler Fig từng bước) | Cao |

---

## 12. Migration Feasibility

### Kết luận tính khả thi: **HOÀN TOÀN KHẢ THI (High Feasibility)**

Có thể chuyển đổi sang **Phương án B** mà **không thay đổi bất kỳ hành vi quan sát được nào của người dùng** nhờ các điều kiện thuận lợi sẵn có trong codebase:
1. Toàn bộ logic thuần (`shared/*`) và Service Worker (`background.js`) đã có **31 test tự động** làm lưới an toàn hồi quy ngay từ ngày đầu.
2. Dữ liệu người dùng chỉ nằm ở 4 key `chrome.storage.local` (`ltSettings`, `ltAppearance`, `ltSavedWords`, `ltLyricsOffsets`) và 1 DB IndexedDB (`DuazTubeCacheV1`) — cấu trúc dữ liệu phẳng, sạch, rất dễ giữ tương thích ngược 100%.
3. Giao diện không dùng framework nên có thể giữ nguyên HTML/CSS/Shadow DOM hiện tại trong khi tách logic JS bên dưới.

### Ma trận đảm bảo bảo toàn hành vi (Preservation Guarantees)

| Yêu cầu bảo toàn | Rủi ro khi chuyển đổi | Biện pháp kỹ thuật bảo đảm |
|---|---|---|
| **Giữ nguyên giao diện hiện tại** | Thay đổi DOM ID / CSS class làm vỡ layout hoặc preview | Giữ nguyên `popup.html`, `options.html`, Shadow DOM markup và chạy test `manifest-and-i18n.test.js` kiểm tra mọi DOM ID & option parity sau mỗi PR. |
| **Giữ nguyên chức năng & hành vi trên YouTube/Bilibili** | Bỏ sót edge case của YT Shorts, Live, Embed, Bilibili SPA, DOM fallback | Tách nguyên vẹn logic YT và Bilibili thành `YouTubeAdapter` và `BilibiliAdapter` trước, giữ nguyên selectors và timing (ví dụ 450ms CC fallback, 260ms gap bridge) trước khi tối ưu. |
| **Không làm hỏng luồng lấy & dịch phụ đề** | Đứt gãy contract `postMessage` hoặc `runtime.sendMessage` | Giữ nguyên toàn bộ chuỗi message type cũ (`LT_*`, `DT_*`, `TRANSLATE_BATCH`, ...) ở dạng hằng số trong `src/shared/messages.js` — chỉ đổi nơi định nghĩa, không đổi wire format ở giai đoạn đầu. |
| **Không làm mất dữ liệu người dùng** | Đổi tên storage key (`ltSettings` → `psSettings`) làm mất cấu hình cũ | **Giữ nguyên 4 key lưu trữ cũ** (`ltSettings`, `ltAppearance`, `ltSavedWords`, `ltLyricsOffsets`) và DB `DuazTubeCacheV1`. Nếu sau này tách secrets/sync, viết migration idempotent có cờ version (`schemaVersion`). |
| **Không làm sai lệch cơ chế giao tiếp MV3** | Content script không chạy ES module trực tiếp hoặc SW mất sự kiện | Dùng `esbuild` bundle `content.js` và `injected.js` thành IIFE chuẩn (tương thích 100% MV3 `content_scripts`), đăng ký listener `onMessage` đồng bộ ở top-level SW. |
| **Không tăng thời gian xử lý phụ đề** | Thêm tầng trừu tượng gây chậm vòng lặp 60fps hoặc tăng kích thước bundle | Bundle `esbuild` inline trực tiếp các module nhỏ (0 framework runtime); giữ nguyên thuật toán binary search O(log n), adaptive `rAF`/boundary timer và `updateWordGlow` không cấp phát object thừa trong hot loop. |

### Chiến lược chuyển đổi: **Incremental Refactoring + Strangler Fig Pattern**
- **Không đóng băng tính năng / không viết nhánh rewrite song song.**
- Bắt đầu bằng việc sửa các lỗi thực tế hiện có (Phase 0), dựng khung `esbuild` với output giống hệt cấu trúc manifest hiện tại (Phase 1), sau đó "rút ruột" dần `background.js` (Phase 2), `content.js` + `injected.js` (Phase 3), và hợp nhất UI/Effects giữa `content`/`popup`/`options` (Phase 4). Sau mỗi bước, extension vẫn build và vượt qua toàn bộ bộ test tự động.

---

## 13. Recommended Target Architecture

Kiến trúc đích được đề xuất là **Modular Feature-based Architecture với Registry Pattern & Thin Chrome Platform Layer** (Phương án B tinh gọn, không over-engineering):

### 13.1. Sơ đồ kiến trúc đích

```mermaid
flowchart TB
    subgraph ENTRIES["MV3 Entry Points (Thin Composition Roots)"]
        E_BG["entries/background.js"]
        E_CT["entries/content.js"]
        E_INJ["entries/injected.js"]
        E_POP["entries/popup.js"]
        E_OPT["entries/options.js"]
    end

    subgraph FEATURES["Feature Modules"]
        F_SUB["features/subtitles\nSyncController, OverlayRenderer,\nExportService, OffsetStore"]
        F_TR["features/translation\nTranslationEngine, BatchScheduler,\nFallbackPolicy, CacheRepo"]
        F_LRC["features/lyrics\nLyricsAggregator, SponsorBlock"]
        F_LOOK["features/lookup\nWordPopup, TtsService, VocabRepo"]
        F_ASR["features/asr\nWhisperRecorder, AsrClient"]
        F_KEYS["features/shortcuts\nShortcutManager (IME/UniKey)"]
    end

    subgraph REGISTRIES["Extensible Registries (Open-Closed Principle)"]
        R_SITE["adapters/\nSiteAdapterRegistry\n(YouTubeAdapter, BilibiliAdapter, ...)"]
        R_PROV["providers/\nProviderRegistry\n(Google, Bing, MyMemory, Gemini,\nGroq, Ollama, OpenAICompat, ...)"]
        R_FX["effects/\nEffectRegistry\n(CSS Generator + Frame Animators\nShared by Overlay & Options Preview)"]
    end

    subgraph CORE["Pure Core & Contracts (Zero Chrome/DOM Deps)"]
        C_PAR["core/parsers (JSON3, LRC, SRT/VTT, Bili)"]
        C_SCH["core/schemas (Settings, Appearance, Backup)"]
        C_MSG["core/messages (Typed Action Constants)"]
        C_I18N["core/i18n (Locale JSONs + t())"]
    end

    subgraph PLATFORM["Thin Chrome MV3 Platform Layer"]
        P_STORE["platform/storage.js\nAtomic patch updates + Secrets split"]
        P_IPC["platform/messaging.js\nRequest/Response + Tab-scoped Port"]
        P_PERM["platform/permissions.js\nOrigin resolver & permission guard"]
    end

    E_CT --> F_SUB & F_LOOK & F_ASR & F_KEYS
    E_INJ --> R_SITE
    E_BG --> F_TR & F_LRC & F_ASR
    E_POP --> P_STORE & P_IPC & P_PERM & C_I18N
    E_OPT --> P_STORE & P_IPC & P_PERM & R_FX & F_LOOK

    F_SUB --> R_SITE & R_FX & C_PAR & P_IPC
    F_TR --> R_PROV & C_SCH & P_STORE
    F_LRC --> C_PAR
    F_LOOK --> P_IPC & P_STORE
    F_KEYS --> C_SCH
```

### 13.2. Cấu trúc thư mục đích đề xuất

```text
src/
├── core/                         # 100% pure JS — không DOM, không chrome.*
│   ├── constants.js              # Defaults, lang tables, origin rules
│   ├── messages.js               # Danh mục hằng số message types (Single Source of Truth)
│   ├── parsers/                  # json3.js, lrc.js, srt-vtt.js, bilibili.js, lyricsplus.js, tokenizer.js
│   ├── subtitle-math.js          # findSubtitleIndex, computeJumpTargetIndex, buildPendingBatches
│   ├── translator-utils.js       # cacheKey, dedupe, promptBuilder, extractJsonArray, ssrfGuard
│   └── backup-sanitizer.js       # stripSecretSettings, sanitizeImportedBackup
├── platform/                     # Bọc Chrome MV3 APIs để dễ mock & đổi storage/sync sau này
│   ├── storage.js                # Atomic read-patch-write, subscribe(key, cb), tách secrets
│   ├── messaging.js              # sendToBackground, sendToTab, tab-scoped Popup Port
│   ├── permissions.js            # requestOriginsIfNeeded, hasOrigins
│   └── idb-cache.js              # L1 LRU + L2 IndexedDB (DuazTubeCacheV1)
├── adapters/                     # Website Adapters (1 thư mục / website)
│   ├── types.js                  # JSDoc interface: SiteAdapter (main-world & isolated-world)
│   ├── registry.js               # resolveAdapter(location)
│   ├── youtube/                  # main-hook.js, adapter.js (selectors, player toggle, SPA nav)
│   └── bilibili/                 # main-hook.js, adapter.js (tracks, DOM fallback, SPA nav)
├── providers/                    # Translation & Lyrics Providers
│   ├── registry.js               # getProvider(id), listProviders()
│   ├── http.js                   # fetchWithTimeout, safeFetchJson, withRetry
│   ├── translation/              # google.js, bing.js, mymemory.js, gemini.js, openai-compat.js, ollama.js
│   └── lyrics/                   # simpmusic.js, lyricsplus.js, lrclib.js, kugou.js, sponsorblock.js
├── effects/                      # Single Source of Truth cho 15+ hiệu ứng (Overlay + Options Preview)
│   ├── registry.js               # Metadata (id, i18nKey, needsRaf, hasWaveNeighbors, frameAnimator)
│   └── styles.css                # CSS dùng biến chung (--sub-*), nạp vào cả Shadow DOM & Preview
├── features/                     # Business Logic & UI Components theo tính năng
│   ├── overlay/                  # ShadowHost, OverlayRenderer, DragController, PlaybackSync
│   ├── lookup/                   # DictPopup, SelectionHandler, TtsPlayer, VocabService
│   ├── translation/              # TranslationService (SW), BatchOrchestrator (Content)
│   ├── asr/                      # AudioCapturer (Content), WhisperClient (SW)
│   ├── shortcuts/                # ShortcutController (UniKey/IME-safe)
│   └── ui-shared/                # ScrollablePicker, AppearanceFormController, DownloadHelper
├── i18n/                         # vi.json, en.json, zh.json + helper t(lang, key)
└── entries/                      # Composition roots (<150 dòng mỗi file)
    ├── background.js
    ├── content.js
    ├── injected.js
    ├── popup.js
    └── options.js
```

### 13.3. Hợp đồng giao tiếp cốt lõi (Contracts)

- **`SiteAdapter` (Isolated + Main pair):** Mỗi website mới chỉ cần cài đặt 1 adapter định nghĩa: `id`, `matches(url)`, `isWatchPage()`, `getVideoId()`, `getPlayerContainer()`, `getVideoElement()`, `getMetadata()`, `getToggleButtonAnchor()`, `getNativeSubtitleHideSelectors()`, `startAcquisition(onTracks, onSubtitles)`, `selectTrack(track)`, `dispose()`. Không phải chạm vào Subtitle Engine hay Overlay.
- **`TranslationProvider`:** `{ id, isAI, batchSize, batchDelayMs, requiredOrigins(settings), translateBatch(texts, sl, tl, settings), translateWord?(...) }`. Thêm DeepL hoặc Claude chỉ cần thêm 1 file và đăng ký vào `ProviderRegistry`.
- **`EffectDefinition`:** `{ id, i18nKey, className, needsRaf, usesNeighbors, applyFrame?(wordEls, state, nowMs) }` kèm stylesheet dùng chung giữa Shadow DOM và Options Preview (dùng chung prefix CSS custom properties thay vì 2 bộ `.lt-*` và `.pv-*` rời rạc).

---

## 14. Step-by-Step Migration Roadmap

Lộ trình gồm **6 giai đoạn nhỏ, độc lập**, mỗi giai đoạn đều kết thúc ở trạng thái sản phẩm hoạt động hoàn chỉnh và pass toàn bộ test:

| Giai đoạn | Mục tiêu | Công việc cụ thể | Tiêu chí kiểm chứng (Gate) | Ước lượng |
|---|---|---|---|---|
| **Phase 0: Tactical Stabilization (Không đổi cấu trúc)** | Vá các lỗi thực tế hiện có trước khi refactor | 1. Thêm `storage.onChanged` vào `popup.js` & `options.js` + đổi sang patch-update để chống mất API key.<br>2. Lọc `sender.tab.id === activeTabId` cho mọi mode của `popup.js`.<br>3. Xóa dead handlers (`LT_REQUEST_CAPTIONS`, `APPEARANCE_UPDATED`), clear `biliDomCache` khi chuyển trang Bili, thêm `event.origin` check ở `postMessage`.<br>4. Kiểm tra `api.permissions.contains` trước khi auto-fallback sang Bing/MyMemory.<br>5. Thêm `icons/logo.png` vào quy trình loại trừ khi đóng gói hoặc di chuyển ra `assets/`. | `npm test` 31/31 pass + thêm unit/integration tests cho race condition & tab filter. Smoke test YT Watch/Shorts + Bili + Floating Popup. | 2–3 ngày |
| **Phase 1: Build Skeleton & Contracts** | Thiết lập `esbuild` tối giản, giữ 100% logic cũ | 1. Cài `esbuild` làm `devDependency` duy nhất; viết script `scripts/build.mjs` xuất ra `dist/` (giữ nguyên `manifest.json`, HTML, CSS, icons).<br>2. Chuyển `shared/*.js` sang ES Modules trong `src/core/` và tạo `src/core/messages.js` cho tất cả message types.<br>3. Giữ nguyên hành vi runtime y hệt bản gốc. | `npm run build` < 200ms; `npm test` pass 100%; diff hành vi bằng 0 trên Chrome unpacked (`dist/`). | 2 ngày |
| **Phase 2: Modularize Service Worker (`background.js`)** | Tách 1.393 dòng SW thành Providers + Cache + Engine | 1. Tách `platform/idb-cache.js` (nâng cấp L1 thành true LRU + định kỳ prune bền vững hơn).<br>2. Tách `providers/http.js`, `providers/translation/*`, `providers/lyrics/*`, `features/asr/whisper-client.js`.<br>3. Chuyển lỗi từ `background.js` sang error code để UI dịch theo `uiLang`. | Giữ nguyên toàn bộ `tests/background-integration.test.js` pass + bổ sung unit test riêng cho từng provider & cache. | 3–4 ngày |
| **Phase 3: Strangle `content.js` & `injected.js`** | Tách God Module 3.103 dòng thành Features & Site Adapters | 1. Tách từng phần theo thứ tự rủi ro tăng dần: `shortcuts/` → `asr/` → `lookup/` → `overlay/` → `translation/batch-orchestrator.js`.<br>2. Tách `adapters/youtube/` và `adapters/bilibili/` (cả MAIN world hook lẫn ISOLATED adapter), loại bỏ toàn bộ `if (IS_YT) / if (IS_BILI)` khỏi engine.<br>3. Chuyển `LT_POPUP_*` sang `chrome.runtime.connect` (`Port`) khi popup mở để ngừng đánh thức SW mỗi dòng sub. | Thêm unit test cho `PlaybackSync`, `BatchOrchestrator`, `ShortcutController`, `YouTubeAdapter`, `BilibiliAdapter`; smoke test đầy đủ YT Watch/Shorts/Live/Embed & Bilibili. | 5–7 ngày |
| **Phase 4: Unify Effects, UI Components & Storage Layer** | Xóa bỏ hoàn toàn sự nhân bản giữa `content`, `popup`, `options` | 1. Tạo `src/effects/` dùng chung CSS & JS animator cho cả Shadow DOM Overlay và Options Preview (xóa ~420 dòng trùng lặp).<br>2. Tạo `features/ui-shared/` (`ScrollablePicker`, `AppearanceController`, dynamic render `<select>` từ `TARGET_LANGS` / `PROVIDER_LABELS` / `EffectRegistry`).<br>3. Dựng `platform/storage.js` với atomic patch helpers; chuẩn bị ranh giới tách secrets vs syncable settings. | Test `manifest-and-i18n.test.js` pass; kiểm chứng visual parity giữa Preview và YouTube Overlay trên cả 15 hiệu ứng. | 3–4 ngày |
| **Phase 5: Readiness cho Expansion (Optional Next)** | Mở đường cho đa website, đa ngôn ngữ & đồng bộ | 1. Tách `i18n.js` thành `src/i18n/{vi,en,zh}.json` và chỉ nạp locale đang chọn.<br>2. Bổ sung `chrome.storage.sync` (chỉ sync settings không nhạy cảm + appearance, giữ API keys ở `local`, phân vùng vocab sang IndexedDB nếu vượt ngưỡng).<br>3. Thử nghiệm thêm Website Adapter #3 (ví dụ Udemy/Vimeo) để xác thực tính mở rộng của `SiteAdapterRegistry`. | Thêm Website #3 mà **không sửa 1 dòng nào** trong Subtitle Engine hay Overlay. | Theo nhu cầu sản phẩm |

---

## 15. Risk Assessment

> **Phân loại rạch ròi:** Mỗi mục ghi rõ **[Thực tế]** (đã tồn tại trong mã nguồn hiện tại) hoặc **[Rủi ro tương lai / Giả định]** (sẽ phát sinh khi mở rộng).

### Bảng tổng hợp rủi ro

| ID | Mức độ | Phân loại | Tên vấn đề | Vị trí chính |
|---|---|---|---|---|
| R-01 | **Critical** | [Thực tế] | Ghi đè mất `ltSettings` (API keys/cài đặt) do thiếu `storage.onChanged` & ghi non-atomic | `popup.js:662, 676`; `content.js:995-999` |
| R-02 | **High** | [Thực tế] | God Module `content.js` (3.103 dòng) + >20 nhánh `IS_YT`/`IS_BILI` rải rác | `content.js:1-3103`; `injected.js:1-328` |
| R-03 | **High** | [Thực tế] | Nhân bản ~420 dòng hiệu ứng CSS/JS & UI controls giữa `content`, `popup`, `options` | `content.js:214-657, 2182-2262`; `options.css:109-339`; `options.js:360-390, 886-961` |
| R-04 | **High** | [Thực tế] | Broadcast `LT_POPUP_*` gây nhiễu giữa nhiều tab video & đánh thức SW liên tục | `content.js:951-956, 2021`; `popup.js:727` |
| R-05 | **High** | [Thực tế] | Auto-fallback Google → Bing/MyMemory thiếu kiểm tra `optional_host_permissions` | `manifest.json:10-20`; `shared/constants.js:120`; `background.js:780` |
| R-06 | **High** | [Thực tế] | 0% automated tests cho 4/5 runtime entrypoints (~5.354 dòng JS) | `content.js`, `injected.js`, `popup.js`, `options.js` |
| R-07 | **Medium** | [Rủi ro tương lai] | Không có quyền `"tabs"` & giới hạn `activeTab` khi thêm website qua `optional_host_permissions` | `manifest.json:6-9`; `popup.js:795, 801`; `options.js:784` |
| R-08 | **Medium** | [Thực tế] | `postMessage` giữa MAIN/ISOLATED thiếu kiểm tra `event.origin` & token phiên | `content.js:2971-2972`; `injected.js:286, 320` |
| R-09 | **Medium** | [Thực tế] | 4 vòng lặp `setInterval` vĩnh viễn + `biliDomCache` không giải phóng khi chuyển video | `injected.js:279, 314`; `content.js:848, 1715-1730, 1772, 3093` |
| R-10 | **Medium** | [Thực tế] | Hardcoded tiếng Việt trong `background.js` & `shared/translator-utils.js` | `background.js:215-1335`; `shared/translator-utils.js:70-88` |
| R-11 | **Medium** | [Rủi ro tương lai] | Giới hạn `video.captureStream()` trên website DRM & giới hạn 8 KB/item của `storage.sync` | `content.js:1832`; `shared/constants.js:36-86` |
| R-12 | **Low** | [Thực tế] | Cơ chế prune IndexedDB dùng bộ đếm RAM `writeOpsSincePrune` dễ reset khi SW tắt | `background.js:36, 118-122` |
| R-13 | **Low** | [Thực tế] | Dead protocol handlers, không nhất quán thương hiệu (`LT`/`DT`/`DuazTube`/`PolySub`) & `logo.png` thừa | `injected.js:288`; `content.js:2949`; `icons/logo.png` |

---

### Chi tiết từng vấn đề

#### R-01 [Critical — Thực tế]: Ghi đè mất `ltSettings` (bao gồm API keys) do trạng thái cũ trong `popup.js`
- **File & vị trí:** `popup.js:19, 660-662, 674-677, 839-840`; `content.js:994-1000`; `options.js:136-138`.
- **Bằng chứng cụ thể:** `popup.js` đọc `ltSettings` một lần duy nhất trong `init()` (`popup.js:839`) và **không có listener `api.storage.onChanged`**. Khi người dùng đổi trình dịch hoặc ngôn ngữ đích (`popup.js:662, 676`), nó ghi đè **toàn bộ object `settings`** (`api.storage.local.set({ ltSettings: settings })`) lên storage.
- **Nguyên nhân:** Không có lớp lưu trữ tập trung hỗ trợ patch-update và không đồng bộ 2 chiều giữa các trang extension.
- **Hậu quả hiện tại:** Nếu mở Floating Popup (`popup.html?floating=1`) đồng thời mở `options.html` để nhập Gemini/Groq API key và lưu, sau đó đổi ngôn ngữ đích ở Floating Popup, **API key vừa lưu sẽ bị ghi đè thành chuỗi rỗng**.
- **Hậu quả tiềm ẩn:** Khi thêm `chrome.storage.sync` hoặc thêm nhiều panel cài đặt, hiện tượng mất dữ liệu (lost updates) sẽ xảy ra thường xuyên hơn.
- **Hướng giải quyết:** Tạo `platform/storage.js` với hàm `patchSettings(partial)` luôn đọc mới nhất trước khi merge + đăng ký `storage.onChanged` ở cả `popup.js` và `options.js`; tách riêng `ltSecrets` khỏi `ltSettings`.

#### R-02 [High — Thực tế]: God Module `content.js` (3.103 dòng) và nhánh `IS_YT`/`IS_BILI` đan xen
- **File & vị trí:** `content.js:1-3103` (các nhánh `IS_YT`/`IS_BILI` tại dòng 25–31, 68, 823, 850–933, 1026–1125, 1634–1773, 2032, 2486, 2634, 2808, 2836, 2893, 2934–2946, 2974–3102) và `injected.js:2-327`.
- **Bằng chứng cụ thể:** 12 trách nhiệm khác nhau dùng chung một biến `state` 28 thuộc tính và >15 biến closure, đồng thời 670 dòng CSS nhúng trực tiếp trong chuỗi JS (`content.js:83-752`).
- **Nguyên nhân:** Phát triển tính năng liên tiếp trên cấu trúc file phẳng không có bundler để tiện load unpacked.
- **Hậu quả hiện tại:** Khó đọc, khó debug tương tác giữa playback/seek/ASR/lyrics/shortcuts; mọi thay đổi nhỏ đều có nguy cơ tạo side-effect ngoài ý muốn.
- **Hậu quả tiềm ẩn:** Khi hỗ trợ thêm 3–5 website (Netflix, Udemy, Coursera...) và các tính năng mới, `content.js` sẽ phình vượt 6.000 dòng và trở thành điểm nghẽn phát triển chí mạng.
- **Hướng giải quyết:** Áp dụng Phase 3 — tách `SiteAdapter` theo từng website và tách các feature modules với `esbuild`.

#### R-03 [High — Thực tế]: Nhân bản mã nguồn 15+ hiệu ứng phụ đề & UI components
- **File & vị trí:** `content.js:214-657, 1168-1205, 2182-2262` ↔ `options.css:109-339`, `options.js:360-390, 886-961`; `popup.js:125-205` ↔ `options.js:237-319`; `popup.html:140-183` ↔ `options.html:326-370`.
- **Bằng chứng cụ thể:** Toàn bộ 15 hiệu ứng (`lyric`, `wave`, `karaoke`, `pop`, `pill`, `underline`, `spotlight`, `aurora`, `ripple`, `ribbon`, `equalizer`, `jelly`, `starlight`, `pulsewave`, `bass`), 3 box styles, 5 line transitions bị lặp lại hoàn toàn với 2 prefix khác nhau (`.lt-*` và `.pv-*`). `createScrollablePicker()` giống nhau ~95% ở `popup.js` và `options.js`.
- **Nguyên nhân:** Không có cơ chế chia sẻ module JS/CSS giữa Content Shadow DOM, Popup và Options khi không dùng build tool.
- **Hậu quả hiện tại:** Phải sửa 6–8 vị trí cho 1 thay đổi nhỏ; cần test riêng (`tests/manifest-and-i18n.test.js:82-101`) chỉ để bắt lỗi quên đồng bộ HTML.
- **Hậu quả tiềm ẩn:** Khi thêm hiệu ứng mới, font, stroke, animation nâng cao, chi phí bảo trì tăng tuyến tính ×2–×3 và dễ lệch giao diện giữa Preview và Video thật.
- **Hướng giải quyết:** Phase 4 — xây dựng `src/effects/` dùng chung 1 bộ CSS/JS và 1 `EffectRegistry` cho cả Shadow DOM và Preview.

#### R-04 [High — Thực tế]: Broadcast `LT_POPUP_*` nhiễu đa tab & đánh thức Service Worker liên tục
- **File & vị trí:** `content.js:951-956, 2021, 2146`; `popup.js:725-778`; `background.js:1224`.
- **Bằng chứng cụ thể:** `popup.js:727` chỉ lọc `sender.tab.id` khi `isFloatingMode === true` (`if (isFloatingMode && sender?.tab?.id && activeTabId && sender.tab.id !== activeTabId) return;`). Trong khi đó `content.js:2021` gọi `api.runtime.sendMessage({ type: "LT_POPUP_ACTIVE", ... })` ở **mỗi câu phụ đề đổi mới** dù không có popup nào đang mở.
- **Nguyên nhân:** Dùng fire-and-forget `runtime.sendMessage` thay vì kênh kết nối có kiểm soát theo tab (`chrome.tabs.connect` / `Port`).
- **Hậu quả hiện tại:** (1) Mở 2 tab YouTube/Bilibili cùng chạy sẽ làm popup thường nhảy nhầm phụ đề/trạng thái của tab nền; (2) Mỗi câu phụ đề (~2–4 giây) đánh thức Service Worker `background.js` chạy qua `onMessage` dù không xử lý gì.
- **Hậu quả tiềm ẩn:** Tăng tiêu thụ pin/CPU trên laptop và làm phức tạp hóa điều phối khi có thêm nhiều tab/website.
- **Hướng giải quyết:** (Ngắn hạn) Bỏ điều kiện `isFloatingMode &&` ở `popup.js:727` để luôn lọc `sender.tab.id === activeTabId`; (Trung hạn) Dùng `chrome.tabs.connect(activeTabId)` từ popup để `content.js` chỉ push update khi thực sự có popup đang lắng nghe.

#### R-05 [High — Thực tế]: Fallback tự động Google → Bing/MyMemory thiếu `optional_host_permissions`
- **File & vị trí:** `manifest.json:10-20`; `shared/constants.js:119-120`; `background.js:776-782, 865-872`.
- **Bằng chứng cụ thể:** Mặc định `provider = "google"` và `fallbackProvider = "auto"`. Khi Google gặp lỗi/429, `getFallbackChain("google", "auto")` trả về `["microsoft", "mymemory"]` (`background.js:780`). Tuy nhiên `https://www.bing.com/*` và `https://api.mymemory.translated.net/*` nằm trong `optional_host_permissions` và `getRequiredOriginsForProvider("google")` trả về `[]` (`shared/constants.js:120`), nên các origin dự phòng này chưa bao giờ được xin quyền nếu người dùng dùng cấu hình mặc định.
- **Nguyên nhân:** Tối thiểu hóa `host_permissions` nhưng chưa bổ sung bước kiểm tra `permissions.contains` hoặc xin quyền fallback khi người dùng cấu hình.
- **Hậu quả hiện tại:** Khi Google bị rate-limit 429 trên máy mới cài extension, cơ chế auto-fallback sang Bing/MyMemory có thể thất bại do thiếu host permission (CORS block trên fetch trong SW) và rơi vào lỗi ngay.
- **Hậu quả tiềm ẩn:** Càng thêm nhiều provider trong `optional_host_permissions`, fallback chain càng dễ bị "chết im lặng".
- **Hướng giải quyết:** Kiểm tra `chrome.permissions.contains({ origins })` trước khi chạy fallback trong `background.js` để bỏ qua nhanh provider chưa cấp quyền (tránh chờ timeout vô ích) và hiển thị gợi ý cấp quyền rõ ràng trên UI.

#### R-06 [High — Thực tế]: Không có kiểm thử tự động cho 4/5 runtime entrypoints
- **File & vị trí:** `tests/` hiện chỉ test `shared/*.js`, `manifest.json`, `i18n.js` và `background.js`. Không có test nào cho `content.js` (3.103 dòng), `injected.js` (328 dòng), `popup.js` (853 dòng), `options.js` (1.070 dòng).
- **Bằng chứng cụ thể:** 4 file test trong `tests/` không import hoặc thực thi `content.js`, `injected.js`, `popup.js`, `options.js`.
- **Nguyên nhân:** Các file này là IIFE đóng kín gắn chặt với DOM thật và Chrome APIs.
- **Hậu quả hiện tại:** Mọi thay đổi ở playback loop, seek, drag-drop, shortcuts, popup UI đều phải kiểm thử thủ công.
- **Hậu quả tiềm ẩn:** Tỉ lệ hồi quy (regression) sẽ tăng mạnh khi tái cấu trúc hoặc thêm website/tính năng.
- **Hướng giải quyết:** Sau khi tách pure controllers/services ở Phase 2–3, viết unit test cho `PlaybackSync`, `BatchOrchestrator`, `ShortcutController`, `StorageLayer`, và dùng Playwright/Puppeteer smoke test cho luồng E2E nếu cần.

#### R-07 [Medium — Rủi ro tương lai]: Thiếu quyền `"tabs"` & giới hạn `activeTab` khi mở rộng sang website tùy chọn
- **File & vị trí:** `manifest.json:6-9`; `popup.js:795, 801, 829-831`; `options.js:784`.
- **Bằng chứng cụ thể:** `manifest.json` chỉ khai báo `permissions: ["storage", "activeTab"]`. Hiện tại `tabs.query({ url })` và `tab.url` hoạt động được nhờ `youtube.com` và `bilibili.com` nằm sẵn trong `host_permissions` tĩnh.
- **Nguyên nhân:** Phụ thuộc ngầm vào static `host_permissions` để đọc `tab.url`.
- **Hậu quả hiện tại:** Chưa gây lỗi trên YouTube và Bilibili; tuy nhiên trên trang không khớp `host_permissions`, `targetTab?.url` trong floating popup sẽ là `undefined`.
- **Hậu quả tiềm ẩn:** Khi mở rộng sang 10+ website theo cơ chế `optional_host_permissions` + `chrome.scripting.registerContentScripts`, tab mới chưa cấp quyền sẽ không xuất hiện trong `options.js` (tab SRT) và không tự nhận diện ở floating popup.
- **Hướng giải quyết:** Thiết kế luồng "Enable on this site" rõ ràng qua `permissions.request` + `chrome.scripting.registerContentScripts` khi mở rộng sang nhiều website.

#### R-08 [Medium — Thực tế]: `window.postMessage` chưa kiểm tra `event.origin`
- **File & vị trí:** `content.js:2971-2972`; `injected.js:286-287, 320-321`.
- **Bằng chứng cụ thể:** Cả hai nơi chỉ kiểm tra `if (event.source !== window) return;` mà không kiểm tra `event.origin === TARGET_ORIGIN`.
- **Nguyên nhân:** Tận dụng kênh `window.postMessage` đơn giản giữa MAIN và ISOLATED world.
- **Hậu quả hiện tại:** Rủi ro bảo mật thực tế thấp (vì chỉ chạy trên youtube.com/bilibili.com và render bằng `textContent`), nhưng mã trang web trên host vẫn có thể giả mạo message `LT_TIMEDTEXT_DATA` để kích hoạt `TRANSLATE_BATCH` tiêu tốn quota API của người dùng.
- **Hậu quả tiềm ẩn:** Khi mở rộng sang các website bên thứ ba kém tin cậy hơn, bề mặt tấn công (quota abuse / message spoofing) sẽ tăng lên.
- **Hướng giải quyết:** Kiểm tra `event.origin === window.location.origin` và xem xét dùng `CustomEvent` / `MessageChannel` hoặc schema validation chặt chẽ ở cổng nhận `content.js`.

#### R-09 [Medium — Thực tế]: Polling `setInterval` vĩnh viễn & `biliDomCache` không dọn khi đổi video
- **File & vị trí:** `injected.js:279-284, 314-318`; `content.js:848, 1715-1730, 1772, 3093-3101`.
- **Bằng chứng cụ thể:** 4 `setInterval` (600ms, 800ms, 1000ms, 2500ms) chạy liên tục suốt vòng đời tab kể cả khi ở trang chủ hoặc tab đang ẩn (`document.hidden`). Đồng thời `resetBiliForNavigation()` (`content.js:1715-1730`) không xóa `biliDomCache` (`Map` không giới hạn kích thước). Ngoài ra `injected.js:317` có điều kiện thừa `if (++biliScanCount % 1 === 0)`.
- **Nguyên nhân:** Dùng polling để bù cho SPA navigation không đồng nhất của YT Shorts và Bilibili.
- **Hậu quả hiện tại:** Hao tổn CPU nền nhẹ và rò rỉ RAM chậm trên các phiên xem Bilibili kéo dài hàng giờ.
- **Hậu quả tiềm ẩn:** Nếu mỗi website adapter mới lại thêm 1–2 `setInterval`, tài nguyên tiêu thụ sẽ phình to.
- **Hướng giải quyết:** Dùng `navigation` API / `MutationObserver` có chọn lọc hoặc tạm dừng timer khi `document.hidden`; giới hạn kích thước `biliDomCache` (ví dụ max 500 entries) và xóa khi đổi video.

#### R-10 [Medium — Thực tế]: Chuỗi thông báo lỗi & prompt AI cố định bằng tiếng Việt trong `background.js`
- **File & vị trí:** `background.js:215, 243, 315, 324, 490, 576, 634, 673, 707, 717, 729, 738, 757, 1108, 1160, 1184, 1276, 1282, 1335`; `shared/translator-utils.js:70-88`.
- **Bằng chứng cụ thể:** `background.js` không nạp `i18n.js`; mọi thông báo lỗi gửi về UI và system prompt AI đều viết trực tiếp bằng tiếng Việt.
- **Nguyên nhân:** Tập trung ưu tiên người dùng tiếng Việt ở các bản đầu.
- **Hậu quả hiện tại:** Người dùng chọn `uiLang = "en"` hoặc `"zh"` vẫn thấy thông báo lỗi tiếng Việt (ví dụ `"Chưa nhập Gemini API Key"`, `"Hết thời gian chờ"`).
- **Hậu quả tiềm ẩn:** Cản trở khi phát hành rộng rãi trên Chrome Web Store cho người dùng quốc tế.
- **Hướng giải quyết:** Trả về structured error codes (`{ code: "MISSING_API_KEY", params: { provider: "gemini" } }`) từ `background.js` và format ở UI qua `t()`, đồng thời dùng system prompt tiếng Anh trung lập (chèn `{{targetLang}}`).

#### R-11 [Medium — Rủi ro tương lai]: Giới hạn kỹ thuật của `video.captureStream()` (DRM) và `chrome.storage.sync` (Quota)
- **File & vị trí:** `content.js:1832`; `shared/constants.js:36-86, 218-232`.
- **Bằng chứng cụ thể:** Whisper ASR thu âm trực tiếp qua `v.captureStream()` trên `<video>`, và toàn bộ cấu hình + từ vựng (`ltSavedWords` cho phép tới 5.000 mục, `shared/constants.js:221`) đang nằm trong `chrome.storage.local`.
- **Nguyên nhân:** Thiết kế tối ưu cho YouTube/Bilibili (không DRM) và lưu trữ cục bộ đơn giản.
- **Hậu quả hiện tại:** Không ảnh hưởng YouTube/Bilibili thông thường.
- **Hậu quả tiềm ẩn:** (1) `captureStream()` thất bại trên site DRM (Netflix/Disney+); (2) Không thể đơn thuần đổi `storage.local` → `storage.sync` vì `storage.sync` giới hạn cứng **8.192 bytes/item** và **102.400 bytes tổng** (5.000 từ vựng có thể vượt vài MB), và đồng bộ API key lên cloud Google mà không cảnh báo là rủi ro bảo mật.
- **Hướng giải quyết:** Khi triển khai sync (Phase 5), tách rõ 3 kho: `storage.sync` (chỉ settings không nhạy cảm + appearance, <4 KB), `storage.local` (API keys + offsets), và `IndexedDB` (cache, lịch sử, từ vựng lớn).

#### R-12 [Low — Thực tế]: Bộ đếm dọn dẹp IndexedDB (`writeOpsSincePrune`) nằm trong RAM của SW
- **File & vị trí:** `background.js:36, 118-122`.
- **Bằng chứng cụ thể:** `pruneIdbStore()` chỉ chạy khi `writeOpsSincePrune >= 200`, nhưng biến này bị reset về `0` mỗi khi MV3 Service Worker bị Chrome tắt sau ~30s idle.
- **Nguyên nhân:** Lưu biến đếm ở module scope thay vì `storage.session` hoặc `chrome.alarms`.
- **Hậu quả hiện tại:** Nếu người dùng chỉ xem các video ngắn, IndexedDB có thể vượt nhẹ mốc 12.000 bản ghi trước khi bị dọn.
- **Hậu quả tiềm ẩn:** Dung lượng IndexedDB tăng dần theo nhiều tháng sử dụng.
- **Hướng giải quyết:** Kiểm tra ngẫu nhiên theo xác suất (ví dụ 2% mỗi đợt ghi) hoặc dùng `storage.local` lưu mốc `lastPrunedAt` (prune mỗi 24h) — không cần thêm quyền `alarms`.

#### R-13 [Low — Thực tế]: Dead code, tên thương hiệu phân mảnh & file `icons/logo.png` chưa dùng
- **File & vị trí:** `injected.js:288` (`LT_REQUEST_CAPTIONS`), `content.js:2949` (`APPEARANCE_UPDATED`), `manifest.json:3` (`DuazTube`) vs `README.md:1` (`PolySub`), `icons/logo.png` (472 KB).
- **Bằng chứng cụ thể:** Các handler nêu trên không còn caller nào trong toàn repo; `icons/logo.png` chiếm 472 KB (lớn hơn tổng toàn bộ source code JS/HTML/CSS cộng lại!) nhưng không được `manifest.json` tham chiếu.
- **Nguyên nhân:** Quá trình đổi tên thương hiệu và tiến hóa dần tính năng.
- **Hậu quả hiện tại:** Gây bối rối nhẹ khi onboarding và có thể làm phình gói ZIP tải lên Chrome Web Store nếu nén cả thư mục.
- **Hậu quả tiềm ẩn:** Tăng nhiễu khi tìm kiếm và bảo trì mã nguồn.
- **Hướng giải quyết:** Xóa dead handlers ở Phase 0; chuẩn hóa quy tắc đặt tên cho module mới (giữ nguyên storage keys cũ để không mất dữ liệu người dùng); loại `logo.png` khỏi thư mục build `dist/`.

---

## 16. Final Recommendation

1. **Giữ vững những tài sản kỹ thuật tốt nhất đang có:** Không viết lại từ đầu, không chuyển sang framework UI nặng (React/Vue), không đưa vào các abstraction quá mức (như Microservices hay runtime plugin loader vi phạm MV3 CSP). Giữ nguyên Shadow DOM, Adaptive Sync Timer, IndexedDB cache, cơ chế cô lập API key và bộ test `node --test`.
2. **Hành động ngay (Ưu tiên cao — Phase 0):** Sửa 4 lỗi thực tế có bằng chứng rõ ràng:
   - Vá race condition ghi đè `ltSettings` trong `popup.js` (`storage.onChanged` + patch-update).
   - Luôn lọc `sender.tab.id` trong `popup.js` cho cả chế độ popup thường.
   - Kiểm tra `permissions.contains` trong fallback chain `background.js` để tránh lỗi ngầm khi Google 429.
   - Dọn `biliDomCache` khi chuyển video và bổ sung kiểm tra `event.origin` ở `postMessage`.
3. **Chuyển đổi kiến trúc theo Phương án B (Modular + Feature-based + Registry Pattern + `esbuild`) theo từng giai đoạn (Phase 1 → Phase 4):**
   - Dùng `esbuild` làm bundler tối giản (0 runtime dependencies, build <200ms) để tách `content.js` (3.103 dòng) và `background.js` (1.393 dòng) thành các module rõ ranh giới.
   - Chuẩn hóa **3 điểm mở rộng (Registries)** thực sự có giá trị cho PolySub: `SiteAdapterRegistry` (thêm website mới), `ProviderRegistry` (thêm dịch vụ dịch/AI), và `EffectRegistry` (dùng chung 1 nguồn hiệu ứng cho cả Overlay và Options Preview).
   - Bọc `chrome.storage` và `chrome.runtime` trong một lớp `platform/` mỏng để nâng độ phủ test từ ~31% lên >80% và sẵn sàng cho `storage.sync` trong tương lai.

Với lộ trình này, PolySub sẽ **bảo toàn 100% sự ổn định, hiệu năng và dữ liệu người dùng hiện tại**, đồng thời có một nền móng kiến trúc gọn gàng, dễ kiểm thử và sẵn sàng mở rộng sang nhiều website, nhà cung cấp AI và tính năng học ngôn ngữ mới.
