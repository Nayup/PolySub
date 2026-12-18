# PolySub 2.1.0 · Thiết kế trải nghiệm học qua video

Giao diện ưu tiên câu đang phát. Người học có thể đọc, nghe, tra nghĩa và lưu lại một câu ngay trên video. Trang cài đặt dành cho việc tùy chỉnh sâu, quản lý dịch vụ và ôn tập.

![Tra từ tiếng Anh trên phụ đề ba dòng với IPA và bản dịch tiếng Việt](../assets/ui/dict.png)

Ảnh chụp từ tiện ích chạy trong Chromium. Trình phát, nội dung video, phản hồi dịch và từ vựng đều dùng dữ liệu mẫu. Hình nền là [tranh vector trong mã nguồn](../../src/features/ui-shared/valley.svg).

## Những khu vực đã rà soát và thiết kế lại

| Khu vực | Vấn đề cần giải quyết | Cách sử dụng mới |
| --- | --- | --- |
| [Popup và cửa sổ nổi](../assets/ui/popup.png) | Nhiều công cụ cạnh tranh với nội dung học. Khó tìm lại câu hiện tại khi cuộn. | Chọn nguồn, ngôn ngữ và dịch vụ ở trên. Tìm trong phụ đề, đọc theo thời gian ở giữa. Điều khiển phát, tự dừng và lặp câu luôn ở dưới. Khi chưa kết nối có liên kết mở video. |
| [Ba bảng công cụ](../assets/ui/appearance320.png) | Không gian hẹp, khó quay về vị trí đang thao tác bằng bàn phím. | Mỗi lần mở một bảng để chỉnh phụ đề, tìm và đồng bộ lời bài hát hoặc tải phụ đề. Giữ các lựa chọn định dạng, tiến độ và xác nhận tải bản dịch chưa đủ. Esc đóng từng lớp và trả tiêu điểm về nút mở. |
| [Phụ đề trên video](../assets/ui/overlay.png) | Câu nhiều dòng ở sát cạnh trình phát có thể làm mất vùng tương tác. Tra cả câu bằng cách chọn văn bản tốn thao tác. | Tách thứ bậc bản gốc, phiên âm và bản dịch. Thanh công cụ nằm trên câu, có tay nắm để kéo và nút tra cả câu. Vùng hiển thị tự giới hạn theo trình phát. Giữ cỡ chữ, màu và vị trí đã lưu. |
| [Hộp tra cứu](../assets/ui/dict.png) | Phát âm, nghĩa, ví dụ và thao tác lưu cần dễ phân biệt trên nền video thay đổi. | Nhấn từ hoặc chọn cụm từ. Có thể nghe phát âm, đọc ví dụ và lưu bằng dấu sao. Đóng hộp để tiếp tục từ vị trí vừa tra. |
| [Tổng quan](../assets/ui/overview.png) | Nhiều lựa chọn cấu hình nhưng khó thấy ngay tác động. | Xem thử phụ đề, chuyển nhanh đến ngôn ngữ, dịch vụ hoặc phím tắt. Tìm cài đặt từ thanh điều hướng. Có thông tin xử lý dữ liệu và lối vào sao lưu. |
| [Kiểu phụ đề](../assets/ui/appearance.png) | Cần đối chiếu chữ, IPA và hiệu ứng trong khi chỉnh. | Bản xem trước dùng chung hiệu ứng với video, giữ trong tầm nhìn trên màn hình rộng. Đổi câu mẫu, chọn giọng Anh–Mỹ hoặc Anh–Anh, chỉnh từng dòng, kiểu nền và hiệu ứng chuyển câu. |
| Trình dịch và API, lời nhắc AI | Khó phân biệt cài đặt tự lưu với nội dung đang soạn. | Nhóm theo dịch vụ, phân biệt bản nháp và nút lưu. Giữ cách cấp quyền và lưu của từng dịch vụ. |
| Nạp phụ đề | Cần kiểm tra đúng tab, ngôn ngữ và nội dung trước khi nạp. | Chọn video đích, ngôn ngữ nguồn, tải tệp SRT/VTT hoặc dán và chỉnh văn bản. Xem kết quả ngay trong trang. |
| [Từ vựng đã lưu](../assets/ui/study.png) | Danh sách hiện sẵn nghĩa khiến việc tự kiểm tra trí nhớ khó hơn. | Chọn Ôn tập để ẩn nghĩa và mở từng đáp án. Giữ phát âm, tìm kiếm, ngữ cảnh, liên kết về thời điểm video, xóa, phân trang và xuất CSV. |
| Sao lưu và khôi phục | Hộp xác nhận mặc định tách khỏi nội dung đang xem. | Tách nhập và xuất. Xem thay đổi trước khi khôi phục hoặc hoàn tác. Hộp thoại ưu tiên nút Hủy, hỗ trợ Esc và trả lại tiêu điểm. |

