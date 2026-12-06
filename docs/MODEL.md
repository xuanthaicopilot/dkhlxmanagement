# Model and access policy

Contacts 1:N Leads; Contacts 1:N Enrollments; Lead 0:1 Enrollment (unique LeadId); Partner 1:N Courses; Course 1:N Sessions and Enrollments. Enrollment N:1 versioned JourneyTemplate; its StudentSteps are snapshots of TemplateSteps. Enrollment 1:N DocumentChecks, Payments, Activities. Lead 1:N Activities; activity may also stand alone, but not simultaneously Lead and Enrollment. Users map to roles and optional portal contact/partner. Audit log holds actor/action/entity/id/time, not full PII snapshots.

| Role | Scope |
|---|---|
| Admin | all staff data, configuration, accounts, audit, finance, export/import |
| Advisor | assigned leads and enrollments, visible contacts; read catalogs, no finance |
| Coordinator | assigned enrollments and visible contacts; class/session management, no finance |
| Finance | finance and limited enrollment/partner display fields; no lead, contact CRUD or audit |
| Student | enrollments of linked ContactId, steps, checklist, class sessions, own tuition only |
| Partner | linked active PartnerId, consent still active, handover Sent/Accepted; confirmation and accepted active journey updates; no referral or internal notes |

Design choices: no hard delete endpoints; closed enrollment restricts ordinary updates, admin can reopen. A phone is indexed but not unique; shared numbers require explicit admin acknowledgement. Use contact selection to create more leads. Payment ledger uses receipt/refund, prevents exceeding agreed total/refunding more than recipient net, GUID operation idempotency, no edit/delete. Do not treat accounting values as verified bank balances. Course counts all non-cancelled enrollments including completed. Template versions immutable, older steps retained. Progress = Done or Skipped / total steps, not statutory training-hour percentage.

Known next steps: full change-diff audit, retention/deletion/anonymization workflow, field-level access review, MFA/SSO, automated reminders, bank webhook reconciliation, richer financial reports by period/partner, migration baseline, staff handoff of task ownership and scoped catalog permissions, real load tests. Internal staff have read access to catalogs and course schedule; restrict if required. Consent evidence currently a timestamp + text, not legally sufficient on its own. No sensitive documents or student images are stored by design.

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
