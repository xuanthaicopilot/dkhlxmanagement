# 01 — Đặc tả nghiệp vụ V3.0 (BRD + FRD)

## 1. Mục tiêu và ranh giới

Nâng cấp hệ thống ghi danh hiện có thành ứng dụng quản lý vòng đời học viên end-to-end, từ tương tác đầu tiên tới hoàn tất dịch vụ, trên cùng codebase và database. Phục vụ văn phòng DKHLX liên kết nhiều cơ sở đào tạo; không nhận thẩm quyền đào tạo/sát hạch thay đơn vị có giấy phép. Dữ liệu Lead, toàn bộ tương tác được phép thu thập, hồ sơ học viên, tài chính và tiến độ đều tập trung tại DKHLX. Nguồn website/TikTok/nhập thủ công tiếp tục sử dụng contract cũ. 

### Phạm vi 14 nhóm (traceability)

| ID | Yêu cầu | V2 hiện có | V3 thay đổi | Nghiệm thu |
|---|---|---|---|---|
| FR-01 | Kế thừa V2.x | LIVE, lead, CTV, work, portal, finance, import/export, deployment | Baseline tests, cờ chức năng, API tương thích | QA-R01–R08 |
| FR-02 | Lead & Interaction | Contact, Lead, SocialIdentity, LiveInteraction, Conversation, Messages, CareHistory | Timeline hợp nhất, liên kết bằng chứng, bộ lọc, phân công, opt-out | QA-L01–L06 |
| FR-03 | Student 360 | Contact, Enrollment, steps, payments | Projection theo contact, nhiều hồ sơ, drill-down theo quyền | QA-S01–S03 |
| FR-04 | Hồ sơ theo dịch vụ | Service string, DocumentCheck | Service catalog, checklist có phiên bản, metadata xác minh | QA-D01–D03 |
| FR-05 | Trường/đối tác | Partner, Course, handover | Loại cơ sở, điểm phục vụ, thỏa thuận, lịch sử bàn giao | QA-P01–P04 |
| FR-06 | Giá, học phí, công nợ | TuitionAgreed, ReferralAgreed, Payment | Price snapshot, schedule/receivable, đối soát, điều chỉnh | QA-F01–F06 |
| FR-07 | Khóa, chỉ tiêu | Course, CourseSession | Intake window, waitlist, phân lớp/đổi lớp nguyên tử | QA-C01–C04 |
| FR-08 | Workflow version | JourneyTemplate, TemplateStep, StudentStep | Draft/publish, conditions, SLA, snapshot, lịch sử | QA-W01–W04 |
| FR-09 | Tiến độ | StudentStep, portal update | Mốc theo loại dịch vụ, nguồn/xác minh, lịch sử | QA-T01–T03 |
| FR-10 | Lịch hẹn & nhắc việc | Activity, Workflows, ICS/Google Calendar | Today/overdue/waiting, rule nội bộ, nhắc không trùng | QA-A01–A03 |
| FR-11 | Kỳ sát hạch, thi lại | Bước lộ trình | ExamEvent, Attempt, ComponentResult, retry | QA-E01–E04 |
| FR-12 | Dashboard & báo cáo | Dashboard, LIVE analytics, attribution | Funnel/cohort, backlog, tài chính/đối tác, xuất scope | QA-B01–B04 |
| FR-13 | Phân quyền & audit | Identity, Rules, AuditLog, Consent | Field/row scope, access log, retention, deny by default | QA-X01–X06 |
| FR-14 | Sao lưu, migration, QA | CLI backup/restore, schema 2/3/4, tests | Offline schema mới, reconcile, restore rehearsal, hồi quy | QA-M01–M06 |

## 2. Actors & use cases

Giữ các role trong `Domain/Entities.cs`: Admin, Advisor, Coordinator, Finance, Student, Partner. CTV = Advisor theo BA-OPERATIONS. Không đổi role name hay reset user cũ. Không tự cấp thêm quyền. Tạm thời 1 tổ chức vận hành; nhiều chi nhánh là metadata và phạm vi mới chỉ bật khi có mapping quyền được duyệt. Không mở tenant khác.

