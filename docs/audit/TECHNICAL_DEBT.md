# Sổ phát hiện và nợ kỹ thuật PolySub

17/12/2026 · `develop@9e2e850` · [Báo cáo](FULL_PROJECT_AUDIT.md) · [Kiến trúc](ARCHITECTURE_MAP.md) · [Lộ trình và tiêu chí nghiệm thu](IMPROVEMENT_ROADMAP.md)

Mỗi mã là một hạng mục có thể giao việc. 30 hạng mục gồm 1 P0, 14 P1, 14 P2 và 1 P3. Ưu tiên xét hậu quả khi giữ nguyên. Rủi ro sửa xét khả năng gây hồi quy khi triển khai. Các hạng mục công bố và giấy phép là điều kiện chuẩn bị phát hành, không phải kết luận pháp lý.

| Ký hiệu | Cách đọc |
|---|---|
| C | Tái hiện trên Chromium 148 headless, profile tạm, bundle production, trang và dịch vụ giả lập. |
| N | Probe Node riêng trên module thực, dữ liệu tổng hợp, mock theo mô tả. |
| S | Suy ra từ nhánh code. Không khẳng định đã quan sát trên dịch vụ thật. |
| Đ | Có đối chiếu tài liệu bên ngoài, liên kết trong từng mục. |
| S / M / L ở ước lượng | Nhỏ khoảng 0,5–1 ngày, vừa 2–4 ngày, lớn 5–10 ngày công gồm kiểm tra hồi quy trực tiếp. Đánh giá sơ bộ, không cộng cơ học các phần dùng chung hoặc thời gian chờ bên ngoài. |

