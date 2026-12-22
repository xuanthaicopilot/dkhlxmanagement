# DKHLX: dịch vụ, tài chính và đối chiếu dữ liệu nhập

Một bản phát hành gồm hai dịch vụ mới, báo cáo doanh thu/lợi nhuận quản trị trên React và mã điều chỉnh học phí tự sinh. Không chỉnh WordPress, tích hợp Zalo, đánh số giao dịch hay cấu trúc SQLite.

## Phạm vi hiển thị

- Hai khóa dịch vụ riêng: **Cấp mất GPLX** và **Tra cứu GPLX**. Mẫu quy trình mới dùng cho hồ sơ mới. Hồ sơ lịch sử được đổi nhãn mà không đổi checklist, tiến độ hay điều khoản đã ghi.
- **Báo cáo → Doanh thu và lợi nhuận**: phân biệt kỳ ghi danh và ngày thực thu. Bộ lọc nhân viên là người phụ trách **hiện tại**; tài khoản ghi giao dịch nằm ở nhóm đối chiếu riêng. Không gán nhân viên khi không có căn cứ. Giá gốc/chi phí chưa biết không tự coi bằng 0. Lợi nhuận chỉ là chỉ số quản trị trên dữ liệu DKHLX, không thay báo cáo kế toán.
- Điều chỉnh tổng phí V3 tự sinh mã và vẫn lưu lịch sử. Không giảm dưới số đã thu ròng; không chạm sổ tiền.

## Kiểm thử và chuyển bản

1. Build Release, React, Node, chạy kiểm thử synthetic/API trên dữ liệu giả; kiểm tra native ARM64, HTTPS, khả năng truy cập và kiểm tra phí hạ tầng theo hướng dẫn repo.
2. Xác minh bản sao ngoài VPS hoặc ngoại lệ theo đúng lần được phê duyệt. Sao lưu và thử phục hồi trên bản sao cô lập. Ghi lại image cũ. Không khôi phục DB cũ để quay lui giao diện hoặc bỏ thay đổi hợp lệ sau thời điểm sao lưu.
3. Chạy thử **plan** trên bản sao bằng đúng image ứng viên. Danh sách IDs thuộc triển khai nhập riêng trong terminal được cấp quyền, không đưa vào Git, log công khai hoặc mã thử. Giữ nguyên hồ sơ không có căn cứ. Kiểm tra count, hash và mọi dòng bị chặn trước khi áp dụng.
4. Triển khai một lượt. Hai mẫu có sẵn từ lần khởi động; đợi sẵn sàng trước khi chạy lệnh dữ liệu. Xử lý đúng scope và quyết định được duyệt, không áp dụng nửa lô khi có bất kỳ trạng thái chặn nào.
5. Đối chiếu ledger không đổi, hồ sơ mẫu hiển thị đúng dịch vụ, bộ lọc và xuất báo cáo, điều chỉnh phí chỉ thử đọc/xem lại trên web thật (không lưu giao dịch thử).

```sh
dotnet DKHLX.Web.dll reclassify-import-services plan "$LOST_IDS" "$LOOKUP_IDS"
dotnet DKHLX.Web.dll reclassify-import-services apply "$LOST_IDS" "$LOOKUP_IDS" "$APPROVED_PLAN_DIGEST" "$NEW_BACKUP_FILE"
dotnet DKHLX.Web.dll reclassify-import-services audit "$VERIFIED_IMPORTED_COHORT_IDS"
```

`plan` chỉ đọc. Đối chiếu chứng từ nhập học phí `imp…cm` / `imp…tra` khớp ID; hồ sơ cấp mất có thể có thêm tiền tra cứu, hồ sơ chỉ tra cứu không được có chứng từ cấp mất. `apply` sao lưu mới, làm trong một transaction, chỉ sửa dịch vụ của hồ sơ cũ “Khác” và Lead liên kết đúng, giá vốn dịch vụ được duyệt và khóa phiên bản; tự từ chối nếu kế hoạch đổi hoặc hồ sơ liên quan lớp/bàn giao đang được bảo vệ. Không đổi khoản thu, hoàn, số dư, chứng từ, người ghi tiền, người phụ trách, quy trình cũ hay điều khoản lịch sử. Lần chạy lại không tạo thêm lịch sử nếu đã áp dụng đúng. `audit` chỉ trả số tổng và số trường hợp lệch, không in danh tính hoặc mã chứng từ.

Nếu phát hiện dữ liệu cần điều tra, không xóa/bẻ khóa chứng từ và không tự điền nhân viên không có trong nguồn. Giữ backup, báo chi tiết cần xác minh cho quản trị viên qua kênh riêng.
