# PolySub — Final Browser E2E & IPA Quality Assurance Report

**Ngày kiểm thử:** 2026-12-17  
**Phiên bản build:** `polysub-chromium@2.1.0` (`dist/`, 16 files, tổng **993.0 KB**)  
**Trạng thái:** **ĐẠT ĐIỀU KIỆN PHÁT HÀNH (Release-Ready với lưu ý giới hạn thủ công mục 8)**

---

## 1. Môi trường kiểm thử

- **Trình duyệt thực tế:** Google Chrome **159.0.8154.59** (V8 159, chế độ **headed** — giao diện cửa sổ Chrome thật, nạp trực tiếp unpacked extension từ `dist/` qua CDP `Extensions.loadUnpacked`, ID mở rộng `cihjijfcbhcodgpeidfppgcoobcjpali`, MV3 Service Worker `background.js` hoạt động thực tế).
- **Hệ điều hành & phần cứng:** Windows 10/11 x64 (`win32 10.0.26200`), Intel Core i5-11400H @ 2.70GHz (12 cores), 15.7 GB RAM.
- **Node.js (test harness & stress benchmark):** Node `v24.11.1` (`--expose-gc` cho đo retained heap sau GC).
- **Tài nguyên đóng gói trong `dist/`:**
  - 5 JS entry bundles độc lập (`background.js` 104.0 KB, `content.js` 153.2 KB, `injected.js` 5.8 KB, `options.js` 83.5 KB, `popup.js` 70.6 KB).
  - 2 từ điển IPA nén gzip (`data/ipa-en.tsv.gz` 261.5 KB / 39.809 mục; `data/ipa-en-gb.tsv.gz` 202.0 KB / 30.869 mục).

---

## 2. Danh sách Test Case & 3. Kết quả PASS/FAIL thực tế

### 2.1 Kiểm thử Chrome Extension thực tế (Google Chrome 159.0.8154.59 headed)

