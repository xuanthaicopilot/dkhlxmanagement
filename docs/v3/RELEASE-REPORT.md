# Báo cáo phát triển DKHLX Management V3.0

Ngày kiểm thử và triển khai 08/12/2026. Nhánh `feature/dkhlx-v3-safe-upgrade`, phát triển từ `03a484a42830995c4386cbda67f1bc7da56cf3c2`. Lượt hồi quy chạy trên mã ứng dụng của commit `4986465`. Lượt thử Docker ARM64 và lần triển khai Coolify dùng commit `7549b9ea7b02d7ed8e614cae700f62c55c7f3bb4`. Chạy thử cách ly và chuyển đổi ứng dụng đang phục vụ **PASS**.

| Milestone | Kết quả |
|---|---|
| M0 · Discovery & Baseline | Kiểm kê repo, SQLite schema 7 và chạy baseline V2. Kiểm tra Docker, cấu hình LIVE, volume, tính toàn vẹn SQLite, tài nguyên và số liệu chi phí đã có trong lượt chuẩn bị triển khai. |
| M1 · Foundation | Schema 8, cờ mặc định tắt, kiểm tra phạm vi và CLI ngoại tuyến. Diễn tập 2–8, SQLite integrity, khóa ngoại, backup, restore và rollback trên bản thử. |
| M2 · Recruitment & Student 360 | Học viên 360, timeline theo Contact/Lead/phiên, hàng chờ rà soát LIVE, checklist có phiên bản và metadata. Quy trình UI dành cho hồ sơ không lưu tệp scan thô. |
| M3 · Operations | Điểm phục vụ, vai trò đối tác, điều khoản, lịch sử bàn giao, intake/hàng chờ, workflow có phiên bản, tiến độ và nhắc việc nội bộ. Một số thao tác quản trị mới hiện qua API. |
| M4 · Finance | Bảng giá theo hiệu lực, snapshot điều khoản, số dư có điều chỉnh, kế hoạch thu theo đợt hiện có và đối soát nguồn. Chưa triển khai bộ quy tắc phân bổ, reversal liên kết từng chứng từ và thanh toán đối tác theo chính sách chưa duyệt. |
| M5 · Exams & Reporting | Đợt thi, dự thi/thi lại, xác minh phần thi, trạng thái GPLX, tổng hợp cohort và xuất CSV. Các màn hình đọc mới có lọc/sắp xếp, nhiều thao tác chuyên sâu còn qua API. |
| M6 · Release candidate | Build, hồi quy, nghiệm thu local, cross-publish, Docker ARM64 và kiểm tra HTTPS sau triển khai Coolify PASS. Chưa đo tải đại diện trên VPS. Nguồn VerifiedImport vẫn chờ duyệt. |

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
| FR-14 · Migration | Diễn tập đầy đủ chuỗi 2–8 trên dữ liệu giả. Diễn tập 7 → 8, lỗi hết dung lượng, đối chiếu và rollback trên Docker ARM64 PASS. |

## Kết quả có thể chạy lại

- Build Release với .NET SDK 10.0.403 và runtime 10.0.14. Build cuối có 0 cảnh báo và 0 lỗi.
- Python local, 11 bộ hồi quy thật chạy thành công, thêm 1 bộ UI mock cập nhật adapter fixture để theo chính xác script, API và menu hiện hành. Các quy tắc phân quyền của ứng dụng được giữ nguyên trong cơ chế test.
- Node 8/8. Kiểm tra cú pháp JS/MJS, PowerShell launcher và `bash -n deploy/backup.sh` PASS. Tại thời điểm chạy, NuGet không báo gói dễ bị tấn công theo nguồn đã cấu hình và npm audit trả tổng 0.
- `tests/v3_acceptance.py` kiểm thử API và Edge 390 px. `tests/v3_migration.py` diễn tập guard, thất bại có kiểm soát, backup/restore, so sánh bảng mới/cũ, và bảo toàn Lead/Payment/LIVE ghi sau cutover trên bản thử.
- Lượt tiếp tục chạy lại `tests/v3_acceptance.py`, `tests/v3_followup.py`, `tests/v3_migration.py`, `tests/operations_migration.py`, `tests/operations_acceptance.py` và `tests/training_acceptance.py` với mã ứng dụng V3 đã build lại. Cả sáu lệnh thoát mã 0. Bản build Release mới có 0 lỗi và 0 cảnh báo.
- `tests/v3_launcher.py` chạy thành công launcher Windows thật trên dự án và dữ liệu giả sao chép riêng. Bootstrap thiếu mật khẩu thoát với mã 23.
- `dotnet publish -c Release -r linux-arm64 --self-contained false` chạy trên Windows x64. Kiểm tra Compose là NOT RUN. Kết quả Docker trực tiếp nằm ở phần dưới.

