# Lộ trình cải thiện PolySub

**Đang triển khai** · 18/12/2026 · `develop@9e2e850`
[Quyết định phát hành](FULL_PROJECT_AUDIT.md) · [Bản đồ luồng](ARCHITECTURE_MAP.md) · [Bằng chứng, công sức và rủi ro theo mã](TECHNICAL_DEBT.md)

## Tiến độ trên develop

Đây là nhật ký sau kiểm toán. Bằng chứng, số dòng và kết luận trong báo cáo gốc áp dụng cho `9e2e850`. Các mục dưới đây chỉ ghi mức kiểm chứng đã thực hiện. Chưa mở beta công khai.

| Đợt | Mã | Kết quả và giới hạn |
|---|---|---|
| 1 · `fdabf6a` | A01 | Đã kiểm tra nhập lỗi, hủy xác nhận, xung đột ghi, hết quota giả lập, phục hồi, giữ khóa thiếu và xuất offset. Máy giữ một bản phục hồi gần nhất. |
| 1 · `fdabf6a` | A02 | OFF dừng dịch, hủy lượt nền và dừng thu. Bật lại dịch 8 câu theo hai nhóm 5 và 3. Đã thử với bộ ghi giả, chưa đo Whisper trên âm thanh thật. |
| 1 · `fdabf6a` | A03 | Next, Prev và Pause chạy một lần. Thử popup thường, cửa sổ nổi, hai iframe và kết nối lại khi mất frame. |
| 1 · `fdabf6a` | A04, A05 | Đã kiểm tra phản hồi đảo thứ tự, SRT, đổi video, overlay lúc pause, CC khi thiếu bản dịch, toàn màn hình và Bilibili DOM. |
| Sửa phụ đề · `3532697` | YouTube, Lyric Glow | Dùng bản chép lời khi phụ đề gốc trả rỗng. Ưu tiên mốc từ có sẵn và ước lượng trong khoảng của từng câu khi thiếu mốc. |
| 2 · `bfffb79` | A13 | Đã kiểm tra từ chối, cấp thiếu, lỗi, cấp đủ và thu hồi quyền. Khi lưu cấu hình dịch, chỉ hỏi quyền Whisper nếu có thay đổi liên quan. |
| 2 · `bfffb79` | A15 | Chỉ báo thành công sau khi ghi. Đã thử mất kết nối, hết dung lượng, thử lại và lưu độ lệch phụ đề. Khi đủ 5.000 từ, giữ danh sách cũ và báo trước khi thêm từ mới. |
| 2 · `bfffb79` | A06 | Với 8 câu khác nhau, Google nhận 2 POST gồm 5 và 3 câu. Đã thử dịch lại, tua ngoài 32 câu đầu, hai tab trùng một phần nội dung và phản hồi đến muộn. |
| 2 · `bfffb79` | A07 | Đã thử 7 tổ hợp hiển thị, trùng ngôn ngữ, lỗi dịch và thiếu phiên âm tạm thời. IPA tiếng Anh dùng từ điển cục bộ khi chỉ bật phiên âm. Mỗi câu trong dòng thời gian được thử lại tối đa hai lần khi phát hoặc tua. |
| 2 · `bfffb79` | A10 | Đã thử Bilibili khi tạm dừng, đổi vi sang fr, quay lại câu trước, chuyển DOM sang JSON và nhận phản hồi cũ. Hai cổng Ollama dùng cùng model có khóa riêng. |
| 3 | A16 | Loại mốc không hợp lệ, xếp thứ tự và ghép các dòng cùng thời điểm. Tua hai chiều cho cùng kết quả với các câu cách nhau 100 ms. |
| 3 | A29 | Nút **0s** lưu độ lệch 0 cho video. Nút **Tự động** xóa lựa chọn thủ công và dùng lại mốc tự động nếu có. Đã kiểm tra mốc từ khi chỉnh, đặt lại và tải lại LyricsPlus, eLRC và SimpMusic với dữ liệu mô phỏng. |
| 3 | A28 | Danh sách trình dịch, cấu hình lô dịch, quyền và khóa cache dùng chung thông tin. Popup và Options ghi trường vừa chỉnh. Thử hai cửa sổ đổi hai trường khác nhau và một trình dịch giả. |
| 3 | A09 | Kiểm tra kết quả từng dòng của cả 7 trình dịch bằng phản hồi mô phỏng. Chỉ gửi dòng lỗi sang dịch vụ dự phòng được phép dùng. MyMemory yêu cầu ngôn ngữ nguồn cụ thể và chia dòng theo byte UTF-8. |
| 3 | A14 | Hiện tiến độ dịch và cho thử lại các câu thiếu. Xuất một phần cần xác nhận. SRT chỉ dịch bỏ các câu chưa có bản dịch. Đã đọc lại file tải xuống ở 5 định dạng và thử đổi phụ đề trước khi xác nhận. |

