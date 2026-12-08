# DKHLX V3.0 · M0

Mã nguồn gốc là `03a484a42830995c4386cbda67f1bc7da56cf3c2` trên `release/dkhlx-schema7`. Nhánh làm việc cục bộ là `feature/dkhlx-v3-safe-upgrade`. Sáu tệp blueprint có sẵn dưới `docs/v3-blueprint`.

| Kiểm tra | Kết quả trên baseline V2.x |
|---|---|
| `dotnet build src/DKHLX.Web/DKHLX.Web.csproj -c Release` | PASS, 0 cảnh báo, 0 lỗi |
| `tests/smoke_api.py`, `tests/windows_acceptance.py` | PASS, 20 kiểm tra API và 29 kiểm tra Windows, có phiên trình duyệt với backend thật |
| `tests/live_acceptance.py`, `tests/direct_live_acceptance.py`, `tests/community_live_acceptance.py`, `tests/live_ui.py` | PASS, dữ liệu LIVE giả lập, 100 bình luận và 100 lần phát lại, đa phiên, phân quyền, bộ lọc, ngắt kết nối, bản nháp và khôi phục sau khởi động |
| `tests/guide_acceptance.py` | PASS, Microsoft Edge tại 390 px, tìm kiếm, tải launcher có phân quyền |
| `tests/operations_acceptance.py`, `tests/operations_migration.py` | PASS, 8 tình huống vận hành và diễn tập nâng cấp/khôi phục schema 2–7 |
| `tests/office_acceptance.py`, `tests/training_acceptance.py` | PASS, 5 tình huống văn phòng và 6 tình huống đào tạo |
| `node --test tests/community-live.test.mjs tests/live-worker.test.mjs tests/tikfinity.test.mjs` | PASS 8/8 |
| `tests/ui_mock.py` | FAIL, mặc định dùng đường dẫn Chromium Linux trên Windows. Khi chạy lại với `CHROMIUM_PATH` trỏ tới Edge, dữ liệu mô phỏng không hiển thị được mục Tổng quan |

## Provider và schema

- Mã nguồn sử dụng ASP.NET Core và EF Core 10 với `Microsoft.EntityFrameworkCore.Sqlite`, một ứng dụng Razor và JavaScript. SQLite làm nguồn dữ liệu duy nhất.
- Môi trường staging DKHLX trên Coolify ARM64 đã được quan sát ở lần triển khai V2 trước đó trên cùng commit. SQLite là schema 7, `quick_check` trả `ok`, số vi phạm khóa ngoại bằng 0. Đường dẫn mount là `/data` và `/backups`. Mốc này dựa trên kết quả quan sát trước khi bắt đầu V3. Kiểm tra lại image digest, chỉ số tài nguyên và cấu hình staging trong lượt V3 có trạng thái NOT RUN.
- `inspect-schema` chạy trên bản schema 7 do binary V2 khởi tạo từ dữ liệu giả. SQLite 3.53.3, kiểm tra toàn vẹn PASS, vi phạm khóa ngoại 0. Fixture gồm 4 Contact, 5 Lead, 3 Enrollment, 12 mục hồ sơ, 3 Payment, 6 tài khoản giả.

## Quyết định

- Chọn schema 8 dựa trên schema 7 hiện có. Chuỗi nâng cấp 2–7 tiếp tục qua CLI V2.x. CLI V3 cần bản sao mới và xác nhận ngoại tuyến. Bản V3 với cờ mặc định tiếp tục đọc và vận hành schema 7 để giữ khả năng tương thích.
- Bảng mở rộng có tiền tố `V3`, tham chiếu bản ghi hiện có. Lịch sử xác minh, tài chính và bàn giao bắt đầu tại thời điểm phát sinh bằng chứng.
- Khớp danh mục bằng đúng chuỗi dịch vụ V2 đã biết. Điều kiện pháp lý, chính sách thu hộ, chi trả và kênh gửi cần cấu hình được duyệt.
- Phạm vi chạy gồm thư mục dự án, localhost, SQLite và khóa đăng nhập dùng xong trong thư mục tạm. Triển khai, migration trên môi trường đang chạy và thay đổi tài nguyên VPS nằm ngoài phạm vi lượt này.
