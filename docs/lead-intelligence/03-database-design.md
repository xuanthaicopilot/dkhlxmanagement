# Thiết kế SQLite

Luồng Lead Intelligence bổ sung các bảng dùng chung SQLite. Lệnh offline `migrate-live-replay` tạo các bảng theo phiên bản V1. Migration giữ nguyên phiên bản schema chính của ứng dụng để giữ tương thích với quy trình nâng cấp và sao lưu hiện có.

| Bảng | Vai trò |
| --- | --- |
| `LeadIntelligenceReplayV1` | Phiên, offset, thời lượng, dung lượng, SHA-256, thời điểm nhập |
| `LeadTranscriptionJobV1` | Một job cho mỗi replay, phiên bản và hash mô hình, lease, trạng thái, checkpoint, retry |
| `LeadTranscriptV1` | Đoạn lời của người LIVE, timestamp tương đối theo replay |
| `LeadConversationLinkV1` | Liên kết bình luận với đoạn lời, lý do, trạng thái và revision để kiểm tra cập nhật đồng thời |
| `LeadMuseBatchV1` và `LeadMuseResultV1` | Gói có mã khách tạm, danh sách dẫn chứng hợp lệ, kết quả và trạng thái duyệt trên từng Lead |
| `LeadIntelligenceScoreV1` | Bản chụp dẫn chứng, quy tắc và từng cấu phần điểm theo Lead |

Khóa ngoại liên kết với dữ liệu chính. Timeline bình luận dùng thông tin từ `LiveInteractions`. Quyền, nhiệm vụ và audit dùng bảng hiện có. Giao dịch ghi metadata, trạng thái và audit được commit sau khi audio hoàn tất. Worker thả transaction trước khi gọi công cụ xử lý audio. Lease token ngăn tiến trình cũ commit sau khi job bị nhận lại hoặc hủy.

Audio nằm ngoài web root. Nếu file hoàn tất nhưng DB chưa commit do tiến trình dừng, upload lại có thể gắn file hiện có. Kho POC có quota 1 GiB và chạy với một tiến trình quản lý volume. Sao lưu cả SQLite và audio trong thời gian ngừng ghi. Xem [hướng dẫn vận hành](05-operations.md).
