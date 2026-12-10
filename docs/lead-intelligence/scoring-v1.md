# Mô hình điểm DKHLX V1

Điểm được lưu theo từng Lead hiện có. Nhân viên chọn một bình luận gốc thuộc Lead trong phiên đã kết thúc. API lưu dữ liệu đầu vào, điểm từng phần, phiên bản và thời điểm. Lịch sử điểm mới hiển thị trong màn hình Chăm sóc. Điểm vận hành hiện có trên danh sách Lead vẫn do luồng nghiệp vụ cũ quản lý.

| Cấu phần | Điểm |
| --- | --- |
| Ý định | 0, 8, 18, 28 hoặc 35 theo mức nhân viên ghi nhận |
| Khả năng phục vụ | 10 điểm thuộc danh mục, thêm 15 nếu đủ điều kiện vùng |
| Thời điểm | 0 nếu chưa rõ, 10 trong 7 ngày, 7 trong 8–30 ngày, 4 trong 31–90 ngày, 1 sau 90 ngày |
| Chuẩn bị | 0, 5, 5, 10 với đào tạo. 0, 5, 7, 10 với dịch vụ toàn quốc |
| Khả năng liên hệ | 15 cho số xác minh và quyền tư vấn qua điện thoại, 12 cho số đã lưu, 10 cho inbox hai chiều, 5 cho định danh TikTok, 0 còn lại |
| Tương tác gần | 5 trong 24 giờ, 4 trong 72 giờ, 2 trong 168 giờ, 0 còn lại |

Phân loại HOT từ 80, WARM từ 60, POTENTIAL từ 40, COLD từ 20. Dẫn chứng nghiệp vụ vẫn là bình luận đã chọn. Điểm tương tác lấy lần gần nhất của đúng Lead: bình luận đã xử lý hoặc tin nhắn đến đã nhận, không tính sự kiện tương lai, tim/quà hay tin gửi đi. Điểm có thể tăng hoặc giảm. Ngày cần dịch vụ được cố định theo lịch Việt Nam khi chấm, không dời theo ngày chạy tính lại. Quyền liên hệ có kết quả riêng.

Cấu hình `LeadIntelligence__NationwideServices__0`, `LeadIntelligence__RegionalServices__0` và `LeadIntelligence__TrainingAreas__0` cùng các chỉ số tăng dần để khai báo danh sách trên máy chủ. Dùng từng tên địa danh, tên cũ hoặc biến thể nghiệp vụ như một mục riêng. Đối chiếu vùng theo tên chuẩn hóa tiếng Việt. Vùng mặc định là TP.HCM và Bình Dương; có thể ghi nhận khách xác nhận di chuyển. Cấp đổi, cấp mất, cấp lại là các tên mặc định toàn quốc; danh mục chọn dịch vụ cũ chỉ có Cấp đổi GPLX, không suy diễn dịch vụ từ “Khác”.

Nếu bật `CUSTOMER_CARE_AUTOMATION_ENABLED`, chấm điểm có thể tạo một công việc nội bộ rà soát vùng cho Lead mở, đã phân công, có nhu cầu và chưa bị rút quyền. Rút quyền tư vấn sẽ hủy cả việc rà soát đang chờ và đang mở. Khi có quyền trở lại, có thể tạo việc mới, không ghi đè việc cũ. Khi bật chấm điểm, quy tắc tự động/thủ công theo điều kiện Hot và bước duyệt cần kết quả mới nhất khớp dịch vụ và đủ điều kiện phục vụ. Điểm thủ công cũ không bị đổi.

Thay trọng số qua cấu hình máy chủ `LeadIntelligence__ScoringWeights__Intent`, `Fit`, `Readiness`, `Contact`, `Recency`. Tổng năm trọng số phải là 100 và mô hình tùy chỉnh cần `LeadIntelligence__ScoringModelVersion` mới. Dùng nút **Xem trước** sau khi áp dụng cấu hình staging để kiểm tra điểm trước khi lưu. Lịch sử giữ phiên bản và trọng số từng lần chấm. Khi tính năng bật, tiến trình cập nhật điểm tương tác gần mỗi giờ, tối đa 200 Lead mở mỗi lượt. Quản trị viên có thể gọi API `POST /api/lead-intelligence/refresh-recency` với CSRF để cập nhật cùng quy tắc.