Đợt 1 đạt 110/110 test Node. Gói production có 16 tệp. Kiểm tra 90 module không phát hiện vòng phụ thuộc tĩnh. Chạy `npm test` và `python tests/e2e/priority_fixes.py` với Playwright Chromium 148.0.7778.96, hồ sơ tạm, trang phát và dịch vụ mô phỏng.

Đợt 2 đạt 136/136 test Node, gồm các ca hồi quy phụ đề YouTube và Lyric Glow. Gói production có 16 tệp. Kiểm tra 92 module không phát hiện vòng phụ thuộc tĩnh. Chạy `npm test`, `python -B tests/e2e/priority_fixes.py` và `python -B tests/e2e/second_batch.py` trên Chromium 148.0.7778.96. Hai bộ kiểm thử trình duyệt dùng hồ sơ tạm, trang phát mô phỏng và từ điển IPA đóng gói. Phản hồi dịch vụ, lỗi ghi và kết quả hộp thoại xin quyền được mô phỏng. Chưa kiểm chứng dịch vụ trực tuyến, hộp thoại cấp quyền thật hoặc Whisper với âm thanh thật.

Đợt 3 bổ sung `python -B tests/e2e/third_batch.py`. Chạy lại `npm test` và cả ba bộ kiểm thử Chromium. Gói production có 16 tệp, kiểm tra 93 module và 148/148 test Node đạt.

### Đợt 4–7 · 18/12/2026

Gói nội bộ có 23 tệp. Đã chạy 161/161 test Node và 6 bộ kiểm thử Chromium trên bản giải nén. Bảng này ghi nhận thay đổi sau kiểm toán trên cây làm việc. [Kết quả kiểm tra và điều kiện mở beta](BETA_READINESS.md) tách phần đã đo trên Chromium khỏi các điều kiện cần kiểm chứng thêm.

| Đợt | Mã | Thay đổi |
|---|---|---|
| 4 | A08 | Thu đoạn kế tiếp độc lập với mạng. Giữ thời gian theo video, ghi rõ độ trễ khi đọc lại và báo khoảng bị bỏ khi hàng đợi đầy. Thử MediaRecorder và Whisper tiny.en với một câu tổng hợp, chưa chấm độ chính xác trên tiếng nói tự nhiên. |
| 4 | A20 | Timeout bao gồm đọc phản hồi, hạn mức chung cho dịch, chia lô và dự phòng. Thiếu dữ liệu phiên âm trong 15 dòng chỉ phát một yêu cầu. |
| 4 | A18, A19 | Tra từ theo nguồn đang phát. Giữ nguồn phiên âm từng từ, đánh dấu phần chưa biết, ước lượng và giọng US thay thế. Kiểm tra read và live trên hai giọng. |
| 5 | A17, A21 | Nâng cấp cấu hình giao diện phiên bản 3 tại nơi ghi. Danh sách popup đồng bộ theo lượt chọn nguồn, xóa phiên âm cũ và lọc lại kết quả. |
| 5 | A22, A23 | Điều khiển bằng phím từ danh sách tới tra từ và lưu. Thêm nhãn, trạng thái, bố cục hẹp, ngôn ngữ tài liệu và mẫu phát âm theo giọng. |
| 6 | A24 | Tháo sự kiện trình phát cũ, giới hạn chuyển động trang trí riêng với thời điểm tô sáng từ. Hỗ trợ tùy chọn giảm chuyển động. |
| 6 | A25, A26 | Dọn cache trong giao dịch ghi của từng kho. Xóa đồng bộ qua thông báo thay đổi bộ nhớ. Mở tối đa 50 từ mỗi trang. Whisper chỉ gửi phần nối thêm khi thứ tự cho phép. |
| 7 | A11, A12 | Giới hạn dịch vụ đám mây khi dùng trình dịch cục bộ. Đóng gói [công bố dữ liệu](../../PRIVACY.txt), [thông báo nguồn](../../THIRD_PARTY_NOTICES.txt) và bản sao giấy phép. Quyết định phân phối vẫn để mở. |
| 7 | A27, A30 | Thêm quy trình CI, kiểm tra bản ZIP giải nén và so sánh watch với bản dựng sạch khi cập nhật tệp tĩnh. |

