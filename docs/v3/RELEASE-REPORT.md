# Báo cáo phát triển DKHLX Management V3.0

Ngày kiểm thử 08/12/2026. Nhánh `feature/dkhlx-v3-safe-upgrade`, phát triển từ `03a484a42830995c4386cbda67f1bc7da56cf3c2`. Lượt rà soát lại chạy trên mã ứng dụng của commit `4986465`. Trạng thái triển khai **NO-GO**. Hai ca QA cần điều kiện thử riêng và ứng viên chưa được chạy trên container staging ARM64.

| Milestone | Kết quả |
|---|---|
| M0 · Discovery & Baseline | Kiểm kê repo, provider, SQLite schema 7 và chạy baseline V2. Lần quan sát staging gần nhất là bản V2. Chưa xác minh lại digest, mức tài nguyên hoặc thông số chi phí trong lượt V3. |
| M1 · Foundation | Schema 8, cờ mặc định tắt, kiểm tra phạm vi và CLI ngoại tuyến. Diễn tập 2–8, SQLite integrity, khóa ngoại, backup, restore và rollback trên bản thử. |
| M2 · Recruitment & Student 360 | Học viên 360, timeline theo Contact/Lead/phiên, hàng chờ rà soát LIVE, checklist có phiên bản và metadata. Quy trình UI dành cho hồ sơ không lưu tệp scan thô. |
| M3 · Operations | Điểm phục vụ, vai trò đối tác, điều khoản, lịch sử bàn giao, intake/hàng chờ, workflow có phiên bản, tiến độ và nhắc việc nội bộ. Một số thao tác quản trị mới hiện qua API. |
| M4 · Finance | Bảng giá theo hiệu lực, snapshot điều khoản, số dư có điều chỉnh, kế hoạch thu theo đợt hiện có và đối soát nguồn. Chưa triển khai bộ quy tắc phân bổ, reversal liên kết từng chứng từ và thanh toán đối tác theo chính sách chưa duyệt. |
| M5 · Exams & Reporting | Đợt thi, dự thi/thi lại, xác minh phần thi, trạng thái GPLX, tổng hợp cohort và xuất CSV. Các màn hình đọc mới có lọc/sắp xếp, nhiều thao tác chuyên sâu còn qua API. |
| M6 · Release candidate | Build, hồi quy, nghiệm thu local, rà soát khôi phục và cross-publish. Cổng ARM64 chạy trực tiếp, kích thước tải thực tế, chính sách dữ liệu và QA toàn bộ vẫn mở. |

## 14 nhóm chức năng

| Nhóm | Trạng thái |
|---|---|
| FR-01 · V2.x | Hồi quy ứng dụng hiện có PASS. Launcher thực tế mở đúng hồ sơ thử trên loopback. |
| FR-02 · Lead/LIVE | PASS timeline, cursor, bộ lọc kết hợp, liên kết LIVE thủ công và tương tác đến muộn. |
| FR-03 · Student 360 | PASS Contact chung, DTO theo vai trò, chuyển đổi song song và xếp lớp theo sức chứa. |
| FR-04 · Checklist | Snapshot mới, trạng thái, xác minh và lưu metadata đã kiểm tra bằng API và Edge trên dữ liệu giả. |
| FR-05 · Đối tác | PASS hai kỳ thỏa thuận, ngừng hoạt động, thu hồi và chuyển đối tác, kèm lịch sử bàn giao. |
| FR-06 · Tài chính | PASS giá theo hiệu lực, công nợ, hoàn và điều chỉnh thủ công có tham chiếu, đối soát. Phân bổ và liên kết đảo giao dịch có cấu trúc vẫn là phần phát triển riêng. |
| FR-07 · Khóa học | PASS intake, chuyển lớp, hàng chờ, lịch học và phạm vi cổng học viên khi lớp ngừng hoạt động. |
| FR-08 · Workflow | PASS kiểm tra vai trò, điều kiện bước, mở lại có lý do, bốn mốc hạn, chống trùng việc nhắc. |
| FR-09 · Tiến độ | Lưu và sửa nối tiếp, hiển thị trạng thái xác minh. Nguồn VerifiedImport cần điểm tích hợp và dữ liệu thử được duyệt. |
| FR-10 · Việc và lịch | PASS mốc ngày UTC+7, dời lịch, vắng hẹn, chờ rà soát và lịch nền sau khởi động lại hoặc hủy hồ sơ. |
| FR-11 · Sát hạch | Các ca QA-E01 đến E04 PASS, tách tiến độ nội bộ với bằng chứng và theo dõi GPLX. |
| FR-12 · Báo cáo | PASS cohort, mốc UTC+7, CSV, giới hạn theo vai trò và đối chiếu sổ tài chính với chỉ số kỳ thi. |
| FR-13 · Bảo mật | Các ca quyền đọc/ghi, thu hồi, tài liệu và audit chính đã chạy. Retention, nhiều chi nhánh và scope tích hợp cần duyệt riêng. |
| FR-14 · Migration | Diễn tập đầy đủ chuỗi 2–8 trên dữ liệu giả, đối chiếu và rollback. Chưa mô phỏng đầy đĩa theo quota và chưa chạy container ARM64. |

