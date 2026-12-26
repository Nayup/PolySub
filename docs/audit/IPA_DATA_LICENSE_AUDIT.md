# PolySub – Third-party IPA Dataset License Audit

**Ngày kiểm toán:** 2026-12-18  
**Phiên bản mã nguồn:** PolySub `v2.1.0` (`PolySub-chromium`, nhánh `develop`, commit `8034ba8`)\
**Phạm vi:** `assets/ipa/ipa-en.tsv.gz`, `assets/ipa/ipa-en-gb.tsv.gz`, `THIRD_PARTY_NOTICES.txt`, `LICENSE`, `docs/licenses/*`, `scripts/build-ipa-dict.mjs`, `scripts/build.mjs`, `src/providers/phonetic/*`, `PRIVACY.txt`, `options.html`, `popup.html`, `tests/build-integrity.test.js`.  
**Kết quả tổng thể:** **`BLOCKER`** — **Không** phân phối công khai hoặc thương mại hóa với hai tệp từ điển IPA hiện tại khi chưa khắc phục các mục chặn phát hành ở Mục 10.

> [!CAUTION]
> **Tuyên bố giới hạn (Disclaimer):** Đây là báo cáo kiểm toán kỹ thuật về nguồn gốc dữ liệu và tuân thủ giấy phép mã nguồn mở, **không phải tư vấn pháp lý chính thức**. Những vấn đề phụ thuộc vào quyền tài phán (ví dụ: ranh giới *aggregate* vs *derivative* của GPL-3.0 đối với tệp dữ liệu, quyền cơ sở dữ liệu *sui generis* của EU đối với CC BY-SA 4.0) được đánh dấu **`UNKNOWN / Cần luật sư IP xác nhận`** thay vì tự kết luận.

> [!NOTE]
> **Lưu ý tên tệp:** Tên tệp trong yêu cầu gốc có ký tự `А` Cyrillic (`U+0410`) trong `IPА_DATA_LICENSE_AUDIT.md`. Báo cáo này được lưu bằng ký tự ASCII chuẩn `docs/audit/IPA_DATA_LICENSE_AUDIT.md` để tránh lỗi trên Git, CI và công cụ dòng lệnh. Không có tệp dữ liệu hay mã nguồn nào bị sửa đổi hoặc xóa trong quá trình kiểm toán.

---

## 1. Tóm tắt kết quả phân loại

| Hạng mục / Thành phần | Mức độ | Lý do ngắn gọn |
|---|---|---|
| **`assets/ipa/ipa-en-gb.tsv.gz`** (UK IPA) | **`BLOCKER`** | Xuất phát từ `ipacards` (**GPL-3.0**) sinh bởi `espeak` (**GPL-3.0**), kết hợp **`SUBTLEX-UK.txt`** (dữ liệu học thuật, không mặc định cho phép thương mại), `Wiktionary` (CC BY-SA), và lọc bằng `FrequencyWords` (**CC BY-SA 4.0**). Thiếu nghĩa vụ GPL-3.0 §5/§6. |
| **`assets/ipa/ipa-en.tsv.gz`** (US IPA) | **`BLOCKER`** *(thương mại)* / **`WARNING`** *(nội bộ)* | Phần phiên âm gốc từ CMUdict (**BSD-2-Clause**) qua `cmudict-ipa` (**MIT**) và `syllabify` (**MIT**), nhưng bị **lọc bằng `FrequencyWords` (CC BY-SA 4.0)** (nguồn `OpenSubtitles2018` — điều khoản thương mại không rõ). Thiếu ghi công bản quyền `Lingliang Zhang` và `Kyle Gorman`. |
| **`THIRD_PARTY_NOTICES.txt` & khả năng tiếp cận UI** | **`BLOCKER`** | Đã đóng gói bản văn 4 giấy phép trong `dist/licenses/`, nhưng **không có liên kết từ `options.html` hay `popup.html`**; thiếu thông báo bản quyền MIT cho `cmudict-ipa` và `syllabify`, thiếu ghi chú `eSpeak`/`SUBTLEX-UK`/`Wiktionary`, thiếu ngày sửa đổi và **Corresponding Source** theo GPL-3.0 §6. |
| **Runtime OOV `api.dictionaryapi.dev`** (`ipa-dict-loader.js:116`) | **`WARNING`** | Dữ liệu nền lấy từ **Wiktionary (CC BY-SA 3.0/4.0)** nhưng chưa được ghi công trong UI hay `THIRD_PARTY_NOTICES.txt` (mới nhắc trong `PRIVACY.txt:16`). |
| **`CORE_EN_LEXICON` & `CORE_EN_GB_LEXICON`** (`ipa-en-context.js:5-83`) | **`WARNING`** (`UNKNOWN`) | Khoảng ~250 mục IPA nhúng cứng trong mã nguồn chưa ghi rõ nguồn gốc biên soạn (tự viết hay trích từ `ipa-dict`). |
| **Khả năng tái tạo (Reproducibility)** | **`PASS`** | Lệnh `node scripts/build-ipa-dict.mjs --verify` khớp từng byte sau giải nén cho cả 2 tệp (đã chạy trực tiếp ngày 2026-12-18). |
| **Kiểm tra đóng gói `dist/licenses/`** | **`PASS`** | `cmudict.txt` khớp hoàn toàn bản `cmusphinx/cmudict/master/LICENSE` (1.754 B); `GPL-3.0.txt` (35.147 B), `CC-BY-SA-4.0.txt` (18.375 B), `ipa-dict-MIT.txt` (1.073 B) đều là toàn văn. |