| ID | Kịch bản kiểm thử | Lần 1 (Audit trước khi sửa) | Lần cuối (Sau khi sửa lỗi) | Ghi chú / Bằng chứng thực tế |
| :--- | :--- | :---: | :---: | :--- |
| `E2E-01` | Load unpacked `dist/` & khởi động MV3 Service Worker | PASS | **PASS** | `extId=cihjijfcbhcodgpeidfppgcoobcjpali`, SW boot `1078 ms`, 0 lỗi SW |
| `E2E-02` | Options UI: lưu `showPhonetic`, `ipaAccent`, cỡ chữ, màu, `glowMode` | PASS | **PASS** | Persist vào `chrome.storage.local` (`showPhonetic=true`, `ipaAccent=en-US`, `origSize=26`, `glowMode=lyric`) |
| `E2E-03` | Popup UI: đồng bộ trạng thái từ Options (floating popup) | PASS | **PASS** | Đọc khớp 100% toàn bộ cấu hình đã lưu từ Options |
| `E2E-04` | SW thật giải nén `ipa-en.tsv.gz` (US) & `ipa-en-gb.tsv.gz` (UK) + CJK Pinyin + LRCLIB + Whisper ready check | PASS | **PASS** | US (`198 ms`): `/pæs mi ə ɡlæs əv ˈwɔtɜr ənd tʃɛk ðə ˈskɛdʒul/`; UK (`77 ms`): `/pɑːs miː ə ɡlɑːs əv ˈwɔːtə ənd tʃɛk ðə ˈʃɛdjuːl/`; ZH: `Nǐ hǎo shìjiè, huānyíng lái dào zhège píndào.`; ASR trả thông báo thiếu Groq API key đúng thiết kế; LRCLIB phản hồi không crash |
| `E2E-05` | YouTube thật (`watch?v=arj7oStGLkU`): tự động chọn phụ đề EN, mount 1 Shadow DOM, hiển thị Orig + US IPA + Trans | FAIL (tự chọn `Arabic` theo alphabet) | **PASS** | Sau khi sửa `youtube/main-hook.js`: `autoTrack=en`, `hosts=1`, `toggles=1`, `271` câu sub thật, hiển thị đồng bộ `"I was a government major..."` + US IPA + tiếng Việt |
| `E2E-06` | Tương tác trực tiếp không reload trên YouTube: bật/tắt Original, Phonetic, Translation | PASS | **PASS** | Cập nhật tức thời (`orig: false→true`, `ph: false→true`, `tr: false→true`), nội dung gốc không đổi (`textIntact=true`), `hosts=1` |
| `E2E-07` | Tương tác trực tiếp không reload: đổi giọng US ↔ UK, đổi cỡ chữ (`34px`), màu sắc, hiệu ứng `wave`, tắt/bật extension | PASS | **PASS** | Trên đúng 1 câu YouTube đang dừng: US `/aɪ wɑz ə ˈɡəvɜrmənt ˈmeɪdʒɜr, wɪtʃ minz.../` ↔ UK `/aɪ wɒz ə ˈɡʌvənmənt ˈmeɪdʒə, wɪtʃ miːnz.../`, `size=34px`, `glowWave=true`, OFF/ON `none→flex`, `hosts=1` |
| `E2E-08` | Import `.SRT` (`LOAD_CUSTOM_SUBS`) trên YouTube + phát đồng bộ + đổi giọng US → UK trực tiếp | PASS | **PASS** | `import={success:true, count:2}`; US: `/aɪ kænt tʃɛk maɪ ˈskɛdʒul fər ˈwɔtɜr ənd təˈmɑˌtoʊ ɪn ðə kɑr, noʊ/`; UK: `/aɪ kɑːnt tʃɛk maɪ ˈʃɛdjuːl fə ˈwɔːtə ənd təˈmɑːtəʊ ɪn ðə kɑː, nəʊ/` (0 trộn `/oʊ/`) |
| `E2E-09` | Chuyển video YouTube liên tục (Video 1 → Video 2 `watch?v=eIho2S0ZahI`) | FAIL (dừng ở quảng cáo pre-roll) | **PASS** | Sau khi qua pre-roll: `hosts=1`, `toggles=1`, hiển thị phụ đề mới `"It's the only one that can start a war or say"` + IPA `/ɪts ði ˈoʊnli wən ðæt kən stɑrt ə wɔr ɔr seɪ/`, không giữ sub cũ, heap `85.5 → 87.8 MB` |
| `E2E-10` | Bilibili thật (`bilibili.com/video/BV1xx411c7mD/`): mount toggle, DOM fallback cho cả English IPA & Chinese Pinyin + bật/tắt Phonetic trực tiếp | PASS | **PASS** | `hosts=1`, `toggles=1`, EN IPA: `/həˈloʊ ˈɛvriˌwən, ˈwɛlkəm tə ðə Bilibili tuˈtɔriəl/`, ZH Pinyin: `Nǐ hǎo shìjiè, huānyíng guānkàn zhège shìpín.`, bật/tắt tức thời `false→true` |
| `E2E-11` | Bật/tắt Phonetic 20 lần liên tiếp trên tab YouTube đang mở | PASS | **PASS** | `hosts=1`, `toggles=1`, `0` duplicate DOM, `0` lỗi SW |
| `E2E-12` | Kiểm tra Console Error & Uncaught Exception (SW, Options, Popup, YouTube, Bilibili) | PASS | **PASS** | `extConsoleErrors=0`, `swErrors=0`, `pageExceptions=0` |

**Tổng kết Chrome E2E thực tế:** **12/12 PASS** (trên Chrome 159 headed thật).

### 2.2 Bộ kiểm thử tự động (`npm test`)

- **94/94 tests PASS** (`0` fail, thời gian chạy `1.27 s`).
- `scripts/check-boundaries.mjs`: **PASS** (`89` modules, `0` circular deps, `0` boundary/security violations).
- Đã bổ sung thêm regression test mới trong `tests/providers/phonetic-ipa-and-romanization.test.js` cho toàn bộ các lỗi phát hiện trong đợt QA này.

---

## 4. Screenshot & Log minh chứng

Các ảnh chụp màn hình thực tế từ **Google Chrome 159 headed** được lưu tại thư mục artifact `screenshots/`:

1. `01_options_appearance.png` — Trang **Options → Giao diện phụ đề** với 3 toggle độc lập (`Sub gốc`, `Phiên âm`, `Bản dịch`) và bộ chọn **Giọng phiên âm IPA (Tiếng Anh)**.
2. `02_popup_synced.png` — **Floating Popup** đồng bộ tức thời toàn bộ thiết lập từ Options.
3. `03_youtube_live_us_ipa.png` — Video YouTube thật (`arj7oStGLkU`, Tim Urban TED) hiển thị Sub gốc + **US IPA** (`/aɪ wɑz ə ˈɡəvɜrmənt ˈmeɪdʒɜr, wɪtʃ minz aɪ hæd tə raɪt ə lɑt əv ˈpeɪpɜrz/`) + Bản dịch tiếng Việt + Lyric Glow.
4. `04_youtube_live_uk_ipa.png` — Đúng khung hình YouTube đó sau khi đổi sang **UK IPA (British RP)** không reload (`/aɪ wɒz ə ˈɡʌvənmənt ˈmeɪdʒə, wɪtʃ miːnz aɪ hæd tə raɪt ə lɒt əv ˈpeɪpəz/`).
5. `05_srt_import_uk_ipa.png` — Import file `.SRT` trực tiếp trên YouTube và chuyển sang UK IPA (`/aɪ kɑːnt tʃɛk maɪ ˈʃɛdjuːl fə ˈwɔːtə ənd təˈmɑːtəʊ ɪn ðə kɑː, nəʊ/`).
6. `05b_youtube_video2_switched.png` — Sau khi chuyển sang Video 2 (`eIho2S0ZahI`, Julian Treasure TED): phụ đề mới + IPA nối âm (`/ɪts ði ˈoʊnli wən ðæt kən stɑrt ə wɔr ɔr seɪ aɪ ləv ju/`) + nút PolySub cạnh nút CC, không còn sub video cũ.
7. `06_bilibili_live_dom_fallback.png` — Trang Bilibili thật (`BV1xx411c7mD`) hiển thị overlay PolySub với tiếng Trung + Pinyin (`Nǐ hǎo shìjiè, huānyíng guānkàn zhège shìpín.`) + tiếng Việt.

Log chạy Chrome E2E đầy đủ: `scratch/chrome_e2e_results.json`.

---

## 5. Đánh giá chất lượng IPA độc lập (350 câu — 6 nhóm)

Đối chiếu trên **350 câu độc lập hoàn toàn mới** với nguồn tham chiếu `open-dict-data/ipa-dict` (`en_US.txt` & `en_UK.txt`), kiểm tra đồng thời chế độ `lang="auto"`, `en-US`, `en-GB` và toàn bộ quy tắc an toàn (mục 4):

| Nhóm kiểm thử (350 câu) | Tổng | Correct | Acceptable Variation | Incorrect | Unsupported / Blank đúng kỳ vọng | Trộn giọng US/UK |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| 1. Hội thoại tiếng Anh thông thường | 100 | **100** | 0 | 0 | 0 | 0 |
| 2. Từ đa âm (Heteronyms — 50 câu mới) | 50 | **50** | 0 | 0 | 0 | 0 |
| 3. Contractions, số, viết tắt, đơn vị, URL/email | 50 | **50** | 0 | 0 | 0 | 0 |
| 4. Proper nouns, thương hiệu, tên người, địa danh | 50 | **46** | 2 *(morph `showcased`/`reshaped`)* | 2 *(trả rỗng trên `auto` do dày đặc tên riêng: `Ada Lovelace...`, `TSMC...`)* | 0 | 0 |
| 5. OOV, slang, lỗi ASR (35) & rác/ngoại ngữ/mã thuần (15) | 50 | **27** | 4 *(slang ngắn `lowkey`/`vibing`/`unboxing`/`hotfix`)* | 4 *(trả rỗng trên `auto` với câu có 3–4 từ sai chính tả ASR)* | **15/15** | 0 |
| 6. Tiếng Anh có dấu & từ vay mượn | 50 | **50** | 0 | 0 | 0 | 0 |
| **Tổng cộng** | **350** | **323 (92.3%)** | **6 (1.7%)** | **6 (1.7%)** *(đều là trả rỗng an toàn trên `auto`, không bịa IPA rác)* | **15 (4.3%)** | **0** |

