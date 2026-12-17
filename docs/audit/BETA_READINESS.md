# PolySub 2.1.0 · Kiểm tra trước beta ngày 18/12/2026

**Quyết định hiện tại là chỉ thử nội bộ.** Gói thử được dựng trên Windows trước khi ghi các thay đổi vào hai commit `1b70e2d` và `56796b4` trên nhánh `develop`. Dùng SHA-256 để đối chiếu đúng gói đã kiểm tra. Khi dựng lại từ Git, thiết lập `core.autocrlf` có thể làm thay đổi dấu xuống dòng ở các tệp văn bản và CSS nhúng trong `content.js`, dẫn đến mã băm khác.

| Mục | Bằng chứng |
|---|---|
| Gói thử | `polysub-internal-51f6256f3a2d.zip` · 23 tệp · 1.158.987 byte sau giải nén |
| SHA-256 | `51f6256f3a2d49904fff039f8fd16f2396af1ed0cd62b92dc632b89602582b81` |
| Công cụ | Node 24.11.1, Playwright Python 1.60.0, Chromium 148.0.7778.96 chạy headless |
| Mã nguồn | 161/161 test Node đạt, 93 module qua kiểm tra ranh giới tĩnh, không phát hiện vòng phụ thuộc tĩnh |
| Trình duyệt | 6 kịch bản trên ZIP giải nén, mỗi kịch bản dùng hồ sơ thử riêng. Mạng bên ngoài bị chặn, dịch vụ và kết quả cấp quyền được mô phỏng. |
| Dựng lại | `npm ci`, `npm test`, `python -B tests/e2e/watch_assets.py`, `npm run test:e2e`. Xem [quy trình CI](../../.github/workflows/extension.yml). Đã chạy npm ci và npm test trong bản sao sạch, cả 23 tệp trùng từng byte. Chưa có kết quả từ máy chạy GitHub Actions. |

## Phạm vi kiểm tra

| Kịch bản trong [tests/e2e](../../tests/e2e) | Nội dung |
|---|---|
| `priority_fixes.py` | Nhập và khôi phục, OFF, nhiều frame, chuyển nguồn, đồng hồ phát, thời điểm từng từ và phụ đề gốc |
| `second_batch.py` | Cấp và thu hồi quyền, ghi lỗi, gộp lô dịch, IPA khi dịch lỗi, Bilibili DOM và JSON |
| `third_batch.py` | Cấu hình giữa nhiều cửa sổ, mốc trùng và sát nhau, dịch một phần, 5 định dạng xuất và offset lời bài hát |
| `interface.py` | Hai tab dùng cấu hình cũ, nạp lại hai lần, US sang UK, tra tiếng Pháp, chọn câu và lưu từ bằng phím, đóng khi chờ kết quả, tìm kiếm khi bản dịch về và giảm chuyển động |
| `privacy_cache.py` | Kiểm tra đích của yêu cầu cục bộ, chọn cho phép đám mây, xóa khi có phản hồi muộn, đo IndexedDB trong Chromium |
| `whisper.py` | Thu từ thẻ video bằng MediaRecorder với âm thanh tổng hợp. Đổi tốc độ, chờ dịch vụ, tạm dừng và tua |

Các phép thử đọc DOM và điều khiển đích trong trình duyệt. Chưa đo tỷ lệ bao phủ từng dòng mã. Không suy ra tất cả nhánh trong 93 module đã chạy từ kết quả kiểm tra phụ thuộc.

### Đợt 4 · Nhận diện và phiên âm

