# V2.0 RC — QA and limitations

Hồ sơ V3.0 ghi bằng chứng kiểm thử trên dữ liệu giả, theo từng ID trong blueprint. [Đường cơ sở](v3/BASELINE.md) · [Ma trận 64 kịch bản](v3/QA-TRACEABILITY.md)

## Executed in authoring environment

| Test | Result |
|---|---|
| `node --check src/DKHLX.Web/wwwroot/js/app.js` | PASS |
| Chromium offline mock UI `tests/ui_mock.py` | PASS — Dashboard, Lead list, Kanban, Lead form, student detail, finance form, admin menu screens, 390px mobile overflow, student-only navigation, escaped HTML input |
| Python `py_compile` | PASS (test script syntax only) |
| Docker Compose YAML parse and csproj XML parse | PASS (syntax only; not docker compose config) |
| `bash -n deploy/backup.sh` | PASS (syntax only) |
| .NET SDK availability | BLOCKED — dotnet missing, network DNS download failed |
| `tests/smoke_api.py` | BLOCKED — not executed against live app; explicit SDK check |
| Docker build/native ARM64 | BLOCKED — Docker unavailable, VPS not accessed |
| WordPress intake/live Google OAuth | NOT RUN — no target credentials or permission |
| Backup/restore with real app DB | NOT RUN — requires .NET/SQLite runtime |

Initial Chromium URL navigation was blocked in this environment; test switched to static offline DOM and in-memory mock fetch. One accessible name issue was found and corrected; retest passed. Screenshots are actual mock UI rendered in Chromium, not production data. No production data or credentials included.

## Gate to pass on Windows

1. Restore/build .NET 10. Fix compilation, EF translation, Razor startup or dependencies. Record version/output. Test live browser, responsive layout and forms. Run Python real API smoke suite; cover unauthorized role, missing CSRF, duplicate contact, conversion, class capacity, template snapshots, partner/student scope, financial invariants, idempotency, consent withdrawal, intake auth, CSV dry run, ICS, audit. Script is authored but unexecuted.
2. Add real concurrency tests for simultaneous capacity, conversion, payment, template updates; API fuzz/negative tests; tests of stale tokens and password reset; injection and external security review. Review queries and permissions for the intended organization. UI mock is not proof of server security.
3. Simulate backup/restore offline with test data and verify hashes/counts/financial balances. Test data retention and account recovery. Implement required privacy and MFA/edge policy before live data.
4. Validate Docker ARM64 native build, compose config, HTTPS/Nginx/forwarded headers, resource usage, disk and monitoring, encrypted backup off-host, recovery, release rollback. Confirm legal review before using VPS for personal information. Integration QA only with dedicated test systems.

**Release decision: RC source delivery only; production GO is blocked.**


## Nghiệm thu Windows với dữ liệu giả — 03/12/2026

GitHub `main` ở commit `278f3ce044b52d894d2ba86aabe141d248d0f8bb` (bản nhập RC).
Bản nghiệm thu Windows khôi phục bốn thay đổi mã ứng dụng từ nhật ký phiên Cloud:
đối chiếu giao dịch khi gửi lại cùng GUID, kiểm tra snapshot trước khi thay DB,
đồng bộ tiêu đề và mục điều hướng khi mở hồ sơ, và hiển thị lỗi đăng nhập khi có lỗi.
Các thay đổi này đang ở bản clone Windows. Bộ 37 kiểm tra của Cloud và các log Cloud
chưa có trên GitHub tại thời điểm đối chiếu.

