# Model and access policy

V3 dùng Contact, Lead, Enrollment, Payment và Identity hiện có. SQLite schema 8 lưu thêm danh mục, snapshot và lịch sử kiểm chứng theo từng bản ghi. [Từ điển bảng và quyết định](v3/DECISIONS.md) · [Quyền theo vai trò](v3/SECURITY-REVIEW.md)

Contacts 1:N Leads; Contacts 1:N Enrollments; Lead 0:1 Enrollment (unique LeadId); Partner 1:N Courses; Course 1:N Sessions and Enrollments. Enrollment N:1 versioned JourneyTemplate; its StudentSteps are snapshots of TemplateSteps. Enrollment 1:N DocumentChecks, Payments, Activities. Lead 1:N Activities; activity may also stand alone, but not simultaneously Lead and Enrollment. Users map to roles and optional portal contact/partner. Audit log holds actor/action/entity/id/time, not full PII snapshots.

| Vai trò | Dữ liệu và quyền thao tác |
|---|---|
| Admin · Quản trị | Xem và quản lý dữ liệu nhân viên, hồ sơ, tài khoản, đối tác và danh mục. Xem SĐT đầy đủ, đối chiếu CCCD, nhập/xuất dữ liệu, quản lý tài chính và xem nhật ký, sao lưu. |
| Advisor · Tư vấn/CTV | Làm việc với Lead và học viên được giao, xem danh mục. SĐT được che trong danh sách, mở chi tiết Lead được giao để liên hệ. |
| Coordinator · Điều phối | Theo dõi hồ sơ ghi danh được giao, cập nhật lớp và lịch đào tạo. SĐT được che trong danh sách và chi tiết ghi danh. |
| Finance · Tài chính | Xem tên và thông tin ghi danh phục vụ thu phí. Quản lý thỏa thuận, ghi nhận thu/hoàn, đối soát quỹ và xuất sổ giao dịch. |
| Student · Học viên | Xem hồ sơ cá nhân được liên kết, lộ trình, giấy tờ, lịch lớp và học phí của mình. |
| Partner · Đối tác | Xem hồ sơ do đúng đơn vị tiếp nhận, đã bàn giao và còn đồng ý chia sẻ. Có quyền xác nhận tiếp nhận, cập nhật các bước đang thực hiện trong phạm vi hồ sơ. |

CSV Lead và học viên dành cho Admin. CSV giao dịch dành cho Admin và Finance. Mỗi lần xuất CSV
đều yêu cầu lý do và ghi tài khoản, thời điểm, loại dữ liệu và số dòng vào nhật ký. Kiểm tra trùng
CCCD của Admin dùng mã đối chiếu có khóa. Nhân viên có thể chọn lại hồ sơ trong phạm vi được cấp
khi phát hiện trùng, và Admin có thể xác nhận ngoại lệ cho hai người dùng chung số.

### Phân quyền đào tạo và nhắc khách

| Nghiệp vụ | Quyền |
|---|---|
| Tạo giáo viên, lập lịch, xem danh sách lớp và chấm giờ | Admin, Điều phối. Tư vấn được xem lịch lớp gắn với hồ sơ phụ trách. |
| Đăng ký thi, ghi kết quả và bàn giao bằng | Admin hoặc Điều phối trong phạm vi hồ sơ. Admin được sửa mốc đã ký nhận. |
| Checklist, bảo lưu, lộ trình | Admin, Tư vấn hoặc Điều phối theo quyền hồ sơ. Học viên và đối tác được cấp quyền chỉ thấy phần thông tin bàn giao tương ứng. |
| Chia đợt học phí, đặt giá gốc và mức riêng CTV, phí thi lại | Admin/Tài chính. Tư vấn thấy giá mặc định hoặc giá riêng của mình. Giá gốc được chốt lúc lập hồ sơ khi có bảng giá. |
| Nhắc khách bằng mẫu | Nhân viên được quyền trên hồ sơ lưu căn cứ tư vấn theo kênh và soạn nháp. Admin xác nhận chuyển bản nháp đến cổng gửi đã cấu hình. |
| Phễu, chi phí LIVE và nhật ký nhắc việc | Admin/Tài chính xem báo cáo tiền. Admin chạy thử, lập công việc và xem nhật ký nhắc việc. |

Số giờ học là số phút thực tế đã xác nhận, chia theo lý thuyết và thực hành.
Mã QR ghi nhận có mặt cho tài khoản học viên đã liên kết. Nhân viên chốt phút học sau buổi.
Checklist mặc định gồm CCCD, giấy khám sức khỏe và ảnh. Bằng hiện có là bắt buộc khi nâng hạng.
Các mục giấy tờ chỉ lưu trạng thái. Phần lưu scan cần chính sách truy cập tệp, mã hóa và thời hạn xóa riêng.