---

## 2. Xác minh nguồn gốc thực tế (Source Provenance) *(Câu hỏi 1)*

### 2.1. Bằng chứng định danh 2 tệp trong repository

Đã đo trực tiếp từ `assets/ipa/*.tsv.gz` và đối chiếu bằng lệnh chỉ đọc `node scripts/build-ipa-dict.mjs --verify`:

| Thuộc tính | `assets/ipa/ipa-en.tsv.gz` | `assets/ipa/ipa-en-gb.tsv.gz` |
|---|---|---|
| Số mục (dòng TSV) | `39.809` | `30.869` |
| Kích thước nén (`.tsv.gz`) | `267.790` bytes (~261,5 KB) | `206.832` bytes (~202,0 KB) |
| Kích thước giải nén (`.tsv`) | `810.016` bytes (~791,0 KB) | `657.003` bytes (~641,6 KB) |
| SHA-256 (`.tsv.gz`) | `0171e4be07217119c05daba0045dbe5b8a7e477ed4d5995ee4b15ebdd7758f76` | `f48935f3afabd093f6304dcdffc8b3fad5b83d8b8ed14c1b28508084b626c057` |
| SHA-256 (`.tsv` giải nén) | `73551f5f322de921b29706fdcf0868c7469f2ae4f5175b7ccce8857eeae9f6a2` | `e2c6474e92486f5cfd23585217799809971bb51b52d4a31d68c2d70f438af301` |
| `--verify` (2026-12-18) | **Khớp từng byte** | **Khớp từng byte** |
| Commit thêm vào repo | `9e2e850` (ghim SHA đầu vào ở `56796b4`) | `9e2e850` (ghim SHA đầu vào ở `56796b4`) |

### 2.2. Chuỗi nguồn gốc (Upstream Provenance Chain)

```text
[1] assets/ipa/ipa-en.tsv.gz
 ├── Đầu vào IPA: open-dict-data/ipa-dict @ 972cd67d.../data/en_US.txt (SHA: 2af6f154...)
 │    ├── lingz/cmudict-ipa (LICENSE: MIT, Copyright (c) 2016 Lingliang Zhang)
 │    │    └── cmudict.dict (từ cmusphinx/cmudict — LICENSE: BSD-2-Clause, CMU 1993-2015)
 │    │        [LƯU Ý: repo lingz/cmudict-ipa KHÔNG kèm tệp LICENSE của CMUdict]
 │    ├── kylebgorman/syllabify (LICENSE: MIT trong syllabify.py, Copyright (c) 2012-2013 Kyle Gorman)
 │    └── Chỉnh sửa trực tiếp trong ipa-dict (ví dụ commit 44accfb ngày 2025-03-06: "en_US - fix ipa")
 └── Đầu vào lọc từ: hermitdave/FrequencyWords @ 525f9b56.../content/2018/en/en_50k.txt (SHA: 5351ff40...)
      ├── Code: MIT (Copyright (c) 2016 Hermit Dave)
      └── Content (README.md): CC-by-sa-4.0
           └── OPUS OpenSubtitles 2018 (phụ đề cộng đồng từ phim/TV — điều khoản thương mại KHÔNG rõ)

[2] assets/ipa/ipa-en-gb.tsv.gz
 ├── Đầu vào IPA: open-dict-data/ipa-dict @ 972cd67d.../data/en_UK.txt (SHA: 221394ca...)
 │    └── melissaboiko/ipacards (LICENSE: GPL-3.0, tác giả Leonardo/Melissa Boiko)
 │         ├── Phiên âm IPA: gọi trực tiếp `espeak -q --ipa=2 -v en-uk-rp` (GPL-3.0)
 │         │   [Xác nhận từ melissaboiko/ipacards/bin/add-ipa-to-freq.py:24-29]
 │         ├── Tần suất từ: `data/SUBTLEX-UK.txt` (18,2 MB) — dữ liệu nghiên cứu học thuật
 │         │   (van Heuven et al., 2014; KHÔNG mặc định cấp phép thương mại)
 │         ├── Danh sách từ: `british-english-large` (wordlist.sourceforge.org / SCOWL — permissive)
 │         └── Loại trừ heteronym: danh sách John Higgins, Jon Vahsholtz, Wiktionary (CC BY-SA), The Briticiser
 │         [Lưu ý: Google Translate / Awesome TTS trong CREDITS chỉ dùng cho audio Anki, không cho IPA]
 └── Đầu vào lọc từ: hermitdave/FrequencyWords @ 525f9b56.../content/2018/en/en_50k.txt (CC BY-SA 4.0)
```

