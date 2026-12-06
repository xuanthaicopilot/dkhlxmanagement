# Nghiệm thu nghiệp vụ DKHLX V2.0

Dùng toàn bộ tên, số điện thoại, cuộc hẹn, tài khoản và khoản thu/hoàn giả. CTV sử dụng vai trò **Tư vấn viên** trong ứng dụng. Quản lý sử dụng vai trò **Quản trị**. **Điều phối** và **Tài chính** giữ nhiệm vụ chuyên trách. Một hồ sơ cá nhân có thể có nhiều Lead với CTV riêng.

## Luồng để trung tâm nghiệm thu

1. Đăng nhập quản trị. Vào **Lead → Thêm Lead**, chọn CTV, nhập nguồn giới thiệu và giờ hẹn đã đặt. Vào **Công việc** để tìm cuộc hẹn của CTV. Tạo riêng việc **Gọi đặt lịch** nếu khách chưa chốt giờ. Chọn loại **Xác minh checklist** cho việc kiểm tra hồ sơ.
2. Đăng nhập CTV trên điện thoại. Mở **Công việc → Cần chốt** với một cuộc hẹn đã qua giờ. Chọn **Chốt kết quả**, xác nhận Đã gặp, Khách không đến hoặc Đã hủy và nhập bước tiếp theo. Nếu khách đổi giờ, dùng **Dời lịch**. So sánh cuộc hẹn cũ với lịch mới trong **Lịch sử**.
3. Tạo việc có hạn trong quá khứ rồi kiểm tra hàng **Quá hạn**. Chọn **Đang chờ**, nhập lý do và hạn rà soát ở tương lai. Việc chuyển sang hàng **Đang chờ**. Dùng **Dời hạn** và kiểm tra hạn gốc vẫn được lưu.
4. Đăng nhập quản trị, mở Lead hoặc hồ sơ ghi danh và bấm **Bàn giao CTV**. Kiểm tra hai danh sách việc sẽ bàn giao và việc giữ người xử lý trước khi chọn CTV mới, ghi lý do và lưu. Kiểm tra CTV mới nhận việc. CTV cũ mất quyền mở hồ sơ, việc được bàn giao và sự kiện ICS liên quan. Khi CTV bị vô hiệu hóa, vào **Công việc → Cần phân công** để xử lý hồ sơ và việc mở.
5. Ghi danh từ Lead đang đủ điều kiện. Kiểm tra mẫu lộ trình, lớp và CTV kế thừa. Việc gọi/chăm sóc đang mở được đóng với lý do hệ thống. Cuộc hẹn và việc còn lại được chuyển sang hồ sơ ghi danh. Việc đã hoàn thành giữ lịch sử gốc. Với lớp còn một chỗ, hai ghi danh đồng thời chỉ thêm một hồ sơ.
6. Thử checklist, công đoạn và bàn giao đối tác với căn cứ chia sẻ giả. Vào **Tài chính** ghi một khoản thu giả, sau đó hủy ghi danh. Kiểm tra đối tác mất quyền truy cập và học viên vẫn thấy học phí của mình. Tài chính nhận việc đối soát riêng và có thể thử ghi hoàn tiền trong giới hạn thu ròng.
7. Vào **Đối soát CTV (thử)**. Mở lần giao CTV, hồ sơ và dòng thu/hoàn. Đổi CTV sau một cuộc gặp đã xác nhận rồi đối chiếu lại. Sự kiện cũ giữ CTV tại thời điểm thực tế ghi nhận và nguồn giới thiệu chụp lúc xác nhận. Dòng ghi danh sinh khi giao dịch ghi danh thành công.

## Quy tắc thử và quyết định cần duyệt

| Chủ đề | Quy tắc dùng để nghiệm thu | Cần quản lý và tài chính duyệt |
|---|---|---|
| Lịch | Múi giờ Việt Nam. Đến giờ dự kiến đưa cuộc hẹn vào Cần chốt. Có thể cấu hình `Operations__AppointmentGraceMinutes` từ 0 đến 1.440 phút, mặc định 0. Việc chờ bắt buộc có hạn rà soát. | Khoảng đệm lịch và ngưỡng nhắc quản lý. |
| Bàn giao | Chỉ quản trị đổi CTV. Xác nhận phiên bản hồ sơ và từng việc mở trong lần xem trước. CTV cũ giữ lịch sử thực hiện đã ghi nhận, điều phối và tài chính giữ việc chuyên trách. | Quyền xác nhận thay, cách xử lý nhiệm vụ đặc biệt và SLA khi CTV ngừng. |
| Ghi danh | Đóng việc gọi/chăm sóc mở, chuyển cuộc hẹn và việc khác sang hồ sơ ghi danh. Giữ kiểm tra sức chứa, công đoạn và căn cứ chia sẻ hiện có. Hủy thu hồi quyền đối tác. | Việc nào phải chuyển, mục checklist thực sự bắt buộc và điều kiện hoàn thành/mở lại cho từng hạng. |
| Công nợ | Khi có học phí còn phải thu, tạo việc theo dõi riêng. Nếu hủy hồ sơ có thu ròng, đóng việc nhắc thu và tạo việc đối soát hoàn. Khi chỉ có một tài khoản tài chính đang hoạt động, đề xuất người đó. Trường hợp khác đưa vào Cần phân công. | Người chịu trách nhiệm từng loại công nợ và duyệt nghiệp vụ hoàn. |
| Quy công | Cuộc gặp là kết quả Đã gặp được xác nhận. Ghi danh là sự kiện thành công. Giá trị quy công thử lấy theo mốc phân công tại sự kiện. Giá trị trước mốc có bằng chứng để trống để quản lý xác minh. | Tỷ lệ chia, mốc hưởng, xử lý hoàn tiền, quy tắc quy công thay và điều chỉnh kỳ đã khóa. Chi trả nằm ngoài phạm vi. |

Khi nâng cấp dữ liệu cũ, lịch sử phân công bắt đầu ở mốc nâng cấp. Việc đã hoàn thành không được suy diễn thành cuộc gặp, và người tạo, thực hiện hoặc chốt chưa biết được giữ trống. Dữ liệu cũ có thể cần đối chiếu hồ sơ gốc trước khi dùng cho KPI và hoa hồng. Báo cáo thử có thể dẫn cùng một khoản thu/hoàn từ nhiều sự kiện. Đối chiếu theo mã giao dịch khi tổng hợp.

## Nâng cấp và quay lui SQLite

Bản thử hỗ trợ SQLite schema 3. Với DB schema 2, chỉ diễn tập trên bản sao dữ liệu giả, dừng ứng dụng và kiểm tra SQLite đã đóng, không còn WAL/SHM. Dùng thư mục dữ liệu QA riêng và đường dẫn tệp sao lưu mới. Lệnh tự tạo snapshot schema 2, đổi schema trong giao dịch và kiểm tra khóa ngoại.

```powershell
$env:DataDir = 'D:\du-lieu-QA-sao-chep'
dotnet src/DKHLX.Web/bin/Release/net10.0/DKHLX.Web.dll migrate-operations 'D:\qa-v2-before.db' --confirm-offline
```

Để quay lui, dừng ứng dụng và dùng binary mới chạy `restore 'D:\qa-v2-before.db' --confirm-offline` với cùng `DataDir`, sau đó mở binary schema 2. Công cụ giữ tệp trước restore để có thể quay lại schema 3. Diễn tập tự động kiểm tra bằng commit RC, đối chiếu sổ thu, công việc và lịch cũ, rồi mở cả hai binary sau khi phục hồi.