| Actor | Công việc chính | Dữ liệu không được xem mặc định |
|---|---|---|
| Admin | Cấu hình, trường, giá, phân công, kiểm tra audit, điều phối, báo cáo, finance theo quyền cũ | Secret/credential gốc sau khi cấp, tài liệu vượt mục đích |
| Advisor/CTV | Lead được giao, ghi danh, chăm sóc, timeline đã lọc, lịch hẹn | Lead người khác, sổ thu/hoa hồng nội bộ nếu không có quyền |
| Coordinator | Enrollment được giao, hồ sơ, checklist, khóa, lịch, tiến độ, thi | Chi tiết tiền, nội dung chat ngoài phạm vi |
| Finance | Khoản thu, hoàn, công nợ, đối soát, thông tin tối thiểu của enrollment/partner | Chat, lịch sử LIVE, tài liệu sức khỏe, quản trị Contact |
| Student | Enrollment thuộc ContactId liên kết, lịch, tiến độ, checklist, học phí của mình | Phí giới thiệu, ghi chú nội bộ, lead người khác |
| Partner | Hồ sơ đã bàn giao hợp lệ cho PartnerId của mình, xác nhận, cập nhật bước được phép | Chat, hồ sơ khác, hoa hồng/giá vốn nội bộ, dữ liệu đã thu hồi quyền |
| Integration identity | Một scope/kênh đã duyệt, intake/queue/status phù hợp | UI quản trị, truy vấn toàn bộ khách hàng |

Áp dụng giao quyền theo API, không dựa vào menu. Một người có nhiều lead với owner khác nhau; Student 360 phải lọc theo từng lead/enrollment/activity; một contact có quyền xem không đồng nghĩa quyền xem tất cả hồ sơ liên quan. Quyền thay thế giữa các vai trò chỉ do Admin duyệt và audit.

## 3. Quy trình end-to-end và trạng thái

```mermaid
flowchart TD
  I[Website / LIVE / nhập tay đã được phép] --> L[Contact + Lead + Interaction]
  L --> Q[Tư vấn / báo giá / hẹn]
  Q --> V{Đủ điều kiện ghi danh?}
  V -->|Chưa| F[Chăm sóc / chờ / mất lead]
  V -->|Có| E[Enrollment + snapshot giá + workflow]
  E --> D[Checklist hồ sơ]
  D --> H[Đối tác tiếp nhận có căn cứ]
  H --> C[Khóa học / lịch / chỉ tiêu]
  C --> T[Theo dõi các bước học]
  T --> G[Trường xác nhận kết quả đào tạo]
  G --> X[Kỳ sát hạch / attempt]
  X -->|Chưa đạt hoặc vắng| R[Học bổ sung / đăng ký lại]
  R --> X
  X -->|Đạt, xác minh| O[Theo dõi GPLX / kết thúc]
  E --> P[Thu / hoàn / công nợ]
  P --> O
```

Luồng trên là ví dụ dịch vụ học bằng. Cấp đổi/cấp lại, xe nâng, bổ túc hoặc nâng hạng có template riêng; không ép bước sát hạch hoặc học đủ DAT cho mọi dịch vụ. Học phí và công nợ chạy song song; chỉ được dùng để chặn bước nếu chính sách hợp pháp đã duyệt, không suy diễn kết quả đào tạo từ tình trạng tiền.