### 2.3. Xác minh chi tiết từng giấy phép thượng nguồn

| Dự án / Nguồn | Bằng chứng trực tiếp đã kiểm tra | Giấy phép thực tế | Trạng thái xác minh |
|---|---|---|---|
| `open-dict-data/ipa-dict` | `LICENSE` (1.073 B) & `README.md` (`## Credits`, `## License`) tại commit `972cd67d` | MIT cho kho chứa; **mỗi bộ dữ liệu bên thứ ba giữ nguyên giấy phép gốc** | Đã xác minh |
| `lingz/cmudict-ipa` | `LICENSE` (1.082 B) & cây thư mục (`cmudict.dict`, `mapper.py`, `arpa-ipa.map`) | **MIT** (`Copyright (c) 2016 Lingliang Zhang`), nhưng bao gồm `cmudict.dict` mà không kèm giấy phép CMUdict | Đã xác minh (thiếu notice thượng nguồn ở repo gốc) |
| `cmusphinx/cmudict` | `LICENSE` (1.754 B), khớp byte-for-byte với `docs/licenses/cmudict.txt` | **BSD-2-Clause** (`Copyright (C) 1993-2015 Carnegie Mellon University`). Có câu: *"The contents of this file are deemed to be source code."* | Đã xác minh |
| `kylebgorman/syllabify` | Header `syllabify.py` | **MIT** (`Copyright (c) 2012-2013 Kyle Gorman`) | Đã xác minh |
| `melissaboiko/ipacards` | `LICENSE` (35.147 B), `CREDITS`, `README.md`, `deck_description.md`, `bin/add-ipa-to-freq.py`, `data/SUBTLEX-UK.txt` | **GPL-3.0** cho repo/kịch bản; đầu ra sinh từ `espeak` (GPL-3.0) + trộn `SUBTLEX-UK` + `Wiktionary` + 2 danh sách web không rõ giấy phép | Đã xác minh (phát hiện rủi ro nghiêm trọng) |
| `eSpeak` | Gọi tại `add-ipa-to-freq.py:24` | **GPL-3.0** | Đã xác minh |
| `SUBTLEX-UK` | `data/SUBTLEX-UK.txt` trong `ipacards` | Miễn phí cho **nghiên cứu học thuật**; thương mại cần xin phép tác giả | **`UNKNOWN`** *(chưa có văn bản cấp phép cho PolySub)* |
| `hermitdave/FrequencyWords` | `LICENSE` (1.068 B) & `README.md` (913 B) tại commit `525f9b56` | **Dual-scope:** Code = **MIT**; Content (`en_50k.txt`) = **CC BY-SA 4.0** | Đã xác minh |
| `OPUS OpenSubtitles 2018` | `README.md` của `FrequencyWords` & trang OPUS | Không cấp giấy phép bản quyền phụ đề gốc (thuộc chủ sở hữu phim/TV); OPUS miễn trừ & yêu cầu ghi công | **`UNKNOWN`** *(rủi ro quyền dữ liệu gốc)* |
| `api.dictionaryapi.dev` *(phát hiện thêm)* | `src/providers/phonetic/ipa-dict-loader.js:116` | Nguồn dữ liệu từ **Wiktionary (CC BY-SA 3.0/4.0)** | Đã xác minh |

---

## 3. Dữ liệu có bị chỉnh sửa, tổng hợp hay biến đổi không? *(Câu hỏi 2)*

**CÓ.** Theo `scripts/build-ipa-dict.mjs`, cả hai tệp đóng gói đều là **sản phẩm đã lọc, biến đổi và tổng hợp** (không phải bản sao nguyên trạng):

- **Đối với `ipa-en.tsv.gz`:**
  1. Đọc toàn bộ `en_US.txt` (~134k mục) và chỉ chọn **1 biến thể** qua hàm chấm điểm `pickBestUsVariant()` (dòng 38–73): phạt `/hw/` cổ ở từ bắt đầu bằng `wh-`, ưu tiên giữ `-d`/`-t`/`-nt-`.
  2. Chuẩn hóa ký tự IPA trong `normalizeLearnerEnIpa()` (dòng 16–34): `ɹ→r`, `ɫ→l`, `ɝ→ɜr`, `ɚ→ər`, xóa dấu trọng âm chính `ˈ` ở từ 1 âm tiết. *(Lưu ý lỗi nhỏ ở dòng 26: `.replace(/ɡ/g, "ɡ")` đang thay ký tự IPA `ɡ` bằng chính nó thay vì ASCII `g`.)*
  3. Ghi đè thủ công: `hw→w` và `youtube`: `ˈjutˌjub` → `ˈjuˌtub` (dòng 69–71).
  4. **Lọc tập từ vựng (tổng hợp liên nguồn):** Chỉ giữ các từ xuất hiện trong `FrequencyWords/en_50k.txt` (bỏ số đếm tần suất và bỏ thứ tự gốc), cộng thêm 55 từ trong `ESSENTIAL_EXTRAS` (dòng 76–85).
  5. Sắp xếp theo thứ tự bảng chữ cái và nén gzip level 9.

