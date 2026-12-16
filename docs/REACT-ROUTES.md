# Đối chiếu điều hướng DKHLX • G0

> Tài liệu mốc cũ. Để thử toàn bộ giao diện tích hợp, xem [REACT-G7.md](REACT-G7.md).

Nguồn: 5334b64c1deb5e80ddc03e29a5195164be6d7df6. Kiểm kê tĩnh từ navigationGroups, menu, register…,
loadV3Menu, openRoute và các handler trong wwwroot/js. Đây là **ma trận hồi quy cần giữ**,
không phải kết quả đã thử toàn bộ luồng. Đối chiếu tên khóa, tuyến con, các quyền menu cố định
bằng frontend/tests/routes.test.mjs. Không dùng ký hiệu này thay kiểm tra quyền trên API.

- A: Admin, T: Advisor, Đ: Coordinator, F: Finance, H: Student, P: Partner. Tất cả = ATĐFHP.
- Khóa là #/khóa. Cột con * là #/khóa/{id} có xử lý riêng trong openRoute; các chức năng/dialog khác bên trong tuyến.
- API viết tắt sau /api. R là Razor; R+ là Razor mặc định, React tùy chọn chỉ ở G1 đăng ký bên dưới.
- V3:m chỉ khi data-v3 bật, /v3/features thực sự trả module m cho tài khoản và đạt điều kiện menu.
  Bug bật theo BugReportFeatures.Available. Các cờ là điều kiện cần, không phải quyền xem mọi bản ghi.

