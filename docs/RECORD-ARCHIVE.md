# Sửa hồ sơ, thùng rác và ghi nhận học phí CTV

Bản thử dùng React mặc định. Không chạy trên dữ liệu thật khi chưa nghiệm thu.

* Admin có đường vào **Chỉnh sửa** dữ liệu Lead và **Sửa hồ sơ cá nhân** tại Lead/học viên. Lead đã chuyển đổi giữ nguyên hạng bằng, trạng thái và giờ hẹn nguồn: Admin chỉ sửa nguồn, chiến dịch, nơi giới thiệu và ghi chú. Thay người phụ trách qua **Bàn giao CTV**; giá và giao dịch vào Tài chính; lớp, đối tác, giấy tờ và tiến độ theo quy trình hiện có. Không sửa ID, người tạo, sổ giao dịch hoặc hồ sơ kỹ thuật bằng biểu mẫu.
* **Xóa (có thể khôi phục)** ẩn Lead chưa chuyển đổi/không liên kết nguồn đồng bộ, ghi danh nháp trực tiếp chưa có lớp, bàn giao, giao dịch hoặc nghiệp vụ đã phát sinh, và công việc nhập tay đang mở. Phạm vi CTV = bản ghi người đó tạo **và** vẫn có quyền theo phân công. Không nhận là của mình nếu lịch sử tạo thiếu hoặc mâu thuẫn. Đổi CTV không đổi người tạo. Các loại khác tiếp tục quy trình hủy, ngừng hoạt động hoặc đối soát hiện có.
* Admin vào **Lead → Thùng rác** để xem 100 bản ghi gần nhất chưa phục hồi và khôi phục có lý do. Không có xóa vật lý, không có xóa hàng loạt, không đụng thông tin khách hàng dùng chung. Thùng rác là trạng thái vận hành, không phải quy trình xóa dữ liệu cá nhân theo yêu cầu lưu giữ.
* CTV vào **Học viên → hồ sơ được giao → Ghi nhận học phí** và nhập số tiền nguyên VND, tiền mặt/chuyển khoản, mã chứng từ, ngày giờ thực thu. Chỉ ghi khoản đã thực nhận về DKHLX cho hồ sơ mở. Không mở sổ tổng, không cho CTV hoàn tiền/thu thay phía đối tác/sửa thỏa thuận. Bút toán thu ghi nối, có GUID chống lưu lặp; không sửa/xóa bút toán. Dùng quyền Tài chính hiện có để xử lý khoản ghi nhầm theo quy trình hoàn/đối soát.

## Trước khi triển khai

CSDL mới có chỉ mục ngay từ đầu. CSDL đã dùng bắt buộc **backup ngoài máy chủ, thử phục hồi trên bản sao, dừng các tiến trình ghi, áp dụng** `deploy/record-archive-index.sql` **offline** trước khi bật bản mới. Đây là chỉ mục bổ sung, không tăng phiên bản schema hoặc chỉnh nội dung bản ghi. Production từ chối khởi động nếu chỉ mục thiếu/sai cột. Sau khi áp dụng, kiểm tra `PRAGMA integrity_check`, kế hoạch truy vấn và tốc độ dashboard trên bản sao. Chỉ mục phải được giữ cùng dữ liệu AuditLogs. Không dọn các sự kiện RecordArchive, RecordRestore và dấu tạo liên quan trong tác vụ lưu giữ chung.

Quay lui trước lúc dùng thùng rác: dùng image cũ đã kiểm chứng, giữ chỉ mục. **Sau khi có bản ghi ẩn, không quay trực tiếp sang image cũ vì nó sẽ hiển thị lại dữ liệu đó.** Phải giữ phần đọc trạng thái ẩn trong image khôi phục hoặc xuất báo cáo ảnh hưởng và xác nhận phục hồi có chủ ý theo từng bản ghi. Không phục hồi SQLite cũ chỉ để quay lui giao diện; cách đó có thể mất phát sinh mới.

## Kiểm thử

Chạy `dotnet build src/DKHLX.Web -c Release`, `npm ci && npm run build && npm test` tại frontend, `python3 tests/smoke_api.py` và `DKHLX_TEST_BROWSER=/path/to/chromium python3 tests/record_archive_receipts.py` với dữ liệu giả trên loopback. Kiểm tra thêm phạm vi quyền, React mobile, trường hợp bàn giao, bản sao SQLite với chỉ mục và kế hoạch rollback trước khi triển khai.