- **Đối với `ipa-en-gb.tsv.gz`:**
  1. Đọc `en_UK.txt`, chỉ lấy biến thể đầu tiên.
  2. Chuẩn hóa ký tự trong `normalizeLearnerUkIpa()` (dòng 115–129): `ɹ→r`, `ɫ→l`, `ɐ→ə`, `g→ɡ`, xóa `ˈ` ở từ 1 âm tiết.
  3. Dịch chuyển dấu trọng âm (`ˈ`, `ˌ`) từ trước nguyên âm sang đầu âm tiết hợp lệ bằng `shiftPreVocalicStressToOnset()` (dòng 96–113).
  4. Lọc bằng `FrequencyWords/en_50k.txt` (bỏ tần suất/thứ tự gốc).
  5. **Chèn thêm ~60 mục IPA viết tay** từ `ESSENTIAL_UK_EXTRAS` (dòng 132–165: `no`, `yes`, `the`, contractions, `youtube`).
  6. Sắp xếp theo bảng chữ cái và nén gzip level 9.

---

## 4. Nghĩa vụ giấy phép khi phân phối Chrome Extension thương mại *(Câu hỏi 3)*

Khi phân phối gói `.zip`/`.crx` trên Chrome Web Store (dù bán gói Pro hay phát hành Freemium):

| Giấy phép | Nghĩa vụ bắt buộc khi phân phối | Cho phép thương mại? |
|---|---|---|
| **MIT** (`ipa-dict`, `cmudict-ipa`, `syllabify`) | Giữ nguyên thông báo bản quyền (`Copyright (c) ...`) và toàn văn giấy phép trong tất cả bản sao hoặc phần đáng kể. | Có |
| **BSD-2-Clause** (`cmudict`) | Giữ nguyên thông báo bản quyền, danh sách điều kiện và miễn trừ trách nhiệm trong tệp/tài liệu đi kèm phân phối (§1–§2). Không dùng tên CMU để quảng bá. | Có |
| **CC BY-SA 4.0** (`FrequencyWords`, `Wiktionary` OOV) | **Attribution (§3(a)):** Ghi rõ tên tác giả, thông báo bản quyền, thông báo giấy phép, miễn trừ bảo hành, URI nguồn gốc, và **nêu rõ đã có thay đổi gì**.<br>**ShareAlike (§3(b)):** Nếu tạo *Adapted Material* và chia sẻ, phải phát hành phần *Adapted Material* đó dưới **CC BY-SA 4.0** hoặc giấy phép tương thích.<br>**Không áp DRM/TPM (§2(a)(5)(B)):** Không đặt biện pháp kỹ thuật ngăn người nhận thực hiện quyền của giấy phép. | Có |
| **GPL-3.0** (`ipacards`, `espeak`) | **Modified source (§5(a)-(c)):** Gắn thông báo nổi bật rằng tệp đã bị sửa đổi **kèm ngày tháng liên quan**; giữ nguyên bản quyền; phát hành toàn bộ tác phẩm sửa đổi dưới **GPL-3.0**.<br>**Corresponding Source (§6):** Kèm theo **toàn bộ mã nguồn tương ứng** (kể cả tệp đầu vào, `scripts/build-ipa-dict.mjs`, hướng dẫn build) cùng bản phân phối, hoặc cung cấp đường dẫn tải/văn bản cam kết cung cấp trong ít nhất 3 năm.<br>**Không áp đặt hạn chế bổ sung (§10)** và **anti-tivoization/DRM (§3)**. | Có *(nhưng phải mở nguồn & tuân thủ copyleft)* |
| **SUBTLEX-UK** *(nằm trong `ipacards`)* | Chỉ cấp phép miễn phí cho nghiên cứu học thuật. | **`UNKNOWN` — Rủi ro cao không được phép** |

---

## 5. GPL-3.0 có ảnh hưởng đến code PolySub hay chỉ phần dữ liệu? *(Câu hỏi 4)*

### 5.1. Cách mã nguồn PolySub tương tác với `ipa-en-gb.tsv.gz`

Kiểm tra `src/providers/phonetic/ipa-dict-loader.js:85-90` và `scripts/build.mjs:77-87`:
- Hai tệp `.tsv.gz` được copy riêng vào `dist/data/` (không nhúng/biên dịch tĩnh vào 5 bundle JS).
- Lúc chạy, `background.js` gọi `fetch(api.runtime.getURL("data/ipa-en-gb.tsv.gz"))`, giải nén gzip bằng `DecompressionStream`, và phân tích chuỗi TSV thành `Map<string, string>` để tra cứu.
- Nếu xóa tệp `ipa-en-gb.tsv.gz`, `ipa-en-provider.js:53-60` tự động fallback sang `en-US` (extension vẫn hoạt động bình thường).

### 5.2. Phân tích phạm vi ảnh hưởng

