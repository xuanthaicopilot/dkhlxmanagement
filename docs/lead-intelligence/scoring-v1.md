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

Phân loại HOT từ 80, WARM từ 60, POTENTIAL từ 40, COLD từ 20. Mốc tương tác lấy từ bình luận đã chọn. Quyền liên hệ có kết quả riêng.

Cấu hình `LeadIntelligence__NationwideServices__0`, `LeadIntelligence__RegionalServices__0` và `LeadIntelligence__TrainingAreas__0` cùng các chỉ số tăng dần để khai báo danh sách trên máy chủ. Dùng từng tên địa danh, tên cũ hoặc biến thể nghiệp vụ như một mục riêng. Đối chiếu vùng theo tên chuẩn hóa tiếng Việt. Khi vùng chưa cấu hình, giao diện có thể ghi nhận việc khách xác nhận di chuyển. Cấp mất cần tên dịch vụ hợp lệ trong danh mục nghiệp vụ hiện có trước khi bật quy tắc toàn quốc cho dịch vụ đó.

Nếu bật `CUSTOMER_CARE_AUTOMATION_ENABLED`, chấm điểm có thể tạo một công việc nội bộ rà soát vùng cho Lead mở, đã phân công, có nhu cầu và chưa bị rút quyền. Rút quyền tư vấn sẽ đóng công việc rà soát đang mở.

Thay trọng số qua cấu hình máy chủ `LeadIntelligence__ScoringWeights__Intent`, `Fit`, `Readiness`, `Contact`, `Recency`. Tổng năm trọng số phải là 100 và mô hình tùy chỉnh cần `LeadIntelligence__ScoringModelVersion` mới. Dùng nút **Xem trước** sau khi áp dụng cấu hình staging để kiểm tra điểm trước khi lưu. Lịch sử giữ phiên bản và trọng số từng lần chấm. Khi tính năng bật, tiến trình cập nhật điểm tương tác gần mỗi giờ, tối đa 200 Lead mở mỗi lượt. Quản trị viên có thể gọi API `POST /api/lead-intelligence/refresh-recency` với CSRF để cập nhật cùng quy tắc.