| Đối tượng | State giữ nguyên / mở rộng | Quy tắc |
|---|---|---|
| Lead | New, Consulting, Quoted, Appointment, OnHold, Lost, Converted | Lead Converted chỉ do ghi danh thành công; không quay lại New để tạo enrollment thứ hai; mở nhu cầu mới bằng Lead khác |
| Enrollment | Pending, Active, Completed, Cancelled | Trạng thái chính giữ nguyên; substage tách từ journey/checklist/handover/exam; không thêm enum làm hỏng client cũ |
| Handover | NotSent, Sent, Accepted, Rejected theo V2 | Chỉ share có căn cứ; thu hồi/hủy/đổi partner làm mất quyền; resend theo sự kiện mới, không ghi đè lịch sử |
| StudentStep | Giữ enum V2; Pending, InProgress, Done, Blocked, Skipped theo kiểm tra source | Done cần actor/source/evidence tương ứng; Skipped chỉ nếu được phép + lý do, bước bắt buộc không bỏ qua tùy tiện |
| DocumentCheck | Complete cũ; trạng thái mở rộng Missing/Received/Verified/Rejected/Expired/NotApplicable | Complete là projection tương thích, mapping có quy tắc; không xác nhận đã kiểm giấy nếu chỉ có flag cũ |
| Course | Active flag cũ; trạng thái mở rộng Draft/Open/Full/Closed/Cancelled | Full là kết quả capacity; cấm nhận/xếp mới vào khóa khóa/hủy; không xóa lịch sử |
| Activity | Open/Waiting/... theo Workflows cũ; appointment outcome tách | Đã gặp khác hoàn thành công việc; dời lịch giữ lịch sử; Waiting cần hạn review |
| ExamAttempt | Planned/Registered/Attended/Absent/Cancelled, Outcome Unknown/Passed/Failed | Kết quả chỉ từ nguồn có xác minh; lần sau là row mới; không suy ra toàn bộ nội dung đậu từ một thành phần |

## 4. Đặc tả chức năng chi tiết

### FR-01 — Không phá V2.x

- Duy trì tất cả màn hình, route, contract, role scope, export/import, connector launcher, queue, retry/dead-letter, gap, LIVE reporting, workflow, portal, backup CLI, Windows one-click, ICS/calendar và noindex. Không đổi ID/secret hay xóa volume. Dữ liệu nguồn chỉ lưu theo consent/căn cứ hợp lệ, không tạo lead tự động cho mọi viewer khi chưa có nhu cầu/căn cứ thu thập.
- Tiếp tục hỗ trợ các adapter đang chạy trong phạm vi đã duyệt. Không bật tích hợp đang tắt hoặc tăng phạm vi. Đường dẫn hiện hữu dùng song song với UI V3; feature flags mới mặc định off, không ngăn các chức năng V2.
- AC: chạy baseline tests trước/sau trên môi trường riêng; so sánh hợp đồng API và data invariants, không giảm số test/giới hạn quyền để đạt PASS.

### FR-02 — Lead & Interaction Management

- Thêm/tìm Contact từ nguồn thủ công, form, LIVE đã cấu hình. SĐT có thể thiếu; chuẩn hóa theo quy tắc hiện tại, so sánh quốc gia/nguồn nếu có. Không tự gộp bằng tên/ảnh/username hoặc cùng số điện thoại; số dùng chung cần xác minh và Admin quyết định theo guard V2. Stable provider user/message/event IDs là chuỗi, không cast số JS. SocialIdentity giữ provider + source scope + external user id.
- Lead nhiều nhu cầu cùng Contact; OwnerId, nguồn, campaign, service, score/grade, status, ngày hẹn, next action. Giữ filter hiện có `phone`, `permission`, `provider`, `grade`, `consulted`, `messaging`, `returning`, `service`, `source`, `area`, `session`, `owner`, `from`, `to`, `enrolled`, `sort`. Bổ sung filter đến hạn, chưa có consent/căn cứ tư vấn, nhóm trùng cần xem xét, nguồn chưa liên kết; bộ lọc là AND trừ lựa chọn OR trong cùng nhóm, pagination server.
- Timeline union các nguồn hiện có: LiveInteraction, CustomerMessage, Activity (call/manual note), CareChange, AssignmentChange; từng dòng có source type, source row ID, timestamp nguồn, thời điểm ghi nhận, channel, trạng thái, quyền/nguồn và liên kết ngữ cảnh. Không nhân đôi dữ liệu message; hiển thị tổng số có phân quyền và cursor ổn định (OccurredAt + type + ID); các sự kiện chưa match phải ở inbox review không lộ thông tin cho sai owner. Không bỏ raw event chỉ để tạo projection; retention đúng chính sách.
- Liên kết manual có evidence, actor và timestamp, không tự ghi đè xác minh. Không làm lộ SĐT/CCCD từ comment công khai; UI che dữ liệu ở list, có quyền mới reveal. Không tự nhắn TikTok/Zalo, không thu thập thông tin bí mật hoặc tìm SĐT từ nguồn không được phép. Tạo việc tư vấn/chờ consent; nháp duyệt như V2, sender vẫn off nếu chưa cấp quyền.
- AC: replay 100 event ID giống nhau không thêm event/lead; 100 bình luận cùng identity đã liên kết giữ cùng contact, không ghi đè lead nhu cầu khác; out-of-order event không lùi LastInteractionAt; thu hồi quyền hủy nháp và việc chờ gửi, tắt share theo mục đích; cross-owner timeline lọc từng dòng.

