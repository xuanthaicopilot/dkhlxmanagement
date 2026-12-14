# Báo lỗi và xử lý lỗi DKHLX

## Dành cho người dùng

- Chọn **Báo lỗi** ở đầu trang hoặc trên biểu mẫu đang mở. Có thể gửi mà không đóng biểu mẫu nghiệp vụ.
- Ghi thao tác, điều mong đợi, điều đã xảy ra và mức ảnh hưởng ước tính. Chỉ dùng ví dụ giả hoặc nội dung đã che.
- Nhận mã **BUG-000001** và mở **Trợ giúp → Nhật ký báo lỗi** để theo dõi. Tài khoản chỉ thấy báo lỗi của mình, trừ quản trị.
- Không dán tên, điện thoại, CCCD, kết quả khám, mật khẩu, link, ảnh hoặc bản ghi học viên. Có thể ghi mã QA hoặc mã tham chiếu nội bộ (ví dụ `QA-001`, `LOG:ABC123`, `GIT:abcd123`). Hệ thống không tự thu URL, dữ liệu biểu mẫu, thiết bị, log hoặc ảnh, không gửi ra ngoài DKHLX. Kiểm tra phía máy chủ chỉ phát hiện một số mẫu thường gặp, không thay thế việc che thông tin.

## Dành cho quản trị

- **Mới tiếp nhận → Đang xác minh → Đang sửa → Chờ kiểm thử lại → Đã đóng.** Có thể chuyển sang **Cần bàn** khi phải chốt chính sách/quy trình, hoặc **Mở lại** nếu lỗi tái xuất hiện. Mô tả câu hỏi hoặc phương án trong trường chuyên biệt.
- Cập nhật **Nguyên nhân gốc**, **Ảnh hưởng**, **Tiến độ sửa**, mã bản sửa và **Kết quả kiểm thử lại**. Không ghi suy đoán như nguyên nhân đã xác nhận. Mỗi lần sửa có bản ghi thời gian, tài khoản, trạng thái, lý do, tiến độ, mã bản sửa trong lịch sử. Màn hình hiển thị tối đa 50 lần gần nhất; không xóa tự động.
- **Chờ kiểm thử lại** yêu cầu nguyên nhân gốc, ảnh hưởng và mã bản sửa; **Đã đóng** yêu cầu kết quả kiểm thử lại. Đóng không đồng nghĩa đã deploy: ghi rõ môi trường và phiên bản trong kết quả.
- Giữ bằng chứng đã che trong phạm vi nội bộ. Không chép ticket thật hoặc thông tin khách hàng ra issue public. Giao diện bản đầu không nhận file, chưa có người phụ trách riêng, bình luận hai chiều, thông báo tự động hay chính sách thời hạn xóa tự động.

## Kiểm thử và API

Tất cả yêu cầu cần cookie DKHLX; POST/PUT cần `X-CSRF-TOKEN`. Giới hạn gửi theo tài khoản: 8/phút. Menu xuất hiện sau khi đã có bảng cần thiết.

| API | Hành vi |
| --- | --- |
| `GET /api/bug-reports?page=1&status=NeedsDiscussion&severity=P1&area=students` | Danh sách 30 dòng/trang đã giới hạn quyền |
| `GET /api/bug-reports/{id}` | Người gửi thấy báo cáo và trạng thái; Admin thấy phần xử lý và lịch sử. Báo cáo ngoài phạm vi trả 404 |
| `POST /api/bug-reports` | `{operationId,title,area,severity,steps,expected,actual,evidenceRef?,caseRef?}`. Tạo mới 201; gửi lại cùng mã+nội dung 200, thay nội dung với cùng mã 409 |
| `PUT /api/bug-reports/{id}/triage` | Admin; `{version,status,severity,rootCause,impact,progress,nextDecision,fixRef,verification,note}`. Phiên bản cũ trả 409 |

Mức ảnh hưởng `P0`–`P3`; khu vực `dashboard`, `leads`, `live`, `care`, `students`, `training`, `finance`, `exams`, `portal`, `reports`, `admin`, `other`. Trạng thái `New`, `Investigating`, `NeedsDiscussion`, `Fixing`, `ReadyForRetest`, `Closed`, `Reopened`.

```powershell
dotnet build src/DKHLX.Web -c Release
python tests/bug_reports.py
python tests/bug_reports.py --browser
```

Kiểm thử trình duyệt yêu cầu Playwright; mặc định Edge, có thể đặt `DKHLX_TEST_BROWSER` trỏ đến Chromium. Chỉ dùng database giả riêng và listener loopback. Không bật webhook, OAuth, AI có phí hay ghi danh/thu tiền thật.

## Nâng cấp SQLite hiện có (không áp dụng khi tạo database mới)

Hai bảng độc lập, không tăng số schema, không thay đổi số dư, bảng giá, học viên hay migration V3. Với schema 7/8 đã tồn tại, module ẩn cho đến khi chạy nâng cấp:

1. Dừng ứng dụng và mọi worker/tiến trình đang ghi vào volume, bảo đảm SQLite đã checkpoint sạch. Chọn đường dẫn backup **mới**, riêng tư, ngoài `wwwroot`, có quyền phù hợp và đủ dung lượng. Sử dụng đúng image mới và volume đích khi chạy công cụ ngoại tuyến.
2. Thiết lập biến `DataDir` bình thường của volume rồi chạy:

   ```text
   dotnet DKHLX.Web.dll migrate-bug-reports /backups/before-bug-reports.db --confirm-offline
   ```

   Lệnh kiểm tra phiên bản, tạo/kiểm tra backup trước khi thêm bảng trong một giao dịch; từ chối file backup tồn tại để tránh ghi đè. Không chạy migration khi app còn chạy.
3. Khởi động, kiểm tra `/health`, đăng nhập và xác nhận menu báo lỗi. Bản pre-migration không sử dụng hai bảng phụ; nếu cần quay lui mã, giữ nguyên DB để bảo toàn ticket mới và diễn tập trên bản sao trước. Chỉ phục hồi snapshot khi cần và đã đối soát, vì restore có thể mất tất cả cập nhật kể từ snapshot.

Nếu còn sidecar, dừng hết tiến trình và dùng công cụ SQLite được phê duyệt để checkpoint. Không xóa thủ công các tệp `-wal`, `-shm` hoặc journal. Không tự deploy hoặc chạy thao tác này trên DB đang vận hành trong quá trình QA.

Điểm cần chốt khi vận hành thật: thời hạn lưu; ai xử lý theo mức ảnh hưởng; kênh nội bộ dự phòng khi DKHLX không truy cập được (nút báo lỗi trong app cần đăng nhập và backend hoạt động).
