# AI hậu kỳ TikTok LIVE (thử nghiệm)

Không dùng nút **Phân tích toàn bộ phiên** để kích hoạt worker. Nút cũ vẫn là
phân tích theo quy tắc, cần tab mở. Luồng mới tự xét các phiên đã đóng, đợi
bình luận chờ xử lý hết và đọc từng lead theo thứ tự thời gian; không cần
audio, Muse, hay browser mở. Tín hiệu mất kết nối không thay thế mốc kết thúc
đã lưu. Không tự gửi tin, thêm quyền liên hệ hoặc sửa dịch vụ lead.

## App và quyền

- **TikTok LIVE → mở phiên → AI phân tích sau LIVE**, đăng nhập Admin: xem
  số lead có bình luận đã xử lý, chưa có kết quả, cần xác minh, đề xuất,
  đã lưu điểm; bình luận chưa gắn lead và lỗi được đếm riêng.
- **Lead → Lịch sử & chăm sóc → Điểm và dẫn chứng → AI phân tích sau LIVE**:
  đề xuất, hồ sơ tham chiếu bình luận. Advisor chỉ xem lead được giao.
- Mỗi kết quả là dữ kiện trích xuất và dẫn chứng từ bình luận của chính lead.
  Không dùng lời host để xác nhận nhu cầu, không coi điểm đề xuất là điểm
  đã lưu. Các ca sai dịch vụ, mơ hồ, thiếu dẫn chứng hoặc đã đóng cần được
  tách ra. Không đồng nhất người chỉ hỏi hộ và người muốn ghi danh. Phiên
  bản thử chỉ nhận ngày tuyệt đối được nêu rõ; không tự quy đổi các mốc như
  “cuối tuần” hoặc “tuần sau”.
- Checkpoint nằm trong SQLite theo phiên/lead; thử lại lỗi model có giới
  hạn. Thay đổi bình luận hoặc cấu hình có thể tạo lần phân tích mới.
  Khi bật ghi điểm, worker dùng bảng cấu hình điểm, chỉ thêm điểm cho lead
  đủ điều kiện chưa có điểm; không ghi đè bất cứ điểm cũ nào.

## Cấu hình thử, không kích hoạt trên production mặc định

1. Sao lưu và thử trên bản sao SQLite đã ẩn thông tin nhận dạng hoặc dữ liệu
   tổng hợp. Nếu thiếu bảng `PostLiveAssessmentV1`, dùng quy trình
   `migrate-live-replay <backup-mới> --confirm-offline` trên image mới, với
   **mọi writer đã dừng** trước khi migration; xem [quy trình hiện có](05-operations.md).
   Migration có thể áp dụng lặp lại; không xóa tệp WAL/SHM.
2. Mặc định `PostLiveAI__Enabled=false`. Thử trên môi trường đã duyệt với:
   - `LEAD_SCORING_ENABLED=true`
   - `PostLiveAI__Enabled=true`
   - `PostLiveAI__StartUtc=<mốc UTC có hậu tố Z>`. Chỉ phiên đã kết thúc từ
     mốc này mới được xếp xử lý. Dùng ngày pilot rõ ràng; không kéo cả kho
     lịch sử vào lần chạy đầu.
   - `PostLiveAI__Model=<tên model cục bộ đã cài>` và, nếu cần,
     `PostLiveAI__Port=11434`. DKHLX chỉ đưa payload tới `127.0.0.1`; không
     tự cài Ollama, tải model hoặc gọi API AI qua Internet. Trước khi dùng
     bình luận thật, xác nhận model chạy cục bộ và không tải tự động; đặt
     `OLLAMA_NO_CLOUD=1` cho Ollama, giới hạn tài nguyên và chặn egress lúc chạy. Trên Coolify, Ollama phải có mặt tại loopback **của
     container/không gian mạng của DKHLX**; cài trên máy chủ không tự nối được.
     Không mở một cổng Ollama ra Internet. [Ollama Local FAQ](https://docs.ollama.com/faq)
     hướng dẫn chế độ chỉ chạy cục bộ.
   - `PostLiveAI__MaxCallsPerDay` giới hạn số lượt gọi model cục bộ (ngày UTC).
     Đặt thấp cho pilot; mặc định 100, đặt 0 để dừng gọi. Lượt đã đặt trước
     được tính kể cả khi model lỗi hoặc app restart.
   - Giữ `PostLiveAI__Apply=false` khi nghiệm thu. Chỉ bật ghi điểm sau khi
     người quản trị duyệt độ chính xác, chính sách giữ điểm cũ và chi phí/tài nguyên.
3. Chạy một phiên thử có bình luận tổng hợp, đóng phiên và đóng tab. Mở lại
   sau khi bình luận chờ đã hết, xem các mã dẫn chứng và một lead cần xác minh.
   Khởi động lại trong bản thử và kiểm tra không tạo điểm trùng. Một người có
   nhiều câu hỏi cần nhiều dẫn chứng nếu tách được; không gộp dịch vụ chỉ vì
   có cùng hạng bằng hoặc vị trí.
4. Rollback bằng tắt `PostLiveAI__Enabled`; nếu chỉ cần ngừng ghi điểm thì
   tắt `PostLiveAI__Apply`. Giữ dữ liệu, không xóa lịch sử điểm đã lưu.

Đây là tính năng hậu kỳ cho dữ liệu đã thu được, không khôi phục bình luận
đã lỡ trong TikTok. Tổng hợp app thực chỉ dùng để xác định phạm vi UI và
dung lượng thử; kiểm thử kỹ thuật dùng dữ liệu giả.
