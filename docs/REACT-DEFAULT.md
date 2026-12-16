# React mặc định trên DKHLX
- Link gốc và các deep link hiện có không cần query mới. Link thử cũ `?ui=react` vẫn hoạt động.
- Các menu bình thường không còn nút chuyển sang giao diện cũ. Đăng nhập/đổi mật khẩu và một số hộp thoại dùng chung vẫn được giữ để tránh thay đổi hành vi. Nếu tải module giao diện thất bại, đường dự phòng vẫn dùng được.
- Kiểm tra hồi quy giao diện Razor dùng `?ui=razor` trước fragment URL. Khôi phục phát hành bằng commit staging đã xác minh trước đó, không khôi phục SQLite chỉ để quay lui UI.
- Không đổi SQLite, API, mount, cấu hình quyền hoặc worker. Trước khi công khai bản mới, chạy npm build và cập nhật manifest + static assets được đóng gói trong staging.