### FR-03 — Student 360

- Màn hình theo ContactId, một contact có nhiều Lead và Enrollment. Header: mã Contact, tên hiển thị, kênh liên hệ, owner theo hồ sơ, consent status. Tabs Tổng quan / Nhu cầu & ghi danh / Hồ sơ / Lộ trình / Lịch & công việc / Sát hạch / Tài chính (role) / Lịch sử (role). Danh sách enrollment có mã cũ, hạng, partner, khóa, trạng thái, deadline, progress và khoản tiền nếu có quyền.
- Không tạo bảng Student độc lập hoặc copy Contact khi ghi danh; 1 lead chỉ chuyển thành tối đa 1 enrollment; việc mở chuyển như V2, lịch sử đóng giữ liên kết cũ; giữ nguyên ID, attribution, timeline. Không hiện dữ liệu ghi chú nội bộ ở portal. API summary nhẹ, tải từng tab theo paging; drill-down chỉ qua API kiểm quyền.
- AC: một Contact có Lead A1 đã ghi danh và Lead B mới, owner khác nhau; mỗi Advisor chỉ thấy phần mình được phép. Student thấy đúng hai enrollment của mình (nếu có), không thấy lead/chat/hoa hồng; finance chỉ projection tài chính. Conversion đồng thời hai lần tạo đúng một enrollment, capacity không vượt, trả existing theo operation hoặc 409.

### FR-04 — Danh mục dịch vụ và hồ sơ

- Service catalog giữ mã stable, tên VN, loại (đào tạo, nâng hạng, thủ tục, bổ túc, nghề khác), active, optional code/hạng, hiệu lực; giữ nguyên danh sách service strings cũ làm legacy code. Dùng lookup mapping rõ ràng, không tự đổi `B tự động` / `B số sàn`; thêm cấp lại, quá hạn chỉ sau duyệt catalog. Các template và giá gắn service code stable, không sửa version đã dùng.
- Checklist template: loại giấy tờ/điều kiện, required/optional, applicability, hạn, nguồn chính sách, effective dates, version. Enrollment snapshot tại ghi danh. DocumentCheck bổ sung status, người kiểm, thời điểm, hết hạn, lý do thiếu/từ chối, evidenceRef tối thiểu (không raw PII hoặc link công khai). Flag cũ Complete giữ nguyên; dữ liệu cũ được đánh dấu Legacy/Unverified nếu không chứng minh đã xác minh.
- Không lưu ảnh CCCD/giấy khám sức khỏe hoặc kết quả y tế thô mặc định. Xử lý qua quy trình bên ngoài được cấp quyền; chỉ ghi metadata cần thiết. Không có upload public; không suy diễn thông tin từ CCCD, không truy vấn VNeID/VN Traffic không được cấp quyền. Không đồng bộ dữ liệu qua biên giới nếu chưa hoàn tất đánh giá nghĩa vụ và cơ chế được duyệt.
- AC: template mới không sửa checklist cũ, required không được bỏ qua tùy ý; hồ sơ hết hạn/từ chối không tự Passed; legacy Complete không bị tự sửa; chứng từ raw không nằm DB/log/export.

### FR-05 — Trường, cơ sở, đối tác