1. **Đối với bản thân tệp `ipa-en-gb.tsv.gz`:** **Chắc chắn bị ràng buộc** bởi GPL-3.0 (với tư cách bản sửa đổi từ `ipacards` / đầu ra `espeak`), bất kể có tách file khỏi JS hay không. Bạn không thể phát hành `ipa-en-gb.tsv.gz` dưới giấy phép độc quyền hoặc MIT.
2. **Đối với mã nguồn JS của PolySub:**
   - *Lập luận "Aggregate" (GPL-3.0 §5):* Vì tệp TSV là bảng dữ liệu thụ động, được nạp động qua `fetch`, có thể thay thế/gỡ bỏ độc lập và không chia sẻ cấu trúc dữ liệu nội bộ mức code (linking), tồn tại lập luận kỹ thuật rằng gói `.zip` chỉ là một **tập hợp (*mere aggregate*)** — khi đó GPL-3.0 **chỉ** áp dụng lên `ipa-en-gb.tsv.gz` và **không** lan sang mã nguồn JS của PolySub.
   - *Rủi ro pháp lý:* Việc áp dụng GPL-3.0 cho **dữ liệu** (đặc biệt khi một extension được đóng gói và bán/phân phối như một sản phẩm thống nhất, phụ thuộc vào cấu trúc dữ liệu đó cho tính năng UK IPA) là vùng xám pháp lý, chưa có án lệ thống nhất tại mọi quốc gia. Nếu bị coi là *combined work*, toàn bộ mã nguồn JS của PolySub sẽ phải phát hành dưới GPL-3.0.
   - **Kết luận cho câu hỏi 4:** **`UNKNOWN` ở mức độ khẳng định pháp lý tuyệt đối** (cần luật sư IP xác nhận nếu vẫn muốn giữ tệp GPL-3.0). **Tuy nhiên, giải pháp kỹ thuật an toàn nhất là loại bỏ hoàn toàn `ipa-en-gb.tsv.gz` hiện tại** thay vì dựa vào lập luận *aggregate*.

---

## 6. Phạm vi ShareAlike của CC BY-SA 4.0 đối với dữ liệu đã tổng hợp *(Câu hỏi 5)*

Trong `scripts/build-ipa-dict.mjs`, `FrequencyWords/en_50k.txt` (CC BY-SA 4.0) được dùng **duy nhất làm bộ lọc tập hợp** (`if (fullUs.has(word))`), sau đó **bỏ toàn bộ số đếm tần suất**, **bỏ thứ tự xếp hạng**, và **sắp xếp lại theo bảng chữ cái**.

- **Phạm vi tác động:**
  - Nếu việc chọn lọc ~39.809 / ~30.869 từ dựa trên `en_50k.txt` được coi là tạo ra **Adapted Material** (CC BY-SA 4.0 §1(a)) hoặc trích xuất phần đáng kể theo **Sui Generis Database Rights** tại EU (§1(n), §4), thì **toàn bộ hai tệp `.tsv.gz` đầu ra** sẽ bị ràng buộc ShareAlike: phải phát hành dưới **CC BY-SA 4.0** (hoặc giấy phép tương thích).
  - *Ngược lại*, nếu cơ quan tài phán (ví dụ theo học thuyết *Feist v. Rural* tại Hoa Kỳ) coi danh sách từ vựng đơn thuần không có tính sáng tạo bản quyền thì ShareAlike có thể không kích hoạt.
- **Tương thích một chiều CC BY-SA 4.0 → GPL-3.0:** Từ tháng 10/2015, Creative Commons và FSF công nhận **GPL-3.0 là BY-SA Compatible License theo một chiều**. Nghĩa là tác phẩm pha trộn `CC BY-SA 4.0` + `GPL-3.0` (như `ipa-en-gb.tsv.gz`) có thể phát hành dưới **GPL-3.0**, nhưng **không** được phát hành ngược lại dưới CC BY-SA 4.0 hay MIT.
- **Kết luận cho câu hỏi 5:** **`UNKNOWN` / Rủi ro không cần thiết.** Không có lý do gì phải gánh rủi ro ShareAlike của `FrequencyWords` + tính không rõ ràng của `OpenSubtitles2018` chỉ để lọc bớt kích thước tệp.

---

## 7. Kiểm tra `THIRD_PARTY_NOTICES.txt` *(Câu hỏi 6)*

