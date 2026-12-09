# Hiện trạng DKHLX Lead Intelligence

Ứng dụng .NET 10 dùng Razor Pages, JavaScript thuần, ASP.NET Identity và EF Core SQLite. Các API ghi qua cookie chịu kiểm tra CSRF toàn cục. Trung tâm LIVE giới hạn ở vai trò Admin.

`LiveChannel` và mã phòng ngoài xác định duy nhất `LiveSession`. `LiveInteraction` lưu sự kiện gốc, ID nguồn, thời gian và liên kết Contact/Lead. `LiveGap` ghi khoảng mất kết nối. `EndedAt` là mốc kết thúc được ghi nhận. Collector Node và các adapter hiện có thu bình luận. Lead, quyền liên hệ, ghi danh và công việc đã có module riêng.

Compose gắn volume ở `/data` và `/backups`. Bản local dùng DataDir riêng. Runtime đích là Oracle ARM64 qua Coolify. Chưa kiểm tra volume hoặc nguồn LIVE đang chạy. Git có chín tệp sửa sẵn trước khi bắt đầu, gồm README, API, hồ sơ ghi danh và giao diện hướng dẫn.
