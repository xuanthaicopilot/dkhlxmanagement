# Báo cáo phát triển DKHLX Management V3.0

Ngày kiểm thử 08/12/2026. Nhánh `feature/dkhlx-v3-safe-upgrade`, phát triển từ `03a484a42830995c4386cbda67f1bc7da56cf3c2`. Trạng thái triển khai **NO-GO**. Bản phát triển còn các kịch bản chưa có bằng chứng đầy đủ và chưa được chạy trên container staging ARM64.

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
| FR-02 · Lead/LIVE | Timeline, cursor và phạm vi PASS ở các ca chính. Còn test liên kết LIVE thủ công và một số tổ hợp cho bộ lọc. |
| FR-03 · Student 360 | Contact chung, scope và DTO theo vai trò PASS. Còn kịch bản kết hợp ghi danh song song với xếp chỗ. |
| FR-04 · Checklist | Snapshot mới, trạng thái, xác minh và lưu metadata đã kiểm tra bằng API và Edge trên dữ liệu giả. |
| FR-05 · Đối tác | Nhiều cơ sở, vai trò đào tạo/sát hạch và thu hồi quyền chia sẻ. Còn kiểm tra một số biến thể phiên bản, ngừng hoạt động và đổi đơn vị. |
| FR-06 · Tài chính | Giá phiên bản, công nợ, giao dịch và đối soát đã có. Chưa đủ ca phân bổ/đảo giao dịch và kỳ hạn theo chính sách nghiệp vụ mới. |
| FR-07 · Khóa học | Intake, chuyển lớp và waitlist có kiểm tra phiên bản, sức chứa và transaction. Còn biến thể lịch học/cổng và phạm vi chuyển lớp. |
| FR-08 · Workflow | Phiên bản mới và xung đột đồng thời PASS. Một số trạng thái mở lại, mốc hạn và nhắc việc còn cần chạy thêm. |
| FR-09 · Tiến độ | Lưu và sửa nối tiếp, hiển thị trạng thái xác minh. Nguồn VerifiedImport cần điểm tích hợp và dữ liệu thử được duyệt. |
| FR-10 · Việc và lịch | Dùng luồng V2 có sẵn, bổ sung nhắc lớp và bước bị chặn. Còn kiểm tra lịch nền V3 qua restart hoặc hủy. |
| FR-11 · Sát hạch | Các ca QA-E01 đến E04 PASS, tách tiến độ nội bộ với bằng chứng và theo dõi GPLX. |
| FR-12 · Báo cáo | Cohort, mốc UTC+7, CSV và giới hạn theo vai trò. Chưa đủ các tổ hợp tài chính và tỷ lệ thi trong một tập nghiệm thu. |
| FR-13 · Bảo mật | Các ca quyền đọc/ghi, thu hồi, tài liệu và audit chính đã chạy. Retention, nhiều chi nhánh và scope tích hợp cần duyệt riêng. |
| FR-14 · Migration | Diễn tập đầy đủ chuỗi 2–8 trên dữ liệu giả, đối chiếu và rollback. Chưa mô phỏng đầy đĩa theo quota và chưa chạy container ARM64. |

## Kết quả có thể chạy lại

- Build Release với .NET SDK 10.0.403 và runtime 10.0.14. Build cuối có 0 cảnh báo và 0 lỗi.
- Python local, 11 bộ hồi quy thật chạy thành công, thêm 1 bộ UI mock cập nhật adapter fixture để theo chính xác script, API và menu hiện hành. Các quy tắc phân quyền của ứng dụng được giữ nguyên trong cơ chế test.
- Node 8/8. Kiểm tra cú pháp JS/MJS, PowerShell launcher và `bash -n deploy/backup.sh` PASS. Tại thời điểm chạy, NuGet không báo gói dễ bị tấn công theo nguồn đã cấu hình và npm audit trả tổng 0.
- `tests/v3_acceptance.py` kiểm thử API và Edge 390 px. `tests/v3_migration.py` diễn tập guard, thất bại có kiểm soát, backup/restore, so sánh bảng mới/cũ, và bảo toàn Lead/Payment/LIVE ghi sau cutover trên bản thử.
- `tests/v3_launcher.py` chạy thành công launcher Windows thật trên dự án và dữ liệu giả sao chép riêng. Bootstrap thiếu mật khẩu thoát với mã 23.
- `dotnet publish -c Release -r linux-arm64 --self-contained false` chạy trên Windows x64. Docker CLI không có trên máy này, nên kiểm tra Compose và chạy container ARM64 trực tiếp là BLOCKED. Staging V3 là NOT RUN.

Ma trận cuối gồm **45 PASS, 13 NOT RUN và 6 BLOCKED**. Hai lệnh chạy bổ sung `tests/v3_acceptance.py` và `tests/v3_migration.py` bị hệ thống duyệt tự động từ chối khi workspace hết credits. Kết quả PASS dựa trên các lượt thử đã quan sát, trong phạm vi được mô tả theo từng QA ID.

## Số đo local

Fixture hiệu năng chứa 6.000 Lead và 6.000 Contact, mỗi điểm đo dùng 30 yêu cầu HTTP sau khi làm nóng. Số đo mang tính tham khảo trên Windows local đang chạy các nhóm QA, chưa đại diện cho tài nguyên VPS.

| Đường dẫn | p50 | p95 |
|---|---:|---:|
| Danh sách Lead V2 | 35,4 ms | 150,2 ms |
| Danh sách Lead trên ứng viên V3 | 16,9 ms | 42,4 ms |
| Danh sách Học viên 360 | 15,1 ms | 30,6 ms |

SQLite fixture V2 2.449.408 byte, V3 2.732.032 byte. Bài LIVE cuối hàng đợi nhận 100 bình luận trong 0,297 giây và xử lý hết trong 2,172 giây. Chưa đo RAM/p95 trên ARM64.

Các thao tác của lượt này giới hạn trong nhánh cục bộ, SQLite/khóa thử, localhost và kiểm toán phụ thuộc. Không có thao tác triển khai, sửa WordPress/SEO/VPS, merge main, tạo dịch vụ tính phí hoặc migration trên CSDL đang chạy. [Ma trận QA](QA-TRACEABILITY.md) · [Runbook](MIGRATION-RUNBOOK.md)