| Tiêu chí kiểm tra | Kết quả | Chi tiết bằng chứng |
|---|---|---|
| Toàn văn 4 giấy phép được đóng gói trong `dist/licenses/` | **`PASS`** | `scripts/build.mjs:14`, xác nhận bởi `tests/build-integrity.test.js:233-235`. |
| SHA-256 của 2 tệp `.tsv.gz` khớp `THIRD_PARTY_NOTICES.txt` | **`PASS`** | Đã đối chiếu trực tiếp và qua test `A12`. |
| **Người dùng có thể truy cập từ UI (`options.html` / `popup.html`)** | **`FAIL`** | `git grep` xác nhận **không có thẻ `<a>` hay nút nào** trỏ tới `THIRD_PARTY_NOTICES.txt` hoặc `LICENSE` (chỉ có `PRIVACY.txt` tại `options.html:82`). |
| Ghi công & bản quyền MIT của `lingz/cmudict-ipa` | **`FAIL`** | Chỉ ghi URL, **thiếu** `Copyright (c) 2016 Lingliang Zhang` và toàn văn MIT kèm bản quyền đó. |
| Ghi công & bản quyền MIT của `kylebgorman/syllabify` | **`FAIL`** | Chỉ ghi URL, **thiếu** `Copyright (c) 2012-2013 Kyle Gorman`. |
| Ghi công `Hermit Dave` & `OpenSubtitles` & chỉ rõ thay đổi (CC BY-SA 4.0 §3(a)) | **`WARNING`** | Có nêu tên và URL + mô tả sơ lược thay đổi, nhưng thiếu thông báo bản quyền đầy đủ `Copyright (c) 2016 Hermit Dave` và thông báo *không hàm ý sự chứng thực*. |
| Nêu rõ giấy phép áp dụng cho 2 tệp `.tsv.gz` đã sửa đổi & ngày sửa đổi (GPL-3.0 §5(a), §5(c); CC BY-SA §3(b)) | **`FAIL`** | Chưa tuyên bố rõ giấy phép phát hành của từng tệp đầu ra; chưa ghi ngày sửa đổi cụ thể. |
| Cung cấp **Corresponding Source** hoặc cam kết bằng văn bản (GPL-3.0 §6) | **`FAIL`** | `scripts/build-ipa-dict.mjs` **không** nằm trong `dist/`; `THIRD_PARTY_NOTICES.txt` chỉ nói *"The PolySub source includes scripts/build-ipa-dict.mjs"* mà không cung cấp URL tải nguồn hoặc bản sao đi kèm gói `.zip`/`.crx`. |
| Ghi công đầy đủ các nguồn bên trong `ipacards` (`eSpeak`, `SUBTLEX-UK`, `Wiktionary`, `SCOWL`) | **`FAIL`** | Chưa liệt kê `eSpeak` (GPL-3.0) và `SUBTLEX-UK` (điều khoản học thuật). |
| Ghi công runtime `api.dictionaryapi.dev` (Wiktionary CC BY-SA) | **`FAIL`** | Hoàn toàn vắng mặt trong `THIRD_PARTY_NOTICES.txt`. |

---

## 8. Ma trận tương thích giấy phép với MIT License của PolySub *(Câu hỏi 7)*

Repo PolySub hiện sử dụng **MIT License** (`Copyright (c) 2026 PolySub Contributors`).

| Thành phần bên thứ ba | Giấy phép | Kết hợp vào Extension **MIT** (mã nguồn mở) | Kết hợp vào Extension **Độc quyền / Đóng nguồn** (thương mại sau này) |
|---|---|---|---|
| `cmusphinx/cmudict` | BSD-2-Clause | **Tương thích** (giữ notice) | **Tương thích** (giữ notice) |
| `lingz/cmudict-ipa` | MIT *(+ CMUdict BSD-2)* | **Tương thích** (giữ đủ cả 2 notice) | **Tương thích** (giữ đủ cả 2 notice) |
| `kylebgorman/syllabify` | MIT | **Tương thích** (giữ notice) | **Tương thích** (giữ notice) |
| `JoseLlarena/Britfone` *(đề xuất)* | MIT | **Tương thích** (giữ notice) | **Tương thích** (giữ notice) |
| `FrequencyWords` (`en_50k.txt`) | CC BY-SA 4.0 | **Cảnh báo** (file đầu ra có thể phải là CC BY-SA 4.0; giữ tách rời với code MIT) | **Không phù hợp** nếu muốn đóng quyền dữ liệu; cần tuân thủ ShareAlike + attribution |
| `ipacards` / `eSpeak` | GPL-3.0 | MIT tương thích *một chiều* → GPL-3.0 (tác phẩm gộp phải theo GPL-3.0) | **Không tương thích** (trừ khi chứng minh là *mere aggregate* và vẫn phải mở nguồn file dữ liệu) |
| `SUBTLEX-UK` *(trong `ipacards`)* | Học thuật / Không rõ thương mại | **Không tương thích / `BLOCKER`** | **Không tương thích / `BLOCKER`** |
| `OpenSubtitles 2018` *(trong `FrequencyWords`)* | Không rõ thương mại | **`UNKNOWN` / Cảnh báo** | **`UNKNOWN` / Cảnh báo** |

> **Lưu ý về thương mại hóa:** Trong tài liệu [SYSTEM_ARCHITECTURE_SPEC.md](../architecture/SYSTEM_ARCHITECTURE_SPEC.md), nếu bạn định giữ extension hoặc backend ở dạng đóng nguồn để thương mại hóa, việc dùng bộ dữ liệu **BSD-2-Clause / MIT / Public Domain** là bắt buộc để không xung đột với GPL-3.0 hoặc CC BY-SA 4.0.

---