| Kiểm tra trên Windows | Kết quả |
|---|---|
| .NET SDK 10.0.403, build Release | PASS, 0 lỗi và 0 cảnh báo |
| Cú pháp JavaScript và `git diff --check` | PASS |
| Kiểm tra NuGet trực tiếp và bắc cầu | Nguồn NuGet sử dụng không báo gói có lỗ hổng đã biết |
| Bộ nghiệm thu với Edge 158.0.4370.45 và backend Release | PASS 27/27, gồm 20 kiểm tra smoke API và 7 kiểm tra bổ sung |
| Nghiệp vụ trên Edge và API local | Tạo Lead, ghi danh, thu 400.000 ₫ trên học phí 1.000.000 ₫, còn 600.000 ₫, chặn thu vượt và chặn đổi nội dung khi gửi lại cùng GUID |
| Sao lưu, khôi phục và quay lui trên SQLite tạm | Bản sao lưu qua kiểm tra toàn vẹn. Khôi phục về 400.000 ₫, quay lui về 600.000 ₫ |

Chạy từ thư mục gốc repo trên Windows với .NET 10 SDK, Python 3.12 và Microsoft Edge.

```powershell
dotnet build src/DKHLX.Web/DKHLX.Web.csproj -c Release -p:NuGetAuditMode=all
node --check src/DKHLX.Web/wwwroot/js/app.js
dotnet list src/DKHLX.Web/DKHLX.Web.csproj package --vulnerable --include-transitive
$qaPlaywright = Join-Path ([IO.Path]::GetTempPath()) 'dkhlx-windows-browser-qa'
py -3.12 -m pip install --target $qaPlaywright playwright
$env:PYTHONPATH = $qaPlaywright
$env:PYTHONDONTWRITEBYTECODE = '1'
py -3.12 tests/windows_acceptance.py
```

Bộ Windows chạy trên localhost với DB mới cho mỗi nhóm kiểm tra. Chỉ dùng tài
khoản, hồ sơ và token intake giả. OAuth Google Calendar tắt. Các bài đồng thời
chuyên biệt của Cloud, tương thích với binary Release trước và xác nhận nghiệp vụ
thủ công còn chờ kiểm tra trên Windows. Triển khai nằm ngoài phạm vi phiên này.

### Khởi tạo quản trị viên trên Windows

Tái hiện lỗi bằng bản RC trong thư mục tạm với SQLite đã có nhưng chưa có admin.
Chạy `Run-Local.ps1` trên bản đã sửa với mật khẩu giả được đưa qua SecureString.
Launcher hỏi lại một lần, `/health` trả HTTP 200, `admin` đăng nhập được và dấu
kiểm tra trong SQLite còn nguyên. Lần khởi động tiếp theo dùng cùng tài khoản và
không hỏi mật khẩu. Bộ nghiệm thu Windows hiện có cũng đạt 27/27.

### Thanh tìm kiếm Lead

Edge với backend Release và hồ sơ giả tái hiện nút Tìm xuống dòng ở 1.440 px
trước khi sửa. Sau khi sửa, kiểm tra vị trí các điều khiển ở 1.440, 900, 390 và
320 px, xác nhận không tràn trang và yêu cầu tìm kiếm tới backend. Chạy
`py -3.12 tests/windows_acceptance.py` theo hướng dẫn trên, kết quả đạt 28/28.

## Nghiệm thu nghiệp vụ Công việc, CTV và đối soát — 03/12/2026

Đối chiếu checkout với mốc `278f3ce` và tài liệu hiện có. Bốn sửa đổi từ Cloud
được giữ trong bản Windows, cùng sửa khởi tạo quản trị viên và thanh tìm kiếm Lead
của các phiên trước. `BA-OPERATIONS.md` ghi luồng nghiệm thu và các giả định dùng thử.

