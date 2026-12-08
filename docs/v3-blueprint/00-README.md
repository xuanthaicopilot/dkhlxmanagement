# DKHLX Management V3.0 — Development Blueprint

**Ngày lập:** 08/12/2026 (Asia/Ho_Chi_Minh)  
**Đích:** nâng cấp ứng dụng DKHLX hiện tại, không xây lại, không mất dữ liệu.  
**Trạng thái:** đặc tả đề xuất để triển khai và nghiệm thu; không phải bản migration đã chạy hoặc mã nguồn đã sửa.

## Cách sử dụng

1. Tải ZIP, giải nén vào thư mục riêng. Đưa toàn bộ 00–05 vào repository đang dùng trong Codex, ví dụ `docs/v3-blueprint/`. Không thay thế `AGENTS.md`, các tài liệu cũ, file dữ liệu hoặc cấu hình đang chạy. Nếu repository đã có đường dẫn này, lưu dưới thư mục mới để tránh ghi đè.
2. Mở **project hiện tại** của `xuanthaicopilot/dkhlxmanagement` trong Codex. Không tạo project mới; kiểm tra workspace/branch, commit và các thay đổi chưa commit trước.
3. Mở `05-MASTER-PROMPT-CODEX.md`, sao chép nguyên nội dung vào Codex. Prompt yêu cầu Codex chủ động thực hiện từng milestone trên nhánh riêng, có QA và báo cáo bằng chứng; chỉ dừng ở các cổng cần phê duyệt hoặc nếu có blocker thực sự.
4. Đọc báo cáo M0 để xác nhận baseline, đặc biệt engine/schema DB thực tế, trạng thái app đang deploy, dữ liệu/queues, chi phí và quyền truy cập. Không chạy lệnh migration/deploy trước khi có bằng chứng và phê duyệt phù hợp.
5. Nghiệm thu qua Windows local và staging cách ly. Chỉ xem xét production sau khi đủ cổng kiểm tra, legal/privacy và chi phí. Bản này không cấp quyền push main, merge, deploy hoặc dùng dữ liệu thật.

## Tài liệu

| Tệp | Mục đích |
|---|---|
| 00-README.md | Cách dùng, nguồn và giới hạn |
| 01-BUSINESS-SPEC.md | BRD/FRD, vai trò, quy trình, UI, acceptance criteria |
| 02-TECHNICAL-ARCHITECTURE.md | Kiến trúc, module/API, dữ liệu, security, tích hợp |
| 03-DATABASE-MIGRATION.md | Data dictionary đề xuất, schema 4→5, backfill và rollback |
| 04-DELIVERY-AND-QA.md | Milestone, test matrix, kế hoạch staging/cutover/rollback, DoD |
| 05-MASTER-PROMPT-CODEX.md | Prompt thực thi cho Codex, đọc cùng các tài liệu trên |

## Baseline đã kiểm tra qua GitHub (read-only)

Repository: https://github.com/xuanthaicopilot/dkhlxmanagement ; nhánh mặc định `main`; Git tree SHA quan sát được `cd5e0313e9a48cc44ecdafa74cce4b545a035ab3` (tree, không phải commit SHA). Khi bắt đầu, Codex phải ghi lại commit HEAD thực tế, branch, dirty status, so sánh với baseline này; source hiện tại có thể đã thay đổi. README ghi RC V2.2; có các thành phần LIVE/worker mới hơn, do đó không dựa chỉ vào tên version để xác định chức năng phải bảo toàn.

