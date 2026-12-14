# Ghi danh trực tiếp và thỏa thuận phí

## Dùng thử trên dữ liệu giả

- **Hồ sơ cá nhân → + Thêm hồ sơ cá nhân** (Admin) tạo một người chưa có Lead, chưa ghi danh. Người tư vấn và điều phối chỉ thấy hồ sơ thuộc phạm vi được giao, nên tạo người mới cùng lần ghi danh thay vì tạo hồ sơ rời.
- **Học viên → + Thêm học viên** hoặc **Học viên 360 → + Thêm học viên**: nhập họ tên và số điện thoại hoặc chọn hồ sơ có sẵn. Khi trùng số, đối chiếu đúng người; nếu không thấy tên, nhờ Admin kiểm tra phạm vi. Không tự bật đồng ý chia sẻ. Người mới và lần ghi danh chỉ được lưu cùng nhau sau khi bấm **Ghi danh**. Không phát sinh Lead hay phiếu thu. Mỗi người có thể dùng nhiều dịch vụ.
- Chọn mẫu lộ trình đang hoạt động, người phụ trách (Admin), đối tác và lớp dự kiến nếu có. Không có mẫu phù hợp thì Admin tạo trong **Mẫu lộ trình** trước. **Cấp đổi / cấp mất GPLX** dùng chung mẫu cũ, phân biệt bằng **Loại thủ tục** và hạng bằng. **Nâng hạng** ghi cả hạng cũ và đích; hệ thống không xác định điều kiện pháp lý để nâng hạng.
- Vào **Tài chính → Bảng giá dịch vụ** để đặt giá bán chung và giá gốc. Có dòng riêng cho **Cấp đổi GPLX** và **Cấp mất GPLX**. Dòng chưa cấu hình không bị coi là giá 0. Bảng **Giá báo riêng cho CTV** vẫn là tham khảo, không thay giá chung lúc ghi danh.
- Hồ sơ mới từ **Ghi danh trực tiếp** hoặc **Lead → Ghi danh** lấy giá chung và giá gốc tại thời điểm lưu. Đổi bảng giá chỉ ảnh hưởng hồ sơ mới. Admin/Finance chọn **Nhập giá thỏa thuận khác** (khi ghi danh) hoặc **Thỏa thuận phí** (sau khi ghi danh) nếu chốt giá riêng; vai trò tư vấn/điều phối dùng giá chung và không thấy giá gốc.
- Chưa xác nhận nơi khám thì chưa cộng phí khám. Nếu hồ sơ cũ đã gồm phụ phí, tách phần đó ra trước khi chỉnh giá. Chưa cấu hình giá chung: ghi danh trực tiếp của tư vấn/điều phối được lưu chờ tài chính chốt; ghi danh từ Lead yêu cầu đặt giá chung trước. Không bổ sung giá tự động cho hồ sơ cũ.
- **Đặt kế hoạch đóng tiền**: nhập các đợt gồm ngày và tiền, kể cả phần đã đóng. Tổng phải bằng khoản phải thu sau điều chỉnh; tối đa 24 đợt, ngày tăng dần. Nếu chưa chia đợt, dùng hạn chung trong thỏa thuận. Khi đổi tổng tiền, lập lại lịch nếu lệch; không dùng lịch cũ để báo quá hạn. **+ Giao dịch** để ghi khoản đã thu/hoàn kèm chứng từ, không chuyển tiền thực tế. Mỗi thao tác có mã riêng để chống gửi lặp. Sai giao dịch thì ghi khoản hoàn tương ứng, không sửa lịch sử. Hồ sơ hủy chỉ còn lịch sử và quyền hoàn trong số thực thu.
- **Tài chính** hiển thị còn phải thu, đợt còn lại, hạn kế tiếp/cuối và lãi gộp dự kiến theo người phụ trách lúc ghi danh, không chuyển doanh số theo lần bàn giao sau. Thống kê dùng tất cả trang theo bộ lọc, kỳ lọc là ngày ghi danh theo giờ Việt Nam. Không suy đoán người chốt cho dữ liệu cũ thiếu lịch sử.

## Quy tắc đối soát