- Mở rộng Partner hiện có, phân loại Office/Training/Exam/Practice/Other, một tổ chức có nhiều vai trò qua mapping; nhiều địa điểm thuộc partner. Mã, tên, địa chỉ, liên hệ, trạng thái, phạm vi dịch vụ, điều kiện/giấy phép metadata, thời hạn, evidenceRef và trạng thái kiểm chứng. Không quảng cáo giấy phép khi chưa kiểm chứng. Exam center là vai trò của Partner hoặc record mới đã map, không tạo copy tự động.
- Thỏa thuận đối tác versioned: service, địa điểm, hiệu lực, tiền thu hộ/phí giới thiệu/chi phí đối tác tách theo thực tế, thời hạn đối soát, chính sách hủy/hoàn (reference, không lưu điều khoản nhạy cảm tùy tiện). Lịch sử bàn giao: from/to PartnerId, consent/evidence, thời điểm sent/accepted/rejected/revoked, actor/reason. Chỉ một partner active handover trên Enrollment ở V3.0; thay partner cần revoke quyền cũ ngay, phiên bản và audit; không tự cấp partner mới trước khi xác nhận.
- AC: Partner A không đọc dữ liệu Partner B qua ID/search/export; hủy, withdrawal, partner inactive hoặc đổi partner mất quyền trên mọi endpoint; dữ liệu đang active không được xóa khi deactivate; trường thiếu thông tin giấy phép không bị đánh dấu verified.

### FR-06 — Giá, học phí, công nợ, đối soát

- PriceBook và PriceVersion gắn Service/Partner/location/hiệu lực, VND nguyên `long`, mô tả khoản bao gồm/không gồm, phí thỏa thuận, loại thu hộ/phí giới thiệu. Không có overlap phiên bản active cùng scope; nếu chưa có giá, nhập thỏa thuận manual có quyền + lý do. Enrollment snapshot giá và điều khoản khi ghi danh; đổi giá catalog không làm đổi hồ sơ cũ. Không tự set 0 hoặc sửa TuitionAgreed/ReferralAgreed lịch sử khi không có dữ kiện.
- Tuition plan: nhiều kỳ phải thu, ngày đến hạn, khoản gốc, adjustment được duyệt, allocation thu/hoàn theo quy tắc được duyệt. Dữ liệu V2 không có kỳ hạn thì để Chưa xác định; không dựng lịch giả. Số dư phải thu hiển thị raw signed (dương còn nợ, âm thừa thu) và trạng thái; ngày quá hạn chỉ khi có kỳ hạn thật. Sổ giao dịch `Payment` giữ bốn Kind V2 và Recipient, OperationId duy nhất. Payment append-only: correction bằng reversal/adjustment tham chiếu, cấm sửa/xóa. Idempotency key replay cùng payload trả kết quả cũ hoặc 409 khi khác payload; hoàn không vượt thu ròng tương ứng. Hủy enrollment không tự hoàn tiền, tạo việc đối soát. Khoản tiền ngoài hệ thống chỉ ghi nhận khi có bằng chứng, không tự chuyển khoản.
- Tách NetTuition = tổng TuitionReceipt trừ TuitionRefund, phân Recipient (DKHLX/partner theo source); NetReferral = ReferralReceipt trừ ReferralRefund. Tuition outstanding = TuitionAgreed + điều chỉnh phải thu được duyệt chưa phản ánh vào agreement − NetTuition, không trừ lại khoản đã ghi trong agreement. Cần xác minh quy tắc V2; nếu khác, giữ báo cáo legacy và bổ sung báo cáo mới có reconciliation. NetReferral không tính chung thu hộ thành doanh thu; công nợ đối tác/settlement và attribution CTV tách riêng, không cộng chung tiền thu hộ. Báo cáo kỳ phân PaidAt UTC theo khoảng ngày VN, giữ transaction CreatedAt. Không coi phần thu hộ là doanh thu, không gọi lợi nhuận khi thiếu giá vốn. Không tự phát hành hóa đơn thuế, không tính commission để chi trả thật.
- Đối soát đối tác basic: kỳ, partner, các dòng nguồn rõ ràng, trạng thái Draft/Reviewed/Closed, người lập/duyệt, reference. Khoản điều chỉnh sau close ghi kỳ sau/phiếu điều chỉnh, không edit snapshot cũ. Không ghi trùng nguồn; phân bổ một Payment ở nhiều dòng không vượt amount. Chưa có công thức đối tác/hoa hồng duyệt thì chỉ hiển thị số liệu đã ghi và draft, không tự phát sinh công nợ phải trả.
- AC: hai người thu/hoàn đồng thời không vượt constraint; cùng operation key không thu hai lần; thay đổi giá không ảnh hưởng enrollment cũ; V2 sums theo Kind/Recipient/Enrollment chính xác 100%; advisor/partner/student không thấy phí giới thiệu/giá vốn; export báo cáo cộng khớp ledger.