| Hạng mục | Trạng thái | Bằng chứng |
|---|---|---|
| Restore và audit NuGet trực tiếp/bắc cầu | PASS | Nguồn NuGet sử dụng không báo gói có lỗ hổng đã biết |
| Release .NET 10.0.403, cú pháp JavaScript và kiểm tra diff | PASS | Build 0 lỗi, 0 cảnh báo |
| Smoke API và Edge với backend Release | PASS 28/28 | `tests/windows_acceptance.py`, gồm 20 kiểm tra API và hồi quy Cloud/Linux được phục hồi trên Windows |
| Nghiệp vụ CTV và cuộc hẹn | PASS 8/8 | `tests/operations_acceptance.py`. Hai bàn giao đồng thời chỉ chấp nhận một phiên bản. Hai ghi danh tranh chỗ cuối chỉ nhận một. Edge 390 px tạo việc và chốt hẹn bằng giao diện thật. |
| Chuyển đối tác, hủy có giao dịch và quy công | PASS | Ca nghiệp vụ xác nhận thu hồi quyền cũ, giao việc tài chính riêng, giữ thu/hoàn và lần giao CTV lịch sử |
| Nâng cấp v2 → v3, rollback v2, restore v3 | PASS | `tests/operations_migration.py`. Dùng binary RC `278f3ce`, đối chiếu thu 400.000 ₫, giữ việc đã hoàn thành, chống trùng lịch đã có và tạo việc cho mốc hẹn v2 còn thiếu. |
| Phiên local riêng | PASS | `http://127.0.0.1:5088/health` trả 200. Admin và CTV mẫu đăng nhập được. Tệp ảnh bằng chứng `QA-hang-can-chot-390.png` cùng log nằm trong thư mục tạm `DKHLX-Operations-QA-02785c81`. |
| Nghiệm thu nghiệp vụ bởi trung tâm | BLOCKED | Chờ xác nhận các giả định về ngưỡng nhắc, việc bắt buộc, quy tắc hưởng và kỳ đã khóa |
| Chi hoa hồng và triển khai | Ngoài phạm vi | Dữ liệu sử dụng trong phiên là dữ liệu giả local |

Lệnh chạy lại từ thư mục gốc bằng PowerShell. Thiết lập Playwright theo mục Windows ở trên.

```powershell
dotnet restore src/DKHLX.Web/DKHLX.Web.csproj -p:NuGetAuditMode=all
dotnet build src/DKHLX.Web/DKHLX.Web.csproj -c Release --no-restore
dotnet list src/DKHLX.Web/DKHLX.Web.csproj package --vulnerable --include-transitive
node --check src/DKHLX.Web/wwwroot/js/app.js
py -3.12 tests/windows_acceptance.py
py -3.12 tests/operations_acceptance.py
py -3.12 tests/operations_migration.py
```

Phiên review trên cổng 5088 dùng bản đóng gói local và DB riêng trong thư mục tạm,
tách khỏi bản build và `local-data` đang dùng. Chạy `Copy-QA-Password.cmd` để chép
mật khẩu giả vào clipboard, rồi đăng nhập `admin`, `qa_ctv_a`, `qa_ctv_b`,
`qa_dieuphoi` hoặc `qa_taichinh`. Mật khẩu thử được bảo vệ theo tài khoản Windows
hiện tại. Nếu phiên đã tắt, mở `Start-QA.cmd` trong chính thư mục đó để chạy lại
cùng cơ sở dữ liệu giả.

## Nghiệm thu V2.2

