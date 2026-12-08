# Quyết định kỹ thuật V3.0

## Schema mở rộng

SQLite schema 7 là nguồn thực tế đã quan sát. Schema 8 lấy cấu trúc bổ sung từ cùng mô hình EF Core dùng để tạo CSDL mới. Lệnh migration tạo những đối tượng có bảng đích bắt đầu bằng `V3`, sau đó kiểm tra nguyên vẹn nội dung và cấu trúc V2 trước khi đổi phiên bản. Dùng `inspect-schema` để lưu DDL, tên index và kết quả toàn vẹn từ fixture ngoại tuyến. So sánh DDL bản mới và bản nâng cấp trong `tests/v3_migration.py`.

| Nhóm bảng | Trách nhiệm |
|---|---|
| `V3Services`, `V3SchemaHistory`, `V3Audit` | Mã danh mục, dấu vân tay schema, nhật ký tối thiểu theo người thực hiện và trace |
| `V3DocumentTemplates`, `V3DocumentStates` | Mẫu có hiệu lực và metadata theo DocumentCheck. LegacyRecorded biểu thị cờ Complete từng được ghi |
| `V3PartnerRoles`, `V3PartnerSites`, `V3Agreements`, `V3Handovers` | Vai trò và cơ sở của Partner, lịch sử thỏa thuận và bàn giao |
| `V3CoursePolicies`, `V3CourseWaitlist`, `V3CourseMoves` | Khung tiếp nhận, hàng chờ, lịch sử xếp lớp |
| `V3Journeys`, `V3StepChanges`, `V3Progress` | Chính sách dùng JourneyTemplate và StudentStep hiện có. Ghi nhận tiến độ và các lần sửa nối tiếp |
| `V3Prices`, `V3Terms`, `V3ReceivableChanges`, `V3Settlements`, `V3SettlementLines` | Giá hiệu lực, snapshot điều khoản, điều chỉnh phải thu, đối soát nguồn đã ghi |
| `V3ExamPolicies`, `V3ExamRegistrations`, `V3ExamResults`, `V3LicenseEvents` | Đợt thi, lịch sử lượt, xác minh kết quả và trạng thái GPLX |

Danh mục ánh xạ đúng 20 chuỗi dịch vụ V2. `B tự động` dùng mã `B-AUTO`, `B số sàn` dùng `B-MANUAL`. Chuỗi lịch sử khác vẫn giữ nguyên; các chính sách theo catalog chỉ áp dụng khi ánh xạ tồn tại.

## Cờ và nghiệp vụ cần duyệt

`V3__Enabled` và từng `V3__Modules__<tên>` mặc định tắt. Trên schema 8, API đọc dữ liệu V3 tiếp tục áp dụng phân quyền khi tắt cờ. Trên schema 7, ứng dụng chỉ khởi chạy khi cờ chung tắt. Tên module là `Recruitment`, `Documents`, `Operations`, `Finance`, `Exams`, `Reporting`.

Checklist và quy tắc sát hạch phải dùng mã nguồn chính sách có thật do đơn vị có thẩm quyền duyệt trước khi dùng dữ liệu thật. Phân bổ kỳ hạn hiện dùng cách hiển thị V2, theo thứ tự kỳ trên số thu ròng. Điều chỉnh phải thu lưu riêng. Nếu tổng các kỳ khác tổng phải thu sau điều chỉnh, màn hình báo lịch thu cần rà soát. Đối soát chỉ tổng hợp các giao dịch nguồn đã xác nhận. Công thức chi trả hoặc doanh thu chính thức cần quyết định nghiệp vụ riêng.