### Kiểm tra quy tắc an toàn IPA
- **Proper nouns:** Không bịa IPA cho tên riêng chưa có trong từ điển (`NVIDIA`, `OpenAI`, `Airbnb`, `Haruki`, `Spotify`, `Kubernetes`, `Reykjavik`, `PostgreSQL`, `TypeScript` đều giữ nguyên mặt chữ gốc).
- **OOV độ tin cậy thấp:** Chặn từ ngoại lai kết thúc `-a/-o/-i` (`dojo`, `aikido`, `matcha`, `boba`, `siesta`), cụm phi-Anh (`nh`, `rbnb`, `aa`, `hl`), âm cuối `h` câm (`bruh`), lỗi thiếu phụ âm đôi/đổi nguyên âm ASR (`adress`, `commitee`, `grammer`, `speling`).
- **Không trộn giọng US/UK:** `0/350` vi phạm `/oʊ/` trong chế độ `en-GB`.
- **URL, email, mã kỹ thuật:** Bảo toàn nguyên vẹn (`https://polysub.dev/download`, `support@polysub.dev`, `Ctrl+Shift+P`, `v2.1.0`, `#108`, `$2,450.50`, `€19.99`, `7.5%`, `-12.5°C`, `16:9`, `144fps`).
- **Chuỗi rác / ngoại ngữ / ký hiệu thuần:** `15/15` trả `""`.
- **Sub gốc:** Không bao giờ bị sửa đổi bởi pipeline IPA.

---

## 6. Hiệu năng và bộ nhớ (Thực đo)

Đo bằng `node --expose-gc` (ép GC 2 lần trước mỗi mốc để đo chính xác retained heap) kết hợp `Performance.getMetrics` trong Chrome 159:

| Kịch bản | Kết quả thực đo | Đánh giá |
| :--- | :--- | :--- |
| Cold start `ipa-en.tsv.gz` (39.809 mục) | **74.34 ms** (Node) / **198 ms** (Chrome SW gồm cả Google Translate); `+7.79 MB` retained heap | Đạt |
| Cold start `ipa-en-gb.tsv.gz` (30.869 mục, lazy) | **14.22 ms** (Node) / **77 ms** (Chrome SW); `+3.68 MB` retained heap | Đạt |
| Video dài **10.000 dòng** (667 batch × 15 dòng) | **172.87 ms** tổng (`p50 = 0.208 ms/batch`, `p95 = 0.458 ms`, `max = 6.374 ms`); 5.000 tick binary search sync: **0.78 ms** | Đạt |
| Chuyển **30 video liên tiếp** (US / UK / auto) | **19.81 ms** tổng (`0.66 ms/video`) | Đạt |
| Cô lập cache khi đổi ngôn ngữ / target / giọng | **6/6** cache key phân biệt hoàn toàn | Đạt |
| Bật/tắt Phonetic **100 lần** (Node) & **20 lần** (Chrome thật) | **0.15 ms** (Node); `hosts=1`, `toggles=1`, `0` lỗi (Chrome) | Đạt |
| Mô phỏng **30 phút hoạt động liên tục** (9.000 dòng, luân phiên US/UK) | Timeline retained heap: `19.69 → 19.74 → 19.78 → 19.76 → 19.74 → 19.76 MB`; **delta = `-0.06 MB`** | **Không memory leak** |
| Giải phóng bộ nhớ sau `clearCache()` | Retained heap giảm `19.71 MB → 10.75 MB` (`-8.96 MB`), giải phóng cả `dictCache` US & UK | Đạt |
| Request mạng ngoài ý muốn trong stress test | `assetUs=1`, `assetGb=1`, `unexpectedExternal=0` | Đạt |

---

## 7. Những lỗi đã phát hiện trong Audit và đã sửa