| Kiểm tra | Kết quả trên snapshot local ngày 06/12/2026 |
|---|---|
| Build .NET 10.0.403 Release | 0 lỗi, 0 cảnh báo |
| Gói Linux ARM64 | Publish cross-platform thành công. SQLite native trong gói có ELF machine 183 (AArch64). Chưa chạy container V2.2 trên VPS. |
| Bộ Windows trên localhost | 28/28, gồm 20 kiểm tra smoke API và hồi quy Edge, Lead, ghi danh, thanh toán, portal, export, backup. |
| Công việc/CTV | 8/8, gồm cạnh tranh chỗ học và phiên bản bàn giao, tài chính, huỷ bàn giao, quyền đối tác, Edge 390 px. |
| LIVE và chăm sóc | 7 nhóm đạt. 107 bình luận, 3 Contact, 4 Lead, 1 ghi danh, 0 đã gửi. 100 bình luận một người tạo 1 Contact và 1 Lead. 100 bản lặp tạo 0 bản ghi mới. |
| UI V2.2 | Edge 158 với backend Release. Tạo kênh, nhập JSON, mở timeline, ghi đồng ý tư vấn, liên kết hội thoại, duyệt nháp, duyệt việc nội bộ, đọc báo cáo ở 390 px. |
| TikFinity adapter | 2 kiểm tra Node đạt. ID 64-bit, bỏ fixture hoặc sai phòng, giữ hàng đợi qua restart, retry và dead-letter, ghi khoảng gián đoạn. Bắt tay ứng dụng TikFinity Desktop 1.6.0 tại 127.0.0.1:21213. |
| Migration/backup | Diễn tập snapshot schema 2 → 3 → 4, kiểm tra SQLite, khóa ngoại, số dòng, phục hồi schema 2 và 3, phục hồi schema 4. Sổ thu giữ 400.000 ₫ trong các bản snapshot thử. |
| Bảo mật đã kiểm tra | 401, 403, 404 phạm vi kênh/hồ sơ, CSRF, khóa hết hiệu lực sau đổi, timestamp cũ bị từ chối, lô xung đột rollback, raw key không nằm trong bảng client, adapter gửi tắt, thu hồi quyền hủy nháp. |
| Phụ thuộc | Audit trực tiếp và bắc cầu từ NuGet.org chưa báo package lỗ hổng đã biết. Adapter dùng Node 24 và Python stdlib, không cài thêm package. |

### Hiệu năng local

Một lô 100 sự kiện mất 0,203 giây để ghi hàng đợi và 1,969 giây để xử lý hết, khoảng 50,8 sự kiện/giây gồm thời gian chờ worker. Đây là một mẫu Windows local trong lúc chạy các bộ QA khác. Chưa có đánh giá tải kéo dài theo nhiều mức, đo RAM/CPU per worker hoặc thử đầy đĩa trên ARM64.

### Chạy lại máy Windows

```powershell
dotnet build src/DKHLX.Web/DKHLX.Web.csproj -c Release
node --test tests/tikfinity.test.mjs
node --check src/DKHLX.Web/wwwroot/js/app.js
node --check src/DKHLX.Web/wwwroot/js/live.js
py -3.12 tests/live_acceptance.py
py -3.12 tests/live_ui.py
py -3.12 tests/windows_acceptance.py
py -3.12 tests/operations_acceptance.py
py -3.12 tests/operations_migration.py
```

UI tests dùng Playwright Python và Edge đã cài. Bộ test tự tạo SQLite riêng và credential thử trong bộ nhớ. LIVE thật, quyền nhắn của tài khoản, giao tin thật, chữ ký webhook, kiểm thử bảo mật độc lập và triển khai Coolify vẫn chờ nghiệm thu.

## Rà soát trước deploy — 07/12/2026

| Lệnh | Kết quả |
|---|---|
| `dotnet build src/DKHLX.Web/DKHLX.Web.csproj -c Release` | 0 lỗi, 0 cảnh báo. |
| `dotnet format style src/DKHLX.Web/DKHLX.Web.csproj --no-restore --verify-no-changes --severity info --diagnostics IDE0005 IDE0051 IDE0052 IDE0059 IDE0060` | Không còn phát hiện trong nhóm kiểm tra mã thừa đã chọn. |
| `py -3.12 tests/smoke_api.py` | Đạt 20 kiểm tra API với dữ liệu giả. |
| `py -3.12 tests/windows_acceptance.py` | Đạt 29 kiểm tra, gồm lỗi menu Đối tác đã tái hiện trên bản trước sửa và luồng thêm, sửa đối tác sau sửa. |
| `py -3.12 tests/direct_live_acceptance.py` và `py -3.12 tests/guide_acceptance.py` | Đạt trên Edge với backend localhost; worker LIVE dùng nguồn giả lập. |
| `node --check` trên các tệp JS/MJS và `node --test tests/community-live.test.mjs tests/tikfinity.test.mjs tests/live-worker.test.mjs` | Cú pháp hợp lệ; đạt 8 kiểm tra. Bộ phân tích PowerShell cũng xác nhận cú pháp của `connector/TikFinity.ps1`. |
| `dotnet publish src/DKHLX.Web/DKHLX.Web.csproj -c Release --no-build -o <thư-mục-tạm>` | Có đủ script và hai tệp manifest của worker. |
| `npm ci --omit=dev`, `node --input-type=module -e "await import('tiktok-live-connector')"` và `npm audit --omit=dev --audit-level=high` trong thư mục worker tạm | Cài và nạp dependency thành công trên Windows; registry không báo lỗ hổng. |
| `dotnet list src/DKHLX.Web/DKHLX.Web.csproj package --vulnerable --include-transitive --no-restore` | Nguồn NuGet không báo gói có lỗ hổng. |