## Hai kiểu kính mờ

Mở **Kiểu phụ đề → Kiểu khung phụ đề** từ popup hoặc trang cài đặt. Cả hai kiểu đều dùng thanh **Độ mờ nền** và áp dụng ngay lên video.

| Kiểu | Nền và khung | Độ nhòe |
| --- | --- | --- |
| [Kính mờ cổ điển](../assets/ui/glass.png) | Xanh đêm, viền trắng mảnh, bo góc 10 px, đệm 9 × 20 px | 14 px |
| [Kính mờ xanh ngọc](../assets/ui/glass-mint.png) | Xanh ngọc chuyển sang xanh đêm, viền xanh nhạt, bo góc 12 px | 18 px |

Lựa chọn đã lưu và bản sao lưu dùng giá trị `glass` tiếp tục mở kiểu cổ điển. Kiểu xanh ngọc dùng `glass-mint` trong cùng trường `boxStyle`. Kiểu mặc định vẫn là nền tối.

## Quy ước giao diện

- [Bảng màu và kiểu chữ](../../src/features/ui-shared/tokens.css) dùng chung cho popup, cài đặt và Shadow DOM. Starlight dùng nền `#0c111b`, bề mặt `#151e2d` và điểm nhấn `#5de3d0`. Classic dùng nền `#141416`, bề mặt `#202126` và điểm nhấn `#a7baff`. Giữ tên theme trong dữ liệu đã lưu.
- Dùng Segoe UI Variable Text và phông hệ thống dự phòng. Dòng IPA ưu tiên Segoe UI, Lucida Sans Unicode và DejaVu Sans. Khung lớn bo 14 px, điều khiển bo 8 px. Hình minh họa, biểu tượng và phông chữ không cần tải từ dịch vụ bên ngoài.
- [Điều khiển chung](../../src/features/ui-shared/base.css) có phản hồi khi rê chuột, chọn và dùng bàn phím. Thời gian chuyển trạng thái thông thường là 140 ms. Tôn trọng `prefers-reduced-motion`. Ripple, Ribbon và Starlight duy trì chuyển động của chữ, tránh nội suy nhiều lớp bóng theo mỗi nhịp.
- Trong danh sách phụ đề, dùng ↑ và ↓ để di chuyển, Enter để nhảy tới câu, → để chuyển sang từ trên video. Danh sách hiệu ứng hỗ trợ phím mũi tên, Home, End, Enter và Esc.
- Giữ nguyên hợp đồng message, khóa lưu trữ, quyền truy cập, trình dịch, cơ chế cấp quyền và dữ liệu IPA. Chế độ ôn tập chỉ thay đổi cách hiển thị. Nút tra câu đi qua cùng luồng tra cứu hiện có.

## Kiểm chứng

