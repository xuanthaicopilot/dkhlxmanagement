# DKHLX • React Lead G0/G1

> Tài liệu mốc cũ. Để thử toàn bộ giao diện tích hợp, xem [REACT-G7.md](REACT-G7.md).

Nhánh thử từ `5334b64c1deb5e80ddc03e29a5195164be6d7df6`. Chỉ frontend. **Không thay
API, DB, cấu hình quyền, CSP, webhook hoặc triển khai**. [Ma trận 38 tuyến](REACT-ROUTES.md).

## Cách thử trên máy phát triển

Dùng worktree sạch, riêng biệt. Không sao chép tệp .env, cơ sở dữ liệu, khóa hoặc cài đặt của máy đang chạy.
Cần Node 24, .NET SDK 10, Python + Playwright với Chromium nếu chạy kiểm thử trình duyệt.
Từ thư mục gốc của nhánh thử:

```powershell
npm --prefix frontend ci --ignore-scripts
npm --prefix frontend test
npm --prefix frontend run build
dotnet build src/DKHLX.Web -c Release
python tests/react_leads.py
```

Bài kiểm thử tự tạo máy chủ loopback, tài khoản và hồ sơ giả trong thư mục tạm, tự dừng.
Nếu Chromium không ở vị trí Playwright mặc định, trỏ DKHLX_TEST_BROWSER đến tệp thực thi.
Chạy thủ công trên Windows: chỉ trong bản sao thử chưa có dữ liệu, dùng Run-Local.cmd
của repo sau khi build frontend; đặt mật khẩu thử riêng và xem cổng được in ra.

- Với cổng mặc định: `http://127.0.0.1:5085/?ui=react#/leads`. Dùng Admin hoặc Advisor
  của bản thử. Chọn tên, Enter hoặc nhấp đúp ô thường. Trên điện thoại chọn tên trên thẻ.
- Chi tiết: `/?ui=react#/leads/{id}`. Nhập ghi chú mới rồi bấm **Lưu ghi chú** để nối
  vào cuối ghi chú cũ. Không có lệnh ghi nếu chỉ mở hồ sơ, đóng bản nháp hoặc xem Lead đã ghi danh.
- **Về giao diện cũ** chuyển ngay cùng danh sách/hồ sơ về Razor. Có thể mở `/?ui=razor#/leads`
  hay `/#/leads`. URL không có ui=react luôn theo UI hiện hữu; không bật theo tài khoản.
- Nếu thiếu manifest, JS hoặc CSS ở lần mở, shell tự về Razor. Quay lui toàn bản: phát hành
  bản static cũ theo quy trình được duyệt sau này, kiểm tra health, đăng nhập, phạm vi quyền và deep link.
  Không phục hồi hay chuyển đổi SQLite để quay lui UI. Chưa có thay đổi pipeline hoặc VPS.
- Không dùng `vite dev` làm máy chủ nghiệp vụ. Vite tạo `src/DKHLX.Web/wwwroot/lead-ui/`
  gồm manifest, JS/CSS có hash và giấy phép. Tệp đầu ra không commit; chạy build Vite **trước**
  dotnet publish để đóng gói bản thử. Không cần dịch vụ Node khi vận hành.

## Quyết định kiến trúc FE-01

- Shell Razor giữ đăng nhập, /me, /meta, quyền menu, deep link và form báo lỗi. lead-pilot.js
  là điểm chọn route, chỉ danh sách và chi tiết Lead. Bộ lọc hợp lệ từ màn khác truyền trong
  bộ nhớ. Không ghi bản ghi, ghi chú, mã QR, chuỗi tìm kiếm hay token vào cấu hình hiển thị.
  Chỉ lưu thứ tự/ẩn cột, mật độ; cờ UI cho lần quay lại đăng nhập dùng sessionStorage.
  Mỗi lần đổi màn hủy request đọc của view cũ và unmount; không cho điều hướng trong lúc ghi.
- Client cùng origin; không thay header CSRF, không lấy thêm số điện thoại khi danh sách bị che.
  Đổi phiên 401 đăng nhập lại; 403/404 không hiển thị bản ghi cũ. Bản nháp chỉ trong bộ nhớ,
  không giữ qua đăng xuất/đổi tài khoản hoặc tải lại toàn trang.