> Bản ghi tại thời điểm kiểm toán. Xem [tiến độ sửa và kết quả kiểm thử sau kiểm toán](IMPROVEMENT_ROADMAP.md#tiến-độ-trên-develop).

## P0 · Ngăn mất dữ liệu

<a id="a01"></a>

### A01 · P0 · Khôi phục có thể xóa toàn bộ từ đã lưu

**Vị trí**  `src/features/options/backup-tab.js:8-31` · `src/core/backup.js:24-49,70-98` · `src/platform/storage-coordinator.js:244-250`

- **Bằng chứng (C + N)**  Trong profile tạm có một từ, nhập `{"ltSavedWords":[{}]}` qua Options. Số từ đã lưu giảm từ 1 xuống 0 và toast báo “Đã lưu cài đặt!”. Export khi có offset +500 ms cũng không ghi `ltLyricsOffsets`.
- **Tác động**  Mất dữ liệu học tập ngay cả khi file không cung cấp một từ hợp lệ. Bản sao xuất ra không phục hồi đầy đủ offset.
- **Nguyên nhân**  Validator lọc hết dòng rồi vẫn chấp nhận mảng rỗng. Import thay nguyên khóa, không báo số bị loại. Với nhóm settings thiếu trường, merge bổ sung mặc định trước khi ghi. Export chỉ lấy ba nhóm.
- **Đề xuất**  Kiểm tra toàn file trước khi ghi, phân biệt khóa thiếu, rỗng chủ ý và toàn dòng lỗi. Cho xem số thêm/thay/xóa, giữ bản phục hồi và xác nhận thay thế. Xuất cả offset. Mặc định giữ trường bí mật hiện có khi file không chứa chúng.
- **Ước lượng L · Rủi ro sửa cao**  Nhập file cũ và backup không kèm khóa phải bảo toàn dữ liệu ngoài phạm vi chọn.

## P1 · Chức năng chính và điều kiện phát hành

<a id="a02"></a>

### A02 · P1 · Tắt PolySub vẫn phát sinh yêu cầu dịch

**Vị trí**  `src/entries/content.js:158-194,396-425` · `src/adapters/youtube/content-adapter.js:121-145` · `src/features/translation/batch-orchestrator.js:14-40` · `src/features/asr/whisper-capturer.js:96-103,179-185`

- **Bằng chứng (C + N + S)**  Tắt, chờ `GET_STATE.enabled=false`, đưa 8 cue mới chưa có cache. Chromium ghi nhận hai POST giả lập, nhóm 5 và 3 câu. Với cấu hình chỉ hiện gốc, probe Node vẫn gọi dịch. Nhánh tắt cũng không gọi `whisper.stop()`.
- **Tác động**  Người dùng có thể tiếp tục phát sinh lưu lượng, phí và gửi nội dung sau khi tưởng đã dừng. ASR tiếp tục là suy luận từ code, chưa đo luồng ghi thật.
- **Nguyên nhân**  Cờ enabled chủ yếu điều khiển hiển thị. Adapter, lệnh dịch, capture và bộ hẹn giờ có vòng đời riêng. Cấu hình ban đầu còn được nạp bất đồng bộ.
- **Đề xuất**  Dùng một quyết định cho phép xử lý trước khi bắt đầu và sau mỗi lần chờ. Khi tắt, vô hiệu lượt đang chạy, dừng ghi và timer, khôi phục phụ đề gốc. Chờ cấu hình trước khi tự gửi. Làm rõ khi nào chế độ chỉ gốc vẫn được phép dịch để xuất.
- **Ước lượng L · Rủi ro sửa cao**  Kiểm tra bật lại, giá trị OFF đã lưu, nhiều tab và xuất theo yêu cầu riêng.

<a id="a03"></a>

### A03 · P1 · Một thao tác từ popup được thực thi hai lần

**Vị trí**  `src/entries/popup.js:122-141,218-235,264-274` · `src/entries/content.js:318-329,352-386`

- **Bằng chứng (C)**  Trong hai lượt mở profile mới, popup nổi với một video ở cue 0. Một click Next tới cue 2, khoảng 6,3 s. Play/Pause khi video đang chạy vẫn để video phát. Prev từ 2 trở về 0.
- **Tác động**  Điều hướng sai, học lặp và pause khó dùng. Các lệnh không trả dữ liệu khác cũng đi qua cùng đường gửi.
- **Nguyên nhân**  Popup thử frame 0 rồi phát tới mọi frame khi phản hồi rỗng. Nhiều handler đã tác động lên video nhưng chỉ return false, không gửi xác nhận.
- **Đề xuất**  Tìm frame khi kết nối bằng thao tác đọc. Lưu cặp tab/frame, gửi lệnh thay đổi đúng một lần, trả xác nhận rõ. Khi frame mất, kết nối lại có kiểm soát. Ưu tiên đặt trạng thái đích thay cho đảo trạng thái.
- **Ước lượng M · Rủi ro sửa cao**  Kiểm thử tab thường, pop-out, embed và nhiều player. Không để thao tác tìm frame tự điều khiển video.

<a id="a04"></a>

### A04 · P1 · Track mới bị phản hồi cũ hoặc tùy chọn gộp câu ghi đè

**Vị trí**  `src/features/overlay/content-store.js:123-145` · `src/adapters/youtube/content-adapter.js:75-161` · `src/adapters/bilibili/content-adapter.js:184-254` · `src/features/overlay/lyrics-controller.js:54-126` · `src/entries/content.js:331-347`

- **Bằng chứng (C + N)**  YT → SRT → tắt merge, snapshot trở về `Original 0.`. Nạp SRT lần nữa, timedtext cùng video đến muộn thay bằng `Late 0.`. Trong Node, trả lyrics A khi đã ở video B làm B chứa `Song A`. Chọn Bilibili zh rồi en, trả en trước zh, kết quả cuối là zh.
- **Tác động**  Sai nội dung, ngôn ngữ, bản dịch và file xuất. Dữ liệu người dùng vừa nạp biến mất khỏi phiên hiện tại.
- **Nguyên nhân**  `setSubtitles` giữ rawJson3 nếu thiếu tham số. Không có định danh cho lần chọn nguồn. ID video hoặc kiểm tra danh sách rỗng không phân biệt được yêu cầu cùng video. Đổi nguồn có thể dừng lượt cũ trước khi nguồn mới hợp lệ.
- **Đề xuất**  Đưa việc thay track qua một hàm duy nhất có video, nguồn, track và số thứ tự yêu cầu. Kiểm tra sau mỗi await, xóa metadata không còn phù hợp, ưu tiên lựa chọn thủ công tới khi đổi nguồn/video. Parse thành công rồi mới thay.
- **Ước lượng L · Rủi ro sửa cao**  Giữ khả năng cập nhật live hợp lệ và lựa chọn track thủ công. Thử phản hồi A/B về theo cả hai thứ tự.

<a id="a05"></a>

### A05 · P1 · Overlay giữ câu cũ hoặc ẩn cả hai lớp phụ đề

**Vị trí**  `src/entries/content.js:158-164,267-273` · `src/features/overlay/playback-sync.js:88-91,144-167` · `src/adapters/youtube/content-adapter.js:166-196` · `src/features/overlay/overlay-renderer.js:411-436` · `styles.css:1-12`

- **Bằng chứng (C)**  Đang dừng ở 0 s, thay bằng SRT có câu đầu ở 14 s. `activeIndex=-1` nhưng overlay vẫn hiện câu cũ. SPA đổi video chưa có metadata mới sau 1,6 s vẫn thấy track cũ. Chỉ bật Translation, en→en, cả overlay và CC gốc có display none.
- **Tác động**  Người xem đọc sai video hoặc mất phụ đề, nhất là lúc tải chậm, cùng ngôn ngữ và trong fullscreen.
- **Nguyên nhân**  Khi cả index cũ sau reset và index tính lại đều là -1, tick bỏ qua render rỗng. Điều hướng YT không xóa toàn track. Lớp ẩn CC phụ thuộc cờ bật thay vì khả năng thay thế của overlay.
- **Đề xuất**  Xóa DOM và snapshot khi đổi nguồn/video, kể cả lúc pause. Dùng trạng thái loading/ready/empty/error để quyết định ẩn CC. Có lựa chọn hiển thị gốc hoặc thông điệp khi lớp duy nhất không có dữ liệu.
- **Ước lượng M · Rủi ro sửa cao**  Giữ khoảng đệm 550 ms hợp lệ giữa hai câu cùng nguồn. Kiểm tra Bilibili DOM và tránh hai lớp chữ chồng nhau.

<a id="a06"></a>

### A06 · P1 · Khởi tạo track có thể gửi trùng cả cửa sổ dịch

**Vị trí**  `src/adapters/youtube/content-adapter.js:136-145` · `src/features/overlay/playback-sync.js:160-166` · `src/features/translation/batch-orchestrator.js:19-42,116-121,140-158` · `src/entries/content.js:345-347`

- **Bằng chứng (C)**  Ở hai profile mới, 8 câu khác nhau từ giây 0, Google mock trả hợp lệ. Quan sát bốn POST với độ dài 5, 3, 5, 3 và cùng hai câu mở đầu. IDB cuối lượt có 8 bản ghi.
- **Tác động**  Tăng số yêu cầu, tiêu hao hạn mức và tăng xác suất bị giới hạn tốc độ. Chưa suy rộng tỷ lệ gấp đôi cho mọi provider.
- **Nguyên nhân**  Tick đầu tự kích hoạt dịch. Adapter ngay sau đó tạo lượt mới, tăng runId và xóa chỉ số đang xử lý. Hai lượt đều có thể trượt cache trước khi kết quả đầu được ghi.
- **Đề xuất**  Chỉ định một nơi khởi động dịch sau khi nhận track. Gộp yêu cầu trùng đang chờ theo cấu hình và nội dung. Giữ nút dịch lại có chủ ý và không gộp khác cấu hình.
- **Ước lượng M · Rủi ro sửa vừa**  Thử seek liên tiếp, đổi accent, forceRefresh và trường hợp hai tab trùng câu.

<a id="a07"></a>

### A07 · P1 · Phiên âm độc lập trên UI nhưng phụ thuộc thành công của dịch

**Vị trí**  `src/features/translation/translation-service.js:41-95,101-159` · `src/features/translation/batch-orchestrator.js:90-101` · `src/core/parsers/subtitle-nav.js:29-33` · `src/providers/phonetic/registry.js:59-72`

- **Bằng chứng (N + S)**  Cho bản dịch thành công, lần tra phiên âm đầu trả rỗng, lần kế có kết quả. Hai lần gọi dịch cùng khóa chỉ tra phiên âm một lần và trả rỗng cả hai. Với nguồn khác đích, lỗi dịch hết fallback ném ra trước bước IPA.
- **Tác động**  Chế độ chỉ IPA có thể trắng dù có từ điển cục bộ. Lỗi phiên âm tạm thời có thể tồn tại qua lần đọc cache sau.
- **Nguyên nhân**  Cache lưu chung kết quả, chuỗi rỗng biểu diễn nhiều trạng thái và cờ checked được đặt ngay cả khi không có phiên âm.
- **Đề xuất**  Tách nhu cầu dịch và phiên âm. Phân biệt không hỗ trợ, đang chờ, lỗi thử lại được và kết quả đầy đủ. Cho phép dùng IPA nội bộ khi offline, bổ sung phần thiếu mà không dịch lại.
- **Ước lượng L · Rủi ro sửa cao**  Bảo toàn index khi khử trùng và nhánh cùng ngôn ngữ, tránh lặp vô hạn cho văn bản không phù hợp.

<a id="a08"></a>

### A08 · P1 · Whisper để hở âm thanh và dựng câu đã hết hạn

**Vị trí**  `src/features/asr/whisper-capturer.js:30-50,89-185` · `src/providers/asr/whisper-client.js:37-54`

- **Bằng chứng (N + S)**  Recorder giả, 2×, chunk 4,8 s kết thúc ở thời gian video 9,6 s. Lúc chờ kết quả không có recorder hoạt động. Trả kết quả tại 13,6 s, controller vẽ đoạn 1–3 s rồi mới thu tiếp. Store chứa cả SRT và ASR. Lỗi giả lập được nối ngay bằng status rỗng.
- **Tác động**  Mất lời giữa hai lần ghi, sai mốc khi đổi tốc độ hoặc seek, trộn track và khó biết lý do dừng. Chưa đánh giá chất lượng nhận dạng giọng nói thật.
- **Nguyên nhân**  `recordNextChunk` nằm cuối onstop sau hai bước mạng. Cộng offset theo thời gian ghi vào thời gian video, append và vẽ câu cuối trực tiếp. stop luôn xóa lỗi.
- **Đề xuất**  Tách capture liên tục khỏi hàng đợi xử lý có giới hạn, đánh dấu gián đoạn và mốc media. Bắt đầu đời track mới khi seek hoặc thay nguồn. Dựng theo đồng hồ chung, giữ lỗi cuối. Nếu chưa đạt, loại ASR khỏi phạm vi beta.
- **Ước lượng L · Rủi ro sửa cao**  Kiểm tra mức dùng RAM, thu lặp, dừng khi tắt, đổi tốc độ, pause, video kết thúc và mạng chậm.

<a id="a09"></a>

### A09 · P1 · Provider trả rỗng hoặc sai kiểu vẫn được coi là thành công

**Vị trí**  `src/providers/translation/mymemory.js:24-45` · `src/core/translator-utils.js:85-97` · `src/providers/translation/google.js:30-39` · `src/features/translation/translation-service.js:101-138` · `src/providers/translation/registry.js:18-20`

- **Bằng chứng (N + S)**  `你好` từ auto sang en qua MyMemory trả `[""]`, skipped=false, không fallback. Đầu ra AI `[null,{},42," "]` được chuẩn hóa thành chuỗi rỗng, `[object Object]`, `42` và rỗng. Một dòng dài MyMemory bị cắt ở 450 đơn vị chuỗi. ID provider lạ đi vào Google.
- **Tác động**  Thiếu câu, dịch sai nguồn, yêu cầu lại nhiều lần hoặc hiển thị dữ liệu vô nghĩa như kết quả hợp lệ.
- **Nguyên nhân**  MyMemory giả định auto là en. Kiểm tra số phần tử chưa kiểm tra nội dung. Fallback chủ yếu chạy khi provider ném lỗi. Giá trị enum chưa được xác thực đồng nhất.
- **Đề xuất**  Xác định khả năng hỗ trợ auto theo provider, bắt lỗi cấu hình lạ, kiểm tra kiểu và số dòng trước ghi cache. Gắn lý do bỏ qua, chỉ thử lại phần thiếu. Tách dòng dài theo giới hạn mã hóa và ghép đúng index.
- **Ước lượng M · Rủi ro sửa vừa**  Phân biệt dấu câu hoặc đoạn trống hợp lệ với lỗi. Thử emoji sát ranh giới, CJK, dữ liệu rỗng và thứ tự dòng.

<a id="a10"></a>

### A10 · P1 · Cache Bilibili và Ollama không theo đủ cấu hình

**Vị trí**  `src/adapters/bilibili/content-adapter.js:116-168,274-283` · `src/core/parsers/bilibili.js:9-12` · `src/entries/content.js:282-286` · `src/features/overlay/content-store.js:9-20` · `src/core/translator-utils.js:31-50`

- **Bằng chứng (C + N)**  DOM-only Bilibili dịch `Hello there.` sang vi, đổi sang fr, chuyển chữ khác rồi quay lại câu đầu. Dòng khác là fr, câu đầu vẫn vi. Đổi riêng cổng Ollama 1000→2000 cho cùng model tạo cùng cache key và `needsRetranslate=false`.
- **Tác động**  Người dùng đổi ngôn ngữ hoặc máy chạy model nhưng vẫn đọc bản dịch cũ.
- **Nguyên nhân**  Khóa DOM chỉ gồm cờ phiên âm, accent và text. Parser JSON tra bằng text thuần. Đổi setting chỉ gọi retranslate khi có timeline. Ollama thiếu URL ở cả hai điểm quyết định.
- **Đề xuất**  Dùng chung định danh cấu hình có nguồn, đích, provider, endpoint đã chuẩn hóa, model, prompt và phiên âm. Đổi setting phải làm mới dòng DOM đang đứng, loại kết quả đang về từ cấu hình trước.
- **Ước lượng M · Rủi ro sửa vừa**  Đổi phiên bản khóa có thể làm cache lạnh. Kiểm tra đổi đi rồi đổi lại và chuyển DOM → JSON.

<a id="a11"></a>

### A11 · P1 · Chưa mô tả đầy đủ dữ liệu gửi ra ngoài và hành vi dự phòng

**Vị trí**  `src/core/constants.js:35-65` · `src/core/translator-utils.js:135-141` · `src/features/translation/translation-service.js:103-117,238-356` · `src/providers/phonetic/ipa-dict-loader.js:107-117` · `README.md:1-55`

- **Bằng chứng (N + S)**  Mock Ollama trả 403 với fallback mặc định. Ghi nhận localhost rồi translate.googleapis.com và `fallbackUsed=google`. Tra từ bắt đầu ở Google, OOV US có tra ngoài. Không thấy chính sách quyền riêng tư hoặc liên kết chính sách trong tệp được Git theo dõi. Chưa kiểm tra dashboard cửa hàng.
- **Tác động**  Người chọn dịch cục bộ có thể hiểu sai điểm đến của phụ đề, câu tra từ và âm thanh. Thiếu cơ sở xác nhận khai báo phát hành.
- **Nguyên nhân**  Cấu hình provider chính không bao quát fallback, lookup, TTS, ví dụ, lyrics và OOV. Onboarding chưa giải thích các đường này.
- **Đề xuất**  Lập chính sách và công bố theo tác vụ, dữ liệu, điểm nhận, thời hạn và cách xóa. Với lựa chọn cục bộ, yêu cầu quyết định rõ trước khi chuyển sang dịch vụ ngoài. Kiểm thử bằng danh sách đích quan sát được. Xem [quy định Chrome Web Store](https://developer.chrome.com/docs/webstore/program-policies/privacy).
- **Ước lượng M · Rủi ro sửa vừa**  Rà soát lại khi đổi nhà cung cấp. Khi từ chối dịch ngoài phải có trạng thái phục hồi hữu ích.

<a id="a12"></a>

### A12 · P1 · Gói từ điển chưa có hồ sơ nguồn và giấy phép tái phân phối

**Vị trí**  `scripts/build-ipa-dict.mjs:10-12,168-226` · `scripts/build.mjs:76-95` · `README.md:56-63` · `LICENSE:1-8`

- **Bằng chứng (S + Đ)**  Hai gzip nằm trong gói 16 tệp. Script tham chiếu nhánh master. [ipa-dict](https://github.com/open-dict-data/ipa-dict#credits) liệt kê nguồn UK ipacards GPL 3.0, US có nguồn riêng. [FrequencyWords](https://github.com/hermitdave/FrequencyWords#license) ghi CC BY-SA 4.0 cho nội dung. Gói không có tệp thông báo nguồn.
- **Tác động**  Chưa thể xác nhận điều kiện phân phối hai tài sản hoặc tái tạo chính xác bản đã phát hành. Đây là khoảng trống bằng chứng, chưa kết luận vi phạm hay nghĩa vụ đối với toàn bộ code.
- **Nguyên nhân**  Thông tin MIT của dự án không ghi nhận riêng từng tập dữ liệu. Không thấy bản kê commit, digest đầu vào và điều khoản của đúng phiên bản dùng để tạo gzip.
- **Đề xuất**  Xác minh provenance và quyền cho từng tài sản, ghim phiên bản, lưu digest và quy trình biến đổi. Chuẩn bị ghi công, thông báo và nguồn tương ứng nếu cần. Chỉ phân phối bộ dữ liệu đã có kết luận phù hợp.
- **Ước lượng M · Rủi ro sửa cao**  Có thể phải thay dữ liệu và chạy lại kiểm thử phát âm. Phụ thuộc thời gian xác minh bên ngoài.

<a id="a13"></a>

### A13 · P1 · Từ chối quyền vẫn tiếp tục thao tác

**Vị trí**  `src/entries/popup.js:111-119,270-300` · `src/entries/options.js:43-51` · `src/features/options/providers-tab.js:97-130` · `src/features/popup/panels-controller.js:195-222` · `src/features/options/general-tab.js:63-100`

- **Bằng chứng (S)**  Đọc đường đi khi `permissions.request` trả false. Hàm hiện gợi ý nhưng caller dùng `.then(() => ...)` hoặc `.then(commit)`. Lưu provider gộp luôn quyền Whisper. Khi gặp exception wrapper trả true. Chưa mở hộp xin quyền thật.
- **Tác động**  UI có thể báo đã lưu hoặc khởi động một tác vụ chưa sẵn sàng, gây lỗi hoặc chuyển provider khó hiểu. Không có bằng chứng quyền đã được cấp sau khi từ chối.
- **Nguyên nhân**  Giá trị boolean không tham gia quyết định tiếp tục. Hai UI có bản sao logic, trong khi platform đã có helper.
- **Đề xuất**  Phân biệt được cấp, bị từ chối và lỗi. Chỉ hỏi quyền cho thao tác đang chọn. Khi từ chối giữ cấu hình hoạt động, hiển thị cách thử lại. Cho dùng bản nháp chưa kích hoạt nếu cần.
- **Ước lượng M · Rủi ro sửa vừa**  Kiểm thử cấp một phần, thu hồi, cancel và quyền yêu cầu trong cử chỉ người dùng.

<a id="a14"></a>

### A14 · P1 · Xuất bản dịch chưa hoàn tất có thể lẫn tiếng gốc

**Vị trí**  `popup.html:212-225` · `src/features/popup/panels-controller.js:249-264` · `src/entries/content.js:375-382` · `src/core/parsers/srt-vtt.js:43-69`

- **Bằng chứng (N + S)**  Với cue thiếu `trans`, gọi `formatSubtitlesExport(...,"srt_trans")` trả nguyên văn gốc. Nút dịch đủ video phát lệnh riêng, tải xuống đọc snapshot ngay. Không kiểm tra số câu còn thiếu.
- **Tác động**  Tệp được đặt tên là chỉ bản dịch có thể chứa văn bản sai ngôn ngữ mà người tải không nhận biết, nhất là video dài.
- **Nguyên nhân**  Renderer xuất dùng `s.trans || s.text`, không phân loại skipped, chưa xử lý và lỗi. Hợp đồng tải xuống chỉ trả boolean.
- **Đề xuất**  Đếm số đã dịch, cùng ngôn ngữ, chờ và lỗi trước xuất. Cho chờ, thử lại phần thiếu hoặc xác nhận rõ bản một phần. Cố định track khi xuất.
- **Ước lượng M · Rủi ro sửa vừa**  Kiểm thử năm định dạng, mất mạng, đổi video trong khi chờ và cue cùng ngôn ngữ.

<a id="a15"></a>

### A15 · P1 · Giao diện báo lưu thành công trước khi biết kết quả

**Vị trí**  `src/entries/options.js:75-87` · `src/entries/content.js:71-75` · `src/features/lookup/dict-popup.js:194-211` · `src/platform/storage-coordinator.js:183-195` · `src/platform/storage.js:52-57`

- **Bằng chứng (S + C)**  Options hiện toast ngay và nuốt rejection. Đường lưu từ đổi rejection thành null rồi luôn tô sao. Chromium trả quota 10.485.760 byte. Chỉ riêng 5.000 câu ngữ cảnh × 1.000 chữ CJK × 3 byte UTF-8 đã là 15.000.000 byte trước metadata. Chưa ép đầy hồ sơ.
- **Tác động**  Người dùng tin đã lưu từ hoặc cấu hình dù lần mở lại không có. Số mục tối đa không bảo đảm nằm trong quota.
- **Nguyên nhân**  Trạng thái thành công gắn với thao tác click thay vì xác nhận của coordinator. Giới hạn theo số mục và ký tự.
- **Đề xuất**  Chỉ hiện thành công sau xác nhận, giữ bản nháp nếu lỗi, phân biệt đầy bộ nhớ và mất kết nối. Đo dung lượng, báo trước khi loại từ cũ và cho xuất để phục hồi.
- **Ước lượng M · Rủi ro sửa vừa**  Mô phỏng từ chối ghi, nhiều patch đồng thời, trùng từ và sát quota. Tránh làm mất phản hồi nhanh khi kéo slider.

## P2 · Độ tin cậy, trải nghiệm và bảo trì

<a id="a16"></a>

### A16 · P2 · Cue lỗi hoặc quá sát nhau cho kết quả phụ thuộc lịch sử seek

**Vị trí**  `src/core/parsers/srt-vtt.js:3-29` · `src/core/parsers/timing.js:18-43` · `src/core/parsers/json3.js:4-13,110-113` · `src/core/parsers/bilibili.js:5-17`

- **Bằng chứng (N)**  `bad --> 00:02.000` rồi cue bắt đầu 100 ms tạo hai khoảng 0–250 và 100–1500 ms. Tại 150 ms, hint 0 trả 0, hint 1 trả 1. JSON3 gồm một mốc 3000 và một mốc thiếu cho thứ tự [3000,0] khi không gộp.
- **Tác động**  Caption có thể đổi khác khi seek tới cùng thời điểm. Cue lỗi bị dồn về đầu video. Nhị phân đòi hỏi dữ liệu đã xếp đúng.
- **Nguyên nhân**  Lỗi parse và thời điểm 0 dùng cùng giá trị. Quy tắc tối thiểu 250 ms có thể kéo dài qua cue kế. JSON3 tin thứ tự đầu vào.
- **Đề xuất**  Trả lỗi parse riêng, kiểm tra mốc hữu hạn và thứ tự, thống nhất xử lý trùng/chồng, báo số cue bỏ qua. Cố định chính sách khi trùng mốc và kiểm thử index có/không hint.
- **Ước lượng M · Rủi ro sửa cao**  Giữ timing theo từ, điệp khúc, đoạn hội thoại chồng thực và khoảng nghỉ.

<a id="a17"></a>

### A17 · P2 · Migration có thể tắt phiên âm đã chọn

**Vị trí**  `src/features/overlay/content-store.js:105-115` · `src/entries/content.js:223-227,397-412` · `src/platform/storage-coordinator.js:159-168` · `src/core/constants.js:145-185`

- **Bằng chứng (C)**  Profile thử chỉ có `ltSettings.showPhonetic=true`. Sau khi mở video, đọc lại được true ở settings và false ở appearance. Test `tests/features/content-store-and-sync.test.js:151-189` chỉ xác nhận bước kế thừa trong RAM.
- **Tác động**  Tùy chọn cũ biến mất sau nâng cấp hoặc khi mở tab khác. Dữ liệu sai kiểu ngoài luồng import cũng có thể được trộn vào mặc định.
- **Nguyên nhân**  Đầu đọc có fallback legacy, writer migrate chỉ đọc appearance và ghi default. Hàm merge dùng spread và một số ép kiểu, ví dụ chuỗi `"false"` thành true với `!!`.
- **Đề xuất**  Migration có phiên bản đọc cả hai nhóm trong một lượt, ưu tiên boolean đã khai báo rõ. Dùng chung chuẩn hóa enum, kiểu và miền số cho đọc thường, patch và import. Chạy hai lần phải giữ kết quả.
- **Ước lượng M · Rủi ro sửa vừa**  Thử profile trống, chỉ settings cũ, cả hai giá trị trái nhau, theme frieren, glow spotify và hai tab đồng thời.

<a id="a18"></a>

### A18 · P2 · Tra từ lấy sai ngôn ngữ của tệp và có thể trả sai lần click

**Vị trí**  `src/features/lookup/dict-popup.js:143-177,186-191,297-302` · `src/entries/content.js:331-348` · `src/features/overlay/content-store.js:123-131`

- **Bằng chứng (C + S)**  Nạp `Bonjour le monde.` với nguồn fr trên YT đang có track en. Yêu cầu dịch câu mang sl=fr, click Bonjour gửi sl=en. Trong handler, callback cuối cùng luôn vẽ lại popup, kể cả sau một click mới.
- **Tác động**  Tra nghĩa, giọng phát và ví dụ có thể theo ngôn ngữ cũ. Kết quả chậm có thể thay lựa chọn mới.
- **Nguyên nhân**  Lookup dùng track do trang cung cấp, không dùng ngôn ngữ nguồn hiện hành của tệp hoặc ASR. Không có mã lượt tra.
- **Đề xuất**  Đọc ngôn ngữ từ track đang sở hữu cue, sau đó mới dùng suy đoán. Gắn số lượt tra, bỏ kết quả khi đã đóng hoặc đổi từ/video.
- **Ước lượng S · Rủi ro sửa vừa**  Thử fr trên en, lyrics auto, ASR, click hai từ trả ngược thứ tự và đóng popup trong khi chờ.

<a id="a19"></a>

### A19 · P2 · IPA có thể trộn chữ gốc, sai ngữ cảnh hoặc sai giọng mà không báo

**Vị trí**  `src/providers/phonetic/ipa-en-context.js:498-511,895-969,1059-1085` · `src/providers/phonetic/ipa-en-provider.js:46-95` · `src/providers/phonetic/g2p-en.js:242-305`

- **Bằng chứng (N + Đ)**  Với dữ liệu đóng gói và OOV mạng tắt, `I love Xyzzqplm.` cho `/aɪ ləv Xyzzqplm/` ở US. `I read the whole book in 1999.` trả rid/riːd, dù nghĩa quá khứ cần nguyên âm của red theo [Cambridge](https://dictionary.cambridge.org/pronunciation/english/read). Nếu từ điển GB trống, code đổi cả batch sang US.
- **Tác động**  Người học khó biết phần nào được đối chiếu, phần nào chỉ là chữ gốc hoặc giọng thay thế.
- **Nguyên nhân**  Chỉ một token đáng tin là đủ để bọc cả câu trong dấu phiên âm. G2P qua cổng được coi là reliable. Resolver dùng danh sách tín hiệu thời gian hữu hạn. Accent hiệu dụng không trả về UI.
- **Đề xuất**  Giữ cổng từ lạ, trả nguồn và trạng thái ở mức token cùng giọng thực tế. Phân biệt phần chưa biết, thêm bộ câu đối chứng do người có chuyên môn chấm, đo lỗi riêng theo accent.
- **Ước lượng M · Rủi ro sửa vừa**  Tránh thay hàng loạt quy tắc từ vài mẫu. Bảo đảm chuỗi cũ, căn từ, từ riêng và fallback còn hoạt động.

<a id="a20"></a>

### A20 · P2 · Timeout chưa bao trùm đọc body và có thể nhân số lần thử

**Vị trí**  `src/providers/http.js:4-43,46-68` · `src/providers/translation/google.js:95-133` · `src/providers/asr/whisper-client.js:37-40` · `src/providers/translation/ollama.js:7-21`

- **Bằng chứng (N + S + Đ)**  Fetch mock trả header ngay, body sau 95 ms. `safeFetchJson` với timeout 10 ms vẫn thành công ở khoảng 100 ms. Với 15 dòng cần romanization và HTTP 200 thiếu dt=rm, đếm 29 request. Whisper chờ header 35 s, Ollama 30 s. [Tài liệu vòng đời MV3](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle) nêu trường hợp phản hồi fetch quá 30 s.
- **Tác động**  Trễ hoặc gián đoạn khi dịch vụ chậm. Nhánh chia đệ quy gây thêm tải lúc upstream không trả được định dạng mong muốn.
- **Nguyên nhân**  Timer hủy được dọn khi fetch resolve. Retry, tách batch và fallback không chung hạn mức hoặc thời hạn toàn lượt. Không quan sát worker bị kết thúc trong thử nghiệm này.
- **Đề xuất**  Áp thời hạn đến hết đọc body, giới hạn tổng request, đồng thời và thời gian mỗi lượt. Tôn trọng tín hiệu quá tải trước khi tách đệ quy. Với tác vụ dài, chọn cơ chế có thể tiếp tục hoặc báo thử lại rõ.
- **Ước lượng M · Rủi ro sửa cao**  Thử body treo, 429 có Retry-After dài, mạng chập chờn, worker khởi động lại và dừng video.

<a id="a21"></a>

### A21 · P2 · Popup nổi giữ phiên âm cũ sau khi đổi Options

**Vị trí**  `src/entries/popup.js:321-371` · `src/features/popup/subtitle-list-view.js:21-41,63-93,148-182` · `src/features/translation/batch-orchestrator.js:90-112`

- **Bằng chứng (C + S)**  Tắt Phonetic từ Options trong lúc popup nổi đang hiện câu US. Overlay cập nhật nhưng danh sách vẫn chứa `/ðə kɑr ɪz fæst/`. Patch chỉ thêm IPA khi có chuỗi, không gửi skipped. Kết quả tìm kiếm hiện tại không được lọc lại khi bản dịch đến.
- **Tác động**  Các bề mặt không đồng bộ. Một dòng đã bỏ qua có thể trở về dấu chờ khi dựng lại. Người dùng không thấy kết quả vừa dịch trong truy vấn mở.
- **Nguyên nhân**  Listener appearance chỉ điền điều khiển. Patch thiếu quy ước xóa giá trị và trạng thái đã xử lý. Bản sao danh sách có luồng cập nhật riêng.
- **Đề xuất**  Chuẩn hóa patch gồm cờ skipped, giá trị xóa và định danh track. Vẽ lại vùng nhìn thấy khi đổi Phonetic, kiểm tra lại bộ lọc khi kết quả thay đổi. Quy định rõ danh sách có luôn hiện bản gốc để điều hướng hay không.
- **Ước lượng M · Rủi ro sửa vừa**  Giữ vị trí cuộn, focus tìm kiếm và lựa chọn khi đổi tab.

<a id="a22"></a>

### A22 · P2 · Không thể hoàn tất một số tác vụ bằng bàn phím

**Vị trí**  `src/features/popup/subtitle-list-view.js:13-42` · `src/features/overlay/overlay-renderer.js:438-442,487-498` · `options.html:86-104,274-293,558` · `popup.html:30-45,105-117,228` · `options.css:80-81`

- **Bằng chứng (C + S)**  Chromium trả tabIndex=-1 cho dòng seek. `#opt-ui-lang.labels.length=0`. Các dòng và từ là div/span nhận click. Một số label đặt cạnh input, thiếu liên kết for. Toast và banner thiếu vùng thông báo động.
- **Tác động**  Khó chọn câu, tra từ, nhận phản hồi và xác định trường bằng bàn phím hoặc trình đọc màn hình.
- **Nguyên nhân**  Kiểu tương tác xây trên sự kiện chuột và vị trí trực quan. Một số select bỏ outline mặc định.
- **Đề xuất**  Dùng điều khiển gốc hoặc mô hình danh sách có focus di chuyển và Enter/Space, hỗ trợ tra từ từ danh sách. Gắn label, tên nút, focus-visible và vùng status. Giữ nút player có aria-pressed.
- **Ước lượng M · Rủi ro sửa vừa**  Không tạo hàng nghìn điểm Tab. Kiểm tra phím tắt A/S/D/R, bộ gõ tiếng Việt, fullscreen và Escape.

<a id="a23"></a>

### A23 · P2 · Options tràn ngang, locale và preview chưa phản ánh lựa chọn

**Vị trí**  `options.css:32-47,80-81,154-181` · `popup.css:9,220-228,287` · `options.html:2,241-256` · `src/i18n/index.js:12-27` · `src/features/options/appearance-preview.js:1-17,231-237` · `src/features/options/srt-tab.js:82-88`

- **Bằng chứng (C + S)**  Ở viewport 768 px trang Providers cần 830 px. Ở 390 px các tab chính cần 713–830 px. Chọn English, Overview đổi chữ nhưng html.lang vẫn vi. Bật phiên âm luôn chọn mẫu tiếng Trung kể cả khi chọn giọng GB. Tên provider dài bị cắt ở popup 425 px.
- **Tác động**  Cửa sổ hẹp và zoom khó thao tác. Phát âm giao diện và mô tả lỗi không đồng nhất. Preview không giúp so sánh US/UK.
- **Nguyên nhân**  Sidebar và control có độ rộng cố định. Hàm i18n chỉ cập nhật text/placeholder/title. Mẫu phụ thuộc cờ hiển thị.
- **Đề xuất**  Cho sidebar và field xếp dọc khi thiếu chỗ, rút gọn tên có mô tả đầy đủ. Cập nhật lang, dịch trạng thái còn viết cứng, thêm câu mẫu có khác biệt accent. Đo lại ở zoom 200%.
- **Ước lượng M · Rủi ro sửa thấp**  Thử vi/en/zh, cả hai theme, label dài và slider cỡ chữ tối đa.

<a id="a24"></a>

### A24 · P2 · Hiệu ứng theo từ tốn thời gian dựng và timer còn chạy khi tắt

**Vị trí**  `src/features/overlay/playback-sync.js:56-86,192-233` · `src/effects/animator.js:54-63` · `src/features/overlay/overlay-renderer.js:232-279` · `src/entries/content.js:167-194`

- **Bằng chứng (C + N + S)**  CPU mô phỏng 4×, cùng cue 42 từ trong khoảng 1,7 s, TaskDuration từ 169,6 ms khi tắt hiệu ứng lên 1.528 ms với ripple. Probe rAF gọi thủ công 50 lần khi store bị tắt vẫn thấy lần đăng ký thứ 51. Không thấy xử lý prefers-reduced-motion trong CSS được kiểm.
- **Tác động**  Ảnh hưởng máy yếu, pin và người nhạy chuyển động. Không đủ bằng chứng để khẳng định rò rỉ heap.
- **Nguyên nhân**  Vòng lặp kiểm tra paused/ended nhưng không dừng với enabled=false. Hiệu ứng tính và ghi transform mỗi từ mỗi frame. Event listener video dùng dataset chống gắn trùng nhưng chưa có teardown khi đổi element.
- **Đề xuất**  Dừng timer và tháo listener theo vòng đời player. Giới hạn cập nhật theo ngân sách khung hình, không ghi style không đổi, hỗ trợ giảm chuyển động. Giữ mặc định none.
- **Ước lượng M · Rủi ro sửa vừa**  So sánh cùng tốc độ, cue và máy. Không làm sai mốc karaoke, seek, resume và auto-pause.

<a id="a25"></a>

### A25 · P2 · Giới hạn cache và thao tác xóa chưa nhất quán

**Vị trí**  `src/platform/idb-cache.js:1-13,44-49,61-68,114-151` · `src/entries/background.js:220-232` · `src/features/lookup/speech.js:3-17,196-223` · `src/adapters/bilibili/content-adapter.js:132-159`

- **Bằng chứng (S)**  Bộ đếm chung dọn đúng store của lần ghi thứ 200. Ví dụ lặp 199 bản dịch rồi một lyrics khiến chỉ lyrics được dọn. Khởi động lại worker cũng đặt lại bộ đếm. L1 xóa theo thứ tự chèn, không cập nhật khi đọc. Clear ở worker không gửi tín hiệu xóa Map của tab.
- **Tác động**  Dung lượng thực có thể vượt mức công bố trong code, dữ liệu cũ có thể được dùng lại sau khi xóa. TTL khi đọc không tương đương xóa dữ liệu khỏi đĩa.
- **Nguyên nhân**  Chính sách dọn phụ thuộc RAM và số lần ghi chéo store. API clear không định nghĩa phạm vi hoặc phân biệt lỗi transaction.
- **Đề xuất**  Định nghĩa phạm vi xóa và đồng bộ phiên bản cache tới tab mở. Dọn độc lập mỗi store, kiểm tra lại sau restart, đo số byte và báo kết quả transaction. Gọi đúng tên FIFO hoặc triển khai LRU nếu cần.
- **Ước lượng M · Rủi ro sửa vừa**  Thử ghi chen trong lúc clear, IDB bị từ chối, hết hạn và worker bị dừng giữa hai đợt ghi.

<a id="a26"></a>

### A26 · P2 · Danh sách từ vựng và snapshot lớn làm tăng chi phí DOM

**Vị trí**  `src/features/options/vocab-tab.js:21-101` · `src/entries/options.js:113-138,163-165` · `src/features/overlay/content-store.js:147-164` · `src/features/asr/whisper-capturer.js:163-170`

- **Bằng chứng (C + S)**  Với fixture 5.000 từ, Chromium đếm 45.000 phần tử con của vocab-list, khoảng 457 ms từ lúc yêu cầu ghi tới lúc thấy đủ hàng. ASR gửi toàn bộ mảng sau từng chunk. Dù danh sách popup giữ 120 hàng, snapshot vẫn mang mọi cue.
- **Tác động**  Chi phí mở Options, gõ tìm kiếm và gửi dữ liệu tăng theo lịch sử xem. Đồng bộ cả danh sách nhiều lần khiến tổng dữ liệu tăng nhanh.
- **Nguyên nhân**  Options dựng mọi card kể cả tab đang ẩn. Một số kênh đã có patch nhưng ASR và GET_STATE dùng bản sao đầy đủ.
- **Đề xuất**  Chỉ dựng từ vựng khi mở tab, phân trang hoặc dùng cửa sổ như popup. Gửi delta có định danh khi nối ASR, giữ snapshot cho kết nối lại. Đo trước khi thay giao thức GET_STATE.
- **Ước lượng M · Rủi ro sửa vừa**  Không được làm sai kết quả tìm kiếm, thứ tự sau sort, xóa từ hay xuất toàn bộ.

<a id="a27"></a>

### A27 · P2 · Bộ test chưa chặn được lỗi liên ngữ cảnh

**Vị trí**  `package.json:6-15` · `tests/features/popup-and-options.test.js:4-25` · `tests/background-integration.test.js:65-77,162-205` · `tests/platform/idb-cache.test.js:64-89` · `FINAL_BROWSER_E2E_REPORT.md:39,146-153`

- **Bằng chứng (C + N + S)**  95 test đạt nhưng A01–A06 tái hiện trong profile mới. Test popup/options kiểm tra store. Test worker chạy bundle trong VM. Báo cáo coverage chỉ liệt kê 49/89 JS nguồn. Không thấy runner E2E trình duyệt trong tệp được quản lý.
- **Tác động**  Pipeline xanh có thể bỏ sót lỗi message không trả kết quả, thứ tự sự kiện, DOM, migration và import thực tế.
- **Nguyên nhân**  Mock không mô phỏng đầy đủ frame, lifecycle và thao tác người dùng. Báo cáo E2E cũ không kèm kịch bản có thể chạy lại trong cây dự án.
- **Đề xuất**  Bổ sung fixture MV3 cài gói production, phản hồi bất đồng bộ kiểm soát được, đếm yêu cầu, snapshot DOM và kiểm thử nâng cấp. Ghi riêng đường chạy bundle và nguồn. Giữ test hiện có.
- **Ước lượng L · Rủi ro sửa vừa**  Tách kiểm tra offline bắt buộc khỏi smoke dịch vụ thật. Tránh assertion dựa vào thời gian ngủ cố định.

<a id="a28"></a>

### A28 · P2 · Quy tắc provider và cấu hình giao diện nằm rải rác

**Vị trí**  `src/providers/translation/registry.js:7-38` · `src/features/translation/batch-orchestrator.js:15-18` · `src/features/translation/translation-service.js:303-315` · `src/core/translator-utils.js:31-50` · `src/features/popup/panels-controller.js:71-110` · `src/features/options/appearance-preview.js:329-361`

- **Bằng chứng (S)**  Thêm provider vào registry chưa đủ để có chiến lược batch, model, khóa cache, quyền, nhãn và UI. Popup và Options cùng đọc rồi ghi gần đủ bộ appearance trên mỗi thay đổi. Entry content 426 dòng, popup 454 dòng. Module ngữ cảnh IPA 1.086 dòng gồm bảng và nhiều quy tắc.
- **Tác động**  Provider mới có thể hoạt động ở test registry nhưng dùng sai chính sách. Hai UI có thể ghi lại trường không vừa chỉnh từ snapshot cũ, dù writer tuần tự hóa ghi.
- **Nguyên nhân**  Thông tin khả năng provider và chuyển đổi form được lặp ở nhiều tầng. Các context không có cùng bản mô tả thay đổi tối thiểu.
- **Đề xuất**  Gom metadata thuần dùng chung, giữ client cụ thể tại worker. Gửi patch chỉ gồm trường thay đổi, dùng lại chuẩn hóa. Tách bảng IPA khỏi logic khi đã có bộ đối chứng. Không viết lại toàn bộ entry theo số dòng.
- **Ước lượng M · Rủi ro sửa vừa**  Test adapter giả phải đi qua cả UI, cache, batch và permission. Kiểm tra hai slider đồng thời ở hai cửa sổ.

<a id="a29"></a>

### A29 · P2 · Reset offset về 0 không duy trì sau khi nạp lại lyrics

**Vị trí**  `src/features/overlay/lyrics-controller.js:28-51,105-117` · `src/platform/storage-coordinator.js:226-240` · `src/providers/lyrics/registry.js:39-59` · `src/features/popup/panels-controller.js:148-154,225-229`

- **Bằng chứng (S)**  Khi bật SponsorBlock và nguồn có `autoOffsetMs>0`, reset gửi giá trị 0. Writer xóa khóa. Tải lại cùng video không có savedOffset khác 0 nên intro tự động được áp lại. Thanh offset sửa cả cue thường nhưng chỉ dịch mốc từ khi có origWords.
- **Tác động**  Điều chỉnh bằng tay có thể bị đảo sau khi mở lại hoặc làm glow lệch mốc nếu áp vào nguồn không có origWords.
- **Nguyên nhân**  Không phân biệt tự động với 0 do người dùng chọn. Cùng thao tác được dùng cho các nguồn có metadata timing khác nhau.
- **Đề xuất**  Chốt nghĩa nút reset trong UI. Tách chế độ tự động và offset thủ công kể cả 0. Chỉ áp dụng cho nguồn phù hợp hoặc dịch cả mốc từ từ bản gốc.
- **Ước lượng S · Rủi ro sửa vừa**  Kiểm tra tương thích offset cũ, SimpMusic không cộng intro, video nhiều phần và offset âm.

## P3 · Cải thiện quy trình phát triển

<a id="a30"></a>

### A30 · P3 · Watch dễ giữ tài sản cũ và còn dấu vết chuyển đổi module

**Vị trí**  `scripts/build.mjs:13-16,76-95,159-169` · `src/core/constants.js:93-95` · `src/platform/messaging.js:23-68` · `src/platform/permissions.js:14-29` · `src/core/parsers/index.js:1-20`

- **Bằng chứng (S)**  Watch chép HTML, manifest, icon và gzip một lần trước khi hai esbuild context theo dõi JS/CSS. Bình luận shim cũ còn trước ensureDir. Tìm tham chiếu trong src cho thấy một số helper như sendTabMessage và hằng ALLOWED_BACKUP_KEYS chỉ có định nghĩa. Barrel parser không thuộc bundle ứng dụng.
- **Tác động**  Người phát triển có thể kiểm thử HTML hoặc tài sản cũ. Nhiều wrapper và tên LT/DT/PolySub khiến việc lần theo hợp đồng khó hơn.
- **Nguyên nhân**  Phạm vi watch và phần sao chép tĩnh tách rời. Một phần API dự phòng và tên tương thích tồn tại sau migration.
- **Đề xuất**  Ghi rõ cần build lại cho tài sản tĩnh hoặc theo dõi chúng. Dọn bình luận, kiểm tra người dùng API và tests trước khi hợp nhất helper. Giữ tên wire hiện hành khi chưa có kế hoạch tương thích.
- **Ước lượng S · Rủi ro sửa thấp**  Tránh xóa barrel test hay đổi tên trường đã lưu. So sánh watch với build sạch.