Đối soát CTV vẫn dựa trên sổ giao dịch và lịch sử phân công. Mức giá báo CTV là mức báo giá
dịch vụ. Lịch trả hoa hồng CTV cần căn cứ thoả thuận của từng đơn vị.

Design choices: no hard delete endpoints; closed enrollment restricts ordinary updates, admin can reopen. A phone is indexed but not unique; shared numbers require explicit admin acknowledgement. Use contact selection to create more leads. Payment ledger uses receipt/refund, prevents exceeding agreed total/refunding more than recipient net, GUID operation idempotency, no edit/delete. Do not treat accounting values as verified bank balances. Course counts all non-cancelled enrollments including completed. Template versions immutable, older steps retained. Progress = Done or Skipped / total steps, not statutory training-hour percentage.

Các hạng mục còn lại gồm xem thay đổi trước/sau, quy trình lưu giữ và ẩn danh, MFA/SSO, nhắc lịch,
đối soát qua webhook ngân hàng và kiểm thử tải. Ghi nhận đồng ý của nhân viên gồm thời điểm, kênh và
căn cứ. Hồ sơ lịch sử phải có thời điểm và căn cứ để hiển thị cho đối tác. Hệ thống lưu trạng thái
checklist giấy tờ.

## Bổ sung nghiệp vụ schema 3

`AssignmentChange` lưu mốc chuyển CTV của Lead hoặc Enrollment. Hoạt động
`Activity` vẫn dùng `OwnerId` cho người được giao và bổ sung người tạo, thực hiện,
chốt, giờ gốc/hiện hành, giờ thực tế, giờ rà soát và liên kết lịch hẹn trước.
`ActivityChange` ghi vết các lần đổi hạn, trạng thái và người xử lý.
`AttributionEvent` giữ lần giao CTV liên quan, nguồn giới thiệu và vai trò của
từng người tại thời điểm nghiệp vụ. Đối soát thử đọc từ sổ `Payment` hiện có.

CTV dùng vai trò Advisor và chỉ thấy công việc thuộc phạm vi. Điều phối có thể xử
lý công việc chuyên trách được giao và tài chính có hàng việc thu/hoàn riêng.
Quản trị có hàng hồ sơ cần bàn giao. Migration ghi phân công hiện hành tại mốc
nâng cấp và giữ trống các giá trị lịch sử thiếu bằng chứng.

## Cấu trúc schema 4

```mermaid
erDiagram
    Contact ||--o{ Lead : has
    Contact ||--o{ SocialIdentity : identifies
    Contact ||--o{ ContactPermission : permits
    Contact ||--o{ Conversation : participates
    Lead ||--o{ Conversation : tracks
    Lead ||--o{ Activity : schedules
    Lead ||--o| Enrollment : converts
    Enrollment ||--o{ Payment : records
    LiveChannel ||--o{ LiveSession : runs
    LiveChannel ||--o{ IntegrationClient : restricts
    LiveChannel ||--o{ Conversation : scopes
    LiveSession ||--o{ LiveGap : records
    LiveSession ||--o{ LiveInteraction : receives
    IntegrationClient ||--o{ LiveInteraction : ingests
    SocialIdentity o|--o{ LiveInteraction : identifies
    Contact o|--o{ LiveInteraction : links
    Lead o|--o{ LiveInteraction : relates
    Conversation ||--o{ Message : contains
    FollowUpRule ||--o{ FollowUpExecution : triggers
    Lead ||--o{ FollowUpExecution : follows
    Contact ||--o{ CareChange : records
```

Một LiveInteraction lưu nội dung gốc và trạng thái hàng đợi. Khoá theo phiên và SourceEventId, lưu lại ID dạng chuỗi. Khóa SocialIdentity gồm nhà cung cấp, phạm vi nguồn và ID người dùng. Hai phiên cùng kênh dùng một phạm vi. Liên kết sang Contact đã có cần bằng chứng xác minh. Lead và Contact có thời điểm tương tác gần nhất. Điểm và quy tắc phân loại được lưu riêng với nội dung khách.

ContactPermission chia kênh và mục đích. Thay đổi quyền tạo CareChange. Tin nhắn nháp lưu trong Messages và lưu trạng thái chờ duyệt hoặc đã duyệt. Thu hồi quyền tư vấn hủy nháp trên kênh, tạm dừng hội thoại và hủy các lượt thực thi đang chờ duyệt. SQLite LiveSettings ghi chế độ dữ liệu đã chọn cho database.