| Phép thử | Phạm vi |
| --- | --- |
| `npm test`, `npm run check` | 161/161 kiểm thử Node đạt. Kiểm tra 96 mô-đun, không có vòng phụ thuộc tĩnh hoặc vi phạm ranh giới. |
| `python -B tests/e2e/watch_assets.py` | 23 tệp ở chế độ theo dõi khớp với bản dựng sạch. |
| ESLint 9 và Stylelint 16 | Chạy độc lập trên các tệp JS, MJS và CSS thay đổi hoặc thêm mới. Dùng cấu hình ESLint recommended với biến môi trường trình duyệt, extension và Node, cùng các quy tắc Stylelint cơ bản về cú pháp, thuộc tính và khai báo trùng. Dự án chưa có lệnh npm lint. |
| `npm run test:e2e` | Cả 7 bộ kiểm thử đều đạt trên Chromium 148.0.7778.96, mỗi bộ chạy với hồ sơ sạch và ZIP đã giải nén. Kiểm tra popup thật 425 × 590 px, chiều cao hạn chế 390 px, cửa sổ nổi rộng 320–600 px. 168 trường hợp cài đặt gồm 7 trang × 4 chiều rộng × 3 ngôn ngữ × 2 theme. |
| [Kiểm thử tương tác](../../tests/e2e/design.py) | Đóng mở bảng, focus, lưu và đổi hai kiểu kính mờ trên video và khung xem trước, đồng bộ tùy chỉnh, kết nối cửa sổ nổi, tra câu, lưu và ôn tập, hủy hoặc xác nhận xóa, phụ đề lớn trên trình phát cao 210 px. |
| `npm run build:firefox` và [kiểm thử Firefox](../../tests/e2e/firefox_ui.py) | Đạt trên Firefox 150.0.2 và 162.0.1 khi nạp tạm từ thư mục. Kiểm tra 7 trang ở 410, 768 và 1.280 px, 3 bảng popup, theme, lưu tùy chỉnh, gắn nút vào trình phát Bilibili mô phỏng, nạp SRT và hiển thị IPA Anh–Anh trên video. |

Gói Chromium nội bộ `polysub-internal-15badf26881e.zip` gồm 23 tệp. SHA-256 của gói là `15badf26881ee95329d7b12bab069e096a58cc07c9beabf18e68264c9ddfe6b3`.

Các bài kiểm thử Whisper dùng âm thanh tổng hợp và tắt đầu ra âm thanh vật lý của trình duyệt thử nghiệm. Giữ nguyên đường thu MediaRecorder, các tốc độ phát, độ trễ và điều kiện đánh giá. Đợt kiểm tra riêng với mô hình Whisper cục bộ dùng dữ liệu thử trên máy phát triển.

## Hiệu năng hiển thị

[Phép đo Chromium](../../tests/e2e/performance.py) theo dõi thời gian xử lý tác vụ trên luồng chính trong khoảng 1,7 giây phát câu 42 từ. Mỗi ô ghi trung vị và p95 của 5 lần chạy, đơn vị ms. Đây là số đo trên một máy, có thể dao động theo tải nền. Không dùng số này để suy ra tốc độ khung hình.

| Cấu hình CPU | Hiệu ứng | Gói cũ `51f6256f3a2d` | Bản trước khi tách hai kiểu kính `c90ff3c86684` |
| --- | --- | --- | --- |
| Bình thường | Tắt | 30,6 / 33,4 | 34,6 / 38,6 |
| Bình thường | Ripple | 292,9 / 305,4 | 101,5 / 117,1 |
| Mô phỏng chậm 4 lần | Tắt | 239,1 / 258,4 | 146,6 / 154,3 |
| Mô phỏng chậm 4 lần | Ripple | 1.621,6 / 1.731,6 | 524,5 / 563,3 |

Ripple giảm thời gian xử lý trong cả hai cấu hình. Khi tắt hiệu ứng trên CPU bình thường, trung vị tăng 4 ms. Bài kiểm tra dữ liệu lớn nạp đủ 10.000 câu và tìm được từ trong kho 5.000 mục. Danh sách chỉ dựng tối đa 50 mục mỗi trang.

## Phạm vi phát hành

Chạy `npm run build` để nạp `dist/` trên Chromium. Bản Firefox tạo riêng trong `dist-firefox/`, dùng MV3 với `background.scripts`, ID thử nội bộ và phiên bản tối thiểu khai báo 140. Xem [cách nạp tạm](../../README.md#temporary-firefox-build). Chưa ký hoặc gửi lên cửa hàng.

Các bài tự động dùng trang video và dịch vụ mô phỏng. Cần kiểm tra trên YouTube và Bilibili trực tuyến với tài khoản, quyền, thiết bị âm thanh và dịch vụ thực trước khi phát hành. Vẫn áp dụng [đánh giá trước beta](BETA_READINESS.md) của dự án và yêu cầu rà soát giấy phép dữ liệu IPA.
