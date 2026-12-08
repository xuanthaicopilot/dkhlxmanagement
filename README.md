DKHLX Management — Driving School Enrolment & Student Management System
A standalone web application that runs the enrolment office behind
dangkyhoclaixe.vn, a Vietnamese driving-licence
training service. It manages the full front-office flow: leads (including
TikTok LIVE lead capture), enrolment profiles with personal-data consent,
learning-path templates, classes, basic finance, and scoped student/partner
portals.
Live system: https://managed.daotaolaixe.ggff.net/
Main site: https://dangkyhoclaixe.vn
Status: Release candidate (V2.2), actively developed. The UI is in
  Vietnamese. This is RC source code, not yet a production-accepted release.
Features
Lead management — Kanban board, care history, follow-up scheduling,
  duplicate-phone guard when creating profiles.
TikTok LIVE integration — lead capture from live sessions, inbox,
  automation rules, and live-performance reporting.
Enrolment — convert a lead into a student using licence-category
  learning-path templates, with class capacity checks.
Learning paths — versioned templates; existing student records keep
  their original step snapshot when a template changes.
Finance (VND) — tuition and referral fees, with pass-through tuition
  kept separate from referral revenue; transactions are append-only.
Student & partner portals — role-scoped accounts; students see only
  their own record, partners only records validly handed over to them.
CSV import/export — UTF-8 import with preview and duplicate handling;
  Excel-friendly export.
Offline-friendly frontend — vanilla CSS/JS, no CDN dependencies.
Tech stack
.NET 10, ASP.NET Core Razor Pages, EF Core + SQLite, ASP.NET Identity
Internal API protected by cookie auth + antiforgery
Docker Compose deployment (loopback-bound, separate database volume)
Tests: real API smoke suite (Python) + Playwright UI mock tests
Quick start (Windows)
Install the .NET 10 SDK (not just the runtime).
Double-click Run-Local.cmd and create an admin password (12+ characters,
   mixed case, digit and symbol). There is no default password in the source.
Open http://127.0.0.1:5085 and sign in as admin.
Data lives in local-data/dkhlx.db. In Development the app binds to localhost
only. Seed data contains only learning-path templates — no fake student or
payment records.
Project structure
src/DKHLX.Web/   Razor Pages, API, EF Core, Identity, Vietnamese UI
tests/           API smoke suite + mocked browser smoke tests
deploy/          Dockerfile, Compose, Nginx example, backup script
docs/            Deployment, API, QA, data model, previews
License
MIT — see LICENSE.

<!-- Vietnamese documentation below -->
# DKHLX Student Manager V2.0 — Release Candidate

Ứng dụng độc lập quản lý Lead, hồ sơ ghi danh, lộ trình, lớp học, tài chính cơ bản, cổng học viên và đối tác cho dangkyhoclaixe.vn. Không yêu cầu Dynamics 365, Dataverse, AI API hay plugin WordPress. **Đây là mã nguồn RC, chưa phải bản production đã nghiệm thu.**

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
- Ghi danh từ Lead: chọn mẫu đúng hạng bằng, đối tác, lớp (tùy chọn). Lead chuyển Converted, giữ lịch sử. Sức chứa lớp được kiểm tra khi ghi danh/xếp lớp.
- Tại hồ sơ học viên, cập nhật công đoạn, checklist và công việc. Để bàn giao, cần căn cứ chia sẻ dữ liệu được ghi nhận; đặt Sent. Khi tất cả công đoạn Done/Skipped, có thể hoàn thành hồ sơ.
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

Để thử bằng dữ liệu giả, dùng một DataDir riêng với môi trường Development, Live__Mode=Sandbox và Live__OwnerUsername trỏ tới tài khoản Admin hoặc Advisor của DB thử. Database đang dùng cần được sao lưu và nâng cấp offline lên schema 4 trước khi khởi động bằng bản mới. Chế độ dữ liệu được lưu trong SQLite để ngăn chuyển DB thử thành DB nhận dữ liệu khách.

Trong ứng dụng, mở **Hướng dẫn sử dụng** để xem các bước theo vai trò. Quản trị vào **Ứng dụng tích hợp** để tải **Bộ kết nối Windows** và mở hướng dẫn cho cả hai cách nhận TikTok LIVE.
