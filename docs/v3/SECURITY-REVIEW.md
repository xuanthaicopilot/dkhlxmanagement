# Phân quyền và rà soát bảo mật V3.0

| Vai trò | Quyền trên API V3 |
|---|---|
| Admin | Toàn bộ dữ liệu nội bộ theo vai trò quản trị, công bố giá và chính sách, đặt vai trò đối tác, phân công, xem audit và chốt đối soát |
| Advisor | Lead được giao, lịch sử tương tác của từng Lead/Enrollment được phép, thông tin vận hành của hồ sơ được giao |
| Coordinator | Điều phối hồ sơ được giao, xác minh checklist, xếp lớp, cập nhật lộ trình và sát hạch trong phạm vi. Danh mục đào tạo phục vụ công việc |
| Finance | Học phí, sổ giao dịch và đối soát. Học viên 360 chỉ trả thông tin tối thiểu cho tài chính |
| Student | Hồ sơ gắn với ContactId của tài khoản, giấy tờ, tiến độ, thi và học phí của mình |
| Partner | Hồ sơ đã tiếp nhận của đơn vị còn hoạt động và còn căn cứ chia sẻ, cùng các bước được policy giao. Tiến độ đối tác ghi ở trạng thái chờ xác minh |
| Tích hợp | API intake V2 theo token và kênh được cấp. Tuyến V3 yêu cầu Identity và quyền hồ sơ |

Mutation dùng middleware antiforgery hiện tại. Các tuyến lồng nhau kiểm tra cả ID con và ID hồ sơ được phép. Quyền Student/Partner được đánh giá lại theo tài khoản và trạng thái bàn giao khi nhận yêu cầu. CSV báo cáo dùng cơ chế escape hiện có và audit theo trace. Nội dung tương tác V3 được lọc chuỗi số hoặc email trước khi hiển thị. Giấy tờ và GPLX trong V3 chỉ nhận mã tham chiếu theo định dạng nội bộ.

Rà soát mã nguồn do cùng người thực hiện. Kiểm chứng bằng kiểm thử tương tác chéo vai trò, quyền hết hiệu lực, antiforgery, dữ liệu xuất và đối chiếu SQLite. Giới hạn gồm chưa có phê duyệt chính sách retention, phân quyền nhiều chi nhánh và đánh giá dữ liệu ngoài lãnh thổ. Kênh gửi và kết nối bên ngoài giữ theo quyền cấu hình V2.
