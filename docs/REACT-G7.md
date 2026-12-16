# DKHLX React G7 · Bàn giao bản thử tích hợp

**Dùng để nghiệm thu trên máy riêng, không phải bản đã triển khai.** Giao diện cũ vẫn hoạt động nếu không có `?ui=react`. Giữ nguyên cơ sở dữ liệu, API, phân quyền, quy tắc xử lý và chương trình tích hợp của mốc `5334b64c1deb5e80ddc03e29a5195164be6d7df6`. G1 là `3c886959fd6919d4e359fbfe630774339a42969d`. Chỉ sửa giao diện và kiểm thử, tài liệu. Không có bước cập nhật dữ liệu cho gói này.

## 1. Cách mở và quay lui

- Trong ZIP đã có mã nguồn và tệp React biên dịch sẵn. Giải nén riêng vào đường dẫn ngắn. Đọc **DOC-TRUOC.txt** ở gốc. Khi chạy bản thử Windows của gói, mở `http://127.0.0.1:5089/?ui=react#/dashboard`. Nếu dùng Run-Local.cmd có sẵn của dự án thay vì lối tắt thử nghiệm, cổng là 5085; các cờ V3 không tự bật.
- Sau khi đăng nhập, nhìn nút **Về giao diện cũ**. Mở một hồ sơ rồi bấm nút để đối chiếu cùng mã hồ sơ. Bỏ tham số hoặc chọn `?ui=razor` để tiếp tục dùng bản cũ. Đừng nhập trùng giao dịch khi đổi giao diện.
- Khi đổi màn, shell tháo React cũ, giữ một chủ thể hiển thị duy nhất. Đường dẫn `#/...` và danh sách menu được lọc theo vai trò/cờ sẵn có. Tệp Vite và manifest cùng nguồn, tải theo từng nhóm. Nếu thiếu manifest hoặc không tải được nhóm ban đầu, app quay về Razor; nếu một màn lỗi lúc dựng, có cảnh báo và nút quay lại. Không tự gửi lại lệnh ghi.
- Khi vừa lưu nhưng bị mất mạng, **xem lại bản ghi/biên nhận trước khi thao tác tiếp**. Chỉ dùng lệnh thử lại cùng mã nếu màn hình có hỗ trợ. Không giả định mọi API chống gửi lặp.
- Đăng nhập, điều hướng ngoài, thông báo và hộp thoại Báo lỗi dùng lại shell Razor. Không thay cơ chế đăng nhập, không nâng quyền; server vẫn là nơi kiểm tra cuối cùng. Check-in QR là đường dẫn riêng, không phải mục menu thứ 39. Chỉ Student được xác nhận, mở link chưa ghi điểm danh.
- Không thay đổi quy tắc xóa, chuyển người phụ trách, trạng thái ghi danh hoặc thu tiền vì đổi UI. Các API không hỗ trợ xóa cứng hoặc sắp xếp toàn hệ thống vẫn giữ giới hạn cũ. Lưới Lead dùng Tabulator. Những bảng khác dùng các thành phần React theo nghiệp vụ; không phải tất cả đều có cùng bộ thao tác. Sắp xếp trên trang khác sắp xếp toàn bộ từ server.

## 2. Phạm vi đã kiểm trên bản ghép

Bản Release thử trên Linux x64, Node 24, .NET SDK 10.0.405 và Chrome for Testing 151 headless, SQLite trong thư mục tạm, dữ liệu giả. Các số dưới là **nhóm kiểm tra** do từng chương trình in ra. Chúng có thể giao nhau, có mô phỏng lỗi, không phải số ca nghiệp vụ duy nhất và không thay cho kế hoạch 1.000 ca.