## Kết quả có thể chạy lại

- Build Release với .NET SDK 10.0.403 và runtime 10.0.14. Build cuối có 0 cảnh báo và 0 lỗi.
- Python local, 11 bộ hồi quy thật chạy thành công, thêm 1 bộ UI mock cập nhật adapter fixture để theo chính xác script, API và menu hiện hành. Các quy tắc phân quyền của ứng dụng được giữ nguyên trong cơ chế test.
- Node 8/8. Kiểm tra cú pháp JS/MJS, PowerShell launcher và `bash -n deploy/backup.sh` PASS. Tại thời điểm chạy, NuGet không báo gói dễ bị tấn công theo nguồn đã cấu hình và npm audit trả tổng 0.
- `tests/v3_acceptance.py` kiểm thử API và Edge 390 px. `tests/v3_migration.py` diễn tập guard, thất bại có kiểm soát, backup/restore, so sánh bảng mới/cũ, và bảo toàn Lead/Payment/LIVE ghi sau cutover trên bản thử.
- Lượt tiếp tục chạy lại `tests/v3_acceptance.py`, `tests/v3_followup.py`, `tests/v3_migration.py`, `tests/operations_migration.py`, `tests/operations_acceptance.py` và `tests/training_acceptance.py` với mã ứng dụng V3 đã build lại. Cả sáu lệnh thoát mã 0. Bản build Release mới có 0 lỗi và 0 cảnh báo.
- `tests/v3_launcher.py` chạy thành công launcher Windows thật trên dự án và dữ liệu giả sao chép riêng. Bootstrap thiếu mật khẩu thoát với mã 23.
- `dotnet publish -c Release -r linux-arm64 --self-contained false` chạy trên Windows x64. Docker CLI không có trên máy này, nên kiểm tra Compose và chạy container ARM64 trực tiếp là BLOCKED. Staging V3 là NOT RUN.

Ma trận tăng từ **45 PASS** lên **62 PASS, 2 BLOCKED** sau khi lượt chạy bị gián đoạn được tiếp tục. `QA-T01` cần nguồn nhập tiến độ được duyệt để xác minh trường hợp VerifiedImport. `QA-M05` đã qua xác nhận ngoại tuyến, SQLite có writer và WAL tồn tại, còn nhánh đầy đĩa cần môi trường quota thử riêng. Quay lui được diễn tập trên bản sao giả lập.

## Số đo local

Fixture hiệu năng chứa 6.000 Lead và 6.000 Contact, mỗi điểm đo dùng 30 yêu cầu HTTP sau khi làm nóng. Số đo mang tính tham khảo trên Windows local đang chạy các nhóm QA, chưa đại diện cho tài nguyên VPS.

| Đường dẫn | p50 | p95 |
|---|---:|---:|
| Danh sách Lead V2 | 35,4 ms | 150,2 ms |
| Danh sách Lead trên ứng viên V3 | 16,9 ms | 42,4 ms |
| Danh sách Học viên 360 | 15,1 ms | 30,6 ms |

SQLite fixture V2 2.449.408 byte, V3 2.732.032 byte. Bài LIVE cuối hàng đợi nhận 100 bình luận trong 0,297 giây và xử lý hết trong 2,172 giây. Chưa đo RAM/p95 trên ARM64.

Các thao tác của lượt này giới hạn trong nhánh cục bộ, SQLite/khóa thử, localhost và kiểm toán phụ thuộc. Không có thao tác triển khai, sửa WordPress/SEO/VPS, merge main, tạo dịch vụ tính phí hoặc migration trên CSDL đang chạy. [Ma trận QA](QA-TRACEABILITY.md) · [Runbook](MIGRATION-RUNBOOK.md)