### FR-07 — Khóa học và chỉ tiêu

- Course hiện tại giữ ID/PartnerId/Service/Capacity/StartAt/EndAt. Mở rộng mã khóa, địa điểm, intake open/close, planned dates, trạng thái, người điều phối. Giữ cách đếm V2: enrollment không Cancelled chiếm chỗ, kể cả Completed theo hiện trạng, trừ khi chính sách mới được duyệt và có migration rõ. Full tính tại truy vấn; không có chỉ tiêu từ client tự tin. Mỗi Enrollment chỉ một Course hiện hành; lịch sử chuyển khóa tách bảng và giữ previous ID.
- Đăng ký vào waitlist khi full theo action riêng, không chiếm chỗ; chuyển waitlist vào khóa khi còn chỗ bằng giao dịch atomic, admin/coordinator theo scope. Chuyển khóa: kiểm tra service/partner/active/capacity, version, consent nếu đổi partner; giữ lịch sử khóa cũ, không chuyển dữ liệu đào tạo đã xác minh một cách vô điều kiện. CourseSession có địa điểm và thời gian, version chống mất cập nhật; không áp dụng lịch giáo viên/xe sâu trong V3.0.
- AC: 2 request xếp vào 1 chỗ chỉ một thành công; cancel giải phóng chỗ đúng policy; move fail thì lớp cũ không bị mất; waitlist không vượt số chỗ; intake close chặn ghi danh mới trừ override có quyền và audit.

### FR-08 — Workflow có phiên bản

- Tái sử dụng JourneyTemplate/TemplateStep/StudentStep, không tạo engine thứ hai. Template family giữ chain PreviousId/Version; Draft→Published→Retired (không ghi đè Published). Hiệu lực, service, loại đơn vị, nguồn quy định, author/approver, thời điểm. Tạo step code stable, position, required, condition whitelist, due anchor (enrollment/handover/course start/previous step), due offset, role, evidence requirement. Chỉ dùng structured conditions allowlist, không eval script/SQL.
- Enrollment snapshot version và step data, checklist, policy; legacy journey giữ snapshot cũ. Transition kiểm role, prerequisite, required evidence, consent nếu share. Blocked có lý do; Done/Skip ghi actor/source/time, audit. Reopen chỉ Admin/Coordinator theo scope, ghi lý do và ảnh hưởng bước phụ thuộc; không sửa lịch sử hay retroactively migrate hồ sơ cũ. Template mới chỉ áp dụng mới; việc chuyển version hồ sơ đang chạy là thao tác riêng preview/approval, ngoài default V3.0.
- Nhắc việc nội bộ tạo Activity có SourceKey stable và unique theo operation/rule; không trùng khi retry, không gửi ngoài tự động. SLA dùng UTC lưu, VN display, không hardcode ngày nghỉ nếu chưa có config.
- AC: publish template mới, enrollment cũ giữ nguyên step ID/title/order/status; template mới apply đúng effective date; transition trái quy tắc trả lỗi; concurrent step changes 409; no duplicate activity.

### FR-09 — Theo dõi tiến độ học viên

- Sử dụng StudentStep làm trạng thái chính của lộ trình. TrainingProgressRecord là evidence/event có Enrollment, Step, category (lý thuyết, cabin, thực hành sân/đường, kiểm tra nội bộ hoặc khác), amount/unit optional, occurredAt/recordedAt, source Manual/Partner/VerifiedImport, status Unverified/Verified/Rejected/Superseded, actor và evidenceRef. Không tự đánh dấu đủ điều kiện từ % tự nhập; dữ liệu DAT/LMS chỉ khi được kết nối hợp lệ. Có thể hiển thị required target theo policy version đã duyệt; nếu thiếu target, hiển thị chưa xác định.
- Progress vận hành = số bước Done/Skipped hợp lệ / số bước áp dụng; hiển thị tách tỷ lệ hoàn thành bắt buộc và các bước blocked. Không tính tài chính vào điểm đào tạo. Status đủ điều kiện học/thi tách thành xác nhận từ cơ sở có thẩm quyền; không dùng progress % thay thế.
- AC: bản ghi tiến độ sai được supersede chứ không xóa; correction không cộng hai lần; partner chưa Accepted không update; hồ sơ B 100% nội bộ nhưng chưa có xác nhận vẫn không hiển thị đủ điều kiện pháp lý.

