# Đối chiếu nhật ký báo lỗi ngày 15/12/2026

Phạm vi: 28 phiếu mà tài khoản Tư vấn viên được phép xem. Không phải toàn bộ phiếu của mọi nhân viên. Bản sửa dựa trên commit staging `766c6eb`. Không có thay đổi dữ liệu thật hoặc trạng thái phiếu.

| Phiếu | Kết quả đối chiếu |
|---|---|
| 005, 013 | Phiếu thử gửi và thử lại sau hotfix, không phải hai lỗi độc lập. |
| 006 | Khởi tạo ô tìm Học viên 360 trống, không hiện chuỗi `undefined`. |
| 007 | Tách số lượng khỏi tiêu đề cột Kanban. |
| 008, 018 | Dấu sao và thông báo tiếng Việt cho trường bắt buộc của form dùng chung, giữ nguyên kiểm tra trên máy chủ. |
| 010 | Hiện giá trị đã nhập theo ngày/tháng/năm và giờ 24h Việt Nam cạnh ô nhập; bộ chọn gốc vẫn theo thiết lập trình duyệt. |
| 011 | Bản đang chạy đã bỏ bộ đoán nội dung. Thêm làm mới danh sách sau gửi từ nhật ký, không làm mất form nghiệp vụ đang mở. |
| 012, 031 | Tìm tên có/không dấu trước phân trang, tìm số điện thoại đầy đủ trên phạm vi hồ sơ được phép. |
| 014, 020, 023 | Làm rõ thẻ tổng quan và bộ lọc khi bấm, thêm việc hôm nay theo quyền, thêm kỳ xem trạng thái Lead. |
| 015, 021 | Xác nhận khi đóng Lead không tiếp tục; cảnh báo khi hủy bản chỉnh sửa chưa lưu. |
| 016, 017 | Hai lỗi 502 cùng cửa sổ Coolify thay container 13:21–13:22; cả hai màn mở được bằng tài khoản Tư vấn viên ở lần kiểm tra này. Không có bằng chứng lỗi nghiệp vụ lặp lại. Hộp thư có thông báo riêng cho kết quả rỗng. |
| 019, 028 | Bổ sung mốc tạo Lead, đổi trạng thái, cập nhật ghi chú và lịch liên hệ chưa xong trong phạm vi được quyền. Không bịa mốc cũ không có bằng chứng; giờ hẹn nhập trực tiếp và giờ của công việc vẫn là hai dữ liệu khác nhau. |
| 022 | Hiển thị nhãn môi trường. Có thể đặt `Deployment__Tier=production|staging|local`; host staging đã biết có nhãn dự phòng, không gán mọi máy chạy .NET Production là môi trường vận hành chính. |
| 024 | Chọn lịch dạng danh sách theo tuần/tháng hoặc tất cả; quyền và thao tác đào tạo giữ nguyên. Không thêm cấp quyền điểm danh/thi cho Tư vấn viên. |
| 025 | Ẩn/hiện cột tùy chọn và chọn hiển thị gọn của danh sách Lead; tên khách hàng luôn hiển thị. |
| 026 | Việt hóa nhãn môi trường, mô tả dashboard và thông báo trường bắt buộc trong phần đã sửa. Rà từng thuật ngữ của toàn hệ thống là phạm vi riêng (ví dụ Email, CSV, Kanban là nhãn thông dụng). |
| 027 | Danh sách và hộp chi tiết mã hiện tại dùng cùng mảng bước. Không chỉnh số đếm chỉ dựa trên mô tả lịch sử; kiểm tra lại mẫu cụ thể nếu tái diễn. |
| 029 | Ghi danh chờ xử lý là chủ ý, không là đặt chỗ/thu tiền. Bổ sung giải thích; không biến email/consent thành cổng bắt buộc, không tạo giao dịch cọc nếu chưa thu tiền. Bổ sung luồng thu cọc ngay trong form cần chốt quyền và chứng từ. |
| 030 | Hồ sơ cá nhân dùng chung, chỉnh qua quyền Admin hiện tại. Cần chốt điều kiện và trường Tư vấn viên được sửa sau ghi danh, đặc biệt là consent; không nới quyền ngầm. |
| 032 | Khi ghi danh, hệ thống chủ ý hủy việc chăm sóc/ gọi lại chưa chốt, giữ lịch hẹn đúng loại và công việc phù hợp. Cần quyết định loại việc chuyển sang học viên, giữ lịch sử thay vì mở lại việc đã hủy. |
| 033 | Xóa bộ lọc đặt lại cả nguồn, tìm kiếm và trạng thái ở ngoài panel. |
