# Kế hoạch triển khai

1. Gắn replay vào phiên LIVE đã đóng, giữ metadata trong SQLite và audio riêng trong DataDir. Xác minh nguồn được phép trước khi nối FFmpeg với LIVE.
2. Dùng whisper.cpp đa ngôn ngữ hậu kỳ. Benchmark base và small trên ARM64 với 15, 30 và 60 phút trước khi chọn cấu hình.
3. Mở rộng bằng hàng đợi SQLite có lease và checkpoint. Dùng lại tình trạng phiên và khoảng mất kết nối hiện tại.
4. Liên kết LiveInteraction với transcript bằng dẫn chứng và màn hình duyệt. Giữ các trường hợp mơ hồ chờ xác minh.
5. Xuất gói hội thoại đã giảm dữ liệu cá nhân và kiểm tra JSON nhập thủ công theo từng khách, phiên và bằng chứng. Chỉ nối Muse tự động khi có cơ chế chính thức.
6. Dùng lại hồ sơ Lead, ContactPermission và công việc. Lưu từng nhu cầu và lịch sử điểm theo phiên bản. Chặn xếp lịch liên hệ khi thiếu quyền.