## 9. Đề xuất nguồn dữ liệu thay thế phù hợp thương mại *(Câu hỏi 8)*

### 9.1. So sánh các lựa chọn

| Nhu cầu | Nguồn thay thế đề xuất | Giấy phép | Quy mô & kích thước thực đo | Đánh giá & lưu ý |
|---|---|---|---|---|
| **US English IPA (`en-US`)** *(Khuyến nghị số 1)* | **`cmusphinx/cmudict`** (`cmudict.dict`) **trực tiếp**, tự chuyển ARPABET → IPA trong `scripts/build-ipa-dict.mjs` | **BSD-2-Clause** | **135.166 dòng** (raw ~3,62 MB, gzip gốc **~918 KB**; sau khi gộp 1 biến thể/từ ước tính ~600–700 KB) | **Sạch nhất.** Loại bỏ trung gian `ipa-dict` và `cmudict-ipa`. Tự giữ dấu trọng âm `0/1/2` của CMUdict (kèm `syllabify` MIT nếu muốn đẩy trọng âm lên đầu âm tiết). **Không cần `FrequencyWords`!** |
| **US English IPA** *(Tùy chọn phụ)* | **Moby Pronunciator II** (Grady Ward) | **Public Domain** | ~177.000 mục | Cần viết bộ chuyển đổi từ định dạng ASCII riêng sang IPA; chất lượng chuẩn hóa kém hiện đại hơn CMUdict. |
| **UK English IPA (`en-GB`)** *(Khuyến nghị số 1)* | **`JoseLlarena/Britfone`** (`britfone.main.3.0.1.csv`) | **MIT** | **16.205 dòng** (raw **~367 KB**, gzip ước tính ~100 KB) | **Sạch và đúng định dạng IPA RP/SSB**, đã có sẵn dấu trọng âm `ˈ`/`ˌ` và có thể tái sử dụng trực tiếp `shiftPreVocalicStressToOnset()`. Kết hợp với quy tắc chia hình thái `-s/-ed/-ing/'s` có sẵn trong `ipa-en-context.js` sẽ phủ rộng hơn 16k từ rất nhiều. *(Lưu ý: cần kiểm tra thêm tuyên bố sử dụng danh sách từ BNC/Google Web Corpus trong README của Britfone ở bước thẩm định cuối.)* |
| **UK English IPA** *(Tùy chọn mở rộng)* | **Từ điển thương mại có trả phí** (Oxford / Cambridge / Acapela / Unisyn commercial) | Thương mại | 50.000–150.000+ mục | Chi phí cao, chỉ nên cân nhắc khi sản phẩm có doanh thu ổn định và cần độ phủ UK > 16k từ gốc. |
| **UK/US IPA** *(Cần kiểm tra thêm)* | `hexgrad/misaki` (`gb_gold.json` / `us_gold.json`) | Apache-2.0 *(kho chứa)* | Chưa đo | **`UNKNOWN` về nguồn gốc dữ liệu bên trong** — cần kiểm toán kỹ trước khi dùng (tránh rơi lại vào bẫy nguồn Wiktionary/eSpeak như `ipa-dict`). |
| **Lọc tần suất (nếu muốn giữ tệp US nhỏ hơn)** | **Không lọc** (gửi đủ CMUdict) hoặc dùng **SCOWL** (`wordlist.sourceforge.net`) | BSD/MIT-like | ~50.000–100.000 từ | Tránh `wordfreq` (dữ liệu CC BY-SA 4.0) và tránh `FrequencyWords` (CC BY-SA 4.0 + OpenSubtitles). |
| **Runtime OOV** | Tắt `api.dictionaryapi.dev` (hoặc hiển thị ghi công Wiktionary CC BY-SA) | Wiktionary (CC BY-SA) | Online | Khi dùng đủ 135k từ CMUdict + quy tắc hình thái + G2P, nhu cầu gọi online OOV giảm mạnh; tắt hẳn sẽ xóa luôn rủi ro ghi công Wiktionary. |

*(Lưu ý: **Không** dùng **BEEP** hoặc **Wiktionary/kaikki.org** nếu muốn tránh giấy phép phi thương mại hoặc ShareAlike.)*

### 9.2. Lộ trình khắc phục đề xuất (Recommended Remediation)