Ma trận có **63 PASS, 1 BLOCKED**. `QA-T01` cần nguồn nhập tiến độ được duyệt để xác minh trường hợp VerifiedImport. `QA-M05` đã qua ca đầy dung lượng trên tmpfs riêng.

## Lượt chạy Docker ARM64 cách ly

| Hạng mục | Kết quả và bằng chứng |
|---|---|
| Build gốc ARM64 | PASS. `git archive` kiểm tra SHA-256 và commit, sau đó chạy `docker buildx build --builder default --platform linux/arm64 --load -f deploy/Dockerfile` từ bản giải nén có quyền đọc tệp chuẩn. Image `sha256:ba35aabf651d46d156194d919a271cfeee75813e237a76d45bac88d422c84087`, 645.457.095 byte. |
| Khởi động và API | PASS. Container Production khóa mạng bằng `--network none`, dùng tmpfs riêng cho dữ liệu, LIVE tắt và bật sáu module V3. `GET /health` 200, CSS 200, API ẩn danh 401, noindex, Admin đăng nhập thành công và nhận cookie Secure qua mô phỏng header của reverse proxy. SQLite schema 8, `quick_check=ok`, 0 lỗi khóa ngoại, 0 hồ sơ ghi danh. |
| Backup và restore | PASS. `dotnet DKHLX.Web.dll backup /backups/v3-smoke.db` và `restore /backups/v3-smoke.db --confirm-offline` với `DataDir` riêng. Tệp phục hồi schema 8 có SHA-256 trùng với tệp backup. |
| Nâng cấp và rollback | PASS. Tạo fixture schema 7 từ một container V2 độc lập. Với tmpfs backup đầy 2 MiB, SQLite trả lỗi 13, tệp nguồn giữ nguyên SHA-256 và không còn backup dở. Trên tmpfs có dung lượng, `migrate-v3` 7 → 8 đối chiếu chính xác 48 bảng cũ. Restore về schema 7 đối chiếu trùng cấu trúc, dữ liệu từng bảng và không có vi phạm khóa ngoại. Script kiểm thử thoát 0. |
| Coolify/HTTPS V3 | NOT RUN. Cấu hình proxy V3 mới được mô phỏng bên trong container. Các container thử và dữ liệu tmpfs đã được dọn sau lượt chạy. Image ứng viên được giữ trên VPS để đối chiếu. |
| Ứng dụng đang phục vụ | PASS. Coolify vẫn chạy V2 ở `03a484a`, image `sha256:fd81e1fdd8012df605c65d8a684b58d8af11b72d6a1b251a9a924a47033fec54`, thời gian khởi động và số lần restart giữ nguyên. SQLite schema 7, LIVE `ApprovedImport`. Kiểm tra HTTPS sau lượt thử trả `/health` 200, API ẩn danh 401 và noindex. |

Lần thử đầu gặp HTTP 500 ở trang đăng nhập do cách giải nén khiến CSS thuộc root ở quyền `0600`. Lượt cuối dùng cùng commit với quyền tệp chuẩn và kiểm tra lại CSS, đăng nhập, API và khôi phục. Bước mô phỏng proxy chỉ kiểm tra cookie Secure và header chuyển tiếp. HTTPS và proxy Coolify của V3 vẫn cần đích riêng được duyệt.

## Tài nguyên và chi phí

