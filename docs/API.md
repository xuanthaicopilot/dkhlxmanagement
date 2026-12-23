# API and integrations

## API V3

Mọi tuyến dưới `/api/v3` dùng cookie Identity. Các yêu cầu ghi cần `X-CSRF-TOKEN`; bật cờ chung và cờ module tương ứng trên schema 8. Dữ liệu có phạm vi theo vai trò và bản ghi.

| Tuyến | Công dụng |
|---|---|
| `GET /api/v3/features` | Các module đang bật và phù hợp với tài khoản |
| `GET /api/v3/students`, `GET /api/v3/students/{contactId}` | Tìm Contact đã có nhu cầu hoặc ghi danh trong phạm vi |
| `GET /api/v3/students/{contactId}/timeline?source=Live&sessionId=7` | Lịch sử theo phiên. Dùng `next` làm `cursor` trang tiếp |
| `GET /api/v3/live-review`, `POST /api/v3/live-review/{eventId}/link` | Admin xem bình luận đang chờ phân loại và liên kết Lead cùng Contact theo căn cứ |
| `GET/POST /api/v3/document-templates` | Đọc hoặc công bố checklist theo hiệu lực |
| `GET /api/v3/enrollments/{id}/documents`, `PUT .../documents/{docId}` | Trạng thái checklist và xác minh dạng metadata, có kiểm tra `version` |
| `/api/v3/partners/{id}/sites`, `.../agreements` | Điểm phục vụ và thỏa thuận có hiệu lực |
| `PUT /api/v3/courses/{id}/intake`, `/api/v3/courses/{id}/waitlist` | Khung nhận hồ sơ và hàng chờ |
| `PUT /api/v3/enrollments/{id}/course`, `GET/POST .../progress` | Xếp lớp và ghi nhận tiến độ |
| `GET/POST /api/v3/workflows`, `PUT /api/v3/workflows/{id}/publish` | Tạo nháp và công bố lộ trình |
| `PUT /api/v3/enrollments/{id}/steps/{stepId}` | Xử lý bước theo điều kiện, vai trò và bằng chứng |
| `GET /api/v3/enrollments/{id}/receivable`, `/api/v3/finance/prices`, `.../settlements` | Công nợ, bảng giá và đối soát theo giao dịch nguồn |
| `/api/v3/exam-events`, `/api/v3/exam-attempts/{id}/result` | Đợt thi, đăng ký và xác minh kết quả |
| `GET /api/v3/reports/cohort?from=2026-12-01&to=2027-01-01`, `POST .../cohort/export` | Tổng hợp và xuất theo khoảng nửa mở giờ Việt Nam |

Lỗi xác thực trả `401`, sai vai trò hoặc sai phạm vi trả `403` hoặc `404`, điều kiện không hợp lệ trả `400`, phiên bản cũ hoặc xung đột trả `409`. Các trường `evidenceRef`, `policyRef` và `reasonRef` nhận mã tham chiếu nội bộ như `HS:QA-001`. [Bảng quyền](v3/SECURITY-REVIEW.md)

All staff and portal routes use ASP.NET Identity cookie plus `X-CSRF-TOKEN` for mutations. Fetch token from authenticated page `data-csrf`. Roles and record scope enforced server-side. No general public search or student API without auth.

## Main endpoints

| Path under /api | Purpose |
|---|---|
| GET /me, /meta | identity and enum data |
| GET/POST /leads; GET/PUT /leads/{id} | leads, pagination, update version |
| GET /contacts; GET/PUT /contacts/{id}; POST /contacts/check-identity | danh sách theo phạm vi, Admin xem/sửa hồ sơ gốc và kiểm tra trùng CCCD khi đã đặt khóa |
| GET/POST /enrollments; GET/PUT /enrollments/{id} | enrollments |
| PUT /enrollments/{id}/steps/{stepId} | step status/due/notes and concurrency |
| POST/PUT /enrollments/{id}/documents[/{docId}] | checklist, no uploads |
| GET/POST/PUT /partners, /courses, /sessions | catalogs and schedule by permission |
| GET/POST /templates | immutable template versioning |
| GET/POST /activities; PUT /activities/{id} | follow-up/task log |
| GET /finance; GET /finance/{id}; PUT /finance/{id}/fees; POST /finance/payments | Admin/Tài chính, tổng hợp trên tập đã lọc, hạn thu và giao dịch |
| GET /finance/partners, /finance/reconciliation | đối tác dùng trong bộ lọc và tổng thu/hoàn theo ngày giao dịch, phương thức |
| GET /portal/enrollments[/{id}] | student or partner scoped |
| PUT /portal/enrollments/{id}/handover, /steps/{stepId} | partner scoped updates |
| GET/POST /admin/users; PUT /admin/users/{id}; POST /admin/users/{id}/disable, /enable, /reset-password | account admin |
| GET /dashboard?leadPeriod=all\|month\|week\|today | Tổng quan theo phạm vi nhân viên. Kỳ lọc nhóm trạng thái theo ngày tạo Lead (giờ Việt Nam, tuần bắt đầu thứ Hai), không thay đổi thẻ KPI tháng. |
| GET /admin/audit, /admin/backups/status | Nhật ký và trạng thái sao lưu dành cho Admin |
| POST /reports/import-leads | admin, dryRun true then false |
| POST /reports/leads.csv, /reports/enrollments.csv, /finance/payments.csv | xuất CSV, bắt buộc `reason` trong JSON và ghi nhật ký xuất |
| GET /calendar/export.ics; POST /calendar/publish | calendar |

