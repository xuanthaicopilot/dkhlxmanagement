# DKHLX Student Manager — rules for Codex

This is an independent .NET 10 application. Keep Modular Monolith; avoid CRM, microservices and new dependencies unless approved. Preserve Vietnamese UX, VN time display, integer VND, mobile access. Do not edit WordPress, change SEO/index, deploy production, alter VPS services or run live third-party actions without explicit authorization. Never expose secrets or actual student data. Use isolated synthetic DB for tests.

Read README, docs/MODEL.md, docs/API.md, docs/DEPLOY.md, docs/QA.md before work. Current RC has not passed actual .NET build; FIRST restore/build and fix compilation, run real API smoke tests, test browser with live backend, expand negative role/concurrency/privacy tests. Do not claim passed without output. Run package vulnerability audit. Use source control and small targeted diffs.

Preserve Contact/Lead/Enrollment separation; enforce role + row scope in APIs, antiforgery on mutations, version checks on concurrent updates, atomic lead conversion/capacity/payments; never expose referral amounts/internal notes to Student/Partner. No password default; no raw CCCD/health docs. Consent withdrawal must revoke partner access. Payments append-only with reference and stable operation GUID. Template edits create versions; old journeys unaffected. Data model changes require migration plan and backup/restore rehearsal; don't delete database or volumes. Keep intake server-to-server and Google sync disabled until explicitly configured. No real data until all QA/security/legal gates passed.

After changes run dotnet build Release, smoke_api.py, UI real-host tests, node --check, dependency audit; for deploy also validate Docker native ARM64 on staging, HTTPS, proxy, backup restore. Document exact commands, passed/failed/blocked tests and residual risks. Keep test fixture/mock results distinct from actual integration. Avoid expanding scope beyond requested change.

## Zero Additional Cost

- Trước khi thay đổi hạ tầng, triển khai hoặc bật tích hợp, xác minh subscription OCI, home region, cấu hình và mức sử dụng thực tế của VPS. Đối chiếu Cost Analysis, Usage và dòng credit, Limits, Compartment Quotas, Budget Alerts và IAM Policy hiện có. Xác minh quyền lợi thực tế của tenancy PAYG. Cấu hình 4 OCPU/24 GB và ngưỡng service limit chưa đủ để kết luận được miễn phí. Budget Alert chỉ cảnh báo chi tiêu.
- Ghi chi phí nền và chi phí bổ sung dự kiến, gồm compute, boot/block storage, snapshot, backup, băng thông, logs và dung lượng dành cho build, các image giữ lại và rollback. Tái sử dụng tài nguyên hiện có và ưu tiên phần mềm miễn phí, self-hosted. Không dùng Trial Credit để bù hoặc che chi phí khi đánh giá.
- Dừng bước liên quan và báo người dùng nếu thiếu bằng chứng chi phí hoặc có nguy cơ tính phí chưa được phê duyệt. Chỉ thay đổi tài nguyên tính phí hoặc dùng AI API/dịch vụ tính phí khi có phê duyệt trước. Không tự tạo tài nguyên OCI, tăng cấu hình hoặc dung lượng, đổi Billing/IAM/phương thức thanh toán, nâng gói, tắt hoặc xóa workload hiện có để xử lý chi phí.
- Sau triển khai, đối chiếu tài nguyên, usage, dung lượng còn lại và chi phí với đường cơ sở. Kiểm tra lại khi Cost Analysis/Usage đã có dữ liệu thực tế của cửa sổ triển khai. Báo mục chưa xác minh và không kết luận chi phí bằng 0 từ dữ liệu còn trễ.

## AI Dedicated Access

- Ưu tiên Application ID, service principal hoặc service account. Kế tiếp là token giới hạn quyền và tài nguyên, GitHub App hoặc fine-grained token, rồi SSH key riêng với quyền tối thiểu. Chỉ dùng tài khoản quản trị cá nhân khi hết lựa chọn và người dùng đã phê duyệt. Giữ xác thực trong kho bí mật, đặt hạn dùng, xoay vòng, ghi nhật ký thao tác và thu hồi quyền tạm sau khi xong. Không đưa secret vào chat, prompt, mã nguồn, GitHub hay log.
- OCI dùng IAM dành riêng với quyền đọc inventory, chi phí và hạn mức đã cấp. Không dùng Tenancy Administrator cho công việc thường nhật hoặc cấp quyền quản lý Billing, IAM hay tạo tài nguyên.
- Coolify ưu tiên API chính thức qua kết nối riêng hoặc SSH tunnel. Dùng token riêng, giới hạn trong Project/Environment/Application UUID nếu phiên bản hỗ trợ. Vận hành thường xuyên dùng `read`/`deploy` cho nguồn và image đã duyệt. Quyền `write` chỉ dùng trong thời gian cấu hình cần thiết rồi thu hồi hoặc giảm quyền. Không mặc định `delete`, `root` hay `read:sensitive`. Không mở cổng quản trị mới. Nếu không thể cấp phạm vi an toàn, cấu hình qua người vận hành được ủy quyền.
- GitHub giới hạn quyền vào kho liên quan. Bảo vệ nhánh production và rà soát commit trước khi triển khai. SSH dùng khóa riêng và lệnh trong phạm vi đã cấp. Không mặc định SSH root, sudo không giới hạn hoặc quyền Docker socket.
- Tạo tài khoản hoặc service identity riêng cho từng tích hợp. Dùng API DKHLX để ghi dữ liệu theo quyền phù hợp. Không cấp quyền database root hay truy cập SQLite trực tiếp từ hệ thống bên ngoài.

## Dữ liệu khách hàng tập trung

DKHLX Management là hệ thống quản lý dữ liệu khách hàng tập trung duy nhất. Lead, lịch sử chat, bình luận TikTok LIVE và lịch sử tương tác được phép thu thập phải đồng bộ về DKHLX qua API được ủy quyền, có định danh nguồn ổn định để tránh ghi trùng. Giữ tích hợp tắt cho đến khi phạm vi thu thập, phân quyền, chính sách lưu giữ và đích staging hoặc production được phê duyệt. Chỉ dùng hồ sơ giả trong staging.

## DKHLX V2.2

Đọc docs/V22.md cùng hồ sơ QA trước khi triển khai. Dùng database và dữ liệu giả riêng khi bật Live__Mode=Sandbox. Migration 2 → 3 và 3 → 4 cần bản sao xác minh được và một tiến trình ghi SQLite. Giữ ghi nhận bình luận theo ID nguồn ổn định và bằng chứng liên kết. Không bật nhận dữ liệu khách hoặc gửi tin từ cấu hình thử. Trước khi bật nguồn TikFinity, đối chiếu tài khoản, Room ID, mẫu payload, chi phí và căn cứ thu thập.