Mọi lỗi dưới đây đều được tái hiện trước khi sửa và đã có regression test trong `tests/providers/phonetic-ipa-and-romanization.test.js`:

1. **`lang="auto"` loại nhầm 27 câu tiếng Anh hợp lệ** (`src/core/language.js`):
   - Nguyên nhân: `"per"` nằm nhầm trong stopword tiếng Ý, tiền tố `"non-"` (trong `non-stick`) khớp stopword tiếng Ý `"non"`, tên riêng/mã kỹ thuật (`NVIDIA`, `144fps`, `4K`, `PostgreSQL`) kéo tụt `dictHitRatio`, và từ mượn có dấu (`Beyoncé's`, `crème brûlée`, `jalapeño`, `soufflé`, `exposé`, `rosé`) bị chặn sớm ở cổng sync.
   - Đã sửa: bỏ `"per"` khỏi foreign stopwords, miễn trừ tiền tố `"non-"`, loại mã kỹ thuật & tên riêng khỏi mẫu số `dictRatio`, hỗ trợ từ mượn có dấu + dạng sở hữu `'s` ở cả fast gate và dict check.
2. **G2P bịa IPA cho tên riêng đầu câu, từ mượn ngoại lai ngắn & lỗi ASR thiếu phụ âm đôi** (`src/providers/phonetic/g2p-en.js`):
   - Nguyên nhân: `Airbnb` (4 phụ âm liên tiếp `rbnb`), `Haruki`/`dojo`/`aikido`/`matcha`/`boba`/`siesta` (từ mượn kết thúc `-a/-o/-i`), `bruh` (đuôi `-h`), `banh` (`nh`), `adress` (thiếu phụ âm đôi `d`).
   - Đã sửa: siết cụm 4 phụ âm liên tiếp, chặn `nh` & `[aeiou]h$`, chặn OOV kết thúc `-a/-o/-i`, mở rộng `isLikelyAsrTypo` kiểm tra thiếu phụ âm đôi & sai 1 nguyên âm.
3. **Lỗi âm vị hậu tố `-ed` sau phụ âm xát vô thanh `/s, ʃ, tʃ/`** (`src/providers/phonetic/ipa-en-context.js`):
   - Nguyên nhân: `showcased` ra `ˈʃoʊˌkeɪsd` thay vì `ˈʃoʊˌkeɪst` do regex thiếu `s, ʃ, tʃ`.
   - Đã sửa: tách riêng `IPA_VOICELESS_ED_END_RE = /(?:tʃ|[ptkfθsʃ])$/`.
4. **5 lỗi ngữ cảnh Heteronym trên bộ 50 câu mới** (`src/providers/phonetic/ipa-en-context.js`):
   - `When does the pharmacy close on Sundays?` (`close` + giới từ sau `DO_AUX`), `Old pipes often contain dangerous lead.` / `They wore lead vests...`, `Were all committee members present at the hearing?`, `Farmers in this valley produce sweet peaches.` (chủ ngữ số nhiều + cụm giới từ ngắn).
   - Đã sửa toàn bộ → nhóm Heteronyms 50 câu đạt **50/50 (100%)**.
5. **Từ `don't` trong US dict mất âm cuối `/t/`** (`scripts/build-ipa-dict.mjs`):
   - Nguyên nhân: regex `/nt$/` không khớp dấu nháy `n't$`, khiến `don't` chọn biến thể `doʊn`.
   - Đã sửa thành `/n'?t$/` và build lại `assets/ipa/ipa-en.tsv.gz` → `don't` trả `doʊnt`.
6. **YouTube tự chọn track phụ đề `Arabic` trên video đa ngôn ngữ** (`src/adapters/youtube/main-hook.js`, `src/adapters/youtube/content-adapter.js`):
   - Nguyên nhân: chọn track đầu tiên không phải ASR theo thứ tự alphabet (`Arabic`).
   - Đã sửa: ưu tiên `audioTracks[0].defaultCaptionTrackIndex` (`isDefault`), kế tiếp là `en` không ASR, rồi mới tới track khác → xác minh lại trên Chrome 159 thật tự chọn đúng `en`.