| Nhóm kiểm tra | Đạt | Điểm đã xác nhận |
|---|---:|---|
| `react_leads.py` | 18/18 | Phạm vi Lead, cột, thứ tự theo API, bàn phím, hồ sơ, lỗi và quay lui khi mất manifest |
| `react_g2.py` | 13/13 | Tổng quan, tìm kiếm, Kanban, nhập/xử lý trùng, công việc, lịch sử, xung đột và mất phản hồi |
| `react_training_g3.py` | 10/10 | 11 màn đào tạo ở 1440 và 390 px, tạo hồ sơ, giấy tờ, lịch ICS, Student 360, sát hạch, QR |
| `react_training_bridge.py` | 3/3 | Admin từ Lead, Admin từ hồ sơ giá thỏa thuận, Advisor từ Lead. Nhấn đúp chỉ ghi một lần; đối chiếu học phí và không tự sinh khoản thu |
| `react_live.py` với DKHLX_TEST_G2=1 | 12/12 | 23 bình luận, 23 Lead trên 2 trang; phiên đang mở/đã kết thúc, phân tích, nháp, điểm và quyền. Không gửi tin/không gọi nhà cung cấp |
| `react_g5.py` | 16/16 | 6 loại thu/hoàn, 2 bên nhận, lịch góp, tự khám 0 đồng, cập nhật giá không tính lại hồ sơ cũ, mã chống trùng, đối soát và xuất theo quyền |
| `react_g6.py` | 16/16 | 14 kiểm tra qua ứng dụng cô lập và 2 mô phỏng: mất phản hồi, cấu hình tích hợp. Gồm portal, đăng nhập QR, tài khoản, phiếu lỗi, CSV, nhật ký và phạm vi |
| `react_workspace.py` | 14/14 | So menu Razor/React với 6 vai trò; mở sâu, Back/Forward, tải lại, chậm/mất tệp JS. Đối chiếu hồ sơ phải thu 1.250.000, đã thu 250.000, còn 1.000.000 |
| **Tổng 8 chương trình** | **102/102** | Không tính thêm 38 màn hoặc số cặp vai trò vào tổng này |

- Mở 38/38 khóa menu ở kích thước desktop và kiểm tra không tràn ngang trang khi co về 390 px, bao phủ 91 cặp vai trò/mục được phép: Admin 37, Advisor 16, Coordinator 18, Finance 12, Partner 4, Student 4. Không tự phát sinh ghi hay yêu cầu ra ngoài trong lượt duyệt menu. Có thử nhập liệu riêng ở 390 px; không thay kiểm thử trên điện thoại thật.
- Chạy riêng **14/14** kiểm tra Node, **20/20** API smoke. TypeScript strict, Vite build, .NET Release và publish cục bộ đạt; .NET build không cảnh báo/lỗi. Tệp giao diện trong kết quả publish khớp bản build, có thêm bản nén .br/.gz. Kiểm cú pháp JS và khoảng trắng diff đạt. Không có quy tắc ESLint riêng trong dự án. Kiểm tra gói npm, NuGet tại thời điểm build không báo lỗ hổng đã biết.
- Hồi quy Razor trong quá trình tích hợp: form Lead, tìm kiếm, dashboard, điều hướng học viên, tài khoản, bảng giá, tài chính và phiếu lỗi. Sửa bộ chọn trong kiểm thử học phí để chỉ nhắm hộp thoại đang mở, không nhầm hộp Báo lỗi ẩn. Không thay logic thu phí.
- Đối chiếu riêng trên cùng dữ liệu giả, cùng Admin, tắt bộ nhớ đệm trình duyệt: **đường dẫn và tham số truy vấn GET trùng nhau** trên 6 màn dưới. Mỗi UI mở lại 3 lượt, ghi trung vị từ lúc điều hướng đến phản hồi API cuối. Không phải thời gian người dùng thấy trang sẵn sàng hay số đo VPS. Tải thêm React làm tăng chi phí ở các lượt mở mới này; trước khi bật mặc định cần kiểm thêm bộ nhớ đệm, thiết bị chậm và phiên đông dữ liệu.

| Màn | Razor (ms) | React (ms) |
|---|---:|---:|
| Tổng quan | 98 | 233 |
| Lead | 109 | 157 |
| Học viên /1 | 91 | 205 |
| Tài chính /1 | 72 | 136 |
| LIVE /1 | 82 | 126 |
| Tài khoản | 83 | 143 |

## 3. Giới hạn và điều kiện nghiệm thu

Đối chiếu từng màn trong **DKHLX-Checklist-React-G0-G7.md** ở gốc ZIP. Bảng [REACT-ROUTES.md](REACT-ROUTES.md) là hiện trạng trước khi ghép, không phải trạng thái phát hành. [REACT-G2.md](REACT-G2.md) mô tả thao tác tuyển sinh.

