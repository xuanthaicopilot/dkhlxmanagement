# DKHLX · G2 · Công việc và tuyển sinh

Đây là phần giao diện dùng cùng bộ điều hướng G7, form ghi danh và bộ lọc G3, bàn chăm sóc G4. Không phải gói phát hành độc lập. Không đổi backend, CSDL, hạ tầng hoặc quyền. Dùng `?ui=react#/dashboard` trên bản thử; `?ui=razor#/dashboard` để quay lại.

| Khóa | Thao tác trên giao diện React | Điều cần đối chiếu |
|---|---|---|
| dashboard | 5 KPI, nguồn, trạng thái theo kỳ, việc đến hạn hôm nay, số bước quá hạn | API xác định kỳ giờ Việt Nam; điều phối không có liên kết Lead |
| tasks | Hàng công việc, tạo, chờ, tiếp tục, dời, chốt cuộc hẹn, hủy, giao việc và xem lịch sử | Thao tác theo phiên bản. Chỉ Admin được bàn giao; so danh sách chuyển và giữ lại |
| search | Tên không dấu, số điện thoại, mã hồ sơ; mở Lead, học viên, lớp | API trả tối đa 12 mục mỗi nhóm; chỉ bên trong quyền xem |
| leads, leads/{id} | Danh sách, cột, Kanban, lọc, nhập nhanh/đầy đủ, kiểm trùng, cập nhật, ghi chú, lịch sử, nhắc việc, nhắc khách, quyền tư vấn, điểm, bàn giao, tạo việc hàng loạt và CSV | Giữ 30 mục/trang cho cả lưới và Kanban; chỉ đếm trang hiện tại. Chuyển cột mở form để xác nhận trước khi ghi. Không xóa cứng. Tạo việc theo lô dùng phiên bản và một khóa cho lần gửi |
| contacts, contacts/{id} | Tìm, phân trang, mở hồ sơ, lịch sử, tạo nhu cầu, ghi danh; Admin thêm/sửa và cập nhật bằng chứng đồng ý | Tìm tại hồ sơ dùng điều kiện của API contacts, không giả lập bỏ dấu. Phân biệt đồng ý chia sẻ và quyền liên hệ từng kênh |

- Liên kết G3: từ Lead/hồ sơ sang ghi danh. Liên kết G4: hộp thư, hàng đợi, Lead Intelligence theo cờ. Cung cấp hành động nhắc việc, nhắc khách và bàn giao từ ghi danh. Không có yêu cầu gửi tin khi mở màn hình.
- Legal KB theo cờ Admin: danh sách, chi tiết, phiên bản, nguồn, căn cứ, nhật ký, kiểm tra JSON trước khi nhập nội bộ. Không tự tạo bảng KB; nếu kho chưa khởi tạo, cần quản trị xử lý riêng. Chỉ API cũ quyết định công bố và xác minh.
- Từ khóa, điều kiện lọc đã lưu và bản nháp chỉ nằm trong bộ nhớ tab; không lưu hồ sơ vào trình duyệt. Tùy chọn cột Lead vẫn lưu như G1. Nút Báo lỗi trong hộp thoại mở quy trình ghi lỗi của shell.
- Lỗi xung đột hoặc trả lời không rõ sau khi ghi: giữ nội dung đang sửa, khóa gửi lại, kiểm tra bản ghi trước khi nhập tiếp. Hợp đồng Contact cũ không có version: không tuyên bố chống ghi đè đồng thời cho API đó.
- Kiểm tra: build Vite, .NET Release và chạy `python tests/react_g2.py` với Playwright và DKHLX_TEST_BROWSER trỏ Chromium. Script chỉ dùng loopback tách biệt, dữ liệu giả. Kiểm thử rớt phản hồi chủ động ngắt phản hồi sau khi máy chủ thử đã lưu. Không thử gửi tin, khởi tạo kho thật, đọc CCCD thật, xuất dữ liệu thật hoặc gọi dịch vụ bên ngoài. Kiểm tra riêng các luồng dùng cờ tích hợp trước khi bật chính thức.