---

## 8. Giới hạn còn tồn tại & Hạng mục cần kiểm thử thủ công bổ sung

### Giới hạn kỹ thuật đã biết
1. **Câu tiếng Anh `lang="auto"` có tỷ lệ tên riêng quá cao hoặc sai chính tả ASR nặng** (ví dụ: `"Ada Lovelace collaborated with Charles Babbage in Victorian London."`, `"TSMC operates advanced semiconductor fabs in Hsinchu."`, hoặc câu sai chính tả 4/7 từ như `"We maintaned the databse without any downtme."`): trên `lang="auto"` hệ thống ưu tiên an toàn nên trả chuỗi rỗng `""` thay vì mạo hiểm nhận nhầm ngoại ngữ hoặc sinh IPA sai. (Khi video khai báo rõ track `en`, các từ hợp lệ vẫn hiện IPA bình thường.)
2. **Slang ngắn `<= 6` ký tự mới xuất hiện ngoài từ điển** (`lowkey` → `loʊkɛi`, `hotfix` → `hɑtfɪks`): một số ít vẫn qua được cổng G2P và cho biến thể chấp nhận được nhưng chưa hoàn hảo về trọng âm.
3. **YouTube trong chế độ `--headless=new`**: YouTube chặn body `/api/timedtext` (`len=0`) khi phát hiện `HeadlessChrome`, nên kiểm thử YouTube E2E bắt buộc phải chạy trên Chrome có giao diện thật (headed) — đã thực hiện và PASS đầy đủ.

### Hạng mục khuyến nghị kiểm thử thủ công bổ sung (do phụ thuộc tài khoản/API key người dùng)
- **Whisper ASR live audio:** Đã xác minh luồng `CHECK_ASR_READY` và xử lý batch/phonetic trên Chrome thật, nhưng chưa ghi âm thực tế qua Groq Whisper API vì không có Groq API Key cá nhân trong môi trường QA.
- **Bilibili native JSON subtitle (có đăng nhập):** Trên trình duyệt ẩn danh không đăng nhập, Bilibili khóa luồng API phụ đề JSON cho khách (hiện modal đăng nhập), nên Chrome E2E mới kiểm chứng được trực tiếp luồng **Bilibili DOM fallback** trên `bilibili.com` thật (kết hợp unit/integration test cho parser JSON Bilibili). Khuyến nghị kiểm thử thêm 1 video Bilibili có CC sau khi đăng nhập tài khoản thật.
- **YouTube video có duy nhất phụ đề tự động (ASR-only) dài > 30 phút thực tế:** Đã kiểm chứng chuyển video thật và mô phỏng tải 30 phút/10.000 dòng không rò rỉ bộ nhớ; khuyến nghị để chạy thực tế 1 video dài trên máy người dùng nếu muốn đo thêm tương tác giữa YouTube GC và extension trong phiên xem kéo dài.

---

## 9. Kết luận phát hành

- **Chrome E2E thực tế trên Google Chrome 159 headed:** **12/12 PASS** (YouTube, Bilibili, SRT/VTT, Popup/Options sync, tương tác trực tiếp không reload, chuyển giọng US ↔ UK tức thời, `0` duplicate DOM, `0` lỗi console extension).
- **Bộ kiểm thử tự động & ranh giới kiến trúc:** **94/94 PASS**, `0` vi phạm boundary/security.
- **Chất lượng IPA độc lập (350 câu):** **94.0% Correct + Acceptable** (`329/350`), `15/15` rác/ngoại ngữ trả rỗng an toàn, **`0` lỗi trộn giọng US/UK**, **`0` lỗi bịa IPA cho tên riêng/URL/email**.
- **Hiệu năng & bộ nhớ:** Xử lý 10.000 dòng trong `173 ms`, mô phỏng 30 phút cho retained heap delta `-0.06 MB` (không leak).

**Kết luận:** Bản build `dist/` hiện tại **ĐỦ ĐIỀU KIỆN PHÁT HÀNH (GO / READY FOR RELEASE)**.
