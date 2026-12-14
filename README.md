# DKHLX Management V3.0

V3 dùng chung project và SQLite của V2.x. Bản V3 đã chạy trên Coolify. Hồ sơ phát hành ghi phạm vi kiểm thử và tính năng còn chờ xác minh. [Hồ sơ phát hành](docs/v3/RELEASE-REPORT.md) · [Ma trận QA](docs/v3/QA-TRACEABILITY.md)

Ứng dụng quản lý tuyển sinh, học viên, đào tạo, sát hạch và tài chính cho dangkyhoclaixe.vn. [Mở DKHLX Management](https://managed.daotaolaixe.ggff.net/Login)

## Hướng dẫn sử dụng

[Ghi danh trực tiếp, tính phí và nâng cấp SQLite](docs/STUDENT-FINANCE.md)

Sau khi đăng nhập, mở **Trợ giúp → Hướng dẫn sử dụng**. Tìm theo tên chức năng hoặc thao tác, ví dụ `doi soat`, `thi lai` hoặc `kiem tra live dien thoai`. Trên điện thoại, bấm **Mở menu** trước khi chọn nhóm. Các mục hiển thị theo vai trò và cấu hình V3.

| Công việc | Vị trí trong menu |
| --- | --- |
| Xem việc đến hạn và lịch hẹn | **Công việc hằng ngày** → Tổng quan, Công việc, Lịch & tích hợp |
| Tiếp nhận và chăm sóc khách | **Tuyển sinh & chăm sóc** → Lead, Hồ sơ cá nhân, Hộp thư, TikTok LIVE |
| Theo dõi hồ sơ, giấy tờ, lớp, tiến độ và lượt thi | **Học viên & đào tạo** → Học viên 360, Học viên, Lớp & lịch học, Giáo viên, Thi & cấp bằng, Sát hạch V3 |
| Thiết lập đối tác, checklist và lộ trình | **Đối tác & quy trình** → Đối tác, Mẫu giấy tờ, Lộ trình phiên bản, Mẫu lộ trình |
| Quản lý tiền, giá và đối soát | **Tài chính** → Tài chính, Giá và đối soát, Bảng giá dịch vụ, Đối soát quỹ, Đối soát CTV |
| So sánh kết quả theo kỳ và phiên LIVE | **Báo cáo** → Báo cáo theo kỳ, Báo cáo ghi danh, [Hiệu quả LIVE](docs/LIVE-PERFORMANCE.md), LIVE · Báo cáo chăm sóc, Chi phí & doanh thu LIVE |
| Cấp quyền, nhập xuất, tích hợp và sao lưu | **Quản trị** → Tài khoản, Import / Export, Ứng dụng tích hợp, Nhật ký, Sao lưu |
| Xem hồ sơ học viên hoặc nhận bàn giao đối tác | **Cổng thông tin** → Hồ sơ của tôi |
| Báo lỗi trong lúc làm việc và theo dõi xử lý | **Báo lỗi** trên đầu trang · **Trợ giúp** → [Nhật ký báo lỗi](docs/BUG-REPORTS.md) |

Để xem phạm vi từng vai trò và quy tắc chia sẻ, mở bài **Vai trò, phân quyền và dữ liệu cá nhân**. Bài **Bắt đầu, lọc và sắp xếp** hướng dẫn lọc bảng, chọn thứ tự và mở lại một hồ sơ qua URL.

## 1. Chạy thử trên Windows

1. Cài **.NET 10 SDK**: https://dotnet.microsoft.com/download/dotnet/10.0 (không chỉ Runtime). Máy cần truy cập NuGet trong lần build đầu.
2. Giải nén toàn bộ ZIP vào thư mục riêng, ví dụ `D:\DKHLX\StudentManager`. Không đặt trong WordPress.
3. Nhấp đúp `Run-Local.cmd`. Tạo mật khẩu admin riêng >=12 ký tự, có hoa, thường, số và ký tự đặc biệt. Không có mật khẩu mặc định trong source.
4. Khi console báo `Now listening on...`, mở `http://127.0.0.1:5085`, đăng nhập `admin` với mật khẩu đã tạo. Giữ cửa sổ console mở. Ctrl+C để dừng. Nếu lần khởi tạo trước đã tạo SQLite nhưng chưa có quản trị viên, mở lại `Run-Local.cmd` để được hỏi mật khẩu khởi tạo.
5. Dữ liệu nằm ở `local-data/dkhlx.db`, khóa bảo vệ cookie ở `local-data/keys`. Hệ thống chỉ bind localhost ở Development. Không mở port public.

Khởi tạo chỉ có các mẫu lộ trình nghiệp vụ, không có hồ sơ học viên hoặc thanh toán giả được ghi vào database. Các ảnh trong `docs/preview` là dữ liệu mô phỏng UI offline.

## 2. Trải nghiệm luồng nghiệp vụ

Xem [kịch bản nghiệm thu Công việc, CTV và tài chính](docs/BA-OPERATIONS.md),
bao gồm hướng dẫn nâng cấp bản sao SQLite schema 2 và các quyết định còn chờ.

- Tạo đối tác → tạo lớp → thêm buổi học.
- Tạo Lead (dùng dữ liệu giả), chọn nguồn và hạng bằng, ghi nhận lịch hẹn. Số điện thoại trùng sẽ chặn tạo hồ sơ mới; quản trị viên có thể xác nhận khác người dùng chung số. Tạo nhu cầu khác từ hồ sơ cá nhân có sẵn.
- Ghi danh từ Lead, chọn mẫu đúng hạng bằng, đối tác và lớp dự kiến. Lead chuyển sang Đã ghi danh và giữ lịch sử. Xác nhận lớp sau khi hoàn thành các giấy tờ bắt buộc. Khi xếp lớp, hệ thống kiểm tra sức chứa.
- Tại hồ sơ học viên, cập nhật công đoạn, checklist và công việc. Chọn lịch học với giáo viên, ghi điểm danh, quản lý lượt thi và nhập thông tin cấp bằng, bàn giao. Để bàn giao, cần căn cứ chia sẻ dữ liệu được ghi nhận; đặt Sent. Khi tất cả công đoạn Done/Skipped, có thể hoàn thành hồ sơ.
- Tạo phiên bản mới mẫu lộ trình; hồ sơ cũ giữ bản sao bước cũ. Mẫu seed chỉ là quy trình vận hành gợi ý, cần đối chiếu quy định và đối tác.
- Vào Tài chính: thiết lập học phí và phí giới thiệu, ghi nhận thu/hoàn bằng VND. Học phí thu hộ và doanh thu phí giới thiệu tách riêng. Giao dịch không có sửa/xóa; đối soát chứng từ bên ngoài trước khi nhập. Đây không phải phần mềm kế toán hoặc chứng từ thuế.
- Tạo tài khoản Student liên kết mã Contact, hoặc Partner liên kết mã Partner. Học viên chỉ xem hồ sơ của mình; đối tác chỉ xem hồ sơ đã bàn giao hợp lệ, xác nhận tiếp nhận và cập nhật bước. Tài khoản không tự đăng ký.
- Import CSV UTF-8 có xem trước; lỗi/trùng phải xử lý trước khi áp dụng. Export CSV mở bằng Excel. Lưu ý định dạng số điện thoại dưới dạng text.

## 3. Kiểm thử trước khi dùng dữ liệu thật

Chạy `dotnet build src/DKHLX.Web/DKHLX.Web.csproj -c Release`. Sau đó cài Python 3 (nếu chưa có) và chạy `python tests/smoke_api.py` **trong môi trường local**. Script tự tạo DB test riêng, chạy port 5097, dùng dữ liệu giả và tự dừng. Không trỏ script tới production. Chạy `dotnet list src/DKHLX.Web/DKHLX.Web.csproj package --vulnerable --include-transitive`, xử lý cảnh báo bảo mật trước khi deploy. Lần đầu restore dùng các bản vá 10.0.x, cần pin phiên bản đã nghiệm thu vào csproj/lockfile trước production.

Có thể chạy `python tests/ui_mock.py` khi đã cài Playwright và Chromium (đặt `CHROMIUM_PATH` tới executable). Đây chỉ là kiểm thử UI mock, không thay cho backend. Xem `docs/QA.md` để biết kết quả thực tế.

## 4. VPS staging

Xem `docs/DEPLOY.md`. Hạ tầng mục tiêu Linux ARM64 hoặc x64; Docker Compose bind cổng loopback 5085, database volume riêng, không thay thế website WordPress hiện tại. Chưa xác minh VPS. Tên miền phụ đề xuất `manager.dangkyhoclaixe.vn`. Chỉ triển khai staging với dữ liệu giả cho đến khi QA, bảo mật và bảo vệ dữ liệu cá nhân được duyệt.

## 5. Cấu trúc

```
src/DKHLX.Web/     Razor Pages, API, EF Core, Identity, UI tiếng Việt
  Domain/          entities
  Data/            EF Core SQLite schema
  Services/        validation, security scopes, seed, backup, Calendar
  Api/             business endpoints
  Pages/           login and application shell
  wwwroot/         CSS/JS offline, không CDN
 tests/            real API smoke suite + mocked browser smoke
 deploy/           Dockerfile, Compose, Nginx example, backup script
 docs/             deployment, API, QA, model, preview
 AGENTS.md          project rules for Codex
```

Không sử dụng Bootstrap/Chart.js/SortableJS CDN: CSS và JS thuần để giảm dependency và hoạt động offline. Razor Pages vẫn là vỏ ứng dụng, API nội bộ được bảo vệ bằng cookie và antiforgery. Chưa triển khai AI, đồng bộ hai chiều, đối soát ngân hàng, CRM, quản lý bài ôn thi, tải file giấy tờ nhạy cảm, tự phục vụ yêu cầu xóa dữ liệu, MFA, hoặc migration nâng cấp từ hệ thống cũ. SQLite `EnsureCreated` dùng cho DB mới. Bản này có lệnh nâng cấp offline từ schema 2 sang schema 3 trên bản sao QA. **Không chạy với DB cũ hoặc dữ liệu thật trước nghiệm thu.**

## DKHLX Management V2.2

Các màn hình TikTok LIVE, Lead, Hộp thư, Tự động hóa, Ứng dụng tích hợp và Hiệu quả LIVE dùng chung SQLite. Bản build local có đường nhập tệp và adapter TikFinity Desktop. Vận hành và tình trạng phát hành được ghi ở [hồ sơ V2.2](docs/V22.md). Xem [API](docs/API.md#dkhlx-v22), [mô hình](docs/MODEL.md#cấu-trúc-schema-4), [nâng cấp và quay lui](docs/DEPLOY.md#nâng-cấp-v22) và [QA](docs/QA.md#nghiệm-thu-v22).

Để thử bằng dữ liệu giả, dùng một DataDir riêng với môi trường Development, Live__Mode=Sandbox và Live__OwnerUsername trỏ tới tài khoản Admin hoặc Advisor của DB thử. Database đang dùng cần được sao lưu và nâng cấp offline lên schema 7 trước khi khởi động bằng bản mới. Chế độ dữ liệu được lưu trong SQLite để ngăn chuyển DB thử thành DB nhận dữ liệu khách. [Nâng cấp SQLite](docs/DEPLOY.md#nâng-cấp-nghiệp-vụ-đào-tạo)

Quản trị vào **Quản trị → Ứng dụng tích hợp** để tải **Bộ kết nối Windows**. Bài **Kết nối LIVE từ Windows** hướng dẫn launcher và TikFinity Desktop.

## English overview

DKHLX Management supports the enrolment office behind dangkyhoclaixe.vn. The Vietnamese interface covers lead follow-up, TikTok LIVE intake, consent, enrolments, versioned learning paths, training schedules, exams, tuition and referral fees, and access for students and partners.

The app uses .NET 10, ASP.NET Core Razor Pages, EF Core with SQLite, and ASP.NET Identity. The frontend uses plain CSS and JavaScript. The repository includes API and Playwright tests, a Dockerfile, a loopback-bound Compose example, and deployment and recovery documentation.

On Windows, install the .NET 10 SDK and run Run-Local.cmd to create your first admin password. The local app listens on loopback and stores SQLite data in local-data/dkhlx.db. Follow the Vietnamese guide above for daily use.

Licensed under the [MIT License](LICENSE).