Use current `version` GUID from GET when modifying concurrent records. HTTP 400 business validation, 401 auth, 403 role, 404 scope/missing, 409 conflict. Reload on conflicts. Money integer VND; UTC ISO date input, UI shows Vietnam UTC+7.

Với hồ sơ đồng ý xử lý dữ liệu, yêu cầu nhập `consentEvidence`, `consentChannel` và `consentAt`.
API thu hoặc hoàn tiền mới yêu cầu `method` là `Cash` hoặc `Bank`. Bộ lọc ngày của `/finance`
áp dụng theo ngày ghi danh và công nợ tính đến hiện tại. `/finance/reconciliation` và CSV giao dịch
dùng ngày hạch toán theo giờ Việt Nam.

## WordPress intake

Endpoint `POST /api/intake/leads`, disabled without a 32+ character token and valid owner username. Use HTTPS server-to-server only. Generate high entropy token, store in WordPress server-side secret/config, set `INTAKE_TOKEN` on manager. Do not embed in a form/page, browser JS, public REST responses, or logs. Current manager does not change or install any WordPress code. Integrate only after local QA and form-level permission/consent review.

Example body (synthetic):

```json
{"externalId":"wp-form-unique-uuid","name":"QA Test","phone":"0900000015","service":"A1","source":"Website","campaign":"utm_source=test","consent":true,"consentEvidence":"Notice v1, form checkbox, synthetic QA"}
```

HTTP header `Authorization: Bearer <server-secret>`. Retry with same stable externalId; duplicate returns accepted without creating another record. Do not treat `accepted` as enrollment confirmation. Use durable sender-side retry with backoff and no PII in logs. Intake requires consent evidence; existing matching contact consent is not silently overwritten. 30 requests/min/IP sample rate limit. Proxy/IP trust and actual anti-spam should be validated. Public form security, retention, audit, matching shared phones, and ownership assignment need site-specific integration.

## Google Calendar

ICS export works without external credentials if app works. Optional `publish` is admin-initiated one-way upsert of active tasks and course sessions, only generic titles with internal IDs. No names/phones/notes. OAuth setup requires approved Google account/calendar, OAuth client and refresh token with authorized calendar event scope, calendar ID, stable unique instance ID per environment. Fill `.env` fields; test on a dedicated calendar only. Refresh token is a secret. Do not use production calendar during QA. No automatic event deletion, no event import/two-way sync. Live OAuth not tested. Use ICS fallback if disabled. Do not include personal data in calendar event titles.

## Công việc, lịch sử giao CTV và quy công thử

| Đường dẫn | Quy tắc |
|---|---|
| `GET /activities?queue=today\|overdue\|closing\|unassigned\|waiting` | Danh sách theo quyền và người xử lý. Hàng `unassigned` dành cho quản trị. Kết quả có người tạo, xử lý, thực hiện, chốt và dấu thời gian. |
| `POST /activities` | Tạo việc độc lập hoặc gắn một hồ sơ; có thể đề xuất hoặc giao người xử lý phù hợp. Loại `Appointment` cần giờ hẹn. |
| `POST /activities/{id}/action` | Gửi phiên bản và thao tác `Complete`, `Reschedule`, `Wait`, `Resume`, `Assign`, `Reopen` hoặc `Cancel`. Hẹn có kết quả xác nhận và giờ thực tế. Dời lịch lưu cuộc hẹn kế tiếp. |
| `GET /activities/{id}/history` | Trả các mốc thay đổi cho người có quyền trên việc. |
| `GET /assignments/unassigned` | Hồ sơ mở có CTV thiếu hoặc đã vô hiệu hóa, chỉ quản trị. |
| `GET /assignments/Lead/{id}`, `GET /assignments/Enrollment/{id}` | Quản trị xem danh sách việc sẽ chuyển, việc giữ người xử lý và lịch sử. |
| `POST /assignments/{scope}/{id}` | Quản trị xác nhận phiên bản hồ sơ và danh sách `items` gồm `id` và `version`, cùng `ownerId` mới và lý do. Xung đột trả 409. |
| `GET /reports/attribution` | Quản trị/tài chính xem kê thử theo `from`, `to`, `page`, `size`; trả nguồn, sự kiện, lần phân công và sổ thu/hoàn gắn với hồ sơ. |