- Mỗi phụ phí đang áp dụng là **200.000 ₫**, tính ở máy chủ. Mọi dịch vụ: chọn khám tại trung tâm để cộng phí; **tự khám: không thu, không ghi giá vốn khám**. Riêng cấp đổi/cấp mất: chọn tra cứu nếu cần, bật cập nhật khi thông tin sai. Không tự thu cả hai. Nếu không có kết quả, đối soát phiếu hoàn trước rồi bỏ khoản tra cứu trong thỏa thuận; không tự tạo phiếu hoàn.
- Ví dụ: giá chốt 1.500.000 + tra cứu 200.000 + cập nhật 200.000 + tự khám 0 = 1.900.000 ₫. Chia 1.000.000 và 900.000; thu 650.000 thì còn lần lượt 350.000 và 900.000 ₫. Thu ròng bằng thu trừ hoàn, phân bổ từ đợt đầu. Phí giới thiệu và phí thi lại có sổ riêng.
- **Giá gốc** tham khảo từ **Bảng giá dịch vụ**; kiểm tra và nhập giá vốn thực tế từng khoản mà trung tâm chịu. Ô trống là chưa biết, 0 là đã xác nhận không tốn chi phí. Chọn **Trung tâm cung cấp dịch vụ** để lấy tổng sau điều chỉnh trừ giá vốn; **Thu hộ** chỉ lấy phí giới thiệu đã thỏa thuận trừ giá vốn, không tính cả học phí. Không cộng tiền thu hộ vào doanh thu. Lãi gộp dự kiến không phải tiền mặt, hoa hồng nhân viên hay lợi nhuận ròng. Hồ sơ hủy, chưa xác nhận cơ sở doanh thu hoặc chưa đủ giá vốn không được cộng vào tổng lãi.
- Với thỏa thuận V3 đã khóa, thay đổi tổng cần bật Finance V3 và mã căn cứ nội bộ (VD: HS:DC-01). Máy chủ ghi chênh lệch vào lịch sử, giữ giá và phí giới thiệu ban đầu. Các điều chỉnh khác được bảo toàn; không nhập lại chênh lệch vào giá chốt. Ví dụ 700.000 - 100.000 điều chỉnh - 200.000 đã đóng = 400.000 ₫ còn lại.

## SQLite và hoàn tác

Bản này không triển khai lên máy chủ. CSDL trống tạo đủ bảng khi khởi động. Với SQLite hiện có, **không dùng CSDL thật để thử**. Sao chép một bản thử đã xác minh vào thư mục riêng, giữ keyring riêng, tắt tích hợp, kiểm tra dung lượng. Dừng mọi tiến trình ghi, checkpoint SQLite an toàn; không xóa WAL/SHM bằng tay. Dùng đúng bản ứng dụng mới với DataDir trỏ tới bản thử. Ví dụ PowerShell sau khi build Release, chạy từ thư mục gốc:

```powershell
$env:DataDir = 'D:\DKHLX-QA\data'
$dll = '.\src\DKHLX.Web\bin\Release\net10.0\DKHLX.Web.dll'
dotnet $dll schema-version
# Chỉ tiếp tục với phiên bản 7 hoặc 8. Thư mục backup riêng đã tồn tại, tên file mới.
dotnet $dll migrate-student-finance 'D:\DKHLX-QA\backups\before-finance.db' --confirm-offline
```

Lệnh tạo backup có kiểm tra rồi thêm bảng EnrollmentDeals trong giao dịch, không sửa dữ liệu cũ, mã dịch vụ hoặc dấu kiểm lược đồ V3. Chạy lại khi bảng đã đúng chỉ xác minh. Khi thiếu bảng, các chức năng cũ vẫn đọc được, phần chốt phí chi tiết chưa khả dụng. Khởi động lại, kiểm tra /health, /api/meta (studentFinance=true sau đăng nhập), đối chiếu bảng, tổng còn nợ, sổ thu/hoàn và vai trò. Đừng ghi bằng phiên bản cũ sau khi có giao dịch mới.

Diễn tập khôi phục khi mọi tiến trình đã dừng: đổi DataDir sang **thư mục thử khác** rồi dùng `dotnet $dll restore 'D:\DKHLX-QA\backups\before-finance.db' --confirm-offline`. Kiểm tra trên bản khôi phục. Không phục hồi đè khi có phát sinh mới vì sẽ làm mất dữ liệu sau thời điểm backup. Không dùng lệnh migrate-live-replay thay cho bước này.

## Kiểm thử

Từ thư mục gốc: `dotnet build src/DKHLX.Web -c Release`, `python tests/student_finance.py --browser`. Cần Python, Playwright và Edge; đặt biến DKHLX_TEST_BROWSER tới Chromium nếu không dùng Edge. Bỏ --browser để chỉ chạy API. Tất cả dữ liệu do bộ test tự tạo trên localhost, SQLite tạm. Bài kiểm tra di trú 7 → 8 trong tests/v3_migration.py bổ sung bước cài bảng riêng trước khi so toàn bộ cấu trúc; cần DLL cũ và mới theo tài liệu QA. Chưa xác minh ARM64, cấu hình máy chủ, hoặc dữ liệu thật.
