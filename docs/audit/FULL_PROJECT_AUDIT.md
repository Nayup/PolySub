# PolySub 2.1.0 · Báo cáo kiểm toán trước phát hành

**Ngày 17/12/2026** · Nhánh `develop` · Commit `9e2e8508e87a2268558d685f13999e0177c76563`
[Bản đồ kiến trúc và luồng dữ liệu](ARCHITECTURE_MAP.md) · [30 phát hiện chi tiết](TECHNICAL_DEBT.md) · [Lộ trình 6 giai đoạn](IMPROVEMENT_ROADMAP.md)

> Bản ghi tại thời điểm kiểm toán. Xem [tiến độ sửa và kết quả kiểm thử sau kiểm toán](IMPROVEMENT_ROADMAP.md#tiến-độ-trên-develop).

## 1. Quyết định đề xuất

**Chưa mở beta công khai với bản build này.** Có thể tiếp tục thử nghiệm nội bộ với hồ sơ riêng và dữ liệu có thể bỏ. Đã tái hiện mất từ vựng khi import, dịch sau khi tắt, lệnh điều khiển thực thi hai lần và track sai sau khi đổi nguồn. Đây là các hành vi người dùng có thể gặp dù toàn bộ 95 bài test hiện tại đạt.

| Ưu tiên | Số mục | Phạm vi |
|---|---:|---|
| P0 | 1 | A01 có đường mất dữ liệu được xác nhận |
| P1 | 14 | A02–A15 ảnh hưởng chức năng chính, quyền kiểm soát dữ liệu hoặc điều kiện phát hành |
| P2 | 14 | A16–A29 ảnh hưởng độ chính xác, sử dụng, hiệu năng và khả năng bảo trì |
| P3 | 1 | A30 về watch và phần dư sau chuyển đổi |

Đây là 30 hạng mục gom theo nguyên nhân và cách nghiệm thu. Một mục có thể chứa nhiều biểu hiện. Mức ưu tiên là đánh giá kỹ thuật của đợt này. Tất cả vị trí file, phạm vi tái hiện, tác động, đề xuất, công sức và rủi ro sửa được ghi trong [sổ phát hiện](TECHNICAL_DEBT.md).

### Nếu chỉ sửa được năm vấn đề

| Thứ tự | Cần sửa | Bằng chứng quyết định | Khi nào coi là đạt |
|---:|---|---|---|
| 1 | [A01 · Khôi phục](TECHNICAL_DEBT.md#a01) | Một từ đã lưu biến mất sau khi nhập một mục lỗi. UI báo thành công. | File lỗi không đổi dữ liệu. Người dùng xem trước và chủ động chọn thay thế. |
| 2 | [A02 · Trạng thái tắt](TECHNICAL_DEBT.md#a02) | Hai POST mới từ 8 cue sau khi GET_STATE báo tắt. | Sau khi tắt không khởi tạo xử lý mạng hay thu âm mới và CC gốc dùng được. |
| 3 | [A03 · Điều khiển](TECHNICAL_DEBT.md#a03) | Next từ index 0 tới 2. Play/Pause không giữ video ở trạng thái dừng. | Một thao tác thay đổi trạng thái đúng một lần, đúng frame. |
| 4 | [A04 · Quyền thay track](TECHNICAL_DEBT.md#a04) | SRT bị thay bằng JSON3 cũ. Lyrics và chọn track Bilibili về muộn ghi đè lựa chọn mới. | Chỉ video, nguồn và lượt chọn hiện tại được thay danh sách. |
| 5 | [A05 · Nội dung đang hiển thị](TECHNICAL_DEBT.md#a05) | Câu cũ vẫn hiện khi activeIndex đã -1. Có tình huống cả CC gốc và overlay đều ẩn. | Không còn chữ của nguồn trước, có trạng thái rõ khi không thể hiện lớp đã chọn. |

Năm việc trên dùng để ưu tiên nguồn lực. Quyết định phân phối còn phụ thuộc các mục P1 đang mở, đặc biệt [A11](TECHNICAL_DEBT.md#a11) và [A12](TECHNICAL_DEBT.md#a12).

## 2. Phạm vi, phương pháp và giới hạn

- **Bảo toàn workspace.** Kiểm tra đầu tiên là `git status --short --branch`, nhánh develop theo origin/develop, không có mục thay đổi. Kiểm tra cả diff và staged diff. Dùng bản sao các tệp được theo dõi và node_modules hiện có ở thư mục tạm vì `scripts/build.mjs:97-102,159-161` xóa dist đích. Không chạy tác vụ ghi lại từ điển, không sửa mã, API, test hoặc gói dist trong workspace.
- **Kiểm tra tĩnh.** Lập danh mục manifest, package và lock, 89 tệp JS trong src, CSS hiệu ứng, ba CSS gốc, hai HTML, bốn script, hai từ điển, icon, tài liệu và 20 tệp test. Truy vết qua entry, adapter, callback, storage và worker. Kiểm tra đồ thị bằng script dự án và danh sách input với esbuild metafile. Dùng hướng dẫn web-design-guidelines cục bộ cho phần UI.
- **Chạy thực nghiệm.** Windows x64, i5-11400H, RAM 15,7 GB, Node 24.11.1, npm 11.12.0, esbuild 0.28.2. Chromium 148.0.7778.96 headless qua Playwright, profile tạm mới, extension production được nạp trực tiếp. Dùng trang thử tại URL khớp manifest, player HTMLMediaElement với WAV im lặng 30 giây, player API giả lập, chặn và trả lời HTTPS bằng fixture. Không gửi nội dung thử tới dịch vụ thật.
- **Giới hạn.** Đã kiểm popup nổi bằng URL extension và Options thật. Chưa mở popup trên thanh công cụ Chrome, chưa chạy YouTube/Bilibili production, livestream thực, tài khoản, phụ đề trả phí, provider trực tuyến, thiết bị đọc màn hình hoặc phần cứng yếu thật. Chưa kiểm chứng âm thanh thật, độ trễ thực địa, Chrome 116, các Chromium khác, sleep/restore dài giờ hay dashboard cửa hàng. Script probe và profile tạm không thuộc bốn tệp bàn giao. Các bước tái hiện cốt lõi ở mục 9.
- **Phần bảo mật** giới hạn ở kiểm kê quyền, CSP, phụ thuộc, luồng thông tin, các kiểm tra sẵn có và yêu cầu phát hành. Không thực hiện dò tìm lỗ hổng, pentest hay thử khai thác. Không có kết luận về khả năng khai thác hoặc chứng nhận an toàn.
- **Đối chiếu báo cáo cũ.** `FINAL_BROWSER_E2E_REPORT.md:39,146-153` ghi 12/12 và khuyến nghị phát hành. Đây là kết quả lịch sử trên môi trường khác. Các lỗi tái hiện ở trên chi phối quyết định hiện tại. Không sử dụng số đo IPA hoặc tốc độ cũ làm số đo mới.

## 3. Kiến trúc và khả năng bảo trì

**Có thể phát triển tiếp trên cấu trúc hiện tại.** Core không phải nơi nên bắt đầu viết lại. `scripts/check-boundaries.mjs` báo 89 module, không phát hiện chu trình import tĩnh hay vi phạm các mẫu có sẵn. Logic tách MAIN, ISOLATED, service worker và trang extension giúp giới hạn trách nhiệm. Registry cho phép thay client. Hàng đợi theo khóa bảo vệ thao tác đọc–sửa–ghi thông thường, có tuyến chờ tất cả khóa cho import. Kết quả pass của bộ quét không chứng minh tính đúng của các hợp đồng runtime.

**Điểm cần giải quyết trước tính năng mới** là ai được thay track, lệnh nào đã hoàn thành, khi nào được gửi dữ liệu và cách phân biệt kết quả cũ. VideoId không đủ khi cùng video đổi track. `translateRunId` bảo vệ một phần ghi kết quả dịch, còn nguồn mới, tra từ và lyrics có đường riêng. Store được ghi từ cả entry, adapter và controller. [Sơ đồ luồng](ARCHITECTURE_MAP.md) chỉ ra hai chỗ khởi động dịch và nhánh ASR bỏ qua batch-orchestrator.

| Đánh giá | Kết quả có thể kiểm tra |
|---|---|
| Module và phân chia | `src/entries/content.js` 426 dòng vừa khởi tạo vừa quyết định thay track, listener, migration và render. `src/entries/popup.js` 454 dòng điều khiển kết nối cùng UI. `src/features/overlay/overlay-renderer.js` 548 dòng chứa drag, DOM, căn từ và glow. `src/providers/phonetic/ipa-en-context.js` 1.086 dòng có cả từ vựng tĩnh lẫn resolver. Chỉ tách khi liên quan A03, A04, A19 hoặc A28. |
| Trùng lặp và hợp đồng | Chọn track ưu tiên YT ở cả `src/adapters/youtube/main-hook.js:100-106` và `src/adapters/youtube/content-adapter.js:100-108`. Logic permission và patch appearance lặp ở hai UI. `MSG` liệt kê tên, chưa diễn tả kiểu phản hồi hay tính lặp an toàn của lệnh. A03, A13, A28. |
| Khả năng thêm provider | Đăng ký adapter đơn giản. Để tham gia đầy đủ cần thêm model, prompt, cache, permission, batch, hai form, i18n và test. `tests/providers/translation-and-lyrics.test.js:73-83` chứng minh đăng ký mock. Còn thiếu bài chạy từ lựa chọn UI tới kết quả. A09, A10, A28. |
| Abstraction, tên và phụ thuộc | Không thấy phụ thuộc npm dư ở thời gian chạy. esbuild phục vụ build. Có helper không được dùng ở entry, barrel dành cho test, literal LT/DT còn tồn tại và tên LOAD_LRCLIB thực tế gọi nhiều nguồn. Không đủ cơ sở xóa public export hay đổi wire message. A30. |

## 4. Kết quả theo nguồn và trải nghiệm phát video

| Luồng | Đã xác minh | Rủi ro còn lại |
|---|---|---|
| YouTube | Fixture qua player API → fetch timedtext → JSON3 → store → worker → bản dịch giả lập → overlay và popup. Có một host overlay. Bộ gộp giữ mốc từ, loại một số token nhạc và trùng sát nhau. | A04–A06. Khi đổi đường dẫn mà chưa có metadata mới, sau 1,6 s vẫn thấy track cũ. Không xác nhận cơ chế CC trên player thật. |
| Bilibili | Quan sát DOM, ghép dòng, dịch và cập nhật dòng phụ bằng Chromium. Kiểm tra chọn track JSON trả ngược thứ tự bằng controller Node. | A04, A10. Fallback DOM không tạo danh sách theo thời gian nên chức năng tìm, seek theo câu và tải file có giới hạn. |
| SRT/VTT | Loader nhận text và file, bỏ BOM, xử lý CRLF, nối dòng, bỏ thẻ, sắp xếp. Đã nạp SRT 100, 2.000, 10.000 cue. Parser và định dạng VTT qua test/đọc code. | A04, A05, A14, A16, A18. `File.text()` không có chọn encoding trong UI. Chưa thử tệp mã hóa cũ. |
| Lyrics | Đọc cả bốn client, ba mirror LyricsPlus và nguồn intro. Thử controller với lời đồng bộ tới sau đổi video. LRC giữ mốc gốc để tránh cộng dồn offset. | A04, A29. Promise.all chờ các nhánh. Khi không có kết quả, giao diện khó phân biệt lỗi dịch vụ với không có bài. Chưa xác minh độ khớp ca sĩ/bản phối trên mạng. |
| Whisper | Chạy capturer thật với MediaRecorder, clock video và phản hồi giả. Có kiểm tra run ID. Ở 2× controller có thể vẽ cue 1–3 s khi media đã tới 13,6 s. | A02, A08, A20. Chưa có điểm số nhận dạng thật. Bộ lọc còn loại cả câu ngắn như “Thank you” tại `src/providers/asr/whisper-client.js:42-54`. |
| Seek, pause, resume và tốc độ | Video cục bộ khi dừng ở 2,2 s chọn đúng cue 2. Phát 2× đến 3,92 s chọn cue 3. Có timer biên, timeupdate, rAF theo hiệu ứng, event ratechange và visibilitychange. | A03, A05, A16, A24. Chưa xác nhận hết các tổ hợp auto-pause, loop delay, seek ngược, buffering và thay player. |
| Tra từ, TTS, từ vựng, export | Click từ tiếng Pháp xác nhận sai nguồn trong yêu cầu. Đường TTS có bộ nhớ đệm và Web Speech dự phòng. Đã thử tải backup thật và export formatter. | A01, A14, A15, A18, A25–A26. Chưa chấm chất lượng phát âm hoặc thử từng định dạng qua hộp lưu file thật. |

## 5. Dịch và phiên âm

### Bảy provider dịch

Các con số là tham số trong mã cho mỗi lần gọi. Cơ chế retry có thể làm tổng thời gian lớn hơn. Với Google, MyMemory, Gemini, Groq, Ollama và Custom, probe Node bổ sung đã đi qua registry và service với phản hồi tổng hợp một câu. Với Microsoft dùng test hợp đồng của dự án. Không suy ra độ sẵn sàng, hạn mức, điều khoản sử dụng hay chất lượng dịch trực tuyến từ những kết quả này.

| Provider | Cách xử lý và thời hạn | Điều cần kiểm soát |
|---|---|---|
| Google · `src/providers/translation/google.js:6-67` | GET câu đơn, POST nhiều q, sau đó marker, xuống dòng hoặc từng câu. 12 s, mặc định tối đa 2 retry. | 429 sau retry được đẩy ra ngoài thay vì chuyển cách chia. Đếm số lần gọi khi cache lạnh. A06, A09. |
| Microsoft/Bing · `src/providers/translation/bing.js:41-165` | Khởi tạo 10 s, dịch 12 s, 1 retry mỗi POST. Auto-detect, chia khoảng 750 ký tự hoặc 12 câu, có nhánh từng dòng. | Phụ thuộc định dạng dịch vụ web. Test mock không đảm bảo định dạng mới vẫn tương thích. A09, A20, A27. |
| MyMemory · `src/providers/translation/mymemory.js:6-65` | 12 s, 2 retry, nhóm tối đa 7 hoặc ngưỡng 400, có email tùy chọn. | Auto bị coi là en, câu đơn slice 450. A09. |
| Gemini · `src/providers/translation/gemini.js:3-27` | Model cấu hình, JSON khi yêu cầu, nhiệt độ 0,2, 25 s, 2 retry. | Lỗi số dòng có chia lại. Cần từ chối phần tử rỗng hoặc object. A09. |
| Groq · `src/providers/translation/ai-batch.js:10-19`, `src/providers/translation/openai-compat.js:3-27` | Chat completions, model Groq, 25 s, 2 retry. | Dùng chung API key cấu hình với Whisper chế độ Groq, tác vụ và quyền cần phân biệt. A11, A13. |
| Ollama · `src/providers/translation/ollama.js:3-26` | URL cục bộ mặc định, `/api/chat`, không stream, 30 s, không bọc withRetry ở client này. | Đổi host có thể dùng cache cũ. Auto khi lỗi có thể gửi Google. A10, A11, A20. |
| Custom · `src/providers/translation/ai-batch.js:22-31`, `src/providers/translation/openai-compat.js:3-27` | URL/model cấu hình, client tương thích OpenAI, 25 s, 2 retry. | Không bảo đảm mọi endpoint hỗ trợ cùng định dạng. Cần báo rõ kết quả test do primary hay fallback cung cấp. A09, A13. |

`src/core/translator-utils.js:135-141` quy định auto từ Google sang Microsoft rồi MyMemory nếu có quyền. Các primary khác chuyển Google. Có none hoặc chỉ định Google/Microsoft. `src/providers/http.js:46-68` retry timeout, TypeError, 429 và một số 5xx, chờ lũy thừa kèm jitter, chặn ở 8 s. Đây là chờ theo yêu cầu riêng. Không thấy hạn mức dùng chung cho nhiều tab. `src/providers/translation/ai-batch.js:36-58` chia đôi tối đa hai tầng khi parse sai, câu đơn có prompt ngắn dự phòng. Xem A06, A09, A20 về chi phí và lỗi rỗng.

### Phonetic

1. `src/core/language.js:100-106,187-345` kiểm tra hệ chữ, metadata, từ chức năng, dấu và tỷ lệ từ trong từ điển. Registry thử romanization rồi IPA theo dòng, gom nhóm và đặt lại theo index. Google dt=rm tách marker hoặc xuống dòng, có chia đôi. Bài mock dự án gồm Nhật, Nga, Thái, Ả Rập và Hindi. Đây là kiểm tra ghép đúng trường dữ liệu, chưa phải đánh giá ngôn ngữ học cho các hệ chữ đó.
2. Đọc trực tiếp hai gzip theo code loader cho **39.809 mục US** và **30.869 mục GB** khác khóa trong từng Map. TSV giải nén tương ứng 810.016 và 657.003 byte. Loader dùng DecompressionStream, dùng chung Promise, chờ 60 s sau tải lỗi ở đường runtime. GB thiếu có thể dùng US cho cả batch. `src/providers/phonetic/ipa-dict-loader.js:3-16,61-156` giới hạn OOV 500, 900 ms và ngắt tạm 30 s. US thử tối đa hai từ mỗi batch, GB không dùng G2P US.
3. Resolver ngữ cảnh, từ điển và hình thái xử lý trước G2P có điều kiện. G2P loại nhiều dạng tên riêng, từ quá dài và lỗi gõ. Danh sách ứng viên OOV được tạo trước cổng G2P ở `src/providers/phonetic/ipa-en-context.js:962-968`. Hạn chế G2P không đồng nghĩa vô hiệu tra mạng. Lookup ưu tiên trường phiên âm Google nếu có và chỉ lấy registry khi trường này thiếu.

| Mẫu do đợt kiểm toán chạy | Kết quả | Nhận định |
|---|---|---|
| The car is fast. | GB `/ðə kɑː ɪz fɑːst/`, US `/ðə kɑr ɪz fæst/` | Đổi accent thật qua worker và overlay, lớp phiên âm hoạt động khi cùng ngôn ngữ. |
| I read every day. / I read it yesterday. | US rid / rɛd, GB riːd / rɛd | Phân biệt được hai cách đọc theo thì trong mẫu này. [Đối chiếu read](https://dictionary.cambridge.org/pronunciation/english/read). |
| I live here. / They are live now. | Cả hai giọng lɪv / laɪv | Phân biệt động từ với tính từ. [Đối chiếu live](https://dictionary.cambridge.org/pronunciation/english/live). |
| I read the whole book in 1999. | Dùng dạng hiện tại và giữ 1999 | Thiếu tín hiệu quá khứ trong trường hợp này. A19. |
| I love Xyzzqplm. | Còn chữ Xyzzqplm trong `/.../` | Hỗn hợp chữ và IPA chưa có chỉ báo. A19. |
| auto với Hello world, Xin chào, Hola amigo, No | Chỉ Hello world có kết quả trong bốn mẫu | Có chủ đích tránh đoán ở câu mơ hồ nhưng có thể bỏ sót tiếng Anh ngắn. |

Probe ngoài Chrome tắt OOV trực tuyến để cố định dữ liệu. Không đưa tỷ lệ chính xác tổng thể từ mẫu chọn tay. Cần tách tỷ lệ không trả kết quả, tỷ lệ trả sai tự tin và tỷ lệ token nguyên văn trên một bộ đối chứng độc lập. A07, A19.

## 6. UI, cài đặt và chất lượng sản phẩm

| Bề mặt | Đánh giá từ UI và implementation | Ưu tiên |
|---|---|---|
| Lần đầu cài | `src/core/constants.js:35-91` bật mặc định, tiếng Việt cho giao diện và ngôn ngữ đích, Google, auto fallback, tự ẩn CC, gộp câu và cửa sổ trượt. Gốc và dịch bật, phiên âm và hiệu ứng tắt. Options có tổng quan và phím tắt. README hướng tới người build. Thiếu hướng dẫn ngắn về dữ liệu, chuyển nguồn và khắc phục video trống. | A02, A05, A11 |
| Popup và cửa sổ nổi | Mốc giờ và dòng đang phát dễ nhận diện. Giới hạn render ban đầu 120 và tìm tối đa 200 kết quả. Có empty/loading/error, chọn provider, track, lyrics, ASR, tải file. Popup 425 px cắt bớt tên dài. Câu không có phím điều hướng theo focus. Bản sao state có thể cũ. | A03, A14, A21–A23 |
| Options, preview | Desktop 1.280 px không tràn ở bốn tab đã đo. 768 px tràn riêng Providers trong mẫu. 390 px cần 713/725/830/723 px lần lượt cho Overview/Appearance/Providers/SRT. Dữ liệu ngôn ngữ có ba bộ. Thử English, tiêu đề đổi nhưng lang tài liệu vẫn vi. Control giọng không làm mẫu phiên âm chuyển khỏi pinyin. | A17, A22–A23, A28 |
| Overlay và fullscreen | Ba cờ hiển thị được xét độc lập khi dựng. Đã quan sát IPA đơn, gốc + dịch và tình huống chỉ dịch bị trống. Khi fullscreen container `movie_player` có cả host phụ đề và tra từ. Không thấy nhân đôi host trong fixture. Chưa thử fullscreen trực tiếp phần tử video hay kéo overlay trên mọi tỷ lệ. | A05, A07, A18, A24 |
| Chữ và màu | Mặc định gốc 22 px, phiên âm 15 px, dịch 16 px. Có ngắt dòng dài. Mốc giờ popup 11 px. Một cue lặp 30 lần trong khung cao 510 px tạo hộp khoảng 460 px, mép trên vượt biên khoảng 8 px. Độ tương phản chữ phụ trên nền hàng Starlight `#98a6c4 / #18213b` là 6,51∶1, Classic `#9ca3af / #232328` là 6,16∶1. | Hai cặp màu phẳng trên ngưỡng chữ thường 4,5∶1 theo [WCAG 2.2](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html). Chưa đánh giá đầy đủ nền video, glass, glow, màu tùy chọn hay hover. A22–A24. |
| Cấu hình và khôi phục | `storage.onChanged` vùng local đồng bộ UI. Có cờ giữ bản nháp provider/prompt trong Options. Ghi theo hàng đợi, patch enum và backup có các đường chuẩn hóa khác nhau. Chưa có khôi phục sau import sai. | A01, A13, A15, A17, A28 |
| Tự phục hồi | Dịch có retry, fallback nếu đủ quyền và nút dịch lại. Tắt provider dự phòng được hỗ trợ. Có truy vấn lyrics thủ công. Test provider gửi câu nguồn en qua service chung, nên đích en có thể bị skipped. Trạng thái thành công cần xác nhận primary thật sự trả kết quả. | A08–A11, A13, A20. `src/entries/background.js:203-216` và `src/features/options/providers-tab.js:111-130`. |

**Tiêu chí trải nghiệm thương mại** cần thử một quy trình trọn vẹn từ cài mới, biết dữ liệu đi đâu, xem câu đầu, chuyển nguồn, sửa lỗi provider, lưu từ, xuất, nâng cấp và khôi phục. Thêm kiểm tra keyboard-only, trình đọc màn hình, reduced motion, zoom và các trạng thái mất kết nối. Không có cơ sở kết luận tuân thủ toàn bộ WCAG.

## 7. MV3, dữ liệu và chuẩn bị phát hành

### Những gì có thể xác nhận

- `manifest.json:6-36` khai báo storage, activeTab và 6 mẫu host bắt buộc cho YouTube, Bilibili, hdslb, hai host Google và Youdao. Có 17 mẫu host tùy chọn, trong đó có `https://*/*` cho đích cấu hình. Khai báo tùy chọn khác với quyền thực tế đã cấp. `src/core/constants.js:97-143` ánh xạ provider sang origin. Cần xác nhận phạm vi cần thiết cho mỗi hành động trong [quy trình khai báo quyền Chrome](https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions).
- Manifest không đặt CSP riêng. [CSP mặc định của trang extension](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy) giới hạn script và object ở self. Build dùng JS/CSS nội bộ và hai tài sản dữ liệu. Test build và boundary hiện có báo đạt với mẫu kiểm tra HTML sink và mã động tại `scripts/check-boundaries.mjs:101-105,136-148`. Overlay và danh sách tạo node, gán textContent. Không dùng kết quả này để khẳng định không có XSS, DOM injection hoặc thực thi mã từ xa. Đối chiếu gói gửi đi với [hướng dẫn về mã được lưu trữ từ xa](https://developer.chrome.com/docs/extensions/develop/migrate/remote-hosted-code).
- Thông điệp đi qua kiểm tra source/origin của page bridge, phân loại sender ở worker và kiểm tra một số dạng payload trong adapter/coordinator. Xem `src/entries/content.js:390-394`, `src/entries/background.js:58-75`, `src/platform/storage-coordinator.js:23-91,126-148`. Kiểm kê này mô tả trách nhiệm của các module. Chưa xác lập đảm bảo bảo mật đầu cuối.
- Cấu hình API được lưu trong local. Worker đọc cấu hình khi xử lý dịch thông thường. Store của content bỏ ba trường key khi merge. Backup mặc định loại ba trường đó, có tùy chọn đưa vào file. Các trường như email, URL, prompt, từ vựng và câu ngữ cảnh vẫn cần được giải thích khi xuất. Xem `src/core/backup.js:10-16`, `src/features/options/backup-tab.js:8-16`, `options.html:540-554`.

### Bản kê dữ liệu theo tác vụ

Bảng liệt kê các điểm đến có thể được code chọn tùy cấu hình và phản hồi. Đây không phải nhật ký xác nhận mọi dịch vụ đã nhận dữ liệu.

| Tác vụ | Nội dung và nơi nhận | Khi nào phát sinh |
|---|---|---|
| Caption nền tảng | Metadata track, timedtext/JSON từ YouTube hoặc Bilibili và CDN hdslb | Trang video và chọn track. Dữ liệu sau parse có thể đi tiếp vào dịch. |
| Dịch phụ đề, kể cả SRT/VTT | Văn bản từng câu/nhóm, ngôn ngữ, với AI thêm prompt và model. Google translate.googleapis.com hoặc clients5.google.com, Bing, MyMemory có thể thêm email, Gemini, Groq, Ollama hoặc endpoint Custom. | Mặc định dịch theo cửa sổ và có đường dịch cả video. Có thể đổi bên nhận khi primary lỗi. A02, A06, A11. |
| Phiên âm | Đoạn cần romanization tới Google. IPA đọc gzip nội bộ, từ thiếu US có thể tới api.dictionaryapi.dev. | Khi cần phiên âm. Đường OOV có thể được gọi ngay cả khi dịch chính chạy trên máy. |
| Tra từ, ví dụ, âm đọc | Từ/cụm từ tới Google và có đường Bing. Ngữ cảnh tới AI đã chọn. Ví dụ có thể tới dict.youdao.com hoặc api.tatoeba.org. Google TTS nhận đoạn cần đọc, có Web Speech dự phòng. | Click/bôi chọn hoặc phát âm. `src/providers/translation/examples.js:160-232`, `src/features/lookup/speech.js:189-226`. |
| Lyrics | SimpMusic nhận ID video phù hợp, SponsorBlock nhận ID nếu bật và thỏa điều kiện. LRCLIB, ba mirror LyricsPlus và Kugou nhận các phần tên bài, nghệ sĩ, truy vấn hoặc thời lượng. | Mở panel có thể tự tra. LyricsPlus dùng Promise.any trên ba mirror, không chỉ gửi tới nguồn thắng. `src/providers/lyrics/lyricsplus.js:4-29`. |
| Whisper | Audio đã ghi, model, ngôn ngữ tùy chọn tới Groq hoặc URL Whisper do người dùng cấu hình. Đoạn nhận dạng có thể gửi tiếp cho dịch và phiên âm. | Sau khi người dùng chọn AI Sub. Cần kiểm tra lại dừng thu khi OFF, seek hoặc chuyển video. |
| Lưu trên thiết bị | storage.local cho cấu hình, từ, nghĩa, câu, URL video, thời điểm và offset. IDB lưu kết quả dịch, text trong khóa và lyrics. File backup do người dùng tải. | Thời hạn đọc và phạm vi xóa khác nhau. [Tài liệu Chrome storage](https://developer.chrome.com/docs/extensions/reference/api/storage) và [bản đồ lưu trữ](ARCHITECTURE_MAP.md). |

**Phân loại kết luận.** Lỗ hổng có thể khai thác nằm ngoài phạm vi kiểm chứng. Các hành vi xử lý dữ liệu đã tái hiện gồm A01, A02 và A11 trong điều kiện đã mô tả. Rủi ro sản phẩm cần kiểm tra thêm gồm A13, A15 và A25. Thực hành nên bổ sung gồm giải thích theo tác vụ, đối chiếu quyền cần thiết với manifest, xác nhận mục Privacy và rà soát độc lập trước phát hành. Không suy diễn vi phạm từ việc khai báo host.

[Chrome Web Store yêu cầu chính sách quyền riêng tư](https://developer.chrome.com/docs/webstore/program-policies/privacy) phản ánh cách xử lý dữ liệu người dùng và các bên nhận. Chưa tìm thấy chính sách trong cây Git. Trước khi phát hành cần đối chiếu chính sách công khai, mô tả cửa hàng và hành vi thực tế. Với A12, [ipa-dict ghi rõ giấy phép nguồn bên thứ ba](https://github.com/open-dict-data/ipa-dict#credits) và [FrequencyWords phân biệt giấy phép code với nội dung](https://github.com/hermitdave/FrequencyWords#license). Cần xác minh phiên bản đã dùng và phạm vi áp dụng. Chưa đưa ra phán quyết pháp lý về gói.

## 8. Hiệu năng và vòng đời

### Số đo Chromium độc lập với benchmark Node

| Tình huống | Kết quả | Giới hạn phép đo |
|---|---|---|
| Mở Chromium và thấy sự kiện worker | 1.845 / 310 / 297 ms trong ba lần khởi chạy | Gồm chi phí tạo browser/profile và Playwright. Không dùng như số cold start riêng của extension. |
| Nạp SRT 100/2.000/10.000 cue | Trung vị 11,0 / 21,4 / 73,3 ms. DOM popup có 100 / 120 / 120 dòng. | Ba lần mỗi cỡ từ yêu cầu Options tới nhận phản hồi, en→en, không tính hoàn tất dịch, không phải thời gian paint. |
| Từ vựng 100/5.000 mục | 900/45.000 phần tử con, khoảng 144/457 ms | Một lần mỗi cỡ, gồm storage và chờ đủ hàng. Phù hợp so sánh quy mô DOM. |
| Dịch 8 cue Google mới | 4 POST giả lập, 8 bản ghi IDB | Trùng yêu cầu được lặp lại trên profile mới. Chưa suy ra phí thực. |

Đo cửa sổ khoảng 1,7 s bằng CDP Performance trên trang hiện, một cue 42 từ, tốc độ video 1×. Giá trị là chênh lệch bộ đếm theo trang, gồm mã quan sát. P95 là khoảng cách giữa hai callback rAF của trang. Một lượt mỗi cấu hình, thứ tự none rồi ripple. Giảm tốc CPU bằng mô phỏng không đại diện cho phần cứng cụ thể.

| CPU | Glow | TaskDuration ms | ScriptDuration ms | RecalcStyleDuration ms | P95 rAF ms |
|---|---|---:|---:|---:|---:|
| Thường | none | 35,1 | 5,1 | 0 | 7,1 |
| Thường | ripple | 330,8 | 36,0 | 151,3 | 7,1 |
| Chậm 4× | none | 169,6 | 30,6 | 0 | 7,1 |
| Chậm 4× | ripple | 1.528,0 | 136,6 | 694,5 | 13,9 |

Đây là dấu hiệu ưu tiên đo và giảm số lần ghi style của ripple (A24). Không cộng các cột thời gian, không kết luận số khung hình hiển thị thực hay GPU chỉ từ rAF. Giữ hiệu ứng mặc định none.

- **Cold start và worker.** Listener đăng ký ở top level. Từ điển tải theo nhu cầu và dữ liệu dịch có IDB. State trong Map, hàng đợi và bộ đếm có thể mất khi worker dừng theo [vòng đời MV3](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle). A20, A25.
- **Content.** `src/entries/injected.js:32-46` đợi clone và đọc body trước khi trả response phù hợp. YT theo dõi URL 600/1.000 ms ở hai world. Bilibili quét resource 2.500 ms, tìm DOM 800 ms và dùng MutationObserver trong wrapper. Có bỏ qua tab ẩn ở nhiều vòng quét. Cần đo riêng trang nhiều resource và thay node liên tục trước khi thay cơ chế. A24, A27.
- **Bộ nhớ.** Hai TSV thô khoảng 1,4 MiB, chưa tính Map/chuỗi. Có giới hạn số phần tử cho nhiều cache. Không có phép đo heap retained đủ dài để xác nhận hoặc loại trừ rò rỉ. Nên đo trước và sau 30 lần đổi video, sau GC, tách page, content và worker. A24–A26.

## 9. QA, cách tái hiện và khoảng trống

Chỉ chạy trong bản sao riêng có dependencies tương ứng. Lệnh test gọi build, làm mới dist tại nơi chạy.

```powershell
npm test
node --test --experimental-test-coverage --test-coverage-include="src/**/*.js" tests/*.test.js tests/*/*.test.js
npm run bench
```

| Kiểm tra | Quan sát |
|---|---|
| Production và boundary | 16 tệp, 996,9 KiB. 5 JS, 3 CSS, 2 HTML, manifest, 3 icon, 2 gzip. 89 JS nguồn qua kiểm tra tĩnh. |
| Node test runner | 95 đạt, 0 lỗi, 0 bỏ qua, 0 hủy. Lượt chính khoảng 1,22 s phần Node tests. Lượt coverage cũng 95 đạt. |
| Coverage | 76,48% dòng, 70,77% nhánh, 65,59% hàm **trên 49 tệp được liệt kê**. Không coi là coverage của cả 89 tệp. Test VM chạy dist không ánh xạ đầy đủ về source. |
| Khác biệt coverage | timing 95,88% dòng, ipa-en-context 90,79%, playback-sync 48,70%, batch-orchestrator 31,43% nhánh. Google 0% hàm nguồn trong báo cáo dù có test qua bundle. Overlay-renderer, whisper-capturer và translation-service không hiện ở bảng nguồn. |
| Benchmark Node | 5 lượt làm nóng và 20 lượt đo. Trung vị JSON3 1.500 event 5,3055 ms, lập cửa sổ 2.500 câu 0,007 ms, 10.000 lần tìm trên 2.000 cue 0,0575 ms, tokenize CJK 500 lượt 6,0582 ms. Chỉ dùng so sánh core. |

**Chất lượng mock.** Golden parser và test hợp đồng giúp giữ tương thích. VM chạy background bundle, giả API, storage và fetch hữu ích cho phản hồi lỗi, retry và chia batch. Fake IDB kiểm tra đọc theo TTL và gọi prune trực tiếp. Test mang tên LRU chỉ ghi a,b,c rồi kiểm phần tử bị loại, chưa chứng minh ưu tiên theo lần đọc. Test i18n xác nhận khóa tồn tại, chưa đo ngôn ngữ text viết cứng hay tên truy cập. A27.

### Tái hiện tối thiểu trên profile có thể bỏ

1. Nạp gói production vào Chromium profile mới. Dùng fixture khớp đường dẫn watch với ID 11 ký tự, container `#movie_player`, video 30 s, một track tiếng Anh. Player mô phỏng trả đúng ID. Khi chọn track, fixture trả JSON3 có 8 câu khác nhau kết thúc bằng dấu chấm, cách 3.000 ms, dài 2.400 ms, video dừng ở 0. Mock Google trả đúng số chuỗi theo q và thêm nhãn ngôn ngữ đích. Chặn mọi mạng ngoài.
2. Đếm POST ở lần đầu. Mở popup nổi trỏ tới tab thử, bấm Next đúng một lần, ghi index và currentTime. Bấm Play/Pause khi đang chạy. Trở về 0 và pause trước các thử nghiệm tiếp. A03, A06.
3. Nạp một SRT khác từ 0–25 s, đổi merge, đọc đồng thời GET_STATE và dòng overlay. Nạp lại SRT, hoàn tất một timedtext muộn cùng ID. Thay bằng cue đầu ở giây 14. Tắt tiện ích, chờ enabled=false rồi cho timedtext mới với nội dung khác toàn bộ. Ghi yêu cầu mới và trạng thái CC gốc. A02, A04, A05.
4. Với Bilibili chỉ cung cấp DOM caption, lần lượt dùng A → B → A và đổi đích vi→fr sau lần A đầu. Với IPA dùng câu The car is fast, chọn en→en, thử GB, US, tắt Phonetic từ Options trong lúc popup nổi mở. A07, A10, A21.
5. Trong **profile tạm chỉ chứa dữ liệu giả**, lưu một từ rồi nhập tệp có `ltSavedWords` gồm một object trống. So sánh số từ, toast và nội dung file export đã đặt offset. Không dùng thư viện từ cá nhân. A01.

Các bài nên tự động hóa trước tiên là khôi phục không làm mất dữ liệu, OFF không có request mới, một click một hiệu ứng, đảo thứ tự phản hồi, thay track trong khoảng trống và số request khi cache lạnh. Ma trận mở rộng và tiêu chí dừng ở [lộ trình](IMPROVEMENT_ROADMAP.md).

## 10. Bảy câu trả lời để duyệt

1. **Mức hoàn thiện** là bản thử nội bộ có phạm vi tính năng rộng. Các đường xử lý riêng lẻ hoạt động trên nhiều mẫu, nhưng lỗi phối hợp có thể làm mất dữ liệu hoặc hiển thị sai nội dung.
2. **Nên giữ** quy trình build tách context, ranh giới core, hai nhóm adapter, registry, hàng đợi ghi, cửa sổ dòng popup, cách chỉ cập nhật dòng dịch và tải từ điển theo nhu cầu. Giữ các test đặc trưng hiện có.
3. **Rủi ro cao nhất** là import, quyền kiểm soát khi tắt, lệnh phát video lặp, chọn nguồn sai, kết quả không phản ánh cấu hình, Whisper và tính minh bạch của dữ liệu.
4. **Trước khi thêm tính năng**, chốt hợp đồng lệnh/response, vòng đời track và phân biệt trạng thái kết quả. Giữ nguyên cách chia thư mục nếu vẫn đáp ứng các hợp đồng đó.
5. **Năm ưu tiên** là A01 → A02 → A03 → A04 → A05, với tiêu chí ở đầu báo cáo.
6. **Beta công khai** chưa nên mở. Beta giới hạn chỉ có cơ sở sau khi đóng các lỗi chặn trong phạm vi cung cấp, xác minh dữ liệu và chạy lại luồng thật trên gói dự kiến phát hành.
7. **Để đạt chất lượng thương mại**, cần bằng chứng phục hồi dữ liệu, quyền riêng tư và tài sản phân phối, E2E lặp được, onboarding và lỗi có hướng khắc phục, kiểm tra khả năng tiếp cận, chất lượng ngôn ngữ được đánh giá độc lập và số đo phiên dài trên máy mục tiêu.

**Bước tiếp theo sau khi duyệt** là [Phase 0 của lộ trình triển khai](IMPROVEMENT_ROADMAP.md). Đợt này dừng ở tài liệu.