OCI home region Singapore, VPS A1 đã chạy với 4 OCPU, 24 GB RAM, boot volume 200 GB. API thuê bao trả trạng thái Active và mô hình Pay As You Go. Cost Analysis đầu tháng đến ngày 08/12 ghi 0 SGD và chưa thấy dòng credit. Mức đã báo gồm 268,54 giờ OCPU A1, 1.611,23 giờ GB RAM và 0,70 GB outbound. Budget đang hoạt động ở mức 1 SGD với hai cảnh báo. Quyền đọc usage, subscription, quota và budget đã được đối chiếu. Mức tính phí cho cấu hình VPS nền nếu hoạt động cả tháng chưa được xác nhận. [Hạn mức OCI Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)

Lượt thử dùng VPS và boot volume sẵn có, gửi bản mã dưới 5 MB qua SSH và tải dependency về VPS. Container chạy tối đa 1 CPU, 768 MiB RAM, dùng tmpfs, không gửi thông báo hay gọi tích hợp. Dung lượng trống Docker từ 187.078 MiB còn 185.954 MiB sau build và lưu cache/image. Không cấp thêm compute, volume, snapshot, IP hoặc dịch vụ. Sau lượt thử, bản ghi Cost Analysis mới nhất trả về bắt đầu lúc 04:00 ngày 08/12/2026 (UTC+7), chưa bao phủ khung 13:00–14:00 của lượt chạy thử.

## Số đo local

Fixture hiệu năng chứa 6.000 Lead và 6.000 Contact, mỗi điểm đo dùng 30 yêu cầu HTTP sau khi làm nóng. Số đo mang tính tham khảo trên Windows local đang chạy các nhóm QA, chưa đại diện cho tài nguyên VPS.

| Đường dẫn | p50 | p95 |
|---|---:|---:|
| Danh sách Lead V2 | 35,4 ms | 150,2 ms |
| Danh sách Lead trên ứng viên V3 | 16,9 ms | 42,4 ms |
| Danh sách Học viên 360 | 15,1 ms | 30,6 ms |

SQLite fixture V2 2.449.408 byte, V3 2.732.032 byte. Bài LIVE cuối hàng đợi nhận 100 bình luận trong 0,297 giây và xử lý hết trong 2,172 giây. Chưa đo RAM/p95 trên ARM64.

## Chuyển đổi Coolify được phê duyệt

- Xuất bản commit V3 lên nhánh riêng và ghim đúng SHA. Giữ nguyên nhánh V2, `main` và cấu hình tắt tự động triển khai.
- Dừng riêng DKHLX và xác nhận không còn container ghi cùng volume. Migration SQLite 7 → 8 thoát mã 0. Báo cáo ghi 48 bảng cũ đối chiếu chính xác, integrity `ok` và 0 lỗi khóa ngoại. Backup trước nâng cấp nằm tại `/backups/before-v3-20261208T064956Z.db` trên volume backup của DKHLX.
- Coolify báo `finished`. Runtime xác nhận `SOURCE_COMMIT=7549b9ea7b02d7ed8e614cae700f62c55c7f3bb4`, image chạy `sha256:d8f5ba7811b376dca2fc43df87dd7c1da4b72e48e3680673d32610463152b8a3`, SQLite schema 8, `quick_check=ok`, 0 lỗi khóa ngoại, LIVE `ApprovedImport` và 7 cờ V3 bật.
- Lần probe công khai đầu trả 502 ngay sau khi Coolify báo xong. Lần kiểm tra sau trả HTTPS `/health` 200, `/Login` 200, CSS 200, API V3 ẩn danh 401 và header noindex. Đăng nhập đã được kiểm tra trên môi trường cách ly. Đăng nhập bằng tài khoản thật là NOT RUN. `QA-T01` vẫn BLOCKED.
- Không cấp thêm tài nguyên OCI hoặc thay đổi WordPress/SEO. Chi phí OCI của cửa sổ triển khai chưa được xác nhận. [Ma trận QA](QA-TRACEABILITY.md) · [Runbook](MIGRATION-RUNBOOK.md)
