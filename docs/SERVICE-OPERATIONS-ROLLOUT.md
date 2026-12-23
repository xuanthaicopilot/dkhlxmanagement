# DKHLX: lượt dịch vụ, mẫu lộ trình và thu phí
- Một khách có một hồ sơ liên hệ và nhiều lượt ghi danh. Lượt cùng loại không gộp; vào hồ sơ hoặc Học viên 360 để xem danh sách. Dịch vụ kèm theo thuộc lượt ghi danh chính, không phát sinh sổ tiền riêng. Không suy đoán hay chuyển đổi dịch vụ cũ từ ghi chú.
- Quản trị chọn mẫu lộ trình và checklist theo dịch vụ. Thay đổi mẫu không ghi đè bước hoặc hồ sơ đã nhập. Chỉ cập nhật lại hồ sơ cũ từ giao diện khi hệ thống xác nhận thao tác không làm mất tiến độ; xem phần cảnh báo ở hồ sơ nếu không đủ điều kiện.
- Chỉ B (số sàn/tự động) và C1 cho chia đợt. Các khoản thu cũ vẫn đối chiếu theo sổ; trường hợp đã thu một phần cho dịch vụ thu một lần thì quyết toán số còn thiếu, không xóa lịch sử.

## Chuyển bản
1. Chạy .NET Release, Node, kiểm tra phụ thuộc; kiểm thử qua API và React với dữ liệu giả. Dùng `tests/service_policy_upgrade.py` để sao lưu bản cũ, phục hồi SQLite cô lập, khởi động bản mới hai lần và mở lại bằng bản cũ. Chỉ chạy trên dữ liệu giả.
2. Kiểm tra hạ tầng, LIVE đang rảnh, HTTPS và SHA bản cũ. Tạo snapshot SQLite mới trên VPS, xác minh integrity, foreign keys và có bản khôi phục cô lập. Không đưa dữ liệu thật ra repo. Làm theo chính sách backup đã duyệt cho đúng lần phát hành. Không chạy thử tài khoản hoặc giao dịch trên dữ liệu thật.
3. Build native ARM64; chạy thử `/health` và các thay đổi startup trên dữ liệu giả/khôi phục cô lập, không bật worker gửi ra ngoài. Triển khai đúng ứng dụng và SHA; không thay tài nguyên VPS hay ứng dụng khác.
4. Kiểm tra truy cập, dữ liệu và tổng sổ tiền giữ nguyên, xem hồ sơ/báo cáo thật ở chế độ đọc. Nếu lỗi, quay lại image cũ nếu SQLite tương thích, không tự chép bản sao đè dữ liệu mới.
