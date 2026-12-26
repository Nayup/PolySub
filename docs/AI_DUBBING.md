# Thuyết minh AI trong PolySub

1. Mở video YouTube hoặc Bilibili có phụ đề kèm thời gian. Bạn cũng có thể nạp tệp SRT hoặc VTT.
2. Chọn ngôn ngữ muốn nghe ở ô ngôn ngữ đích. Nếu video đã có phụ đề tiếng Việt, chọn tiếng Việt để đọc trực tiếp.
3. Bấm biểu tượng **loa** trên thanh trên cùng của PolySub, chọn **Bật** rồi phát video. Nếu trình duyệt chặn âm thanh, bấm phát trực tiếp trên video.
4. Chọn **Chọn giọng và thử nghe** để đổi giọng, tốc độ hoặc máy chủ. Lưu trước khi nghe thử. Khi thay đổi dịch vụ, hãy bật lại thuyết minh ở tab muốn nghe.

![Giọng hệ thống tiếng Việt đang đọc trong popup PolySub](assets/ui/dubbing-popup.png)

## Âm lượng

| Chế độ | Khi đọc | Giữa các câu |
| --- | --- | --- |
| Giảm tiếng gốc | Mặc định 20% mức âm lượng của video | Trả dần về mức cũ sau khoảng nghỉ |
| Thay thế | Tắt cả lời thoại, nhạc và hiệu ứng gốc khi giọng bắt đầu | Giữ im tiếng gốc tới khi tạm dừng, tắt hoặc gặp lỗi |
| Tùy chỉnh | Dùng thanh tiếng gốc khi đọc | Dùng thanh tiếng gốc giữa các câu |

Nếu bạn chỉnh âm lượng trên trình phát, PolySub dùng mức mới làm chuẩn. Nút tắt tiếng video cũng tắt giọng đọc. Với giọng hệ thống, mức âm lượng tối đa là 100% và thay đổi có thể áp dụng từ câu kế tiếp. Khi phát tiếp, một số giọng không báo mốc từng từ nên có thể đọc lại từ đầu câu.

## Chọn nguồn giọng đọc

- **Giọng hệ thống** dùng các giọng mà trình duyệt cung cấp. Nếu thiếu tiếng Việt, thêm gói giọng tiếng Việt cho hệ điều hành hoặc chọn một dịch vụ khác. Một số giọng hoạt động trực tuyến.
- **Máy chủ cục bộ** cần địa chỉ dạng `http://127.0.0.1:8000/v1/audio/speech`, mô hình và mã giọng tương thích với máy chủ. Nút kiểm tra gọi `/v1/models`. Nếu máy chủ không cung cấp đường dẫn này, vẫn có thể thử bằng nút nghe thử.
- **Google Cloud TTS, Azure AI Speech, ElevenLabs và OpenAI Speech** dùng khóa của bạn. Với Azure, điền đúng khu vực của tài nguyên. ElevenLabs cần mã giọng. Khóa chỉ lưu trong phiên trình duyệt. Dịch vụ có thể tính phí cả đoạn nghe thử và phần chuẩn bị trước. OpenAI Speech là lựa chọn tương thích cũ, xem [lịch ngừng dịch vụ](https://platform.openai.com/docs/deprecations).

Ẩn dòng dịch vẫn cho phép dịch để thuyết minh. Chọn giọng cục bộ không thay đổi dịch vụ dịch văn bản. Nếu muốn hạn chế chia sẻ, kiểm tra cả hai cài đặt theo [thông tin quyền riêng tư](../PRIVACY.txt).

## Khi bỏ lỡ một câu

PolySub bỏ qua đoạn đến quá trễ để tránh dồn giọng về sau. Bấm phát lại câu để thử lại. Các dòng ngắn gần nhau có thể được đọc liền. Khi tự dừng hoặc lặp câu, mỗi dòng được đọc riêng. Whisper trực tiếp và chế độ chỉ đọc chữ trên màn hình không có sẵn mốc thời gian phía trước nên chưa hỗ trợ thuyết minh đồng bộ.
