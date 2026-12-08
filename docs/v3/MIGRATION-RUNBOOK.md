# Diễn tập SQLite 7 → 8

Chạy các lệnh dưới đây với bản sao SQLite giả lập và binary Release trong máy thử đã chọn. Chọn thư mục tạm chứa bản sao giả lập có tên `dkhlx.db`, giữ riêng tệp khóa Identity thử nếu cần kiểm tra phiên hiện có. Dừng ứng dụng, trình ghi LIVE và tác vụ chạy nền của bản thử. Checkpoint kết nối SQLite sạch trước khi chạy. Nếu tệp WAL/SHM còn tồn tại, xử lý tiến trình đang mở kết nối trước.

```powershell
$env:DataDir = '<thư mục SQLite giả lập đã dừng>'
dotnet '<binary V3>/DKHLX.Web.dll' inspect-schema
dotnet '<binary V3>/DKHLX.Web.dll' migrate-v3 '<thư mục backup riêng>/before-v3.db' --confirm-offline
dotnet '<binary V3>/DKHLX.Web.dll' schema-version
```

Kỳ vọng phiên bản nguồn 7, đích 8, `integrity=ok`, `foreignKeyViolations=0` và `legacyReconciliation=exact`. Lưu hash của backup và migration. Lệnh chọn một tệp mới trong thư mục riêng có sẵn, kiểm tra writer lock, loại bỏ đường dẫn qua symlink, xác minh SQLite backup và cùng các bảng cũ trong một giao dịch trước khi ghi phiên bản 8. Chạy lại trên schema 8 kiểm tra cấu trúc và dấu vân tay.

Nếu phiên bản nguồn là 2–6, diễn tập chuỗi CLI lịch sử trước trên bản sao riêng. Mỗi bước cần một tệp backup mới. Mô tả chuỗi lịch sử nằm trong tài liệu triển khai hiện tại. [Triển khai V2.x](../DEPLOY.md)

## Quay lui trước khi nhận dữ liệu mới

Trên bản thử, dừng mọi tiến trình ghi, xác nhận đúng `DataDir`, lưu lại bản ứng viên để điều tra và dùng CLI khôi phục với backup schema 7. Khởi động binary schema 7 tương ứng với dữ liệu và bộ khóa Identity đã bảo vệ. Kiểm tra đăng nhập, Lead và một giao dịch đã biết.

```powershell
dotnet '<binary tương thích>/DKHLX.Web.dll' restore '<thư mục backup riêng>/before-v3.db' --confirm-offline
```

Sau khi có dữ liệu mới, ưu tiên sửa tiếp trên schema 8 hoặc tắt cờ. Nếu cần quay lui, chụp lại toàn bộ bản ứng viên và đối chiếu từng Lead, giao dịch, sự kiện đã xác nhận trước khi quyết định replay. Diễn tập trên bản sao và chỉ tiếp tục khi có bằng chứng bảo toàn các giao dịch đã ghi. Backup SQLite chứa dữ liệu ứng dụng. Bảo vệ khóa đăng nhập, cấu hình và khóa tích hợp riêng.