- **G2:** chỉ đếm số mục của trang Kanban hiện tại. Không bổ sung khóa phiên bản cho API Contact cũ. Không coi thử nhập liệu giả là nghiệm thu kho pháp lý, danh tính thật, dữ liệu lớn hoặc nhắn tin thật.
- **G3:** không tự thu cọc, không đổi giới hạn chỗ hay logic bàn giao. Kiểm thủ công các ranh giới ngày, múi giờ và lịch thực tế. Chưa bật đồng bộ Google Calendar.
- **G4:** không có LIVE thật, Euler, AI bên ngoài hoặc gửi tin. Kết quả mô phỏng không chứng minh nhà cung cấp đang sẵn sàng. Không tự bật bất kỳ tích hợp nào vì mở màn hình. Thử trong dữ liệu tạm không đồng nghĩa đã ghi nhận phiên thật.
- **G5:** kiểm bằng số tiền giả, không có thu/hoàn thật. Cần người phụ trách thử in, lọc kỳ và đối soát với dữ liệu mẫu được duyệt trước staging. Không thay quy định học xong nhưng còn nợ, phí cọc hoặc phân quyền của tư vấn viên.
- **G6:** không tạo token thật, gọi webhook, sao lưu/khôi phục thật hoặc chạy tác vụ thật. Cần nghiệm thu QR trên thiết bị và trình duyệt thực tế; tránh gửi đường dẫn QR, mật khẩu, thông tin hồ sơ vào báo cáo.
- **G7:** không phải thay toàn bộ Razor. Không khẳng định mọi dialog, phân quyền, tổ hợp cờ hoặc khả năng tiếp cận đã được kiểm toàn diện. Chưa thử Windows/Edge/Safari, mức tải đồng thời, thao tác vận hành hoặc bản phát hành trên staging/VPS. Không đưa vào sử dụng thật nếu còn sai tiền, lộ dữ liệu, ghi trùng, lỗi điều hướng chặn công việc hay lỗi nghiêm trọng chưa xử lý.

Khi gặp lỗi: dùng **Báo lỗi** trong app thử, ghi rõ vai trò, màn hình, mã dữ liệu giả, giờ Việt Nam, bước gây lỗi, kết quả thấy và kết quả mong muốn. Phiếu thử chỉ nằm trên máy thử. Nếu không mở được form, quay về Razor và ghi nhận ở đó. Không tái gửi lệnh thu/hoàn chỉ để tái hiện.

## 4. Tái kiểm cho người phát triển

Dùng **bản sao sạch, không có thông tin thật hoặc cấu hình tích hợp**; ở gốc mã nguồn. Cần Node 24, .NET 10 SDK và Python + Playwright/Chromium. Không cần chạy các lệnh dưới để mở bản thử đã đóng gói.

```powershell
npm --prefix frontend ci --ignore-scripts
npm --prefix frontend test
npm --prefix frontend run build
dotnet build src/DKHLX.Web -c Release
$env:DKHLX_TEST_G2 = '1'
foreach ($suite in 'react_leads','react_g2','react_training_g3','react_training_bridge','react_live','react_g5','react_g6','react_workspace','smoke_api') {
    python "tests/$suite.py"
    if ($LASTEXITCODE -ne 0) { throw "Failed: $suite" }
}
```

Nếu Chromium không nằm ở vị trí Playwright mặc định, trỏ DKHLX_TEST_BROWSER tới file chạy Chromium trước vòng lặp. Chương trình kiểm thử khởi tạo kho SQLite tạm mới; riêng react_live dùng công cụ hiện có để chuẩn bị kho tạm đó. Không cần chạy migrate-live-replay bằng tay, không gắn DB vận hành vào bộ thử.

**Đóng gói sau này:** nếu chỉ lấy Git hoặc patch, thư mục lead-ui không được theo dõi trong Git. Phải build Vite trước khi publish .NET; kiểm tra có wwwroot/lead-ui/manifest.json và các tệp được tham chiếu. Quy trình cũ không tự chạy Vite. Chỉ lên staging khi được duyệt; kiểm tra quyền, màn hình cũ và doanh thu trước khi cân nhắc chuyển mặc định.