### Kiểm tra video người dùng báo lỗi

Trong [video YouTube được báo lỗi](https://www.youtube.com/watch?v=i7MtYfUhfiQ&list=RDi7MtYfUhfiQ&index=2), phạm vi kiểm tra là 00:00–05:00. Bản chép lời tiếng Anh tại thời điểm thử có 6 câu có chữ, bắt đầu ở 00:59,920 · 01:35,380 · 01:38,560 · 02:01,880 · 02:54,590 · 03:02,940. Đã thử tua đến từng câu, khoảng trống và tua ngược, cả khi bật và tắt gộp câu.

Một lượt phát liên tục từ đầu bị YouTube gián đoạn ở 00:59,846. Khi mở trực tiếp từ giây 59, đo được Glow xuất hiện ở 00:59,928–00:59,939 cho câu đầu tại các tốc độ 0,5×, 1× và 2×. Ở 1× trong đoạn 02:54–03:09, hiệu ứng lần lượt đi qua 14 và 6 từ của hai câu. Những số liệu này đối chiếu hiển thị với đồng hồ phát. Cả 6 câu đều thiếu mốc từng từ. Chưa đo độ lệch so với giọng hát hay kiểm tra liên tục toàn bộ 5 phút.

Với [Fly Away](https://www.youtube.com/watch?v=cMg8KaMdDYo), bản chép lời công khai trả câu đầu kéo dài từ 13.200 đến 20.880 ms, có 17 token và không kèm mốc từng từ. Chạy hàm dựng mốc của PolySub với tốc độ mặc định cho “away” đầu tiên ở 14.325 ms và “with” ở 15.026 ms. Hàm phân bổ 701 ms cho “away” vì đếm hai âm tiết, so với khoảng 375 ms cho từ một âm tiết. Mỗi câu tự căn lại theo mốc đầu và cuối. Lượt phát thử không nhận được phụ đề qua timedtext. Đây là phép tính trên bản chép lời, chưa xác nhận nguồn đang chọn ở máy người dùng hay mốc trong giọng hát.

## Cách triển khai

Mốc đầu tiên là bảo toàn dữ liệu và khôi phục quyền kiểm soát của người dùng. Nếu chỉ có nguồn lực cho năm việc, chọn **A01 → A02 → A03 → A04 → A05**. Mở việc đối chiếu quyền riêng tư và nguồn dữ liệu từ Phase 0 vì có thể phải chờ bên ngoài. Việc đóng năm mã đầu chưa đủ để mở beta công khai.

Mỗi dòng dưới đây là một phần việc có thể kiểm chứng. Với mỗi lỗi, tạo bài tái hiện trên bản chưa sửa, xác nhận nó phản ánh đúng hành vi, sau đó triển khai và chạy lại cả bộ hiện có. Không đổi kết quả mong đợi chỉ để có bộ test đạt. Giữ thay đổi nhỏ, tách sửa lỗi khỏi việc di chuyển module. Ước lượng và rủi ro chi tiết nằm trong sổ phát hiện.

```mermaid
flowchart LR
  A["0 · Khôi phục, OFF, quyền"] --> B["1 · Lệnh và đời track"]
  B --> C["2 · Dịch, phụ đề, IPA, ASR"]
  B --> D["3 · UI và trạng thái"]
  C --> D
  C --> E["4 · Đo và giảm chi phí"]
  D --> E
  F["0 · Chính sách và nguồn tài sản"] --> G["5 · Kiểm chứng gói phát hành"]
  E --> G
  H["Bài tái hiện cho từng sửa đổi"] --> G
```

## Phase 0 · Lỗi nghiêm trọng, quyền và bảo vệ dữ liệu

**Đầu vào** là gói production ở commit đã kiểm toán, profile thử mới và bản dữ liệu mẫu. Nếu đang phân phối nội bộ, ưu tiên cảnh báo không nhập file vào hồ sơ có dữ liệu cần giữ cho tới khi A01 được xử lý.

| Mã | Việc cần làm và phụ thuộc | Giá trị và hậu quả nếu bỏ qua | Điều kiện nghiệm thu |
|---|---|---|---|
| [A01](TECHNICAL_DEBT.md#a01) | Kiểm tra toàn bộ import, xem trước thay đổi, hỗ trợ phục hồi, bảo toàn trường vắng mặt và round-trip offset. Làm đầu tiên. | Tránh xóa từ và thay nhầm cấu hình. Sao lưu thiếu nhóm dữ liệu làm người dùng không thể tự phục hồi. | File sai JSON, nhóm sai kiểu hoặc toàn dòng lỗi để nguyên trạng thái. Thay bằng danh sách rỗng phải xác nhận. Thử backup cũ, thiếu khóa và một lượt ghi chen. |
| [A02](TECHNICAL_DEBT.md#a02) | Định nghĩa OFF áp dụng cho điều phối, capture và render. Chặn phát sinh công việc mới trước khi biết settings. | Người dùng có thể chịu phí hoặc gửi thêm nội dung sau khi tắt. | OFF khi tải trang và OFF giữa lượt đều không tạo request mới hay chunk mới. Bỏ kết quả đến muộn, dừng timer, hiện lại CC, bật lại chỉ tạo một lượt. |
| [A13](TECHNICAL_DEBT.md#a13) | Thống nhất kết quả yêu cầu quyền trước khi lưu hoặc bắt đầu tác vụ. | Tránh cấu hình báo sẵn sàng sau khi người dùng từ chối. | Thử cho phép, từ chối, exception và thu hồi. Không tự chạy lyrics/ASR/test khi quyền cần thiết bị từ chối. Không xin quyền Whisper cho thay đổi không liên quan. |
| [A15](TECHNICAL_DEBT.md#a15) | Hiển thị trạng thái lưu theo phản hồi của writer. Dùng chung quy ước lỗi với A01. | Sao sáng hoặc toast thành công giả tạo cảm giác dữ liệu đã được giữ. | Mock quota và mất kết nối không làm sáng sao hay báo lưu. Bản nháp còn, người dùng có thể thử lại hoặc xuất. |
| [A11](TECHNICAL_DEBT.md#a11) | Dùng bảng luồng dữ liệu ở báo cáo để xác nhận chính sách và lựa chọn dự phòng, trước khi chốt nội dung UI. | Chọn máy cục bộ có thể vẫn gửi dữ liệu tới dịch vụ ngoài. | Đối chiếu điểm nhận thực tế của từng tác vụ với công bố. Có đường từ chối chuyển ra ngoài, thử local lỗi khi chưa đồng ý, công bố chính sách phù hợp phiên bản. |
| [A12](TECHNICAL_DEBT.md#a12) | Xác minh nguồn, phiên bản, giấy phép và thông báo cho hai gzip cùng dữ liệu đầu vào. Có thể làm đồng thời với A01. | Thiếu hồ sơ làm việc phân phối hoặc thay dữ liệu khó kiểm chứng. | Có danh mục và quyết định phân phối theo từng tài sản. Gói cuối chứa tài liệu cần thiết. Tái kiểm tra từ điển nếu đổi nguồn. |

**Kết thúc giai đoạn** khi A01 được kiểm chứng với bản phục hồi và các tác vụ tôn trọng OFF, quyền và kết quả ghi. Có thể tiếp tục kỹ thuật trong lúc chờ A11/A12, giữ điều kiện phân phối mở tới khi có bằng chứng. Cần rà soát bảo mật độc lập trước phát hành. Đợt kiểm toán này chưa xác nhận khả năng khai thác.

## Phase 1 · Kiến trúc lõi và luồng dữ liệu

| Mã | Việc cần làm và phụ thuộc | Giá trị và hậu quả nếu bỏ qua | Điều kiện nghiệm thu |
|---|---|---|---|
| [A03](TECHNICAL_DEBT.md#a03) | Tách tìm frame khỏi gửi lệnh thay đổi. Dùng xác nhận rõ cho từng lệnh. | Một lần bấm có thể nhảy hai câu hoặc đảo trạng thái hai lần. | Trong top frame và embed, Next/Prev đi đúng một dòng. Một click pause dừng đúng một lần. Khi player biến mất phải kết nối lại, không phát lệnh hàng loạt. |
| [A04](TECHNICAL_DEBT.md#a04) | Định nghĩa lần chọn nguồn và một đường thay track. Áp dụng cho YT, Bilibili, file, lyrics và ASR. Dùng quy tắc dừng của A02. | Phản hồi cũ có thể thay nguồn mới ngay cả cùng video. | Đảo thứ tự A/B đối với JSON, lyrics, chọn track, điều hướng và import. Merge sau import không gọi lại JSON3 cũ. File không hợp lệ giữ track hợp lệ trước. |
| [A05](TECHNICAL_DEBT.md#a05) | Dựa trên A04, đồng bộ reset DOM, activeIndex và CC gốc lúc chuyển nguồn. | Tránh câu cũ hoặc màn hình mất cả lớp chữ khi không có kết quả. | Thay track trong lúc pause, gap, metadata chậm, nguồn rỗng, en→en và chỉ IPA. Xác nhận hành vi CC khi có hoặc thiếu lớp thay thế, kể cả fullscreen. |
| [A06](TECHNICAL_DEBT.md#a06) | Chỉ một đường phát lệnh dịch cho track vừa nhận. Kết hợp với lượt xử lý của A04. | Tránh đốt hạn mức và làm trầm trọng lỗi 429. | Fixture 8 câu khác nhau, Google thành công một lần mỗi nhóm, chỉ 2 POST độ dài 5 và 3. Seek/forceRefresh chủ ý vẫn chạy. |
| [A17](TECHNICAL_DEBT.md#a17) | Migration có phiên bản tại coordinator, đọc đúng trường legacy, kế thừa quy tắc bảo toàn của A01. | Mất lựa chọn phiên âm khi nâng cấp, tạo bất đồng giữa các tab. | Mở đồng thời hai tab với profile cũ rồi khởi động lại hai lần. Cờ tường minh thắng fallback, kết quả không đổi ở lần hai. |
| [A28](TECHNICAL_DEBT.md#a28) | Sau A03/A04, dùng chung metadata cần thiết của provider và chỉ gửi trường form thay đổi. | Tránh sửa thiếu một context hoặc ghi đè thay đổi ở cửa sổ khác. | Thêm provider giả trong test đi hết lựa chọn, permission, batch, model và cache. Hai UI đổi hai trường gần nhau giữ được cả hai. |

**Kết thúc giai đoạn** khi chỉ một nguồn có quyền cập nhật track và mọi kết quả muộn đều được kiểm tra trước khi áp dụng. Dừng việc tái cấu trúc ở hợp đồng cần thiết. Chưa cần chuyển framework, thay bundler hay tổ chức lại toàn bộ cây thư mục.

## Phase 2 · Độ tin cậy của subtitle, translation và phonetic

| Mã | Việc cần làm và phụ thuộc | Giá trị và hậu quả nếu bỏ qua | Điều kiện nghiệm thu |
|---|---|---|---|
| [A16](TECHNICAL_DEBT.md#a16) | Sau A04, thống nhất quy tắc timestamp, xếp thứ tự, xử lý trùng và chồng. | Cùng một thời điểm có thể hiện hai câu khác nhau tùy hướng seek. | Dữ liệu có BOM/CRLF, nhiều dòng, CJK, mốc âm, thiếu, đảo, sát 100 ms và bằng nhau. Tra cứu cùng mốc phải nhất quán với và không có hint. |
| [A09](TECHNICAL_DEBT.md#a09) | Chuẩn hóa kết quả provider theo dòng và khả năng auto. Dùng metadata A28. | Câu rỗng hoặc object có thể qua như bản dịch đúng. | Bảy provider được thử thành công và lỗi. Không cache sai kiểu, mất ký tự Unicode, bỏ câu auto→en khác nguồn hoặc báo thành công cho primary chưa chạy. |
| [A10](TECHNICAL_DEBT.md#a10) | Gom cấu hình ảnh hưởng cache và invalidation. Sau A04/A28. | Đổi đích, host hoặc model còn thấy dữ liệu từ cấu hình trước. | Bilibili A→B→A sau vi→fr không trả vi. Đổi riêng cổng Ollama không hit cache cũ. Chạy cả DOM, JSON và phản hồi muộn. |
| [A07](TECHNICAL_DEBT.md#a07) | Tách tiến độ dịch và phiên âm, dựa trên A09/A10 và nhu cầu của từng lớp. | Máy offline có thể mất IPA nội bộ. Một lỗi tạm thời trở thành kết quả trống lâu dài. | Thử cả 7 tổ hợp hiển thị khác rỗng, nguồn trùng đích, lỗi dịch, thiếu rm tạm thời. IPA cần dùng nội bộ vẫn hoạt động, không thử vô hạn với nguồn không hỗ trợ. |
| [A20](TECHNICAL_DEBT.md#a20) | Hạn mức request và timeout bao trùm body, retry, chia batch và fallback. Sau A06/A09. | Tránh treo và quá nhiều lần gọi khi một dịch vụ không trả dữ liệu. | Mô phỏng 429, 503, body chậm, dịch vụ thiếu rm, offline, hủy và worker restart. Chốt ngân sách bằng log số lượt và thời gian. Không bỏ mặc trạng thái đang dịch. |
| [A08](TECHNICAL_DEBT.md#a08) | Tách capture khỏi chờ mạng, gắn mốc media, xử lý queue đầy và nguồn riêng. Cần A02/A04/A16/A20. | Tiếp tục mất âm thanh, sai timestamp, trộn lịch sử SRT. | Phát audio đối chứng có mốc, mô phỏng độ trễ 0/2/8 s tại 0,5×/1×/2×, seek và pause giữa chunk. Đo khoảng hở, thứ tự và trễ. Báo rõ đoạn bị bỏ. Chưa đạt thì chưa đưa ASR vào bản thử bên ngoài. |
| [A14](TECHNICAL_DEBT.md#a14) | Xuất từ snapshot xác định, theo trạng thái từng câu sau A09. | Tải tệp chỉ dịch nhưng còn câu gốc gây sai sản phẩm đầu ra. | Thử 5 định dạng với missing/skipped/error. Có tiến độ, lựa chọn xuất một phần rõ ràng và không trộn hai track khi đổi video. |
| [A18](TECHNICAL_DEBT.md#a18) | Lookup lấy ngôn ngữ của cue hiện tại và bỏ phản hồi muộn sau A04. | Tra nhầm từ hoặc ngôn ngữ khi nạp file hay đổi nhanh. | fr trên YT en thực sự hỏi fr. Click từ A rồi B và trả B trước A vẫn hiện B. Đóng popup không tự bật lại. |
| [A19](TECHNICAL_DEBT.md#a19) | Giữ metadata giọng và độ tin cậy, dựa trên A07 và dữ liệu được xác minh ở A12. | Chữ gốc và suy đoán dễ bị hiểu là IPA đã kiểm chứng. | Bộ đối chứng US/GB gồm read/live, từ lạ, tên, số, câu ngắn, code-switch và từ điển GB thiếu. Báo riêng độ phủ và lỗi, không bọc phần chưa biết như IPA chắc chắn. |
| [A29](TECHNICAL_DEBT.md#a29) | Làm rõ ý nghĩa reset offset và giữ mốc từ theo nguồn sau A04/A16. | Intro có thể tự cộng lại hoặc làm sai glow. | Offset 0 thủ công khác tự động. Tải lại không đổi ngoài ý muốn, thử offset âm và dương, eLRC, LyricsPlus và SimpMusic. |

**Kết thúc giai đoạn** khi trường hợp nào thiếu kết quả cũng có trạng thái xác định. Lỗi riêng của một provider không được làm sai nội dung nguồn khác. Ghi lại dịch vụ nào chưa có bằng chứng live và cân nhắc giới hạn phạm vi thử.

## Phase 3 · UI/UX và chất lượng sản phẩm

| Mã | Việc cần làm và phụ thuộc | Giá trị và hậu quả nếu bỏ qua | Điều kiện nghiệm thu |
|---|---|---|---|
| [A21](TECHNICAL_DEBT.md#a21) | Dùng sự kiện track A04 và trạng thái A07/A09 để cập nhật danh sách. | Popup có thể hiển thị thông tin mà overlay đã xóa. | Hai cửa sổ đổi accent, bật/tắt phiên âm, nhận patch trong khi lọc. Giữ focus/scroll, không còn IPA cũ hoặc dấu chờ cho câu đã bỏ qua. |
| [A22](TECHNICAL_DEBT.md#a22) | Điều hướng câu và tra từ bằng phím, đặt tên control, focus và vùng trạng thái. | Người dùng keyboard hoặc công nghệ hỗ trợ không hoàn tất được luồng chính. | Đi từ mở popup tới seek, tra từ, lưu và đóng bằng bàn phím. Kiểm tra trình đọc màn hình, bộ gõ và fullscreen. |
| [A23](TECHNICAL_DEBT.md#a23) | Bố cục hẹp, locale, preview US/UK, lỗi có hướng giải quyết và nội dung lần đầu từ A11/A13. | Cửa sổ hẹp che điều khiển và người mới khó tự phục hồi khi dịch thất bại. | Thử 390/768/1.280 px, popup 425 px, zoom 200%, vi/en/zh và hai theme. Trạng thái loading/empty/error, hướng dẫn local và nút thử lại đọc được. |

**Kết thúc giai đoạn** bằng một lượt dùng profile mới, không cần đọc source để tìm cách cấp quyền, bật/tắt, nạp file, sửa provider và khôi phục. Ghi lại mọi ngoại lệ đã chấp nhận.

## Phase 4 · Hiệu năng và bộ nhớ

| Mã | Việc cần làm và phụ thuộc | Giá trị và hậu quả nếu bỏ qua | Điều kiện nghiệm thu |
|---|---|---|---|
| [A24](TECHNICAL_DEBT.md#a24) | Đo cùng fixture trước và sau thay đổi, dừng công việc khi ẩn/tắt và giảm ghi style. Sau A02/A05. | Tránh tốn CPU khi không xem và giật khi bật hiệu ứng. | Giữ mẫu 42 từ, none/ripple, CPU 1×/4×, tối thiểu 5 lượt mỗi tổ hợp. So sánh trung vị và p95, kiểm tra karaoke đúng thời điểm, giảm chuyển động và thay video 30 lần. |
| [A25](TECHNICAL_DEBT.md#a25) | Dọn IDB theo store và đồng bộ xóa cache sau A10. | Ngưỡng lưu trữ có thể bị vượt và dữ liệu cũ tái xuất hiện. | Lặp 199 translation + 1 lyrics, restart worker, clear khi còn tab, IDB abort và ghi muộn. Xác minh số entry và byte sau dọn. |
| [A26](TECHNICAL_DEBT.md#a26) | Dựng vocab theo vùng nhìn, giảm đồng bộ nguyên mảng sau A04/A21. | 5.000 từ tạo hàng chục nghìn node. ASR dài gửi lại toàn bộ lịch sử. | So sánh 100/5.000 từ, 100/2.000/10.000 cue. DOM mở đầu có giới hạn, tra được phần cuối, xuất đủ, đo heap sau GC và dung lượng message. |

**Kết thúc giai đoạn** với kết quả Chromium trên ít nhất một máy phổ thông và một máy cấu hình thấp nếu muốn tuyên bố hỗ trợ cấu hình thấp. Dùng benchmark Node để phát hiện thay đổi core. Chưa dùng một mẫu headless để đặt cam kết tốc độ thương mại.

## Phase 5 · Kiểm thử, tự động hóa và quyết định phát hành

| Mã | Việc cần làm và phụ thuộc | Giá trị và hậu quả nếu bỏ qua | Điều kiện nghiệm thu |
|---|---|---|---|
| [A27](TECHNICAL_DEBT.md#a27) | Tập hợp bài tái hiện từ Phase 0–4 thành suite cài bản production. Ghi phiên bản, log đã loại dữ liệu cá nhân và kết quả mỗi lượt. | Test đơn vị có thể xanh khi thao tác thật vẫn sai. | CI chạy build sạch, boundary, test hiện có và E2E fixture nhiều frame. Báo rõ module không được đo. Chạy lại trên gói đóng gói cuối cùng. |
| [A30](TECHNICAL_DEBT.md#a30) | Sau khi hợp đồng ổn định, sửa mô tả watch hoặc theo dõi tài sản tĩnh. Rà soát helper dư có kiểm chứng. | Watch có thể khiến người phát triển xem nhầm gói cũ. | Thay đổi HTML, manifest, icon và gzip trong dự án thử rồi so với build sạch. Hoãn việc dọn nếu chưa có giá trị rõ ràng. |

### Ma trận bằng chứng trước quyết định

| Nhóm | Phải ghi lại | Khi nào dừng phát hành |
|---|---|---|
| Cài mới, nâng cấp, phục hồi | So sánh trước/sau bốn nhóm dữ liệu với profile mới, cũ, hỏng, gần quota | Mất dữ liệu, thành công giả hoặc không thể quay lại |
| Player và nguồn | YT watch/shorts/live/embed, Bilibili JSON/DOM, SPA, file, lyrics, ASR trong phạm vi công bố | Sai video, thao tác lặp, không thể dừng, phông chữ che nội dung chính hoặc timeline sai |
| Provider | Fixture của cả 7, smoke thực được phép cho từng dịch vụ công bố, lỗi, fallback, cache và chế độ local | Sai ngôn ngữ, dữ liệu gửi ngoài lựa chọn hoặc ghép sai câu |
| UI và hiệu năng | Popup thực, cửa sổ nổi, Options, fullscreen, bàn phím, zoom, phiên dài và máy mục tiêu | Không hoàn thành luồng chính hoặc tài nguyên tăng không kiểm soát |
| Hồ sơ phát hành | Manifest và quyền có lý do, chính sách, khai báo cửa hàng, nguồn dữ liệu, kết quả rà soát bảo mật độc lập, checksum gói, kế hoạch quay lui | Thiếu điều kiện phân phối hay bằng chứng tương ứng với gói định phát hành |

### Thứ tự quyết định

1. **Hiện tại** giữ bản này cho kiểm thử nội bộ bằng dữ liệu giả.
2. **Beta giới hạn** chỉ xét khi P0 đã đóng, các P1 thuộc phạm vi cung cấp đã khắc phục hoặc tính năng ảnh hưởng được loại khỏi gói thử một cách kiểm chứng được. Không miễn các yêu cầu dữ liệu và quyền phân phối chỉ vì số người dùng ít.
3. **Beta công khai** cần chạy lại ma trận trên môi trường thật, ghi những giới hạn đã biết, công bố cách báo lỗi và phương án quay lui. Theo dõi lỗi bằng thông tin người thử chủ động cung cấp, tránh thu nội dung phụ đề mặc định.
4. **Phát hành thương mại** khi có bằng chứng vận hành phiên dài, chất lượng ngôn ngữ độc lập, trải nghiệm truy cập được, tài liệu hỗ trợ và khả năng phục hồi sau nâng cấp.

**Đề xuất cho lần duyệt đầu tiên** là chốt phạm vi Phase 0 và thứ tự xử lý năm mục ưu tiên. Chưa có thay đổi code hoặc test nào được triển khai trong cuộc kiểm toán này.