Tất cả thao tác ghi tiếp tục sử dụng cookie Identity và antiforgery. Xem
[quy tắc dùng thử](BA-OPERATIONS.md) để đối chiếu phạm vi vai trò và mốc thời gian.

## DKHLX V2.2

### API cho ứng dụng tích hợp

| Phương thức và đường dẫn | Scope và hành vi |
|---|---|
| POST /api/intake/live/sessions | live.events.write. Mở hoặc lấy phiên theo Room ID và thời điểm bắt đầu. |
| POST /api/intake/live/interactions/batch | live.events.write. Nhận tối đa 100 sự kiện trong mỗi lô. Trả accepted, duplicates và ignored khi lô có sự kiện ngoài bình luận. |
| POST /api/intake/live/sessions/{id}/end | live.events.write. Nhận endedAt, bảo toàn sự kiện đến trễ có timestamp trong phiên. |
| POST /api/intake/live/sessions/{id}/gaps | live.events.write. Nhận externalId, startedAt và endedAt của gián đoạn đã quan sát được. |
| POST /api/intake/messaging/events | messaging.events.write. Chỉ nhận vào hội thoại đã liên kết thủ công bằng bằng chứng. |
| GET /api/intake/status | integration.status.read. Kiểm tra credential và phạm vi kênh. |

Dùng HTTPS, Authorization Bearer với chuỗi nhận từ Integration Center và X-Request-Time là Unix seconds. Cửa sổ 300 giây theo đồng hồ máy chủ. Intake giới hạn 180 yêu cầu/phút/IP và thân HTTP tối đa 1 MiB. Credential giới hạn theo kênh và không dùng cookie nhân viên. Khóa phiên, sự kiện, gián đoạn và tin nhắn bảo vệ nghiệp vụ khi phát lại. Cùng khóa với dữ liệu thay đổi trả 409. Header thời gian là kiểm tra độ mới của yêu cầu đã xác thực bằng HTTPS, chưa có chữ ký webhook của nhà cung cấp.

Ví dụ một lô cho Sandbox local

```json
{"sessionId":1,"events":[{"sourceEventId":"sample-01","externalUserId":"9876543210123456789","username":"qa_user","displayName":"Khách thử","kind":"Comment","content":"Học bằng A1 bao nhiêu tiền?","occurredAt":"2026-12-06T09:30:00Z","origin":"QA"}]}
```

Tạo phiên trước bằng externalRoomId và startedAt. Dùng mốc UTC thật của phiên và payload đã được phép trong ApprovedImport, với origin Authorized. Chỉ Comment được lưu trong luồng LIVE. Các sự kiện Follow, Share, Like, Gift và Join được bỏ qua, kể cả khi gửi chung lô với bình luận. API tin đến nhận externalConversationId, provider, externalMessageId, content, occurredAt và origin. TikTok LIVE ID và ID hội thoại thuộc các phạm vi riêng.

### Giao diện nhân viên

- `DELETE /api/live/channels/{id}` dành cho Admin. Lệnh ngắt luồng trực tiếp, thu hồi credential của kênh và ẩn kênh khỏi danh sách quản lý. Phiên, bình luận và Lead cũ vẫn giữ liên kết với kênh. Kết nối lại bằng username sẽ dùng lại hồ sơ kênh và credential đã thu hồi cần được cấp mới.

