# Dashboard hiệu quả LIVE

Vào **Báo cáo → Hiệu quả LIVE** bằng tài khoản quản trị. Báo cáo chăm sóc cũ vẫn ở **LIVE · Báo cáo chăm sóc**. Dashboard đọc SQLite hiện có, không gọi TikTok/AI, không thu thêm dữ liệu khách, không cần migration và không ghi Lead.

- Chọn tất cả hoặc một kênh, kể cả kênh đã lưu trữ. Lọc khoảng ngày tối đa 366 ngày, gom Ngày / Tuần (thứ Hai – Chủ nhật) / Tháng theo giờ Việt Nam. Cả phiên nằm trong kỳ của **ngày bắt đầu**, kể cả khi qua nửa đêm. Dấu * chỉ tuần/tháng không trọn kỳ trong bộ lọc. Kỳ không có phiên vẫn hiện 0.
- **Bình luận thu được** đếm bản ghi Comment đã lưu, không phụ thuộc xử lý Lead; không đếm Join/Like. Bình luận không có ID tài khoản vẫn vào tổng bình luận, không vào mẫu số tài khoản.
- **Tài khoản bình luận** là số ID khác nhau trong một phiên; số gộp gọi là **lượt tài khoản**, vì một người xuất hiện ở hai phiên được tính hai lượt. “Bình luận từ 2 lần” là số lượt tài khoản có ít nhất hai bình luận chia tổng lượt tài khoản có ID, **không phải tỷ lệ trên tất cả người xem**.
- **Bình luận/phút** chỉ tính phiên đã đóng, thời lượng ghi nhận ít nhất một phút và không có gián đoạn được lưu. Đếm bình luận có mốc nằm trong khoảng bắt đầu–kết thúc. Kỳ gộp dùng tổng bình luận đủ điều kiện chia tổng phút tương ứng; không trung bình các tỷ lệ từng phiên. Chưa đạt điều kiện hiển thị dấu —, không thay bằng 0. Không có gián đoạn được ghi không bảo đảm đã thu đủ.
- **Người xem có bình luận** hiện chưa đo được vì chưa có mẫu số người xem duy nhất. Chỉ bổ sung khi có số người xem duy nhất cùng phạm vi phiên và nguồn được xác minh. Không dùng peak concurrent, lượt vào phòng hay tổng lượt xem thay mẫu số.
- Tick tối đa 4 phiên để đặt các chỉ số cạnh nhau. Đây là số liệu tương tác quan sát được, không tự kết luận khách hàng hay doanh thu.

## Kiểm thử
- Build: `dotnet build src/DKHLX.Web -c Release -p:NuGetAuditMode=all`.
- API + UI với dữ liệu tổng hợp: `python tests/live_performance.py --browser`. Mặc định dùng Edge, hoặc cấu hình `DKHLX_TEST_BROWSER` trỏ tới Chromium.
- Giai đoạn sau nếu cần: đường bình luận theo từng 5 phút để tìm đoạn tăng tương tác; so sánh cùng kênh và khung giờ; khi có số người xem duy nhất thì bổ sung tỷ lệ người xem bình luận kèm độ phủ số liệu. Không ghép vào số Lead hay ghi danh.