### FR-10 — Lịch hẹn, việc và nhắc nhở

- Tái sử dụng Activity, ActivityChange, AssignmentChange, Workflows, CalendarPublisher. View hôm nay/quá hạn/đang chờ/cần chốt/cần phân công/đã hoàn thành. Giữ lịch gốc, dời lịch tạo thay đổi, kết quả hẹn, người thực hiện, next action. Phân công advisor hoặc chuyên trách theo role; bàn giao preview version từng việc, audit; disable user chuyển vào queue cần phân công. Nhắc công nợ, thiếu hồ sơ, sắp khai giảng, sắp sát hạch, việc blocked. Dùng internal Activity; ICS và Google sync chỉ hoạt động nếu cấu hình được duyệt; không gửi PII ra ngoài mặc định.
- AC: đến hạn hiển thị đúng VN; Waiting phải có review date; dời hẹn giữ lịch cũ và owner cũ; worker chạy lại không sinh việc trùng; after cancellation không tiếp tục nhắc thu không phù hợp, Finance có việc đối soát riêng.

### FR-11 — Kỳ sát hạch và thi lại cơ bản

- ExamEvent: partner role Exam, địa điểm, date/time, category, capacity optional (chỉ theo dõi nếu được cung cấp), source/reference, status Planned/Confirmed/Cancelled/Closed. N:N trường với sân thi; enrollment giữ training Partner, event giữ exam Partner; không bắt hai partner giống nhau. Không tự đăng ký vào hệ thống nhà nước.
- ExamAttempt: EnrollmentId, ExamEventId, attempt number unique per enrollment (không tái sử dụng), registration status, attended status, overall result, evidence/verified actor, reason, notes, result date. ExamComponentResult: component code/snapshot theo policy version, outcome, score optional/unit; không hardcode nội dung sát hạch, không đưa số liệu thật khi chưa biết. Một lần dự thi không sửa thành lần sau; thi lại tạo attempt mới có link prior attempt. Quy tắc giữ kết quả/bảo lưu phải theo policy đã duyệt; không tự chuyển kết quả.
- Theo dõi GPLX: Pending/Issued/Received/Unknown theo nguồn chứng minh và quyền; không lưu số GPLX raw nếu chưa có yêu cầu/pháp lý, không xác nhận issued chỉ vì Passed. Lịch thi gửi nhắc nội bộ, không gọi API quốc gia. AC: vắng thi tạo attempt khác, lịch sử không đổi; nhiều trường chung event; chưa xác minh không Passed; kết quả retry không xóa thất bại; event canceled không tạo kết quả fail giả.

### FR-12 — Dashboard & báo cáo

- Dashboard theo role: lead mới, chưa liên hệ, cần chốt hẹn, hồ sơ thiếu, số enrollment active, lớp gần full, lịch thi sắp tới, công nợ có hạn, trạng thái LIVE. Báo cáo theo khoảng VN [from,to), nguồn, service, owner, partner, course và chi nhánh nếu đã cấu hình.
- KPI định nghĩa: lead mới = distinct LeadId CreatedAt trong kỳ; contact mới = distinct ContactId, không đồng nhất với event; số ghi danh = distinct EnrollmentId CreatedAt trong kỳ; conversion cohort = distinct lead thuộc kỳ có enrollment thành công đến cutoff / lead mới trong cohort, không trộn tử số từ cohort khác, cancellation report riêng; tương tác = distinct source event, không tính draft là tin đã gửi; active enrollments tại thời điểm báo cáo chỉ gọi snapshot nếu có lịch sử đủ; tỷ lệ thi đạt = verified Passed attempts / verified attended attempts có kết quả (không dùng số đăng ký), tách first-attempt rate; % progress = vận hành, không pháp lý. Tài chính theo ledger và bucket Recipient/Kind như FR-06. Unverified/unknown tách nhóm, không biến NULL thành zero.
- Báo cáo có definition/version, filter, as-of time, scope; pagination, export CSV giữ UTF-8, escape formula cells (=,+,-,@,tab/control) mà không làm sai sổ, ghi audit export. Không xuất raw phone/PII cho role không được phép; report partner/Student tối thiểu. AC: seed dữ liệu giả biết trước, tổng/denominator khớp từng row, scope không lộ số aggregate của người khác, đổi timezone kỳ không sai ranh giới.