Máy kiểm thử thiếu Docker CLI. Bản build container Linux ARM64 và smoke test trên Coolify vẫn cần xác minh trước khi triển khai.

## Nghiệm thu bộ lọc và xóa kết nối LIVE

| Lệnh | Kết quả trên dữ liệu giả |
|---|---|
| `dotnet build src/DKHLX.Web/DKHLX.Web.csproj -c Release` | Đạt, 0 lỗi và cảnh báo. |
| `py -3.12 tests/direct_live_acceptance.py` | 3 nhóm đạt khi chạy riêng. Bản Release trước sửa lưu loại sự kiện ngoài bình luận. Bản mới chỉ hiển thị bình luận, thu hồi credential khi xóa kết nối và vẫn mở được phiên cũ trên Edge. |
| `py -3.12 tests/live_acceptance.py` | 7 nhóm đạt, kiểm tra lô có cả bình luận và các loại bị bỏ qua. |
| `py -3.12 tests/windows_acceptance.py` | 29 kiểm tra API, UI và sao lưu/khôi phục đạt. |
| `py -3.12 tests/operations_migration.py` | Nâng cấp đến schema 5, khôi phục schema 4 và đối chiếu số thu 400.000 ₫ thành công. |
| `node --test tests/live-worker.test.mjs tests/tikfinity.test.mjs tests/community-live.test.mjs` | 8 kiểm tra đạt. |
| `dotnet list src/DKHLX.Web/DKHLX.Web.csproj package --vulnerable --include-transitive --no-restore` | Nguồn NuGet không báo gói có lỗ hổng. |

Khi chạy song song với các bộ khác, một lượt kiểm thử LIVE trực tiếp đạt các kiểm tra nhưng Windows giữ
tệp log tạm lúc dọn thư mục. Lượt chạy riêng thoát thành công. Chưa kiểm tra trên phiên TikTok thật hoặc
triển khai trên Coolify.

## Nghiệm thu P0 cho văn phòng

| Kiểm tra trên Windows với dữ liệu giả | Kết quả |
|---|---|
| Build Release và kiểm tra NuGet | 0 lỗi, 0 cảnh báo. Nguồn NuGet không báo gói có lỗ hổng. |
| `py -3.12 tests/office_acceptance.py` | Kiểm tra quyền xem dữ liệu, nhập lý do xuất CSV, đối chiếu số và CCCD trùng, KPI qua nhiều trang, công nợ, đối soát ngày và luồng tạo nhanh ở 390 px trên Edge. Khôi phục bản sao tự động vào thư mục riêng, mở lại hệ thống và đối chiếu đúng 1.050.000 ₫ học phí thu ròng. |
| `py -3.12 tests/operations_migration.py` | Chặn nâng cấp khi WAL còn đang được sử dụng. Nâng cấp từ schema 2 đến 6 và phục hồi các bản sao kiểm tra, bảo toàn sổ giao dịch. |
| `py -3.12 tests/windows_acceptance.py` | Đạt 29 kiểm tra API, thao tác Edge và sao lưu/khôi phục. |
| `py -3.12 tests/operations_acceptance.py` | Đạt 8 kịch bản Công việc, CTV, ghi danh và tài chính. |
| `py -3.12 tests/live_acceptance.py` và `py -3.12 tests/direct_live_acceptance.py` | Đạt các kịch bản hồi quy nhập bình luận, lưu hồ sơ, giới hạn quyền và ngắt/xóa kết nối. |