- Mỗi lượt dịch hoặc tra từ có tối đa 12 yêu cầu, 4 yêu cầu đồng thời trong 27 giây, kể cả chia lô và dự phòng. Whisper tối đa hai lượt trong 27 giây. Timeout tính hết thời gian đọc nội dung trả về. Các mốc này áp dụng cho từng tác vụ ở worker. Dịch cả video vẫn có nhiều lô và có thể kéo dài hơn.
- Kiểm tra đọc body chậm, tín hiệu hủy, 429 và 503 với Retry-After dài, tiêu đề HTTP 60 giây đi qua bộ phân tích và dừng thử lại, dữ liệu phiên âm thiếu. Với 15 dòng thiếu phiên âm, chỉ gửi 1 yêu cầu trong lượt thay vì 29 ở bản kiểm toán.
- Mỗi đoạn thu dài tối đa khoảng 4,8 giây theo đồng hồ thu. Khi máy chủ chậm, tối đa ba đoạn chờ ngoài đoạn đang gửi. Khi đầy, bỏ đoạn chờ cũ nhất và báo khoảng bị bỏ. Kết quả đến muộn được gắn nhãn trễ. Danh sách và bản xuất giữ mốc video.
- Đã thử chín tổ hợp của tốc độ 0,5×, 1×, 2× và trễ 0, 2, 8 giây. Ở mỗi lượt, hai tệp WebM có dữ liệu, hai kết quả theo thứ tự và chênh lệch biên ghi nhận trên đồng hồ video là 0 ms. Mốc phân đoạn đích do dịch vụ giả trả về. Trong phép thử bổ sung ở độ trễ 0, giải mã 6 tệp bằng OfflineAudioContext ở 48 kHz. Đầu mỗi tệp có khoảng 9,2–11,8 ms trước khi biên độ tuyệt đối vượt 0,01. Chưa xác nhận liên tục ở cấp mẫu, chưa xác định phần trễ do bộ mã hóa. Chưa có điểm lỗi nhận diện từ trên giọng nói tự nhiên.
- Kiểm tra riêng [Whisper cục bộ](../../tests/e2e/whisper_local.py) trên Windows với gói `9a55f75e1240` trước khi sửa popup. Đã đối chiếu cả 23 tệp với gói hiện tại, chỉ `popup.css` thay đổi. Dùng System.Speech en-US đọc câu “The weather is beautiful today.” MediaRecorder đã thu được tệp WebM dài 2,34 giây sau giải mã. Mô hình [Whisper tiny.en](https://huggingface.co/openai/whisper-tiny.en/tree/87c7102498dcde7456f24cfd30239ca606ed9063) nhận đúng cả năm từ và trả câu vào timeline 0–2.294 ms. Xử lý mẫu trên CPU mất 0,338 giây sau khi đã nạp mô hình. Thay phần truyền HTTP bằng bộ nối trong kiểm thử. Không gửi âm thanh ra ngoài, chưa thử máy chủ Groq hay máy chủ tự cấu hình. Một câu tổng hợp không đại diện cho chất lượng nhận diện bài hát hoặc lời nói tự nhiên.
- Để lặp lại ca kiểm tra riêng, dùng Python với torch 2.11.0, transformers 5.3.0, numpy 2.1.0 và thư mục mô hình có sẵn. Chạy `python -B tests/e2e/whisper_local.py <thu_muc_mo_hinh>`. SHA-256 của model.safetensors là `db59695928ded6043adaef491a53ef4e12da9611184d77c53baa691a60b958ad`. Mô hình chỉ dùng để kiểm tra, không nằm trong gói tiện ích.
- Đối chứng US và GB có 22 token mỗi giọng trong bộ nhỏ ở [fourth-batch.test.js](../../tests/features/fourth-batch.test.js). Mỗi giọng có 3 token chưa biết và 0 token dùng suy đoán G2P trong mẫu này. Bốn trường hợp `read` và `live` theo ngữ cảnh đều đạt ở hai giọng. Chưa có đánh giá độc lập trên tập ngữ liệu lớn. Khi thiếu dữ liệu UK, nếu dùng toàn bộ giọng US sẽ hiện dấu US. Ký hiệu ⟨…⟩ giữ từ chưa biết và ≈ đánh dấu phát âm ước lượng.

### Đợt 5 · Trải nghiệm

Kiểm tra 7 tab Options × 4 chiều rộng (195, 390, 768, 1.280 px) × 3 ngôn ngữ (vi, en, zh) × 2 giao diện. Cả 168 trường hợp đều có chiều rộng tài liệu nằm trong viewport. Chiều rộng 195 px mô phỏng không gian còn lại khi phóng to 200% trên cửa sổ 390 px. Chưa xác minh zoom thực, trình đọc màn hình hoặc mọi bộ gõ. Đã xem trực tiếp ảnh bố cục 390 px và popup 425 px.

[Kiểm thử popup](../../tests/e2e/interface.py) dùng `chrome.action.openPopup()` để Chromium tự tính kích thước cửa sổ trên thanh công cụ. Với màn hình mô phỏng 1.920 × 1.080, bản cũ chỉ rộng 25 px do `max-width: 100vw` giới hạn nội dung ngay khi khởi tạo. Bản sửa đạt 425 × 590 px ở tỉ lệ hiển thị 100% và 125%. Trên màn hình 800 × 600, đã kiểm tra hàng nút vẫn hiện khi cuộn đến câu đang phát. Cửa sổ nổi không tràn ngang ở chiều rộng 320, 390, 425 và 600 px. Chưa xác minh mọi hành vi tự đóng của popup.

### Đợt 6 · Tài nguyên

Chạy `python -B tests/e2e/performance.py` trên một máy. Mỗi tổ hợp dùng 5 lần phát khoảng 1,7 giây, cùng một câu 42 từ. Đo chênh lệch TaskDuration của trang bằng CDP, đơn vị ms. P95 theo thứ hạng gần nhất bằng giá trị cao nhất khi chỉ có 5 mẫu.

| CPU · chế độ | Trước, trung vị / p95 | Sau, trung vị / p95 |
|---|---:|---:|
| 1× · tắt | 37,3 / 48,5 | 33,9 / 43,5 |
| 1× · Ripple | 471,5 / 480,0 | 272,8 / 285,1 |
| 4× · tắt | 198,5 / 218,1 | 203,7 / 271,0 |
| 4× · Ripple | 1.819,2 / 1.835,5 | 1.329,3 / 1.506,7 |

Ripple giảm khoảng 42% và 27% ở hai mức CPU. Khi tắt hiệu ứng ở 4×, trung vị và p95 tăng. Trên câu dài hơn 18 từ, chỉ tạo chuyển động cho vùng gần từ hiện tại và giới hạn nhịp cập nhật chuyển động. Việc xác định từ đang hát vẫn bám đồng hồ phát. Chưa đo thiết bị cấu hình thấp hoặc phiên dài.

| Số câu | Snapshot sau thay đổi, byte | JS heap sau GC, byte |
|---:|---:|---:|
| 100 | 7.846 | 2.619.452 |
| 2.000 | 160.945 | 2.913.272 |
| 10.000 | 816.946 | 4.078.708 |

- Khi kết nối lại, popup vẫn cần snapshot đầy đủ. Mỗi lần nối ASR thông thường chỉ gửi phần tăng thêm. Mẫu 5.000 từ giảm từ 40.000 xuống 403 phần tử con ban đầu. Với mẫu 100 từ, số phần tử giảm từ 800 xuống 403. Đã tìm được từ cuối bằng tìm kiếm.
- Với 12.139 mục dịch giả, một lượt ghi đưa kho về 12.000. Dữ liệu JSON đo được giảm từ 583.702 xuống khoảng 577.345 byte. Kích thước JSON không thể hiện dung lượng tệp IndexedDB trên đĩa. Thử xen kẽ 199 bản dịch và 1 lời bài hát, tạo lại đối tượng cache và giả lập transaction bị hủy. Chưa thử buộc dừng worker của trình duyệt giữa lúc ghi.
- Thử tháo listener qua 30 lần thay đối tượng video trong Node. Chưa đo rò rỉ bộ nhớ dài hạn.

### Đợt 7 · Điều kiện phân phối

- [Công bố quyền riêng tư](../../PRIVACY.txt) mô tả từng điểm nhận, cách tắt và cách xóa. Kiểm thử cho thấy Ollama và URL tùy chỉnh loopback thất bại chỉ gọi máy chủ được chọn. Khi cho phép dùng đám mây, dự phòng Google thành công với dữ liệu giả. Kiểm tra lại URL do người dùng cấu hình, quyền host tùy chọn, chính sách từng bên, nội dung khai báo và đường dẫn công khai theo [yêu cầu cửa hàng](https://developer.chrome.com/docs/webstore/program-policies/privacy) trước khi nộp.
- [Bảng nguồn và thông báo](../../THIRD_PARTY_NOTICES.txt) ghi digest hai gzip và nguồn đầu vào. Chạy `node scripts/build-ipa-dict.mjs --verify` đối chiếu ba tệp đầu vào đã ghim. TSV tái tạo trùng từng byte sau giải nén với bản US 39.809 mục và UK 30.869 mục. [ipa-dict](https://github.com/open-dict-data/ipa-dict#credits) mô tả nguồn US và UK riêng. [FrequencyWords](https://github.com/hermitdave/FrequencyWords#license) phân biệt giấy phép mã và dữ liệu. Cần xác nhận chuỗi chuyển đổi, các nghĩa vụ cung cấp nguồn tương ứng và quyền phân phối kết quả kết hợp. Tạm giữ cả hai tài sản trong phạm vi nội bộ.
- Thử sửa hai HTML, manifest, icon, gzip và công bố dữ liệu trong dự án tạm. Toàn bộ 23 tệp từ watch trùng bản dựng development sạch sau cùng.
- Chưa kiểm tra đủ dịch vụ thật, giao diện cấp quyền của trình duyệt, khả năng truy cập, nâng cấp dài hạn, tài liệu công khai hay rà soát bảo mật độc lập. Không tải gói thử lên cửa hàng.

## Cách quay lui khi thử nghiệm

Giữ bản đã xác nhận trước khi thay tiện ích và xuất bản sao lưu có từ vựng, cài đặt, giao diện và offset. Cất khóa riêng. Thử gói trong hồ sơ tách biệt. Nếu cần quay lại, dừng AI Sub và tắt PolySub, giữ bản sao của dữ liệu mới, dùng lại hồ sơ và gói cũ đã kiểm chứng. Kiểm tra số từ, offset, trạng thái bật tắt và giọng trước khi dùng lại. Không nhập bản sao mới trực tiếp vào bản cũ chưa xác nhận tương thích.