- Quản trị quản lý /api/live/channels, /api/live/sessions, /api/live/analytics, /api/live/import, /api/live/identities, /api/integrations/status, /api/integrations/clients và /api/automations. Kết quả cấp/đổi credential là lần duy nhất trả khóa gốc.
- Tư vấn viên có quyền Lead mới truy cập /api/leads/{id}/care, /api/leads/{id}/interactions và /api/conversations. Timeline Contact lọc theo quyền trên từng Lead. Danh sách phiên LIVE toàn kênh dành cho Admin.
- /api/leads hỗ trợ các bộ lọc phone, permission, provider, grade, consulted, messaging, returning, service, source, area, session, owner, from, to, enrolled và sort. /api/leads/bulk-tasks xác thực phiên bản và xử lý toàn lô trong giao dịch.
- Hộp thư có draft, approve, trạng thái đọc/tiếp quản và xác minh điện thoại bằng chứng. /api/conversations/{id}/messages/send trả 503 cho người được phép mở hội thoại khi adapter gửi đang tắt.
- Staff API mutations vẫn cần cookie, vai trò, quyền hồ sơ và X-CSRF-TOKEN. WordPress intake giữ yêu cầu consent và credential riêng.

### Kiểm tra kênh cho launcher theo username

GET /api/intake/live/channel dùng cùng credential live.events.write và header thời gian như các endpoint LIVE khác. Chỉ trả id và username của kênh gắn với credential còn hiệu lực. Launcher so sánh username trước khi kết nối nguồn LIVE để tránh dùng credential của kênh khác.

## Nghiệp vụ đào tạo

| Nhóm API dưới `/api` | Quyền và chức năng |
|---|---|
| `/instructors`, `/sessions/{id}/attendance`, `/sessions/{id}/attendance-code` | Admin/Điều phối quản lý giáo viên, chấm buổi học và tạo mã ngắn hạn. |
| `POST /portal/attendance` | Học viên đã xác thực và có đúng một ghi danh đang học của lớp. Mã chỉ có hiệu lực đến tối đa 10 phút. |
| `/exam-rounds`, `/exam-rounds/{id}/attempts`, `/exam-attempts/{id}`, `PUT /enrollments/{id}/license` | Admin/Điều phối quản lý thi, thi lại và bàn giao theo quyền dữ liệu. |
| `/enrollments/{id}/documents/standard`, `/enrollments/{id}/training`, `/enrollments/{id}/leave` | Nhân viên trong phạm vi hồ sơ quản lý giấy tờ, xem đào tạo và bảo lưu. Lớp chọn lúc ghi danh là lớp dự kiến. |
| `/pricing`, `/pricing/quotes`, `/finance/{id}/details`, `/finance/{id}/installments` | Admin/Tài chính quản lý giá và chia đợt. Tư vấn/Điều phối được xem giá báo áp dụng. |
| `/notices/{scope}/{id}`, `/notices/{scope}/{id}/permission`, `POST /notices`, `/notices/{id}/send` | Nhân viên xem, lưu quyền theo kênh và soạn theo phạm vi. Admin gửi khi đã cấu hình cổng. |
| `/reports/funnel`, `/reports/live-finance`, `/reports/live-finance/{id}` | Admin/Tài chính xem báo cáo và nhập chi phí phiên LIVE. |
| `GET /reports/revenue` | Admin/Tài chính. `from,to` (VN, tính cả hai ngày, tối đa 366 ngày), `bucket=day/week/month`, `owner` (`unassigned` nếu chưa gán), `service`, `source`. |
| `POST /reports/revenue.csv`, `POST /reports/revenue.xlsx` | Cùng quyền, có CSRF và audit. Nội dung `{"filter":{"from":"2026-12-01","to":"2026-12-31","bucket":"month"},"reason":"Đối soát"}`. Trả các nhóm tổng hợp, không xuất thông tin học viên. |
| `/office-automation`, `/office-automation/run` | Admin thử điều kiện hoặc tạo việc, xem lịch sử. |
| `/search`, `/admin/audit` | Tìm hồ sơ theo quyền. Admin lọc nhật ký theo ngày, hành động và đối tượng. |

Thu/hoàn phí thi lại dùng `ExamReceipt`/`ExamRefund`, có `examAttemptId` của đúng ghi danh.
Các đợt học phí có ngày tăng dần, tổng bằng học phí thỏa thuận. Hệ thống phân bổ số thu ròng theo thứ tự
đến hạn. Các bộ lọc `partnerId`, `service`, `docs` và `sort` của danh sách học viên chạy trước phân trang.

### Vòng đời tài khoản (Admin)