1. **Bước 1 (Thay thế nguồn US):** Sửa `scripts/build-ipa-dict.mjs` tải trực tiếp `cmusphinx/cmudict` (ghim commit SHA + SHA-256), bỏ `FrequencyWords` và `ipa-dict`, tự chuyển ARPABET → IPA (và sửa luôn bug dòng 26 `.replace(/ɡ/g, "ɡ")`).
2. **Bước 2 (Thay thế nguồn UK):** Thay `ipa-dict/en_UK.txt` bằng `JoseLlarena/Britfone` (ghim commit SHA + SHA-256), chạy lại `npm test` và `tests/e2e/` để xác nhận chất lượng phiên âm UK (từ nào thiếu sẽ tự fallback sang quy tắc hình thái / G2P / `en-US` batch).
3. **Bước 3 (Rà soát `api.dictionaryapi.dev` & `CORE_EN_LEXICON`):** Quyết định tắt `lookupOnlineOovEn` hoặc bổ sung ghi công Wiktionary CC BY-SA rõ ràng; xác nhận nguồn gốc ~250 mục trong `ipa-en-context.js:5-83` và ghi chú vào đầu file.
4. **Bước 4 (Cập nhật pháp lý & UI):**
   - Cập nhật `THIRD_PARTY_NOTICES.txt` chỉ còn `CMUdict` (BSD-2-Clause), `Britfone` (MIT), và `syllabify` (MIT, nếu còn dùng); gỡ `GPL-3.0.txt` và `CC-BY-SA-4.0.txt` sau khi đã xóa sạch dữ liệu liên quan.
   - Thêm liên kết dễ thấy tới `THIRD_PARTY_NOTICES.txt` và `LICENSE` ngay cạnh `PRIVACY.txt` trong `options.html` (và đồng bộ i18n `vi`, `en`, `zh`).

---

## 10. Danh sách Release Blockers

Không phát hành lên Chrome Web Store hoặc bán gói Pro cho đến khi đóng toàn bộ 4 mục sau:

- [ ] **BLOCKER-1:** Gỡ bỏ/thay thế `assets/ipa/ipa-en-gb.tsv.gz` (chứa dữ liệu từ `ipacards` GPL-3.0, `espeak` GPL-3.0 và `SUBTLEX-UK` học thuật).
- [ ] **BLOCKER-2:** Gỡ bỏ sự phụ thuộc vào `hermitdave/FrequencyWords` (`en_50k.txt`, CC BY-SA 4.0 / `OpenSubtitles2018`) khỏi pipeline tạo `ipa-en.tsv.gz` (và `ipa-en-gb.tsv.gz`).
- [ ] **BLOCKER-3:** Bổ sung đầy đủ thông báo bản quyền còn thiếu và gắn **liên kết trực tiếp** đến `THIRD_PARTY_NOTICES.txt` / `LICENSE` trong giao diện `options.html`.
- [ ] **BLOCKER-4:** Xác nhận hoặc tắt nguồn runtime `api.dictionaryapi.dev` (Wiktionary CC BY-SA) và xác minh nguồn gốc `CORE_EN_LEXICON` / `CORE_EN_GB_LEXICON` trong `src/providers/phonetic/ipa-en-context.js`.

---

## 11. Bằng chứng & Tài liệu đã kiểm tra (Evidence Links)

### Tệp nội bộ repository
- [scripts/build-ipa-dict.mjs](../../scripts/build-ipa-dict.mjs)
- [scripts/build.mjs](../../scripts/build.mjs)
- [THIRD_PARTY_NOTICES.txt](../../THIRD_PARTY_NOTICES.txt)
- [LICENSE](../../LICENSE)
- [PRIVACY.txt](../../PRIVACY.txt)
- [docs/licenses/cmudict.txt](../licenses/cmudict.txt)
- [docs/licenses/ipa-dict-MIT.txt](../licenses/ipa-dict-MIT.txt)
- [docs/licenses/GPL-3.0.txt](../licenses/GPL-3.0.txt)
- [docs/licenses/CC-BY-SA-4.0.txt](../licenses/CC-BY-SA-4.0.txt)
- [src/providers/phonetic/ipa-dict-loader.js](../../src/providers/phonetic/ipa-dict-loader.js)
- [src/providers/phonetic/ipa-en-provider.js](../../src/providers/phonetic/ipa-en-provider.js)
- [src/providers/phonetic/ipa-en-context.js](../../src/providers/phonetic/ipa-en-context.js)
- [tests/build-integrity.test.js](../../tests/build-integrity.test.js)

### Nguồn thượng nguồn đã truy xuất trực tiếp (2026-12-18)
- `open-dict-data/ipa-dict` (`972cd67d`): https://github.com/open-dict-data/ipa-dict/tree/972cd67dd5f96bc5660e28070cde26e3928abcd7
- `lingz/cmudict-ipa` (`LICENSE`, `mapper.py`, `cmudict.dict`): https://github.com/lingz/cmudict-ipa
- `cmusphinx/cmudict` (`LICENSE`): https://github.com/cmusphinx/cmudict/blob/master/LICENSE
- `kylebgorman/syllabify` (`syllabify.py`): https://github.com/kylebgorman/syllabify/blob/master/syllabify.py
- `melissaboiko/ipacards` (`LICENSE`, `CREDITS`, `bin/add-ipa-to-freq.py`, `data/SUBTLEX-UK.txt`, `deck_description.md`): https://github.com/melissaboiko/ipacards
- `hermitdave/FrequencyWords` (`525f9b56`, `LICENSE`, `README.md`): https://github.com/hermitdave/FrequencyWords/tree/525f9b560de45753a5ea01069454e72e9aa541c6
- `JoseLlarena/Britfone` (`LICENSE.txt`, `README.md`, `britfone.main.3.0.1.csv`): https://github.com/JoseLlarena/Britfone