### FR-13/14 — Bảo mật, backup, vận hành

- Identity role + row policy + field DTO; chống IDOR trên cả nested route, search, export, bulk, timeline; antiforgery mutation, token scoped intake, noindex/CSP/no-store, throttling, sanitize. Optimistic version GUID với record mutable; operation ID cho side effect; DB transaction và unique index cho races. Audit thêm correlation, actor, action, record, outcome, timestamp và diff allowlist không PII; log access/export/consent/handover/finance. Không lưu password/token/CCCD/chat raw vào audit.
- Chính sách thu thập/retention/withdrawal: ghi theo mục đích và kênh, quyền truy cập/bàn giao bị thu hồi ngay, xử lý yêu cầu xóa/ẩn theo chính sách và nghĩa vụ lưu sổ, không bulk delete. Hồ sơ pháp lý/cross-border do người có trách nhiệm duyệt trước dữ liệu thật. Cổng nhắn/gửi/ingest không tự bật. Backup mã hóa, kiểm restore, không để dữ liệu thật trong repo, không tăng tài nguyên khi chưa phê duyệt. Xem 03/04 để nghiệm thu migration.

## 5. UI và tiêu chuẩn thao tác

Giữ giao diện Razor + vanilla JS/CSS, tiếng Việt, desktop/mobile. Menu theo role và feature flag: Tổng quan; Lead/LIVE/Hộp thư; Học viên 360; Hồ sơ; Trường & đối tác; Khóa học; Lịch & Công việc; Sát hạch; Tài chính; Báo cáo; Cấu hình/Audit. Không bỏ menu cũ, không đổi URL/bookmark nếu không cần. Mỗi list có tìm kiếm, filter lưu theo session không chứa secret, pagination, trạng thái rỗng/loading/error, retry. Form validation client cho UX + server bắt buộc; trường tiền VND, ngày giờ VN, confirm thao tác hủy/thu/hoàn/bàn giao; thông báo 409 tải lại, không retry mutation mù; lỗi không lộ PII. Mobile 390px, bàn phím/focus, contrast, label, không CDN, không scroll ngang. Học viên/đối tác có portal tối giản; không hiển thị tab cấm rồi chỉ chặn ở client.

## 6. Các quyết định nghiệp vụ cần duyệt trước production

- Mã dịch vụ/hạng, hồ sơ bắt buộc, chương trình/lộ trình, điều kiện thi/cấp đổi và ngày hiệu lực; nguồn pháp lý thực tế và xác minh với đối tác. Không dùng template gợi ý thay quy định.
- Quy tắc nhận/hủy/chuyển lớp, giới hạn học viên, waitlist, SLA nhắc; trường hợp override có thẩm quyền.
- Giá và phạm vi thu hộ/phí giới thiệu, công thức công nợ đối tác, kỳ hạn, phân bổ, điều chỉnh, hủy/hoàn, attribution CTV. Mặc định giữ hành vi V2, chức năng chưa duyệt là draft/off.
- Chính sách identity/linking, quyền tư vấn và dữ liệu LIVE theo kênh/mục đích, portal/chi nhánh, retention/access/delete, lưu trữ Singapore, phạm vi dữ liệu hợp lệ.
- Không cần dừng toàn bộ dev để chờ quyết định này; Codex dùng synthetic data và default an toàn, nhưng không bật production policy chưa duyệt.
