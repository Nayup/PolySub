# PolySub 2.1.0 · Bản đồ kiến trúc thực tế

Ngày 17/12/2026 · `develop` · `9e2e8508e87a2268558d685f13999e0177c76563`
[Xem kết luận](FULL_PROJECT_AUDIT.md) · [Tra mã phát hiện](TECHNICAL_DEBT.md) · [Thứ tự thay đổi](IMPROVEMENT_ROADMAP.md)

> Bản ghi tại thời điểm kiểm toán. Xem [tiến độ sửa và kết quả kiểm thử sau kiểm toán](IMPROVEMENT_ROADMAP.md#tiến-độ-trên-develop).

## 1. Đồ thị thực thi

`manifest.json:55-85` khai báo một service worker và hai script chạy tại `document_start` trên các frame khớp YouTube/Bilibili. Mỗi frame được chấp nhận có một store độc lập. `src/entries/injected.js:3-8` và `src/entries/content.js:27-36` bỏ frame con trừ trường hợp embed được adapter nhận diện. Popup nổi dùng cùng bundle với popup trên thanh công cụ. Options chạy trong tab riêng.

```mermaid
flowchart TB
  subgraph PAGE["Trang và player · MAIN"]
    PL["Player, fetch, XHR"] --> IH["injected.js và main-registry"]
    IH --> YM["YouTube main-hook"]
    IH --> BM["Bilibili main-hook"]
  end
  subgraph FRAME["Mỗi frame hợp lệ · ISOLATED"]
    CA["content.js và content-registry"] --> AD["YouTube hoặc Bilibili adapter"]
    AD --> S["ContentStore · track, playback, translation, asr, config, status"]
    V["Video và phím tắt"] --> PS["playback-sync"]
    PS <--> S
    PS --> OV["overlay-renderer và Shadow DOM"]
    OV --> DI["dict-popup và speech"]
    AD --> BO["batch-orchestrator"]
    PS --> BO
    BO --> S
    BO --> OV
    LC["lyrics-controller"] --> S
    LC --> BO
    ASR["whisper-capturer"] --> S
    ASR --> OV
  end
  YM <-->|"postMessage"| CA
  BM <-->|"postMessage"| CA
  subgraph UI["Trang tiện ích"]
    PU["popup.js và cửa sổ nổi"]
    OP["options.js và preview"]
  end
  PU -->|"tabs.sendMessage"| CA
  OP -->|"LOAD_CUSTOM_SUBS"| CA
  CA -->|"LT_POPUP_*"| PU
  CA --> LC
  CA --> ASR
  subgraph BG["background.js · service worker MV3"]
    R["runtime.onMessage"] --> SC["StorageCoordinator"]
    R --> TS["translation-service"]
    R --> L["lyrics registry"]
    R --> W["Whisper client"]
    R --> T["TTS"]
    TS --> TP["7 provider dịch"]
    TS --> PH["Romanization và IPA"]
    TS <--> C["Map và IndexedDB"]
    L <--> C
    PH --> D["data/ipa-*.tsv.gz"]
  end
  BO --> R
  DI --> R
  LC --> R
  ASR --> R
  AD --> R
  PU --> R
  OP --> R
  CA -->|"STORAGE_MUTATE"| R
  SC --> ST[("chrome.storage.local")]
  ST -->|"onChanged"| CA
  ST -->|"onChanged"| OP
  ST -->|"onChanged"| PU
  TP --> NET["Dịch vụ ngoài hoặc máy cục bộ"]
  PH --> NET
  L --> NET
  W --> NET
  T --> NET
```

Các mũi tên biểu diễn trao đổi dữ liệu và callback. Vòng phản hồi sự kiện có thể tồn tại dù đồ thị import tĩnh không có chu trình. Một ví dụ là nhận track → kiểm tra câu hiện tại → dịch cửa sổ → adapter lại gọi dịch trực tiếp (A06).

## 2. Từ repository tới gói cài đặt

| Thành phần | Trách nhiệm đã kiểm tra | Bằng chứng |
|---|---|---|
| `package.json:6-16`, `package-lock.json:7-16` | Chỉ khai báo esbuild trong devDependencies. Bản chạy 0.28.2. Không có thư viện npm runtime được khai báo. | Build lại trong thư mục riêng với bản sao phụ thuộc đã cài. |
| `scripts/build.mjs:19-102,123-174` | Kiểm tra số entry MAIN/ISOLATED, mỗi HTML một script, chép manifest, icon và hai gzip. Năm IIFE, đích Chrome 116, không chia chunk. Build xóa thư mục dist đích trước khi ghi. | `dist/` mới có 16 tệp, 996,9 KiB. Chrome 116 là đích biên dịch, chưa được chạy trong đợt này. |
| `scripts/build-ipa-dict.mjs:9-16,168-226` | Tác vụ tạo dữ liệu riêng dùng danh sách tần suất để chọn từ US/UK. Build thông thường chỉ chép tài sản sẵn có. | Giải nén và đếm bằng loader. Không tải hay tái tạo bộ dữ liệu gốc. A12. |
| `scripts/check-boundaries.mjs:25-154` | Quét import tương đối, DFS và quy tắc phân lớp theo văn bản. | 89 JS, 0 chu trình phát hiện. Phân tích không theo dõi callback hay thứ tự hoàn thành Promise. |
| `src/core/`, `src/i18n/`, `src/effects/` | Parser, ngôn ngữ, hằng, shortcut, hợp đồng thông điệp, từ điển UI vi/en/zh, registry hiệu ứng, toán chuyển động và CSS. | `src/core/parsers/index.js` là điểm xuất lại dùng trong kiểm tra. CSS hiệu ứng được nhập dưới dạng text vào Shadow DOM và qua CSS Options. |
| `src/platform/`, `src/providers/` | Wrapper API, hàng đợi ghi, quyền, IDB, HTTP và client. | Phần điều phối dịch chủ yếu trong `features/translation`. Lyrics điều phối ngay trong `providers/lyrics/registry.js`. |
| `tests/`, `scripts/bench.mjs`, `docs/architecture/`, `FINAL_BROWSER_E2E_REPORT.md` | 20 tệp test, benchmark core, ghi chép lịch sử. | Kết quả cũ không được cộng vào lần chạy mới. `docs/assets/logo.png` không thuộc gói. Ba icon được chép từ `icons/`. |

Metafile của một lần bundle trong bộ nhớ cho thấy 88/89 tệp JS nguồn được tham chiếu từ năm entry, cộng `effects.css`. Số đầu vào theo bundle có giao nhau. Cột kích thước lấy từ build production.

| Bundle | Đầu vào theo metafile | KiB | Phần giữ trạng thái |
|---|---:|---:|---|
| background.js | 37 | 104,0 | Registry, hàng đợi và cache trong vòng đời worker |
| injected.js | 5 | 5,8 | ID video, bộ hẹn giờ, URL đã thấy |
| content.js | 41 | 156,5 | Câu, video, cấu hình và overlay của từng frame |
| popup.js | 15 | 70,6 | Tab đích, bản sao danh sách, cửa sổ render |
| options.js | 26 | 84,1 | Bản nháp, cờ dirty, bộ xem trước |

## 3. Hợp đồng ở biên module

| Kênh | Bên gửi → nhận | Dữ liệu và kết quả thực tế |
|---|---|---|
| `window.postMessage` | MAIN ↔ content | `src/core/messages.js:65-75`, `src/entries/content.js:390-394`. YouTube gửi metadata rồi JSON3, nhận chọn track. Bilibili gửi danh sách/JSON/URL và nhận quét lại. MAIN còn dùng literal. |
| `tabs.sendMessage` | Popup hoặc Options → content | `src/entries/popup.js:122-141`, `src/entries/content.js:290-387`. `GET_STATE` trả snapshot. Nạp tệp, tải lyrics, dịch offset và export trả kết quả. Nhiều lệnh điều khiển kết thúc không có payload. Popup gửi lại khi phản hồi rỗng (A03). |
| `runtime.sendMessage` | Content → worker | `src/entries/background.js:58-236`. Đọc settings theo yêu cầu. Dịch trả `translations[], phonetics[], skipped[], fallbackUsed` theo vị trí. ASR trả `segments[]`. Lỗi thường có `success:false,error`, kiểm tra ASR dùng `ready`. |
| `runtime.sendMessage` | Content → popup | `src/entries/popup.js:340-372`. Full refresh, sync cả mảng hoặc patch theo index, active, trạng thái. `src/features/popup/popup-store.js:34-37` lọc tab, không gắn đời track vào patch. |
| `STORAGE_MUTATE` | UI/content → worker → storage.local | `src/platform/storage.js:52-108`, `src/platform/storage-coordinator.js:109-251`. Hàng đợi theo khóa. Import chờ cả bốn hàng đợi. Trả `success,value` hoặc lỗi. Listener `onChanged` đọc thay đổi vùng local. |
| Giao diện nội bộ | Entry content ↔ controllers | `src/entries/content.js:70-155,201-218` lắp callback. Store là object dùng chung, vừa có hàm thay đổi trạng thái vừa cho phép ghi thẳng. Quyền thay track chưa có một điểm quyết định. |

## 4. Năm nguồn phụ đề

### Đường chung của track theo thời gian

Câu thường có `{startMs, endMs, text, trans, phonetic, words?}`. Một số nguồn có thêm `origStartMs, origEndMs, origWords`. Các cờ `transSkipped` và `phoneticChecked` xuất hiện sau khi xử lý. Đơn vị trong store là ms, API video dùng giây. Đây là cấu trúc quan sát trong code, chưa có một schema kiểm tra chung.

```mermaid
sequenceDiagram
  participant A as Adapter hoặc import
  participant S as ContentStore
  participant P as PlaybackSync
  participant B as BatchOrchestrator
  participant W as Worker
  participant O as Overlay và popup
  A->>S: setSubtitles và reset activeIndex
  A->>O: SYNC hoặc FULL_REFRESH
  A->>P: checkSubtitleTick
  P->>S: tra currentTime và đổi index
  P->>O: render câu hiện tại
  opt Cần dịch thêm và đang dùng cửa sổ trượt
    P->>B: maybeTranslateNextWindow
    B->>W: TRANSLATE_BATCH
  end
  A->>B: translateAllSubtitles
  B->>W: TRANSLATE_BATCH
  W->>W: bỏ qua cùng ngôn ngữ, tra cache, gom trùng, dịch và phiên âm
  W-->>B: mảng kết quả theo thứ tự
  B->>S: kiểm tra videoId và runId rồi ghi theo index
  B->>O: cập nhật dòng phụ và gửi patch
```

Hai lời gọi trong sơ đồ có thể chồng nhau khi câu đầu đã có hiệu lực. `translateRunId` chặn ghi kết quả cũ sau khi trả về. Nó không thu hồi yêu cầu đã gửi. Overlay có thể vẽ bản gốc trước kết quả dịch.

| Nguồn | Nhận, parse và chuẩn hóa | Ghi, dịch, phiên âm, render | Khác biệt cần giữ khi kiểm thử |
|---|---|---|---|
| YouTube | `src/adapters/youtube/main-hook.js:51-136` đọc player response, chọn ưu tiên default/thủ công, kích hoạt CC và nhận timedtext không có tlang. `src/core/parsers/json3.js:3-113` lọc nhạc, gộp trùng sát nhau, nối từ rút gọn, giữ hoặc ước lượng mốc từ. | `src/adapters/youtube/content-adapter.js:75-163` kiểm tra ID, lưu JSON3 gốc, phát sync rồi đi đường chung. `languageCode` và ngôn ngữ timedtext có thể đến khác thời điểm. | Watch, shorts, live, embed được nhận diện tại `src/adapters/base.js:11-18`. Mỗi payload thay cả track. Chuyển SPA và timedtext đến muộn liên quan A04–A06. |
| Bilibili JSON | `src/adapters/bilibili/main-hook.js:11-91` nhận thông tin player, JSON trực tiếp hoặc quét resource. Worker cũng tải JSON theo yêu cầu. `src/core/parsers/bilibili.js:3-17` đổi giây → ms, xếp theo thời gian và xử lý chồng lấn. | `src/adapters/bilibili/content-adapter.js:66-101,184-258` lấy mẫu 12 câu để điều chỉnh nguồn zh khi phần lớn là Latin. Lưu track, full refresh, đi đường chung. | URL được khử trùng riêng. Phản hồi chọn track và các lần tự tải có thể hoàn thành ngược thứ tự (A04). |
| Bilibili DOM | `src/adapters/bilibili/content-adapter.js:103-169,285-328` quan sát chữ khi chưa có track. Ghép node, so với dòng trước. | Render dòng tạm 0–4000 ms, hỏi worker một câu gồm tùy chọn phiên âm, lưu Map tối đa 500, cập nhật overlay. | Không thêm vào `track.subtitles`. Tìm kiếm, lặp và xuất cả video không có timeline này. Khóa cache khác parser JSON (A10). |
| SRT/VTT | `src/features/options/srt-tab.js:23-93` lấy tab, đọc `File.text()` hoặc văn bản dán, gửi frame 0. `src/core/parsers/srt-vtt.js:3-30` bỏ BOM, chuẩn hóa xuống dòng, bỏ tag, gộp dòng chữ, xếp thời gian. | `src/entries/content.js:331-349` dừng ASR, hủy lượt dịch trước khi xác nhận dữ liệu, đặt lang file hoặc auto, sync rồi đi đường chung. | Tệp ở RAM. Không xóa dữ liệu JSON3 cũ khi thiếu tham số `rawJson3`. Danh sách tab Options không bao gồm mọi embed. A04, A16, A18. |
| Lyrics | `src/features/overlay/lyrics-controller.js:54-126` lấy videoId, tiêu đề, kênh, thời lượng và truy vấn. `src/providers/lyrics/registry.js:14-71` tra cache, có thể hỏi SponsorBlock, chạy SimpMusic/LyricsPlus/LRCLIB song song. | Ưu tiên LyricsPlus theo từ → SimpMusic → LyricsPlus theo dòng → LRCLIB → Kugou. LRC/eLRC qua `src/core/parsers/lrc.js:3-99`, LyricsPlus qua `src/core/parsers/lyricsplus.js:3-72`. Lưu mốc gốc, áp dụng độ lệch thời gian rồi dịch và phiên âm với auto. | Có thể chờ nhiều dịch vụ. Chỉ lưu offset theo video. Lyrics thô có cache worker riêng. Hai lần await trước khi khép luồng dễ vượt đời video. A04, A29. |
| Whisper | `src/features/asr/whisper-capturer.js:53-135` kiểm tra sẵn sàng, lấy audio từ video, MediaRecorder, Blob → base64 → worker. `src/providers/asr/whisper-client.js:10-54` gửi multipart Groq hoặc URL địa phương, đọc segment hoặc text và lọc một số cụm ngắn. | Cộng offset với mốc bắt đầu chunk, tối thiểu 1.500 ms mỗi segment. Dịch và phiên âm trước khi append, sort, render phần tử cuối mới nhận rồi sync cả danh sách. | Bỏ qua bộ điều phối cửa sổ. Chu kỳ tiếp theo phụ thuộc kết quả mạng và dịch. `asrRunId` riêng. A02, A08. |

## 5. Phát, dịch và lưu

- `src/features/overlay/playback-sync.js:18-86,88-190,192-234,236-330` ưu tiên cue hiện tại/kế rồi tìm nhị phân. Khi tắt glow, hẹn giờ biên theo playbackRate và nhận timeupdate. Khi bật glow dùng requestAnimationFrame. Giữ dòng cũ qua khoảng hở tối đa 550 ms. Seek chủ động đặt đích +10 ms và chờ tối đa 900 ms. Loop và auto-pause kiểm tra gần cuối câu trước khi tính index mới.
- `src/features/overlay/overlay-renderer.js:175-230,366-536` gắn một host vào container, dùng Shadow DOM, tạo span theo token và cập nhật riêng phần dịch/phiên âm nếu phù hợp. `src/features/lookup/dict-popup.js:43-84,143-173` gắn host tra từ theo fullscreen. `src/features/shortcuts/shortcut-controller.js:30-137` xử lý phím ở capture, bỏ vùng nhập và có nhánh phím tổng hợp.
- `src/core/parsers/subtitle-nav.js:18-89` lấy tối đa 32 câu từ vị trí hiện tại và 12 câu trước đó. Nhóm nhanh tối đa 5. `src/features/translation/batch-orchestrator.js:14-137` chọn nhóm thường 15, AI 14, MyMemory 7. Hai nhóm đầu Google/Bing có thể chạy đồng thời. Phần tuần tự chờ 140/450/320 ms tương ứng. Hai thất bại liên tiếp dẫn tới dừng lượt.
- `src/features/translation/translation-service.js:28-162` bỏ văn bản rỗng, cùng ngôn ngữ hoặc một số mẫu chữ trùng đích. Tra L1 rồi IndexedDB, khử trùng phần thiếu, gọi provider, thử fallback đủ quyền khi có exception. Phiên âm nhóm thiếu sau dịch và xử lý riêng nhóm skipped. Kết quả từ provider dự phòng không đi vào cache chính.
- `src/providers/phonetic/registry.js:25-73` chọn theo từng dòng, gom nhóm rồi trả đúng vị trí. Romanization kiểm tra hệ chữ trước. IPA dùng tín hiệu ngôn ngữ, từ điển, quy tắc ngữ cảnh, hình thái, G2P và tra ngoài có giới hạn. [Chi tiết provider và dữ liệu ra ngoài](FULL_PROJECT_AUDIT.md).
- Tra từ gọi `TRANSLATE_WORD` và có thể thêm câu ngữ cảnh cho AI. Phát âm dùng audio cache, Google TTS rồi Web Speech. Đánh dấu từ lưu nghĩa, câu, URL video và giây phát. Xuất file từ snapshot RAM qua `src/features/overlay/subtitle-exporter.js:12-21` và `src/core/parsers/srt-vtt.js:43-69`.

| Nơi lưu | Khóa và giới hạn danh nghĩa | Vòng đời thực tế |
|---|---|---|
| Content mỗi frame | Track, raw JSON3, timer, trạng thái xử lý theo index, cache DOM Bilibili, audio tra từ 40 | Tồn tại theo trang. SPA tái dùng nhiều object. |
| `storage.local` | `ltSettings`, `ltAppearance`, `ltSavedWords` tối đa 5.000 khi thêm, `ltLyricsOffsets` ngưỡng 250 khi ghi thường và 300 khi import | Qua khởi động lại. Không có luồng `storage.sync`. Đo quota 10.485.760 byte trên profile thử. |
| `storage.session` | Trạng thái tạm của client Bing | Tách khỏi backup cấu hình. |
| Worker RAM | 2 Map L1 tối đa 2.000 mỗi Map, TTS 40, ví dụ 60, OOV 500, promise từ điển theo ngôn ngữ | Mất khi worker kết thúc. Hàng đợi ghi và bộ đếm dọn IDB cũng ở RAM. |
| IndexedDB `PolySubCacheV1` | `translations` 30 ngày, mục tiêu 12.000. `lyrics` 7 ngày, mục tiêu 200. | TTL kiểm tra khi đọc. Dọn theo số bản ghi khi bộ đếm chung đạt 200. Không bảo đảm xóa vật lý ngay lúc hết hạn (A25). |

## 6. Ranh giới nên giữ và ranh giới cần làm rõ

Giữ core thuần, hai adapter tách biệt, registry, một đầu ghi local và năm entry. Ưu tiên thống nhất quyền thay track, cách xác nhận một lệnh và cách nhận biết một kết quả còn hợp lệ. Ba hợp đồng này cắt qua các chiều video, nguồn, frame, thời gian và cấu hình. [Lộ trình](IMPROVEMENT_ROADMAP.md) đặt bài tái hiện trước khi thay hợp đồng.