| Bằng chứng | Kết luận về source |
|---|---|
| [README](https://github.com/xuanthaicopilot/dkhlxmanagement/blob/main/README.md), [AGENTS](https://github.com/xuanthaicopilot/dkhlxmanagement/blob/main/AGENTS.md) | .NET 10, Razor Pages + JS/CSS, EF Core SQLite, Identity, modular monolith, không thay đổi WP/SEO; bảo toàn consent, lịch sử và finance append-only, quyền tối thiểu, không thêm chi phí. |
| [AppDb](https://github.com/xuanthaicopilot/dkhlxmanagement/blob/main/src/DKHLX.Web/Data/AppDb.cs), [Entities](https://github.com/xuanthaicopilot/dkhlxmanagement/blob/main/src/DKHLX.Web/Domain/Entities.cs), [MODEL](https://github.com/xuanthaicopilot/dkhlxmanagement/blob/main/docs/MODEL.md) | Contact/Lead/Enrollment; Partner/Course; JourneyTemplate/StudentStep; Activity/Payment/DocumentCheck; live identities, interactions, messages, permissions và queue. `SchemaInfo.CurrentVersion=4`. |
| [Program](https://github.com/xuanthaicopilot/dkhlxmanagement/blob/main/src/DKHLX.Web/Program.cs), [Seed](https://github.com/xuanthaicopilot/dkhlxmanagement/blob/main/src/DKHLX.Web/Services/Seed.cs), [BackupTool](https://github.com/xuanthaicopilot/dkhlxmanagement/blob/main/src/DKHLX.Web/Services/BackupTool.cs), [LiveMigration](https://github.com/xuanthaicopilot/dkhlxmanagement/blob/main/src/DKHLX.Web/Services/LiveMigration.cs), [OperationsMigration](https://github.com/xuanthaicopilot/dkhlxmanagement/blob/main/src/DKHLX.Web/Services/OperationsMigration.cs) | SQLite `DataDir/dkhlx.db`, khóa DataProtection `DataDir/keys`, EnsureCreated cho DB mới, migration thủ công offline 2→3→4 và backup/restore. |
| [API](https://github.com/xuanthaicopilot/dkhlxmanagement/blob/main/docs/API.md), [BA-OPERATIONS](https://github.com/xuanthaicopilot/dkhlxmanagement/blob/main/docs/BA-OPERATIONS.md), [V22](https://github.com/xuanthaicopilot/dkhlxmanagement/blob/main/docs/V22.md) | API V2, workflow, lịch sử bàn giao, attribution thử, lead filter, LIVE intake, consent/nháp, portal. |
| [QA](https://github.com/xuanthaicopilot/dkhlxmanagement/blob/main/docs/QA.md), [Compose](https://github.com/xuanthaicopilot/dkhlxmanagement/blob/main/deploy/compose.yml) | Tài liệu repo ghi đã kiểm tra local Windows đến 07/12/2026; Docker ARM64/Coolify vẫn cần xác minh. Compose có volume `/data` và `/backups`, giới hạn 1 CPU/1 GB trong file mẫu; không suy ra cấu hình VPS đang chạy. |

## Quyết định thiết kế cần xác nhận

- Giữ SQLite tại baseline source, không chuyển engine trong V3.0. Nếu VPS dùng MariaDB hoặc schema khác, dừng **migration** và xác định đúng source/deployment. Chỉ tiếp tục phần thiết kế/dev synthetic không phụ thuộc production. Không kết luận dữ liệu đang chạy là schema 4 từ GitHub. Schema 5 là số đích đề xuất, phải điều chỉnh nếu repository hiện tại đã dùng số này.
- `Contact` là hồ sơ cá nhân duy nhất; `Enrollment` là từng nhu cầu đã ghi danh. Student 360 là projection có phân quyền, không tạo bảng Student trùng lặp. Tiếp tục sử dụng các bảng LIVE hiện có; không nhập toàn bộ dữ liệu sang CRM khác.
- DKHLX V3.0 trước tiên phục vụ **văn phòng ghi danh**, không thay thế hệ thống đào tạo/sát hạch chính thức. Tích hợp ngoài và dữ liệu thật chỉ khi được duyệt; không giả lập xác nhận pháp lý. Không lưu ảnh CCCD, giấy khám sức khỏe thô trong V3.0 mặc định, theo AGENTS.md; checklist + metadata tối thiểu.
- Hỗ trợ service catalog, chính sách giá, workflow và phiên bản hiệu lực; không hardcode định mức pháp lý. Quy tắc học/thi/giấy tờ phải được người có trách nhiệm duyệt theo văn bản còn hiệu lực và đối tác. Blueprint không phải tư vấn pháp lý.
- Không mở rộng sang quản lý DAT tự động, giáo viên/xe, thanh toán ngân hàng thực, gửi tin TikTok/Zalo tự động, multi-tenant SaaS công khai, hóa đơn điện tử hay kế toán đầy đủ trong V3.0. Không đổi giao diện toàn bộ sang React, không thêm dependency trả phí.
- Các mục tiêu hiệu năng, thời gian lưu trữ, phân công chi nhánh, quy tắc học phí/hủy/hoàn và hoa hồng là đề xuất cần duyệt trong M0/M1. Không bịa dữ liệu, suy diễn lịch sử hoặc bật tính năng nguy hiểm để đạt đủ checklist.

**Giới hạn khảo sát:** chỉ đọc repository GitHub, chưa truy cập SSH/OCI/Coolify/database hoặc thực thi app, chưa đối chiếu deployment với HEAD, chưa trực tiếp xác minh quyền/cost/PDPA. Không có secret hay dữ liệu học viên thật trong gói. Các trạng thái QA nêu trên là báo cáo trong repository, không phải kết quả chạy lại của ChatGPT.
