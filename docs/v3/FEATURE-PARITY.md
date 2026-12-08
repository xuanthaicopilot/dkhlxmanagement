# Đối chiếu chức năng V2.x và V3.0

| V2.x | Hợp đồng cần giữ | Bằng chứng baseline |
|---|---|---|
| Contact, Lead, CTV và ghi danh | Một Contact có nhiều nhu cầu. Mỗi Lead chuyển đổi tối đa một Enrollment. Giữ ID, chủ sở hữu, quyền và liên kết | Smoke 04–08, Operations 01–05 |
| LIVE, hộp thư và nháp | ID nguồn nguyên dạng, nhóm phiên, gửi lại, hàng đợi và opt-out. Adapter chỉ dùng nguồn đã duyệt | Live Acceptance 01–08, Node 8/8 |
| Thanh toán, học phí, phí giới thiệu | Sổ append-only và các loại giao dịch V2. Tiền VND nguyên, giữ từng bên nhận. | Smoke 14–16, Windows 25–29, Training 05 |
| Lớp, lịch, giáo viên, điểm danh và thi | Lịch học, sức chứa, điểm danh QR, thi lại và bàn giao GPLX V2 | Training 01, 03–06 |
| Công việc và lịch | Trạng thái, dời hẹn, bàn giao giữa CTV và lịch ICS có phạm vi | Operations 01–08, Smoke 20 |
| Cổng học viên và đối tác | Phân quyền theo Contact và Partner, thu hồi khi mất consent, hạn chế dữ liệu tài chính | Smoke 11–17 |
| Vận hành | Bảo mật mặc định, kiểm tra khôi phục, ZIP launcher, CLI nâng cấp lịch sử | Operations Migration, Office 04, Guide |

Phạm vi hiện trạng được xác minh qua các bộ kiểm thử trên binary V2 và dữ liệu giả. Kết quả trên binary V3 thuộc báo cáo hồi quy.