- `PUT /admin/users/{id}` nhận `displayName`, `role`, `contactId` (Student) hoặc `partnerId` (Partner), và `version` trả từ danh sách tài khoản. Trả 409 khi bản ghi thay đổi kể từ lúc mở form. Giữ nguyên ID, tên đăng nhập, mật khẩu, trạng thái vô hiệu hóa và các liên kết nghiệp vụ như người phụ trách. Student/Partner bắt buộc có liên kết hợp lệ; các liên kết cổng không còn phù hợp được xóa khỏi tài khoản.
- Đổi vai trò/liên kết hoặc thay đổi trạng thái sẽ thu hồi phiên đăng nhập cũ. Admin không thể tự hạ quyền hoặc vô hiệu hóa. Nhật ký ghi người thực hiện và vai trò/liên kết trước–sau; không ghi mật khẩu.
- Không xóa cứng tài khoản hay tái sử dụng username cho người khác. Bản ghi vô hiệu hóa vẫn hiện trong bộ lọc quản trị và có thể kích hoạt lại. Tạo trùng username trả 409 với cách xử lý.

### Cách đọc báo cáo doanh thu

- **Kết quả theo ngày ghi danh:** lấy ghi danh tạo trong kỳ, tiền đến hết kỳ (tính cả thu trước ghi danh nếu có trên sổ); thỏa thuận, giá gốc, người phụ trách và trạng thái hiện tại, không tái hiện lịch sử các trường không có snapshot. Điều chỉnh phải thu chỉ tính đến cuối kỳ. Phải thu/còn phải thu là học phí; hồ sơ hủy không phát sinh phải thu; tiền thu/hoàn thực tế và chi phí đã biết của hồ sơ hủy vẫn được tính. Công nợ sàn 0 theo từng hồ sơ, không lấy dư hồ sơ này bù hồ sơ khác.
- **Dòng tiền theo ngày giao dịch:** thu/hoàn thực tế trong kỳ, kể cả ghi danh cũ. Người phụ trách hiện tại theo hồ sơ; người ghi theo sổ giao dịch (`CreatedBy`), không ghi đè lịch sử hoặc suy đoán khi thiếu. Tiền bên đối tác dựa trên đối soát học phí, tách khỏi tiền ròng DKHLX.
- **Lợi nhuận quản trị tạm tính:** thu ròng DKHLX trừ giá gốc và khoản chi phí khám/tra cứu/điều chỉnh đã xác nhận trên thỏa thuận. Giá gốc đọc từ `EnrollmentDeal.ServiceCost` nếu có, dự phòng `Enrollment.BaseCostAgreed`. Thiếu giá gốc hoặc chi phí phát sinh của nhóm thì lợi nhuận nhóm là `null`, khác với lợi nhuận 0. Không tự phân bổ chi phí chung/LIVE, không dùng làm báo cáo thuế hoặc báo cáo lợi nhuận kế toán.

### Chính sách thu học phí theo dịch vụ

- Hạng B (tự động/số sàn) và C1 được lập kế hoạch chia đợt và ghi nhận khoản thu học phí từng phần. Các dịch vụ khác chỉ ghi nhận khoản thu học phí mới bằng **toàn bộ số còn phải thu** sau điều chỉnh, trừ thu ròng đã ghi. Có thể tất toán phần còn lại của hồ sơ từng đóng một phần; hoàn tiền, phí giới thiệu và phí thi lại không đổi.
- Kế hoạch cũ của dịch vụ không chia đợt vẫn được đọc để đối chiếu, không sửa, thay thế hay xóa qua API lập kế hoạch. Không thay đổi giao dịch và lịch cũ khi nâng cấp.
- `GET /finance/{id}/tuition-receipt-options` trả `allowsInstallments` và `outstanding`. CTV chỉ tra hồ sơ được phân công; Admin/Tài chính giữ phạm vi hồ sơ hiện có.
- Hồ sơ mới thuộc nhóm thu đủ trước khi xử lý mà chỉ có số tiền mặc định 0, chưa chốt giá, phải qua bước chốt phí. Giá miễn phí đã chốt vẫn hợp lệ; không gắn nhãn lại các hồ sơ cũ.

### Lý do không thể đưa hồ sơ vào thùng rác

`GET /leads/{id}`, `GET /enrollments/{id}` và từng mục của `GET /activities` có cờ `canArchive` phản ánh điều kiện hiện hành. Với Admin, nếu hồ sơ bị bảo vệ thì `archiveBlock` chứa mã và nội dung lý do; cùng điều kiện được kiểm tra lại khi bấm xóa. CTV vẫn chỉ có quyền trên hồ sơ mình tạo và còn trong phạm vi được phép, không nhận chi tiết chặn xóa dành cho Admin. Xóa hợp lệ là đưa vào thùng rác và có thể khôi phục, không xóa vĩnh viễn. Hướng dẫn trạng thái, chốt kết quả và đối soát không tự thay đổi dữ liệu; sổ giao dịch vẫn chỉ ghi thêm.
