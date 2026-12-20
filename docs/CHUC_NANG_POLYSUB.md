# PolySub 2.1.0 · Danh sách chức năng đã kiểm chứng

**Rà soát ngày 19/12/2026** · [Bản đã gộp vào main · 42c0533](https://github.com/Nayup/PolySub/commit/42c053369bee4bf00a3b5154a6b634ac66b37da3) · [Kết quả GitHub Actions](https://github.com/Nayup/PolySub/actions/runs/50354737950)

**PolySub đã chạy được trọn quy trình học trên Chromium** trong các tình huống đã thử. Người học có thể chọn phụ đề, xem bản gốc kèm IPA và bản dịch, dừng hoặc lặp một câu, tra nghĩa, lưu từ rồi ôn lại. Việc nạp phụ đề cá nhân, xuất tệp, sao lưu và hoàn tác cũng đã qua kiểm tra.

Tài liệu ghi nhận **145 mục trong 14 nhóm**, gồm chức năng người dùng và các tình huống xử lý lỗi. Trong đó **113 mục** có kiểm tra trên trình duyệt và **32 mục** có kiểm tra ở cấp mã. Các con số này đếm dòng trong bảng, khác với số bài kiểm thử tự động.

> **Phạm vi đánh giá**
> Mỗi dòng mô tả hành vi đã hoạt động trong phạm vi ghi kèm. Các bài kiểm thử dùng tiện ích thật, trang video mẫu và phần lớn phản hồi dịch vụ mô phỏng. Việc lấy phụ đề từ một video cụ thể, độ chính xác của dịch thuật và thời gian đáp ứng của API bên ngoài còn phụ thuộc dữ liệu và dịch vụ tại thời điểm dùng.

## Tra nhanh

| Nhóm chức năng | Trên trình duyệt | Chỉ kiểm tra logic | Tổng |
|---|---:|---:|---:|
| [1. YouTube, Bilibili và lựa chọn phụ đề](#nhom-1) | 12 | 0 | 12 |
| [2. Hiển thị và đồng bộ phụ đề](#nhom-2) | 6 | 4 | 10 |
| [3. Popup, điều khiển video và luyện nghe](#nhom-3) | 12 | 2 | 14 |
| [4. IPA và phiên âm](#nhom-4) | 2 | 6 | 8 |
| [5. Tra từ, cụm từ và cả câu](#nhom-5) | 7 | 4 | 11 |
| [6. Sổ từ vựng và ôn tập](#nhom-6) | 10 | 2 | 12 |
| [7. Dịch phụ đề và cấu hình dịch vụ](#nhom-7) | 9 | 4 | 13 |
| [8. Nhập và xuất tệp phụ đề](#nhom-8) | 8 | 1 | 9 |
| [9. Lời bài hát và căn thời gian](#nhom-9) | 5 | 3 | 8 |
| [10. AI Sub và nhận dạng giọng nói](#nhom-10) | 7 | 1 | 8 |
| [11. Tùy chỉnh phụ đề và hiệu ứng](#nhom-11) | 12 | 0 | 12 |
| [12. Giao diện, cài đặt và khả năng sử dụng](#nhom-12) | 9 | 0 | 9 |
| [13. Sao lưu, nhập và hoàn tác](#nhom-13) | 8 | 1 | 9 |
| [14. Bộ nhớ đệm, quyền truy cập và dữ liệu](#nhom-14) | 6 | 4 | 10 |
| **Tổng cộng** | **113** | **32** | **145** |

**Cách đọc cột kiểm chứng**

- **Chromium** — Đã thử thao tác hoặc kết quả trong Chromium. Một số chi tiết xử lý được đối chiếu thêm bằng kiểm thử mã.
- **Cả hai** — Đã thử phần được nêu trên Chromium và Firefox. Đây là 10 mục nằm trong 113 mục trên trình duyệt. [Kịch bản Firefox](../tests/e2e/firefox_ui.py) có phạm vi hẹp hơn.
- **Logic** — Đã thử quy tắc xử lý, dữ liệu hoặc kết nối mô phỏng. Chưa xác nhận đầy đủ thao tác tương ứng từ đầu đến cuối trên trình duyệt.

[Xem phạm vi kiểm thử và giới hạn](#kiem-thu) · [Xem ảnh giao diện](audit/UI_REDESIGN.md)

## Chi tiết từng nhóm

<a id="nhom-1"></a>

### 1. YouTube, Bilibili và lựa chọn phụ đề

| Chức năng | Kết quả và phạm vi | Kiểm chứng |
|---|---|---|
| Bật và tắt PolySub | Dùng nút trên trình phát hoặc trong popup. Trạng thái tắt được giữ khi mở video khác và chặn dịch tự động. | Chromium |
| Phát video YouTube | Nhận diện video trên trang xem, lấy danh sách phụ đề và hiển thị bản đang chọn. | Chromium |
| Video YouTube nhúng | Khi có hai trình phát nhúng, popup gửi lệnh tới đúng khung và không phát lại lệnh đã gửi khi kết nối lại. | Chromium |
| YouTube Shorts và Live | Đã thử nhận diện hai đường dẫn và hiển thị SRT trên trình phát mô phỏng. Chưa kiểm chứng việc lấy phụ đề từ buổi phát trực tiếp thật. | Chromium |
| Chọn nguồn ban đầu | Đã thử ba danh sách mẫu. PolySub chọn tiếng Hàn khi video đặt làm mặc định, chọn bản tiếng Anh thủ công khi không có mặc định và chọn tiếng Pháp khi đó là bản thủ công đầu tiên còn phù hợp. | Chromium |
| Chọn thủ công | Giữ lựa chọn trên cùng video khi bấm lại vào trình phát và mở lại popup. Đã thử chuyển từ tiếng Anh sang Hàn tại giây 11. | Chromium |
| Phân biệt hai bản cùng tiếng | Phân biệt phụ đề của tác giả và phụ đề nhận dạng tự động (ASR), kể cả hai bản tiếng Hàn trên cùng video. | Chromium |
| Dự phòng khi YouTube trả phụ đề rỗng | Thử lấy bản chép lời công khai đúng ngôn ngữ. Với nhiều bản, chỉ thử `ko`, `ja`, `vi`, `en`, `zh`, `zh-Hans`, `zh-Hant` khi đủ dữ liệu phân biệt. Bỏ kết quả sai video hoặc mơ hồ. | Chromium |
| Chuyển video trong cùng tab | Xóa trạng thái video trước, bỏ phản hồi cũ và không để phụ đề cũ ghi đè nguồn mới. | Chromium |
| Bilibili | Đã nạp được phụ đề trên trình phát Bilibili mô phỏng. Riêng Chromium còn thử đọc JSON, đọc phụ đề đang hiển thị trên trang và xử lý khi video tạm dừng. | Cả hai |
| Đổi nguồn Bilibili | Giữ lựa chọn cuối cùng ngay cả khi hai yêu cầu mạng hoàn thành theo thứ tự ngược. | Chromium |
| Các trang Bilibili khác | Đã thử hiển thị SRT trên trang mô phỏng theo đường dẫn Bangumi, danh sách, Festival, Medialist, Xem sau, Cheese và tên miền trình phát. | Chromium |

[Xử lý nguồn video](../src/adapters/) · [Đổi ngôn ngữ và kết nối](../tests/e2e/priority_fixes.py) · [Bản chép lời YouTube](../tests/features/youtube-transcript.test.js) · [Bilibili](../tests/e2e/second_batch.py)

<a id="nhom-2"></a>

### 2. Hiển thị và đồng bộ phụ đề

| Chức năng | Kết quả và phạm vi | Kiểm chứng |
|---|---|---|
| Ba dòng độc lập | Bật hoặc tắt bản gốc, phiên âm và bản dịch mà không tải lại video. Chromium đã thử chỉ hiện IPA, Firefox đã thử bật phiên âm và tắt dịch. | Cả hai |
| Bảy tổ hợp hiển thị | Cả bảy tổ hợp còn ít nhất một dòng đều được kiểm tra để chỉ yêu cầu phần dữ liệu cần thiết. | Logic |
| Phụ đề có sẵn của YouTube | Tùy chọn tự ẩn khi PolySub có câu thay thế. Phụ đề gốc vẫn có thể hiện nếu không có câu thay thế. | Chromium |
| Lọc ký hiệu người nói | Bỏ `<<`, `>>` và dạng mã HTML ở mép dòng, giữ nội dung ở giữa và mốc từ. Áp dụng cho YouTube, Bilibili, SRT/VTT và kết quả Whisper. | Logic |
| Làm sạch câu YouTube | Xử lý đoạn JSON3, bỏ ký hiệu nhạc thừa và dòng lặp sát nhau nhưng giữ điệp khúc lặp ở đoạn sau. | Logic |
| Gộp câu ngắn | Có thể bật hoặc tắt. Khi gộp, giữ mốc thời gian của các phần có dữ liệu gốc. | Logic |
| Xử lý mốc bất thường | Giữ câu bắt đầu ở giây 0, câu cực ngắn và câu trùng mốc hợp lệ. Bỏ mốc sai và xử lý đoạn chồng lấn. | Chromium |
| Đồng bộ khi tua | Chuyển câu khi tua nhanh, tua lùi và xem trước câu ở vị trí đích trong khi video đang dừng hoặc chờ tải. | Chromium |
| Tô sáng theo từ | Ưu tiên mốc từng từ từ nguồn. Khi thiếu mốc, ước lượng theo thời lượng câu. Thay đổi tốc độ phát vẫn bám thời gian video. | Chromium |
| Phục hồi khi trình phát thay đổi | Gắn lại lớp phụ đề khi cần, tháo bộ nghe sự kiện cũ và ngừng cập nhật hình ảnh không cần thiết khi tab bị ẩn. | Chromium |

[Ảnh phụ đề](assets/ui/overlay.png) · [Bộ phân tích](../tests/parsers.test.js) · [Mốc từng từ](../tests/features/glow-sync.test.js) · [Ba lớp hiển thị](../tests/features/second-batch.test.js) · [Đồng bộ](../tests/features/fourth-batch.test.js)

<a id="nhom-3"></a>

### 3. Popup, điều khiển video và luyện nghe

| Chức năng | Kết quả và phạm vi | Kiểm chứng |
|---|---|---|
| Popup trên thanh công cụ | Mở bảng điều khiển, hiển thị trạng thái kết nối và hướng dẫn khi chưa có video. Các nút cần video bị vô hiệu hóa khi chưa kết nối. | Chromium |
| Cửa sổ nổi | Giao diện nổi có thể theo dõi tab video trong khi người dùng thao tác ngoài popup. Có kiểm tra tách trạng thái giữa các tab. | Chromium |
| Các bảng công cụ | Mở và đóng bảng kiểu phụ đề, lời bài hát, tải xuống. Trên Chromium, Esc đóng từng lớp và trả tiêu điểm về nút mở. | Cả hai |
| Danh sách theo thời gian | Hiện mốc phút, giây, đánh dấu câu đang phát và nhảy tới câu khi bấm vào dòng tương ứng. | Chromium |
| Tìm trong phụ đề | Lọc bản gốc, bản dịch và phiên âm đang bật. Tô sáng từ khóa và cập nhật kết quả khi bản dịch đến sau. | Chromium |
| Xem thêm câu | Đã thử 250 câu, lần lượt thấy 120, 200 và 250 dòng. Tìm kiếm hiển thị tối đa 200 kết quả và báo `200+` khi chạm ngưỡng. | Chromium |
| Điều khiển phát | Chuyển câu trước, câu sau, phát và tạm dừng. Trạng thái trong popup theo trình phát. | Chromium |
| Tự dừng để nghe nhại | Dừng cuối câu, có thiết lập mặc định. Khi đang tự dừng ở một câu, nút phát cho nghe lại câu đó. | Chromium |
| Lặp câu | Bật lặp từ popup, video quay lại đầu câu. Đã thử tắt lặp bằng phím `R` và kiểm tra lại trạng thái trên popup. | Chromium |
| Khoảng nghỉ giữa hai lần lặp | Lưu được các mức 0, 0,5, 1, 1,5, 2 và 3 giây. | Chromium |
| Phím điều khiển | Mặc định `A` câu trước, `S` phát hoặc dừng, `D` câu sau, `R` lặp. Có thể đổi từng phím hoặc tắt cả nhóm. | Logic |
| Bộ phím UniKey | Đổi sang `[`, `\`, `]`, `'` theo thứ tự trên và khôi phục bộ mặc định. Có kiểm tra riêng sự kiện gõ Telex. | Chromium |
| Bảo vệ thao tác nhập | Bỏ qua phím tắt trong ô nhập liệu và vùng soạn thảo để tránh điều khiển video khi đang gõ. | Logic |
| Điều hướng bằng phím | Dùng ↑ và ↓ để chọn câu, → để chuyển đến từ trên video. Dùng ← và → để chuyển từ, Enter hoặc Space để tra. | Chromium |

[Ảnh popup](assets/ui/popup.png) · [Danh sách câu](../src/features/popup/subtitle-list-view.js) · [Điều khiển phát](../src/features/overlay/playback-sync.js) · [Phím tắt và phát](../tests/features/content-store-and-sync.test.js) · [Giao diện](../tests/e2e/interface.py)

<a id="nhom-4"></a>

### 4. IPA và phiên âm

| Chức năng | Kết quả và phạm vi | Kiểm chứng |
|---|---|---|
| IPA tiếng Anh tại máy | Đọc hai từ điển Anh–Mỹ và Anh–Anh đi kèm bản dựng. IPA tiếng Anh có thể hiện ngay cả khi dịch trực tuyến thất bại. | Chromium |
| Chọn giọng | Chọn theo video, Anh–Mỹ hoặc Anh–Anh. Đổi giọng cập nhật nội dung và phần xem thử. Firefox đã thử giọng Anh–Anh. | Cả hai |
| Xử lý câu tiếng Anh | Có kiểm tra từ viết tắt, từ rút gọn, biến thể ngữ pháp, số thứ tự, giờ, đơn vị và dấu câu. | Logic |
| Phân biệt cách đọc theo ngữ cảnh | Chọn cách đọc cho từ có nhiều cách phát âm như `read`, `live` trong các mẫu đã kiểm tra. | Logic |
| Từ thiếu dữ liệu | Ký hiệu `≈` đánh dấu cách đọc ước lượng, `⟨…⟩` giữ từ chưa xác định. Hạn chế đoán với tên riêng và chuỗi lạ. | Logic |
| Tránh gán nhầm IPA | Phân tích ngôn ngữ và độ tin cậy của câu trước khi áp dụng IPA tiếng Anh. | Logic |
| Phiên âm chữ ngoài hệ Latin | Hỗ trợ Pinyin tiếng Trung, Romaji tiếng Nhật và Latinh hóa tiếng Hàn. Có mẫu thử cho tiếng Nga, Thái, Ả Rập và Hindi. Cần dịch vụ phiên âm trả kết quả. | Logic |
| Phiên âm độc lập với dịch | Có thể bổ sung phiên âm còn thiếu cho bản dịch đã lưu, không cần dịch lại toàn câu. | Logic |

[Từ điển và ngữ cảnh](../tests/providers/phonetic-ipa-and-romanization.test.js) · [Cách ghi nhận từ chưa biết](../tests/features/fourth-batch.test.js) · [Nguồn phiên âm](../src/providers/phonetic/)

<a id="nhom-5"></a>

### 5. Tra từ, cụm từ và cả câu

| Chức năng | Kết quả và phạm vi | Kiểm chứng |
|---|---|---|
| Tra từ trên video | Bấm từ trong dòng gốc để tạm dừng video và mở hộp tra gần từ đã chọn. Có trạng thái chờ và báo lỗi. | Chromium |
| Chọn cụm từ | Chọn nhiều từ để tra riêng cụm đó. Đã kiểm tra chọn “Good morning” trong câu “Good morning everyone”. | Chromium |
| Tra cả câu | Dùng nút tra câu trên thanh công cụ của phụ đề, không cần chọn từng từ. | Chromium |
| Tách từ | Tách chữ Unicode và xử lý ngôn ngữ ít dấu cách như Trung, Nhật, Hàn bằng bộ phân đoạn của trình duyệt khi có. | Logic |
| Nghĩa và phiên âm | Hiển thị nghĩa chính, phiên âm nếu có và kết quả theo ngôn ngữ nguồn. Đã thử tra từ tiếng Pháp trên video. | Chromium |
| Từ loại và nghĩa bổ sung | Nhóm các nghĩa theo từ loại. Đã thử một kết quả mô phỏng cho `river` có nhãn danh từ và hai nghĩa tiếng Việt. | Chromium |
| Giải nghĩa theo ngữ cảnh | Hiện ghi chú về nghĩa trong câu khi trình dịch AI cung cấp dữ liệu phù hợp. | Logic |
| Ví dụ song ngữ | Tìm ví dụ, có phương án dự phòng và bản dịch nếu có. Hộp tra hiển thị tối đa hai ví dụ, tô sáng từ đang học. | Logic |
| Nghe phát âm | Phát từ hoặc ví dụ qua âm thanh trực tuyến, có bộ nhớ đệm và phương án đọc bằng giọng trình duyệt khi khả dụng. | Logic |
| Tra liên tiếp | Kết quả cũ đến chậm không thay thế từ mới hoặc mở lại hộp người dùng vừa đóng. | Chromium |
| Đóng hộp tra | Đóng bằng nút hoặc Esc. Khi mở bằng bàn phím, tiêu điểm trở về từ đã chọn. Có kiểm tra bố cục toàn màn hình. | Chromium |

[Ảnh tra cứu](assets/ui/dict.png) · [Hộp tra](../src/features/lookup/dict-popup.js) · [Ví dụ và phát âm](../tests/features/lookup-examples-and-speech.test.js) · [Tra câu](../tests/e2e/design.py)

<a id="nhom-6"></a>

### 6. Sổ từ vựng và ôn tập

| Chức năng | Kết quả và phạm vi | Kiểm chứng |
|---|---|---|
| Lưu từ hoặc câu | Bấm ngôi sao trong hộp tra hoặc dùng bàn phím. Dấu sao báo đã lưu sau khi thao tác thành công. | Chromium |
| Lưu ngữ cảnh | Giữ nội dung đã tra, nghĩa, phiên âm nếu có, câu mẫu, ngôn ngữ, URL video, thời điểm phát và thời điểm lưu. | Chromium |
| Chống trùng | So sánh nội dung đã lưu không phân biệt chữ hoa, chữ thường. Tránh ghi thêm bản trùng. | Logic |
| Giới hạn lưu | Tối đa 5.000 mục. Khi đủ số lượng hoặc hết dung lượng, báo lỗi và giữ dữ liệu cũ để người dùng có thể giải phóng chỗ rồi thử lại. | Logic |
| Danh sách và phân trang | Hiện số kết quả, 50 mục mỗi trang và trạng thái trống. Đã thử qua trang thứ hai với 51 mục. | Chromium |
| Tìm từ | Tìm theo từ, nghĩa hoặc câu ngữ cảnh, không phân biệt hoa thường. Lọc mới đưa danh sách về trang đầu. | Chromium |
| Ôn tập | Ẩn nghĩa, xem và ẩn lại đáp án từng mục. Có thể trở lại danh sách thông thường. | Chromium |
| Quay lại video | Liên kết có mốc giây. Đã kiểm tra URL có `t=11` cho mục lưu ở giây 11. Việc tua tới đó phụ thuộc trang video. | Chromium |
| Nghe lại từ | Đã xác nhận nút loa của từ vừa lưu gửi đúng nội dung cần đọc. Âm thanh thực tế phụ thuộc dịch vụ hoặc giọng đọc sẵn có. | Chromium |
| Xóa từng mục | Xóa đúng mục đang chọn, cập nhật bộ đếm, kết quả lọc và trang đang xem. | Chromium |
| Xóa toàn bộ | Có hộp xác nhận, hủy bằng Esc và kiểm tra lại danh sách sau khi xóa. | Chromium |
| Xuất CSV | Xuất toàn bộ danh sách kể cả khi đang lọc. Gồm từ, phiên âm, nghĩa, câu, ngôn ngữ và URL. Đã đọc lại dữ liệu tiếng Việt có dấu phẩy và dấu ngoặc kép. | Chromium |

[Ảnh ôn tập](assets/ui/study.png) · [Màn hình từ vựng](../src/features/options/vocab-tab.js) · [Ghi dữ liệu và giới hạn](../tests/features/second-batch.test.js) · [Bài thử ôn tập](../tests/e2e/design.py)

<a id="nhom-7"></a>

### 7. Dịch phụ đề và cấu hình dịch vụ

| Chức năng | Kết quả và phạm vi | Kiểm chứng |
|---|---|---|
| Ngôn ngữ đích | Đã thử lưu cả bảy lựa chọn gồm Việt, Anh, Nhật, Hàn, Trung giản thể, Đức và Pháp. Kết quả này xác nhận bộ chọn. | Chromium |
| Chọn trình dịch | Popup và cài đặt cùng hiển thị bảy lựa chọn. Thay đổi nhà cung cấp hoặc cấu hình liên quan làm mới dữ liệu dịch cần thiết. | Chromium |
| Dịch theo vị trí phát | Dịch theo nhóm quanh câu đang xem, ưu tiên vị trí mới sau khi tua. Có tùy chọn bật hoặc tắt dịch theo cửa sổ trượt. | Chromium |
| Bỏ qua phần không cần dịch | Không tự dịch khi chỉ bật dòng gốc. Nhận biết trường hợp cùng ngôn ngữ và ghi nhận dòng đã bỏ qua. | Chromium |
| Gộp yêu cầu | Tránh gửi lặp câu giống nhau trong một nhóm. Hai tab có thể dùng chung kết quả đang chờ nếu cấu hình khớp. | Logic |
| Dịch lại | Cho phép yêu cầu kết quả mới, không để phản hồi cũ ghi đè kết quả sau khi làm mới. | Chromium |
| Dịch đầy đủ | Có lệnh dịch cả video trước khi tải, kể cả lúc đang chỉ xem dòng gốc. Cho dịch tiếp phần còn thiếu. | Chromium |
| Dịch dự phòng | Chọn tự động, chỉ Google, chỉ Bing hoặc tắt. Chỉ chuyển sang dịch vụ được phép và chỉ xử lý lại các dòng cần thiết. | Logic |
| Phản hồi không hợp lệ | Tách lô hoặc thử lại nếu dịch vụ trả sai số dòng, sai chỉ mục hay sai định dạng. Không đưa nội dung lỗi vào phụ đề. | Logic |
| Mạng chậm và quá tải | Giới hạn thời gian và số yêu cầu đồng thời, xử lý phản hồi 429, chỉ dẫn chờ và hủy khi ngữ cảnh không còn phù hợp. | Logic |
| Thiết lập dịch vụ | Lưu khóa, địa chỉ và tên mô hình tùy nhà cung cấp. Giữ bản nháp khi tab khác lưu thay đổi, báo lỗi nếu không lưu được. | Chromium |
| Thử cấu hình | Nút thử dùng cấu hình đang nhập, hiển thị bản dịch mẫu. Đã thử với phản hồi Google mô phỏng. | Chromium |
| Lời nhắc AI | Soạn, lưu, tải lại và đặt lại lời nhắc. `{{targetLang}}` được thay bằng tên ngôn ngữ đích khi tạo yêu cầu dịch. | Chromium |

**Bảy lựa chọn trong bộ dịch**

| Dịch vụ | Cấu hình và điều kiện sử dụng |
|---|---|
| Google | Không yêu cầu người dùng nhập khóa. Dịch theo nhóm qua mạng. |
| Bing / Microsoft | Cần quyền truy cập Bing và dữ liệu xác thực do dịch vụ cung cấp. |
| MyMemory | Có trường email tùy chọn. Cần ngôn ngữ nguồn xác định. Khi nguồn là tự động, có thể chuyển sang dịch vụ dự phòng được phép. |
| Gemini | Cần khóa Gemini và mô hình khả dụng. |
| Groq | Cần khóa Groq và mô hình dịch đã chọn. Dịch văn bản và nhận dạng giọng nói là hai thao tác riêng. |
| Ollama | Cần máy chủ Ollama đang chạy, địa chỉ hợp lệ và mô hình đã cài. |
| API tương thích OpenAI | Nhập địa chỉ, tên mô hình và khóa nếu máy chủ yêu cầu. Có thể cấu hình OpenAI, OpenRouter hoặc máy chủ tương thích. |

Cả bảy bộ kết nối đã được thử với phản hồi hợp lệ và phản hồi lỗi mô phỏng. Khả năng truy cập, hạn mức, chi phí và chất lượng dịch thực tế tùy dịch vụ.

[Kiểm tra bảy bộ kết nối](../tests/features/third-batch.test.js) · [Dịch theo nhóm](../tests/e2e/second_batch.py) · [Cấu hình và thử dịch](../src/features/options/providers-tab.js) · [Giới hạn yêu cầu](../tests/features/fourth-batch.test.js)

<a id="nhom-8"></a>

### 8. Nhập và xuất tệp phụ đề

| Chức năng | Kết quả và phạm vi | Kiểm chứng |
|---|---|---|
| Chọn video đích | Mở trang nạp từ popup, chọn tab video, làm mới danh sách rồi gửi phụ đề tới tab đã chọn. | Cả hai |
| Chọn tệp | Đã chọn tệp SRT và VTT mẫu, kiểm tra nội dung trong ô chỉnh sửa và phụ đề hiển thị trên video. | Chromium |
| Dán và chỉnh sửa | Dán nội dung, chọn tiếng nguồn, áp dụng và xem số câu đã nạp hoặc thông báo lỗi. Firefox đã thử trường hợp SRT. | Cả hai |
| Ngôn ngữ của tệp | Tự động hoặc chỉ định Anh, Nhật, Hàn, Trung, Đức, Pháp. Đã kiểm tra từng lựa chọn trong bộ chọn nguồn. | Chromium |
| Đọc SRT và WebVTT | Hỗ trợ BOM, nhiều kiểu xuống dòng, dấu chấm hoặc phẩy ở phần giây, định dạng thẻ và tùy chọn dòng WebVTT. | Logic |
| Giữ nguồn đã chọn | Tệp hợp lệ có hiệu lực ngay cả khi video đang dừng. Phụ đề mạng về muộn không ghi đè tệp đã nạp. | Chromium |
| Kiểm tra trước khi tải | Báo số câu đã dịch, bỏ qua, đang chờ và lỗi. Có thể thử lại phần thiếu hoặc xác nhận tải bản chưa đủ. | Chromium |
| Ngăn tải nhầm | Khi đổi video, nguồn hoặc ngôn ngữ, xác nhận cũ mất hiệu lực. Không thay thế câu chưa dịch bằng câu gốc trong bản chỉ chứa bản dịch. | Chromium |
| Năm kiểu xuất | Đã tải và đọc lại SRT song ngữ, SRT gốc, SRT dịch, VTT song ngữ và TXT song ngữ không mốc giờ. | Chromium |

[Trang nạp tệp](../src/features/options/srt-tab.js) · [Đọc và xuất tệp](../src/core/parsers/srt-vtt.js) · [Kiểm tra tải thực tế](../tests/e2e/third_batch.py)

<a id="nhom-9"></a>

### 9. Lời bài hát và căn thời gian

| Chức năng | Kết quả và phạm vi | Kiểm chứng |
|---|---|---|
| Tìm lời theo video | Dùng mã video, tiêu đề, tên kênh và thời lượng khi có. Bỏ kết quả cũ nếu người dùng chuyển video trong lúc tìm. | Logic |
| Tìm thủ công | Nhập tên bài hoặc ca sĩ, bấm Tìm hoặc Enter. Đã kiểm tra cả hai cách với dữ liệu lời mẫu. | Chromium |
| Các nguồn lời | Đã thử dữ liệu mẫu cho LyricsPlus, SimpMusic, LRCLIB và Kugou. Có trường hợp chuyển sang Kugou khi các nguồn trước không có kết quả. | Chromium |
| Đọc lời đồng bộ | Xử lý LRC, eLRC và dữ liệu có cấu trúc. Giữ mốc dòng, mốc từ, phần điệp khúc và độ lệch trong dữ liệu nguồn. | Logic |
| Chỉnh nhanh thời gian | Đẩy sớm hoặc trễ 0,5 hay 1 giây. Dịch chuyển cả mốc câu và mốc từ. | Chromium |
| Lưu độ lệch riêng | Nhớ theo video, kể cả giá trị 0 do người dùng đặt. Khi ghi lỗi có thể thử lại. | Chromium |
| Trở về tự động | Phân biệt đặt lệch bằng 0 với xóa độ lệch thủ công để dùng lại mốc tự động. | Chromium |
| Căn theo đoạn mở đầu | Khi bật tùy chọn và cấp quyền, dùng dữ liệu SponsorBlock để ước tính thời lượng mở đầu cho nguồn phù hợp. | Logic |

[Nguồn lời](../src/providers/lyrics/registry.js) · [Xử lý mốc](../src/features/overlay/lyrics-controller.js) · [Kiểm tra lời bài hát](../tests/e2e/third_batch.py) · [Đọc LRC](../tests/characterization/parsers-golden.test.js)

<a id="nhom-10"></a>

### 10. AI Sub và nhận dạng giọng nói

| Chức năng | Kết quả và phạm vi | Kiểm chứng |
|---|---|---|
| Khởi động và dừng AI Sub | Kiểm tra cấu hình trước khi thu âm thanh từ video. Tắt PolySub dừng thu kể cả khi đang khởi động. Cần tự bật lại AI Sub sau đó. | Chromium |
| Chọn máy chủ | Đã lưu được hai chế độ Groq Whisper và Whisper cục bộ với quyền mô phỏng. Groq cần khóa, máy chủ riêng cần URL tương thích. | Chromium |
| Ngôn ngữ lời nói | Đã thử lưu tự nhận diện và năm lựa chọn Anh, Nhật, Hàn, Trung, Việt. Đây là ngôn ngữ âm thanh đầu vào. | Chromium |
| Thu âm thanh theo đoạn | Ghi âm từ phần tử video, gắn mốc theo vị trí phát và giữ thứ tự kết quả. Đã thử tốc độ 0,5×, 1× và 2×. | Chromium |
| Xử lý nhận dạng chậm | Đã thử phản hồi trễ 0, 2 và 8 giây. Khi tua, bỏ âm thanh dở dang để không ghép vào vị trí mới. | Chromium |
| Giới hạn hàng đợi | Giữ tối đa ba đoạn chờ, bỏ đoạn chờ cũ nhất khi đầy và thông báo phần bị bỏ. Không bảo đảm giữ mọi câu khi xử lý quá chậm. | Logic |
| Đưa kết quả về phụ đề | Làm sạch văn bản, bỏ mốc sai và đưa đoạn nhận dạng vào dòng thời gian. Có thể dịch tiếp theo thiết lập hiển thị. | Chromium |
| Nhận dạng cục bộ với mô hình thật | Whisper tiny.en nhận đúng “The weather is beautiful today.” từ 2,34 giây âm thanh tổng hợp. Câu xuất hiện ở mốc 0 đến 2.294 mili giây. | Chromium |

Phép thử mô hình thật dùng bộ nối thay cho đường truyền HTTP. Mô hình nằm riêng trên máy thử. Kết quả một câu chưa cho biết tỷ lệ nhận dạng đúng với giọng nói tự nhiên, nhạc nền hoặc ngoại ngữ khác.

[Thu âm và độ trễ](../tests/e2e/whisper.py) · [Thử mô hình cục bộ](../tests/e2e/whisper_local.py) · [Kết nối máy chủ](../src/providers/asr/whisper-client.js)

<a id="nhom-11"></a>

### 11. Tùy chỉnh phụ đề và hiệu ứng

| Chức năng | Kết quả và phạm vi | Kiểm chứng |
|---|---|---|
| Xem trước | Chọn câu mẫu tiếng Anh hoặc tiếng Trung và xem thay đổi trong cài đặt trước khi quay lại video. | Chromium |
| Kiểu chữ từng dòng | Đã thay đổi và đọc lại cỡ, màu riêng của dòng gốc, phiên âm và bản dịch. | Chromium |
| Kích thước và nền | Điều chỉnh và lưu độ mờ nền, khoảng cách từ đáy và độ rộng tối đa của vùng phụ đề. | Chromium |
| Kéo phụ đề | Dùng tay nắm kéo khung và giữ vị trí trong trình phát, kể cả với phụ đề dài nhiều dòng trên video nhỏ. | Chromium |
| Đặt lại | Có nút đặt lại vị trí kéo và nút đặt lại toàn bộ kiểu hiển thị. Đã kiểm tra giá trị lưu sau khi dùng hai nút. | Chromium |
| Bốn kiểu khung | Đã thử lưu từng kiểu gồm nền tối, kính mờ cổ điển, kính mờ xanh ngọc và chữ viền điện ảnh không khung. | Chromium |
| Hai kiểu kính mờ | Cổ điển có độ nhòe 14 px và bo 10 px. Xanh ngọc có nền chuyển sắc, độ nhòe 18 px và bo 12 px. Lựa chọn kính cũ giữ kiểu cổ điển. | Cả hai |
| Hiệu ứng từ | Đã chọn và đọc lại đủ 15 hiệu ứng cùng chế độ tắt. Có kiểm tra phép tính chuyển động của một số kiểu, chưa đánh giá độ mượt từng kiểu trên mọi thiết bị. | Chromium |
| Màu và tốc độ hiệu ứng | Cho phép thay đổi và lưu màu phát sáng, tốc độ chạy. Phần xem thử dùng các tùy chọn này. | Chromium |
| Chuyển câu | Lưu được cả năm lựa chọn gồm đổi ngay, Slide-Up, Fade Silk, Cascade Wave và Letter Expand. | Chromium |
| Giảm chuyển động | Tôn trọng thiết lập giảm chuyển động của hệ thống khi hiển thị giao diện. | Chromium |
| Đồng bộ và lưu kiểu | Chỉnh ở popup hoặc cài đặt, xem cập nhật qua cửa sổ kia và trên video. Giữ hai thay đổi đồng thời ở hai trường khác nhau. | Chromium |

**Danh sách 15 hiệu ứng từ**

| Nhóm để tra nhanh | Tên hiển thị |
|---|---|
| Chạy sáng và quét | Lyric Glow, Lyric Glow + Sóng ánh sáng, Karaoke Sweep |
| Nhấn từ | Pop / Float, Pill Highlight, Underline Glow, Spotlight Blur |
| Màu sắc và chuyển động | Aurora Gradient, Ocean Wave, Liquid Ribbon, Soundwave Equalizer |
| Chuyển động theo nhịp | Jelly Bounce, Starlight Drift, Neon Pulse Wave, Bass Impact |

[Ảnh kính cổ điển](assets/ui/glass.png) · [Ảnh kính xanh ngọc](assets/ui/glass-mint.png) · [Đăng ký hiệu ứng](../tests/effects/animator.test.js) · [Đồng bộ cài đặt](../tests/e2e/third_batch.py) · [Xem trước](../tests/e2e/design.py)

<a id="nhom-12"></a>

### 12. Giao diện, cài đặt và khả năng sử dụng

| Chức năng | Kết quả và phạm vi | Kiểm chứng |
|---|---|---|
| Bảy trang cài đặt | Tổng quan, Kiểu phụ đề, Trình dịch và API, Lời nhắc AI, Nạp phụ đề, Từ vựng đã lưu, Sao lưu và khôi phục. | Cả hai |
| Ba ngôn ngữ giao diện | Chuyển và lưu tiếng Việt, Anh, Trung. Bộ kiểm tra còn đối chiếu khóa dịch giữa ba ngôn ngữ. | Chromium |
| Hai giao diện màu | Chọn Classic hoặc Starlight. Xác nhận đổi chủ đề và lưu qua các màn hình đã thử. | Cả hai |
| Điều hướng nhanh | Đã thử chuyển đến đúng trình dịch, ngôn ngữ đích và ô chỉnh phím tắt từ Tổng quan. Có lối tắt tới kiểu phụ đề, sao lưu và thông tin dữ liệu. | Chromium |
| Tìm cài đặt | Lọc danh mục, đánh dấu mục liên quan và báo khi không khớp. Đã thử tìm Gemini và truy vấn không có kết quả. | Chromium |
| Dùng bàn phím | Bộ chọn hiệu ứng hỗ trợ phím điều hướng, Home, End, Enter và Esc. Nút nhận lại tiêu điểm khi đóng bảng. | Chromium |
| Xác nhận thao tác | Hộp thoại nhập dữ liệu và xóa danh sách có nút hủy. Khi nhập bản sao lưu, tiêu điểm ban đầu đặt ở Hủy. | Chromium |
| Màn hình hẹp và rộng | Chromium đã qua 168 trường hợp bố cục và tên điều khiển. Firefox đã thử bảy trang ở độ rộng cửa sổ 410, 768 và 1.280 px. | Cả hai |
| Phản hồi khi lưu | Phân biệt cấu hình đã lưu và bản nháp, thông báo khi không có quyền, hết dung lượng hoặc mất kết nối. | Chromium |

[Tổng quan](assets/ui/overview.png) · [Bản hẹp](assets/ui/appearance320.png) · [Kiểm tra Chromium](../tests/e2e/interface.py) · [Kiểm tra Firefox](../tests/e2e/firefox_ui.py) · [Ngôn ngữ](../tests/manifest-and-i18n.test.js)

<a id="nhom-13"></a>

### 13. Sao lưu, nhập và hoàn tác

| Chức năng | Kết quả và phạm vi | Kiểm chứng |
|---|---|---|
| Xuất JSON | Sao lưu cài đặt, kiểu phụ đề, từ vựng và độ lệch lời đã lưu. Có lối tắt từ Tổng quan. | Chromium |
| Xử lý khóa API | Bản xuất mặc định bỏ khóa Gemini, Groq và dịch vụ tùy chỉnh. Có tùy chọn đưa khóa vào tệp. Nếu tệp nhập không có trường khóa, PolySub giữ giá trị hiện tại. | Chromium |
| Kiểm tra tệp nhập | Từ chối JSON hỏng, kiểu dữ liệu sai và bộ từ vựng không có mục hợp lệ. Dữ liệu hiện có được giữ nguyên khi từ chối. | Chromium |
| Xem trước thay đổi | Liệt kê nhóm cài đặt, số mục thêm, thay thế, xóa, bỏ qua và cảnh báo danh sách rỗng trước khi áp dụng. | Chromium |
| Hủy khôi phục | Bấm Hủy hoặc Esc trước khi xác nhận để giữ nguyên dữ liệu. | Chromium |
| Nhập một phần | Chỉ áp dụng trường cài đặt được cung cấp. Nếu tệp có danh sách từ hoặc bảng độ lệch, toàn bộ tập tương ứng sẽ được thay thế. | Chromium |
| Kiểm tra thay đổi đồng thời | Đã thêm từ sau khi hộp xác nhận nhập mở. PolySub yêu cầu xem lại và giữ nguyên từ vừa thêm. | Chromium |
| Hoàn tác lần nhập gần nhất | Lưu một bản phục hồi cục bộ của dữ liệu bị thay thế. Đã thử hoàn tác và kiểm tra lại từ, khóa API, ngôn ngữ và độ lệch. | Chromium |
| Giữ lựa chọn đám mây | Tệp sao lưu không được tự cấp quyền mới để gửi dữ liệu từ chế độ cục bộ lên dịch vụ đám mây. | Logic |

[Kiểm tra dữ liệu](../tests/platform/storage.test.js) · [Giao diện sao lưu](../src/features/options/backup-tab.js) · [Quy tắc nhập](../src/core/backup.js) · [Kiểm tra khôi phục A01](../tests/e2e/priority_fixes.py)

<a id="nhom-14"></a>

### 14. Bộ nhớ đệm, quyền truy cập và dữ liệu

| Chức năng | Kết quả và phạm vi | Kiểm chứng |
|---|---|---|
| Dùng lại kết quả | Có bộ nhớ tạm và kho IndexedDB. Thời hạn đọc lại từ IndexedDB là 30 ngày cho bản dịch, 7 ngày cho lời bài hát. | Logic |
| Tách cấu hình | Phân biệt kết quả theo trình dịch, mô hình, máy chủ, lời nhắc và lựa chọn ngôn ngữ liên quan. | Logic |
| Giới hạn dung lượng đệm | Có cơ chế thu gọn dữ liệu cũ. Đã thử ghi, đọc và thu gọn với hơn 12.000 mục trong IndexedDB của Chromium. | Chromium |
| Xóa bộ nhớ đệm | Xóa từ trang Trình dịch và API, ngăn phản hồi muộn khôi phục dữ liệu vừa xóa. Từ vựng có thao tác quản lý riêng. | Chromium |
| Chế độ cục bộ | Khi chọn Ollama hoặc API tùy chỉnh ở địa chỉ vòng lặp, mặc định chặn dịch dự phòng trực tuyến, tìm lời qua mạng và Groq Whisper. Có thể chủ động cho phép đám mây. | Chromium |
| Quyền theo dịch vụ | Xử lý các trường hợp cấp đủ, thiếu, bị từ chối và bị thu hồi. Bài thử mô phỏng phản hồi cấp quyền của trình duyệt. | Chromium |
| Đồng bộ nhiều nơi | Hợp nhất thay đổi từ popup, cài đặt và trang video, tránh mất trường không liên quan khi hai nơi lưu gần nhau. | Chromium |
| Cấu hình cũ | Đọc lựa chọn hiển thị và phiên âm từ phiên bản trước, chuyển sang thiết lập từng dòng và giữ trạng thái sau khi nạp lại. | Chromium |
| Giới hạn lệnh từ trang video | Kiểm tra nguồn gửi, tên miền, video, loại lệnh và trường cho phép sửa. Có bài thử từ chối thông điệp giả và địa chỉ phụ đề không hợp lệ. | Logic |
| Tách khóa khỏi dữ liệu hiển thị | Loại khóa khỏi phần cấu hình chuyển sang giao diện phụ đề. Tiến trình nền đọc khóa đã lưu cho yêu cầu cần xác thực. | Logic |

Chọn **Whisper cục bộ** chỉ thay đổi nơi nhận âm thanh. Muốn xử lý văn bản tại máy, cần kiểm tra riêng trình dịch, địa chỉ máy chủ và tùy chọn đám mây. Trang YouTube hoặc Bilibili vẫn dùng mạng.

[Thông tin dữ liệu](../PRIVACY.txt) · [Kiểm tra chế độ cục bộ](../tests/e2e/privacy_cache.py) · [Kho dữ liệu](../src/platform/idb-cache.js) · [Quyền và nguồn gửi](../tests/security/security-boundaries.test.js) · [Ghi dữ liệu](../src/platform/storage-coordinator.js)

<a id="kiem-thu"></a>

## Phạm vi kiểm thử và giới hạn

| Lần kiểm tra | Kết quả có thể đối chiếu |
|---|---|
| [GitHub Actions trên main](https://github.com/Nayup/PolySub/actions/runs/50354737950) | Thành công trên Ubuntu 24.04. 167/167 bài kiểm tra Node đạt, 23 tệp của bản dựng theo dõi thay đổi khớp bản dựng sạch và 7 nhóm E2E Chromium đều đạt. |
| [Kiểm tra gói cài Chromium](../tests/e2e/verify_release.py) | Đóng gói, giải nén, đối chiếu từng tệp rồi chạy các nhóm `priority_fixes`, `second_batch`, `third_batch`, `interface`, `design`, `privacy_cache` và `whisper`. |
| Kiểm tra lại trên Windows | Cây mã nguồn `b938cc9` trùng với bản gộp `42c0533`. Chạy lại `npm test` đạt 167/167. Kiểm tra cấu trúc 97 mô-đun đạt. |
| Firefox 162.0.1 trên Windows | Dựng bằng `npm run build:firefox` và chạy `python -B tests/e2e/firefox_ui.py` trên hồ sơ tạm. Đạt cả hai nhóm kiểm tra giao diện và phụ đề. Đây là bản MV3 `dist-firefox` dựng từ mã PolySub, chưa ký phát hành. |
| Whisper cục bộ trên Windows | [Bài thử riêng](../tests/e2e/whisper_local.py) dùng mô hình tiny.en có sẵn trên máy. Câu mẫu được nhận diện đúng và chuyển về phụ đề. |

### Những thao tác thử bổ sung trong lần rà soát này

Các thao tác dưới đây dùng hồ sơ Chromium tạm và dữ liệu mẫu riêng. Chúng bổ sung cho bộ kiểm thử trong kho mã và chưa được đưa vào quy trình CI.

| Tình huống | Cách đối chiếu |
|---|---|
| Video và nguồn phụ đề | Dùng ba danh sách nguồn để kiểm tra thứ tự chọn. Nạp SRT trên hai dạng đường dẫn YouTube và bảy dạng Bilibili bổ sung. Mở cả SRT lẫn VTT bằng ô chọn tệp. |
| Học theo câu | Dùng 250 câu, nạp thêm hai lần, tìm kiếm, bật lặp và tắt bằng `R`. Bật tự dừng rồi bấm `S` để nghe lại. |
| Từ vựng | Chọn cụm từ, kiểm tra nhiều nghĩa của từ, kiểm tra yêu cầu phát âm. Với danh sách 51 mục, chuyển trang, lọc ba trường, đọc lại CSV và xóa một mục. |
| Cấu hình | Đọc lại các lựa chọn đã lưu cho ba ngôn ngữ giao diện, bảy ngôn ngữ đích, sáu mức nghỉ khi lặp, hai bộ phím, hai chế độ Whisper và sáu lựa chọn ngôn ngữ nói. |
| Trình bày | Thay đổi 11 thông số, chọn từng kiểu khung, hiệu ứng từ và chuyển câu. Kiểm tra dữ liệu lưu, đặt lại và đối chiếu giá trị mặc định. |
| Dữ liệu và dịch vụ | Thử tìm cài đặt, lưu và đặt lại lời nhắc, thử dịch mẫu, tìm lời bằng Enter và nút Tìm. Khi thay đổi từ vựng trong lúc đang xác nhận nhập, tiện ích chặn ghi đè. |

### Những điều chưa thể kết luận từ các bài thử

- **Nguồn video thật** có thể thay đổi giao diện, giới hạn theo tài khoản hoặc không cung cấp bản phụ đề mong muốn. [Báo cáo Chrome trước đây](../FINAL_BROWSER_E2E_REPORT.md) thuộc bản dựng cũ, chỉ dùng để tham khảo.
- **Dịch vụ ngoài** cần đúng quyền, khóa và hạn mức. Chưa kiểm tra trực tuyến tất cả tổ hợp ngôn ngữ, nhà cung cấp, đường truyền, giọng đọc và nguồn lời bài hát.
- **Firefox** mới có kiểm tra riêng cho các mục đã ghi. Chưa xác minh đầy đủ AI Sub, mọi trình dịch, tải tệp và tính tương thích với từng phiên bản Firefox.
- **Phát hành thương mại** cần xem xét riêng các điều kiện phân phối dữ liệu IPA và các hạng mục trong [báo cáo trước beta](audit/BETA_READINESS.md). Kết quả trên chỉ phản ánh chức năng và các kịch bản đã thử.
