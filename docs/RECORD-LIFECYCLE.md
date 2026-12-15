# Vòng đời bản ghi dành cho quản trị

Khi thiết kế module, cần chỉ rõ cách **thêm**, **sửa**, và **ngừng dùng/hủy** bản ghi từ giao diện quản trị. Phần API vẫn kiểm tra vai trò, phạm vi bản ghi, điều kiện nghiệp vụ và phiên bản cập nhật. Việc Admin được thao tác không cho phép bỏ qua nghiệp vụ, bỏ nhật ký hoặc làm mất dữ liệu liên kết. Quyền của các vai trò khác chỉ giữ trong phạm vi đã cấp.

| Nhóm | Cách xử lý khi bản ghi không còn dùng | Tình trạng/phạm vi |
|---|---|---|
| Tài khoản | Vô hiệu hóa; chỉnh vai trò rồi kích hoạt lại chính tài khoản cũ; không cấp lại username cho người khác | Bản vá này. Giữ mã tài khoản, dữ liệu công việc, lịch sử và người gửi báo lỗi. Không tự chuyển phụ trách. |
| Lead / ghi danh / công việc | Đóng Lead có lý do, hủy ghi danh hoặc hủy công việc theo quy trình; đối chiếu công nợ và phụ thuộc trước khi thêm chức năng lưu trữ | Đã có API trạng thái; không tương đương xóa cứng. Không hủy hồ sơ đã hoàn thành bằng thao tác tổng quát. |
| Đối tác / khóa học / giáo viên | Ngừng sử dụng bằng trạng thái, giữ các hồ sơ đã liên kết | Có trường hoạt động tại API; cần xác minh nút và tác động tới dữ liệu liên kết cho từng màn. |
| Kênh TikTok | Gỡ kênh theo luồng quản trị, giữ phiên và bình luận cũ | Có luồng riêng. Không xóa hàng loạt. |
| Học phí / hoàn tiền / đối soát / giá | Hoàn hoặc ghi điều chỉnh theo nghiệp vụ; đổi giá qua bản mới; không ghi đè hoặc xóa sổ giao dịch cũ | Không thay đổi chính sách tài chính trong bản vá tài khoản. |
| Đợt thi / kết quả / mẫu / giấy tờ | Hủy khi trạng thái cho phép; giữ kết quả đã chốt, phiên bản và dấu vết kiểm chứng | Hủy đợt đã có kết quả cần quyết định riêng; không mở nút xóa tổng quát. |
| Nhật ký và phiếu báo lỗi | Nhật ký chỉ đọc đối với người dùng; phiếu báo lỗi cập nhật qua phân loại/trạng thái, không sửa dấu vết người gửi | Bản ghi nhật ký tự sinh, không có CRUD chung. Một chính sách lưu trữ/xóa theo thời hạn là công việc riêng. |

Bảng này là rà soát mã nguồn và nguyên tắc cho các màn còn lại, không phải xác nhận UI toàn hệ thống đã có đầy đủ thao tác.