|Khóa|Con|Đợt|Menu|Cờ|UI|API chính|Tác vụ/dialog và ca hồi quy|
|---|---|---|---|---|---|---|---|
|dashboard|-|G2|ATĐ|-|R|dashboard|Đổi kỳ giờ VN; bấm KPI trả đúng bộ lọc Lead|
|tasks|-|G2|ATĐF|-|R|activities|Giao, hoàn tất, hủy, cảnh báo thay đổi phiên bản|
|search|-|G2|ATĐ|-|R|search|Không dấu, điện thoại đúng phạm vi; mở Lead/học viên/lớp|
|calendar|-|G3|ATĐ|-|R|calendar/status, export.ics, publish|Xuất lịch không PII; không bật hoặc gửi Google|
|leads|*|G1–2|AT|-|R+|leads, leads/{id}, bulk-tasks, care, lead-intelligence|G1: danh sách/chi tiết/ghi chú. G2 Razor: thêm nhanh, cập nhật, bàn giao, Kanban, lịch, chăm sóc, ghi danh, bộ lọc nâng cao, CSV A|
|contacts|*|G2|ATĐ|-|R|contacts, contacts/{id}/overview|Kiểm trùng, sửa chỉ A, tạo nhu cầu, đồng ý chia sẻ|
|inbox|-|G4|AT|-|R|conversations|Nháp, duyệt, tiếp quản; không gửi thật|
|live|*|G4|A|-|R|live/channels, live/sessions, live/direct-status|Kênh, phiên, bình luận, hậu kỳ, Lead phiên; không gọi Euler|
|automation|-|G4|A|-|R|automations|Quy tắc, lịch sử, duyệt, không tự chạy lệnh thật|
|hoc-vien|*|G3|ATĐFHP|V3:Recruitment|R|v3/students, v3/enrollments|Student 360, tab theo module và phạm vi tài khoản|
|students|*|G3|ATĐ|-|R|enrollments|Giấy tờ, lớp, tiến độ, bàn giao, không tự thu cọc|
|courses|-|G3|ATĐ|-|R|courses, sessions|Sức chứa, buổi học, lọc tuần/tháng; QR do vai trò có quyền|
|instructors|-|G3|AĐ|-|R|instructors|Xem, thêm, sửa, lịch giáo viên|
|exams|*|G3|AĐ|-|R|exam-rounds, exam-attempts|Kỳ thi, kết quả, thi lại và cấp bằng|
|sat-hach|-|G3|AĐ|V3:Exams|R|v3/exam-events|Kỳ, danh sách, trạng thái đăng ký|
|partners|-|G3|ATĐ|-|R|partners|Thêm, sửa, hợp tác, ẩn thông tin ngoài quyền|
|mau-ho-so|-|G3|AĐ|V3:Documents|R|v3/document-templates|Mẫu giấy tờ, tài liệu cần thiết theo phiên bản|
|lo-trinh|-|G3|A|V3:Operations|R|v3/workflows|Phiên bản lộ trình và bước|
|templates|-|G3|ATĐ|-|R|templates|Tạo phiên bản mới, giữ bản chụp cũ|
|finance|*|G5|AF|-|R|finance, finance/payments, finance/payments.csv|Học phí, biên nhận, thu/hoàn, mã thao tác chống trùng, CSV có lý do|
|gia-doi-soat|-|G5|AF|V3:Finance|R|v3/finance/prices, settlements|Bảng giá, đợt đối soát, kiểm tổng|
|pricing|-|G5|AFTĐ|-|R|pricing, pricing/quotes|Giá chung/giá thỏa thuận theo quyền|
|reconciliation|-|G5|AF|-|R|finance/reconciliation|Đối soát quỹ, ngày VN, kiểm từng giao dịch|
|attribution|-|G5|AF|-|R|reports/attribution|Đối soát CTV, lọc kỳ và người|
|bao-cao|-|G5|ATĐF|V3:Reporting|R|v3/reports/cohort, cohort/export|Xuất theo quyền, kiểm dòng và tổng theo kỳ|
|funnel|-|G5|AF|-|R|reports/funnel|Đối chiếu số ghi danh|
|live-performance|-|G4|A|-|R|live/performance|So phiên/ngày/tuần/tháng và số bình luận|
|conversion|-|G4|A|-|R|live/analytics|Đối chiếu nguồn, tương tác và chuyển đổi|
|live-finance|-|G5|AF|-|R|reports/live-finance|Chi phí và doanh thu LIVE theo phiên|
|portal|*|G6|HP|-|R|portal/enrollments|Chỉ hồ sơ của mình hoặc bàn giao hợp lệ, không lộ ghi chú nội bộ|
|users|-|G6|A|-|R|admin/users|Đổi vai trò, bật/tắt, bảo toàn lịch sử|
|import|-|G6|A|-|R|reports/import-leads, reports/{leads,enrollments}.csv, finance/payments.csv|CSV xem trước, lý do xuất, nhật ký|
|integrations|-|G6|A|-|R|integrations/status, integrations/clients|Kiểm cấu hình; không cấp, lộ hay quay vòng khóa thật|
|office-automation|-|G6|A|-|R|office-automation|Nhắc việc; không kích hoạt bộ chạy thật|
|audit|-|G6|A|-|R|admin/audit|Kiểm lọc và phân trang|
|backups|-|G6|A|-|R|admin/backups/status|Kiểm trạng thái; không thực hiện sao lưu hay phục hồi thật|
|guide|-|G6|ATĐFHP|-|R|Nội dung tĩnh|Tìm trợ giúp tiếng Việt theo vai trò|
|bug-reports|*|G6|ATĐFHP|Bug|R|bug-reports|Báo lỗi đang làm, giữ nháp, người gửi và lịch sử đúng quyền|

Ngoài menu: Login/Logout, đổi mật khẩu (/me/change-password), nút Báo lỗi từ shell/dialog, QR
#/check-in/{token} (Student, /portal/attendance) không ghi token vào thử nghiệm. Lead còn phụ thuộc
/me: legalKbEnabled (A), careCopilotEnabled và leadScoringEnabled (xuất /lead-intelligence/scores.csv chỉ A);
giá/học phí theo /meta.studentFinance. Không tự mở những chức năng này trong React.
Thiếu API: không có xóa cứng Lead, không hỗ trợ sắp xếp hai chiều tùy cột, không có lệnh nối ghi chú
độc lập, không có phân vùng trung tâm mới. Không mô phỏng bằng ẩn hàng, tải mọi trang hoặc dùng PartnerId.