- Không có endpoint append. Mỗi lần lưu dùng **một** PUT /leads/{id} với version và các trường
  hợp đồng không thay đổi, đọc lại GET để xác nhận. Giới hạn tổng ghi chú 3.000 ký tự. Không ghi
  Lead Converted hoặc dữ liệu cũ không nhất quán có nguy cơ bị đổi ngoài ý muốn. Xung đột,
  lỗi mạng hoặc quá tải không tự gửi lại. Phải nạp bản mới rồi đối chiếu trước khi lưu tiếp;
  nếu ghi chú đã có, kết thúc không nối trùng. Không coi PUT này có mã chống trùng giao dịch.
- Đã thử MUI 7/Emotion với chính CSP máy chủ local: Chromium chặn style nội tuyến. Gỡ khỏi
  dependency, dùng CSS tĩnh và form native trong React, không nới CSP. Tabulator 6 dạng module
  cho bảng desktop; tiêu đề chỉ hiện lệnh sort mà server hỗ trợ. Razor cũ sắp xếp bảng cục bộ
  ngoài bộ lọc máy chủ; React dùng đúng kết quả phân trang toàn bộ (30/trang). Không tải tất cả Lead.
  Mobile ≤760px dùng thẻ React cùng dữ liệu, không dựng thêm bảng ẩn.
- Tabulator đạt thử nghiệm Lead; chưa chốt làm lưới duy nhất của 38 tuyến. Nút chọn cột có
  bàn phím và khôi phục. Tùy chọn cột không phải chọn Lead hàng loạt. G2 mới có Kanban,
  tạo/thay đổi trạng thái, giao việc hàng loạt, báo cáo và thao tác khác; trong G1 dùng Razor.
  Không có xóa cứng Lead, sort ngược tên/điểm hay phân vùng trung tâm mới nếu API không hỗ trợ.

## Phạm vi đã đối chiếu

| Chốt | Bằng chứng |
| --- | --- |
| FE-00 | Kiểm kê tĩnh 38 khóa, 9 nhóm deep link số, QR riêng. Ảnh local list/detail 1440 và 390 px. Không đồng nghĩa đã chạy hết mọi dialog. |
| FE-01 | Kiến trúc trên; fixture Admin, 2 Advisor khác phạm vi, Coordinator, Finance, Student và Partner sử dụng máy chủ thật với dữ liệu giả. |
| FE-02 | Node 24, npm ci --ignore-scripts, TS strict, Vite, .NET 10 Release build/publish, kiểm tra manifest và tài sản local; không push. |
| FE-03 | Sort mới/cũ theo mã, tên A–Z, điểm cao trước, hẹn gần trước; đối chiếu ID trang 1 và 2 với API. Cột, bộ lọc, Enter, nhấp đúp, di động. |
| FE-04 | Xem hồ sơ, nối ghi chú theo version, báo lỗi giữ nháp; API thật 401/404/409, kiểm quyền 403 và CSV. Lỗi mạng/429/503 của UI là tình huống chủ động mô phỏng. |
| FE-05 | Diễn tập đổi giao diện trên máy local. Chưa có UAT của trung tâm, thiết bị vật lý, staging, hạ tầng hoặc phê duyệt phát hành. |

### Kiểm tra lại

```powershell
npm --prefix frontend audit
dotnet list src/DKHLX.Web package --vulnerable --include-transitive
Get-ChildItem src/DKHLX.Web/wwwroot/js/*.js | ForEach-Object { node --check $_.FullName }
python tests/smoke_api.py
python tests/lead_forms_ux.py
python tests/workspace_views.py
python tests/record_search_acceptance.py --browser
python tests/student_routes_regression.py
```

Đã chạy thêm các hàm cases() và browser() trong tests/bug_reports.py trên máy chủ tạm;
không chạy phần migration. Lint một lần với Biome 2.6.11 độc lập trên src, tests và
vite.config.ts trong frontend. Không tổng hợp các chốt này thành tổng số ca QA của toàn app.
So sánh tốc độ chỉ là một lần đọc / chụp khi đã đăng nhập trên máy cô lập, không suy ra hiệu năng VPS.
Đợt sau: ước lượng thử G2 thành hai lát cắt độc lập: luồng tạo/sửa Lead và Kanban (4–6 ngày công),
Tổng quan/công việc/tìm kiếm/hồ sơ (5–8 ngày công); cộng 2–3 ngày kiểm hồi quy và chỉnh UX.
Đánh giá lại sau khi thống nhất kỹ thuật form, bulk selection và phạm vi nghiệp vụ; không phải lịch phát hành.