Kiểm tra Docker ARM64, Coolify và diễn tập phục hồi trên hạ tầng đích còn chờ triển khai.

## Nghiệm thu đào tạo và tài chính

| Lệnh chạy local | Kịch bản với dữ liệu giả |
|---|---|
| `dotnet build src/DKHLX.Web/DKHLX.Web.csproj -c Release` | Build Release đạt, 0 lỗi và 0 cảnh báo. |
| `py -3.12 tests/training_acceptance.py` | Lịch trùng, checklist và lớp dự kiến, bảo lưu, thi lại, thu/hoàn phí, bàn giao bằng, phủ định quyền nhắn, công nợ theo từng đợt, báo cáo và lịch sử. Trình duyệt Edge 390 px kiểm tra liên kết hồ sơ, lọc/sắp xếp, QR và đăng nhập học viên. Công cụ ZXing giải mã ảnh QR chụp từ màn hình. |
| `py -3.12 tests/office_acceptance.py` và `py -3.12 tests/windows_acceptance.py` | Đạt các kịch bản quyền, tổng tiền qua nhiều trang, ghi danh, Edge và khôi phục bản sao. |
| `py -3.12 tests/operations_acceptance.py` và `py -3.12 tests/operations_migration.py` | Đạt các kịch bản giao CTV, chuyển đổi đồng thời, kiểm tra WAL, nâng cấp 2 → 7 và phục hồi sổ giao dịch từ bản sao SQLite. |
| `py -3.12 tests/live_acceptance.py` và `py -3.12 tests/direct_live_acceptance.py` | Đạt các kịch bản nhập bình luận và báo cáo phân bổ doanh thu một lần theo phiên, xóa kết nối và quyền truy cập. |
| `py -3.12 tests/guide_acceptance.py` | Edge 390 px mở được hướng dẫn điểm danh và tải đúng ảnh minh họa; các luồng tìm kiếm và tải bộ kết nối vẫn đạt. |
| `node --check` cho JS giao diện và `node --test tests/live-worker.test.mjs tests/tikfinity.test.mjs tests/community-live.test.mjs` | Cú pháp hợp lệ và 8 kiểm tra worker đạt. |
| `dotnet list src/DKHLX.Web/DKHLX.Web.csproj package --vulnerable --include-transitive --no-restore` | Nguồn NuGet chưa báo gói có lỗ hổng. |

Chưa chạy Docker ARM64 hoặc gửi tin thật qua nhà cung cấp. Kiểm thử QR dùng ảnh và trình duyệt 390 px
với tài khoản giả. Ảnh ví dụ trong ứng dụng dùng cùng dữ liệu nghiệm thu.

## Kiểm tra bản phát hành schema 7

| Kiểm tra | Kết quả |
|---|---|
| `dotnet build src/DKHLX.Web/DKHLX.Web.csproj -c Release` và `dotnet publish` vào thư mục tạm | Build sạch. Gói có assembly, worker LIVE và ảnh hướng dẫn. |
| `dotnet publish src/DKHLX.Web/DKHLX.Web.csproj -c Release -r linux-arm64 --self-contained false` vào thư mục tạm | Gói đích Linux ARM64 có `libe_sqlite3.so` và worker LIVE. |
| `npm ci --omit=dev`, nạp `tiktok-live-connector`, `npm audit --omit=dev --audit-level=high` trong thư mục tạm | Node 24 nạp được thư viện. npm báo 0 lỗ hổng. |
| Ba khối lệnh Bash trong hướng dẫn deploy | Đạt `bash -n`. |

Máy Windows thiếu Docker CLI. Build container gốc trên ARM64, đọc trạng thái Coolify và chạy health
qua HTTPS của bản phát hành vẫn cần kiểm tra ở staging.
