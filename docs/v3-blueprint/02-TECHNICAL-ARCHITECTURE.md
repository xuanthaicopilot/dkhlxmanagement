# 02 — Kiến trúc kỹ thuật V3.0

## 1. Architectural decision records (ADR)

| ADR | Quyết định | Lý do / điều kiện |
|---|---|---|
| 001 | Giữ .NET 10, Razor Pages + vanilla JS/CSS, ASP.NET Identity, EF Core, SQLite nếu runtime khớp source | Bảo toàn vận hành, tránh rewrite. Không bắt buộc React, MariaDB hoặc microservice. |
| 002 | Modular Monolith, AppDb hiện hữu; tách module logic chứ không tách database | Hạn chế chi phí và transaction phân tán, không sinh CRM phụ. |
| 003 | Contact/Lead/Enrollment và timeline read model | Giữ identity, historical ID, source event; không duplicate Student hay Interaction raw. |
| 004 | Explicit offline migration; schema 5 dự kiến | Source schema 4 đang dùng migration thủ công, không tự migrate khi app khởi động. Xác minh runtime trước. |
| 005 | Backward-compatible API, feature flags off mặc định | V2 clients, launcher, portal tiếp tục hoạt động; rollback có kiểm soát. |
| 006 | Tiền nguyên VND, append-only, idempotent side effect | Không float, không edit/delete ledger, đối soát có thể kiểm chứng. |
| 007 | Chính sách nghiệp vụ và nguồn chứng minh versioned | Không hardcode pháp luật hoặc suy diễn từ dữ liệu thiếu. |
| 008 | Single deployment/org hiện tại, chuẩn bị branch/organization metadata nếu cần | Chưa public SaaS. Không coi OrganizationId đơn lẻ là tenant isolation. |
| 009 | Không raw CCCD/health docs; external integrations disabled khi chưa duyệt | Tuân thủ AGENTS, data minimization và an toàn. |
| 010 | Không thêm paid service, không thay hạ tầng tự động | Hệ thống chạy Oracle/Coolify nhưng chi phí/quyền/đích phải được xác minh. |

Nếu phát hiện baseline khác, ghi ADR bổ sung và điều chỉnh kế hoạch; không ép triển khai kiến trúc từ tài liệu này trái hiện trạng. Tôn trọng AGENTS.md, hướng dẫn dự án và thay đổi chưa commit của người dùng.

## 2. Component & data flow

```mermaid
flowchart LR
  WEB[WordPress form server-to-server] --> IN[Intake API / scope]
  LIVE[Existing TikTok LIVE adapters and worker] --> IN
  IN --> Q[Existing durable queue / dedup]
  Q --> CORE[DKHLX ASP.NET Core modular monolith]
  UI[Razor Pages + JS admin/portal] --> AUTH[Identity + CSRF + policy]
  AUTH --> CORE
  CORE --> DB[(Existing AppDb SQLite)]
  CORE --> JOB[Internal jobs / activities]
  JOB --> DB
  DB --> REPORT[Scoped projections / reports]
  CORE --> AUD[Audit allowlist]
  AUD --> DB
  DB --> BACKUP[Verified encrypted backup / restore rehearsal]
  JOB -. approved only .-> EXT[Calendar or external API]
```

Source `LiveInteractions`, `SocialIdentities`, `ContactPermissions`, `Conversations`, `Messages`, `CareHistory`, `FollowUpRules`, `FollowUpExecutions`, `LiveGaps`, `LiveSettings`, `IntegrationClients` must remain authoritative. `live-worker` and Windows connectors remain compatible. Durable queue ACK only after commit, retry bounded + dead-letter + source-specific ID; avoid sending real requests in tests. Do not upgrade npm/NuGet packages opportunistically; audit existing pinned/resolved dependencies and patch targeted security issues after review.

## 3. Module ownership and file plan

Proposed names, not mandatory paths. Inspect partial classes/current route groups and use conventions already present. Do not mass-format/move existing files. Create small cohesive services, DTOs and endpoints; extract common policy only where useful.

| Module | Existing files / entities | Proposed incremental extension |
|---|---|---|
| Identity & access | `Program.cs`, `Services/Rules.cs`, `AppUser`, `Roles`, `Api/Portals.cs` | Reusable scoped query/DTO policies, optional branch grants only if enabled, resource-specific policies, security events. |
| Recruitment | `Api/Management.cs`, `LeadViews.cs`, `CareCenter.cs`, `LiveCenter.cs`, `LiveIntake.cs`, `Integrations.cs` | Timeline reader, contact summary, filters, review queue, retain ingestion and client scopes. |
| Enrollment | `Enrollment`, `Contact`, `DocumentCheck`, `Api/Management.cs` | Student 360 projection, document metadata, enrollment snapshot, explicit transition commands. |
| Catalog / partner | `Partner`, `Course`, `Rules.ServiceCodes` | Catalog and partner extensions, agreement/price version, handover history. |
| Work & workflow | `JourneyTemplate`, `TemplateStep`, `StudentStep`, `Activity`, `Services/Workflows.cs`, `WorkManagement.cs`, `CalendarPublisher.cs` | Publish lifecycle, snapshot metadata, prerequisite validation, tasks keyed by stable operation. |
| Training / exam | `Course`, `CourseSession`, `StudentStep` | Enrollment progress event, waitlist/course assignment, exam event/attempt/result, verified source. |
| Finance | `Payment`, `Enrollment.TuitionAgreed`, `ReferralAgreed`, `Rules.Net`, `Workflows.SyncTuitionWork` | Terms snapshot, installments, allocation/adjustments, partner reconciliation, no rewrite ledger. |
| Reporting | Existing dashboard, LIVE/operations reports | Paged scoped aggregates, definition versions, csv export protection; no replicated CRM. |
| Data/migration | `Data/AppDb.cs`, `Data/LiveV4.sql`, `Services/OperationsMigration.cs`, `LiveMigration.cs`, `BackupTool.cs`, `StagingUpgrade.cs`, `Seed.cs` | Add reviewed V3 migration + history, schema guard, backup compatibility and checks, fresh-install parity. |
| UI | `Pages/Index.cshtml`, `wwwroot/js/app.js`, `live.js`, `guide.js`, `wwwroot/css/app.css` | Incremental screens/components and JS modules consistent with CSP, lazy tabs, mobile; retain old menu/flows. |

## 4. API contract and command rules

Existing endpoints are authoritative, e.g. `/api/leads`, `/api/contacts`, `/api/enrollments`, `/api/portal/enrollments`, `/api/intake/live/...`, `/api/conversations`, `/api/meta`. See `docs/API.md`; enumerate exact route shapes in M0. No breaking renames, no changing existing enum/payment kinds silently, no weakening intake replay/authorization. Add fields only when old client tolerates them; keep old fields. New API examples below are **proposed**, not verified routes. Prefer additive endpoints and current route convention rather than adding a redundant API version tree.

| Proposed method/path | Purpose | Authorization + invariants |
|---|---|---|
| GET `/api/contacts/{id}/student-360` | Summary with per-tab counts | Staff scoped; contact alone does not grant child rows; finance-specific DTO |
| GET `/api/contacts/{id}/timeline?cursor=&size=` | Merge scoped events without copies | Advisor/Admin/approved Coordinator subsets; stable ordering; filter prior to aggregate |
| GET/POST `/api/services` | List/maintain catalog | Read approved roles; Admin write; stable legacy code |
| POST `/api/services/{id}/document-templates/publish` | Publish checklist version | Admin, validation, no mutation of published versions |
| PUT `/api/enrollments/{id}/documents/{docId}/verification` | Verify/reject checklist metadata | Coordinator/Admin assigned scope; version, evidence/expiry; nested ID check |
| GET/POST `/api/partners/{id}/sites` | Partner locations | Admin write, scoped read; parent match |
| POST `/api/partners/{id}/agreements/publish` | Version agreement | Admin or specifically approved Finance; audit; no retroactive edits |
| GET `/api/enrollments/{id}/handover-history` | History | Staff permitted; partner only own permitted projection |
| POST `/api/enrollments/{id}/transfer-partner` | Explicit change | Admin; revoke old access, no silent course transfer; operation ID + version |
| GET/POST `/api/price-books`; POST `/api/price-books/{id}/publish` | Price versions | Finance/Admin; non-overlap; approved snapshot |
| GET `/api/enrollments/{id}/finance-summary` | Receivable/settlement projection | Finance/Admin; separate portal tuition-only DTO |
| POST `/api/enrollments/{id}/installments` | Payment plan | Finance/Admin; accepted terms/version; future schedule, no historic fabrication |
| POST `/api/enrollments/{id}/adjustments` | Append adjustment | Finance/Admin approved policy; unique op; reference, amount bounds |
| POST `/api/partner-settlements` | Draft settlement | Finance/Admin; distinct source rows, no duplicate allocations |
| POST `/api/courses/{id}/waitlist` | Add waitlist entry | Staff according to scope; unique active entry; no occupied capacity |
| POST `/api/courses/{id}/waitlist/{entryId}/promote` | Promote atomically | Coordinator/Admin; version + transaction + capacity |
| POST `/api/enrollments/{id}/transfer-course` | Move class | Authorized scope; course match, capacity, version; previous enrollment preserved on failure |
| POST `/api/templates/{id}/publish` | Publish new version | Admin; immutable old snapshot; no arbitrary executable expressions |
| POST `/api/enrollments/{id}/progress-records` | Record evidence | Coordinator/Admin/accepted Partner only assigned subset; idempotent source |
| GET/POST `/api/exam-events` | List/manage exam schedule | Coordinator/Admin; event provider separate from training partner |
| POST `/api/enrollments/{id}/exam-attempts` | Record attempt | Staff scope; unique attempt number and operation ID |
| POST `/api/enrollments/{id}/exam-attempts/{attemptId}/results` | Record/correct result | Authorized verified actor; source and event validation; retain history |
| GET `/api/reports/{reportCode}` | Scope + definitions + filters | Role-specific projection, bounded dates/page size; never count hidden rows |
| GET `/api/reports/{reportCode}/export` | Controlled CSV | Same scope; audit, field allowlist, CSV injection defense |

Use authenticated cookie + X-CSRF-TOKEN for internal mutations, not bearer token in browser. Intake endpoints keep server-to-server scoped credential, timestamp/replay validation, HTTPS. Request validation: allowlist enums, max string lengths, bounded date ranges/pages/batches, integer VND checked arithmetic and units; never trust actor/owner/partner/verified flags in body. Existing error schema `{error: ...}` with trace id for 500; keep status semantics 400 invalid/CSRF, 401 no auth, 403 role disallowed, 404 not found/out-of-scope, 409 stale/duplicate conflict, 429 rate limit, 503 disabled/unavailable. Do not leak entity existence in errors. Existing CSRF implementation returns 400; do not break tests.

Example **proposed** mutation: POST `/api/enrollments/123/transfer-course` body `{ "courseId": 456, "version": "<current-guid>", "operationId": "<uuid>", "reason": "Lop cu doi lich" }`. Server loads allowed enrollment and target, checks role + scope + service + partner + capacity, does all writes in same DB transaction, records history and audit, updates version. Success returns current projection or current compatible response. Reuse same operation only for exact same canonical payload; wrong payload 409; new retry after conflict needs fresh version and clear user confirmation. Use internal idempotency table for new commands only if current pattern insufficient; no secret/PII in payload fingerprint.

## 5. Data consistency and performance

- `Version` GUID concurrency tokens for mutable records; `Version` rotates on actual write. For capacity and money, concurrency is multi-row invariant: enforce within one SQLite write transaction (e.g. verified provider-supported immediate writer lock or conditional atomic update) plus check/unique constraints; not a read-check followed by independent insert. Handle busy/locked with bounded retries at safe idempotent boundary, never return success before durable commit. Test under concurrent real requests.
- Foreign keys enabled per connection, restrict deletes for histories. Hard delete not exposed; retirement/cancel/supersede. Add indexes for filtered scope, cursor, date, source uniqueness, FK; query plan review. No adding global `UNIQUE Phone`, as shared phones allowed. Do not unique-index unknown duplicate legacy data until preflight proves constraint safe. SQL parameters/EF, no interpolation of input into raw SQL.
- Query read models with `AsNoTracking`, select DTO, page at DB, keyset cursor for large timeline, stable tie-breaker. Avoid N+1 and memory loading of all lead events. Keep records UTC DateTime consistent with existing converters; business period boundaries derive from Asia/Ho_Chi_Minh. Preserve source timestamps, use recordedAt fallback only visibly labeled. Source user/event IDs TEXT. Money integer `long`, check overflow and nonnegative amounts where appropriate.
- For new outbox/internal scheduled work, reuse existing FollowUpRules/Executions + Activity SourceKey where safe. Distinguish attempt from sent; no external side effect from a DB transaction. Worker leases/retry bounded; preserve existing LIVE queue state. One SQLite writer instance; no rolling dual writers. Queue/backpressure monitoring, capacity planning before scale.

## 6. Security & privacy architecture

- Authorization policy matrix in 01. Check scope for every row and nested ID. Admin rights not broadened to secret access. Partner scope must check current partner, active, consent/correct purpose, handover, status on each request; revoke existing session access to resource immediately, not just hide menu. Student only linked ContactId; finance allowlist columns; API never serializes full EF objects from new endpoints. Disabled account/session security stamp must be verified per configured strategy and tests. Branch/organization filtering is opt-in only after all reads/writes/exports are scoped; single-tenant baseline cannot serve two organizations safely by metadata alone.
- Preserve security headers (CSP self, X-Robots-Tag noindex/noarchive, Cache-Control no-store, Referrer-Policy); no CDN or inline scripts that require weaker CSP. HTTPS reverse proxy trusted IP, secure cookie, least privilege, no new public port. MFA for admin is an optional approved Identity enhancement; don't enforce until recovery codes/session migration tested. Do not log search query, raw contact, token, exception payload. Audit allowlisted safe IDs + actor/action/time/source/correlation/outcome; no full snapshots with PII. Export and access events also audit.
- Credential isolation: server-side secret/env only, per integration/kênh token with hash and rotation; no secret in prompt, Git, browser, sample file, logs, screenshot. Retain `DataDir/keys` securely for Identity DataProtection; don't move or regenerate it without explicit session-impact plan. No SSH root, unrestricted Docker socket, broad OCI or Coolify token. Use scoped service identity/approved staging destination.
- Data minimization: no raw CCCD/health images, no file upload to public paths, avoid raw identity number. Mask phone in list if role scope does not require reveal; privacy review per purpose; no unrestricted bulk export. Retention schedule per data class (lead/events/messages/finance/audit/backup) approved before production, including legal hold, purge of expired non-required data, withdrawal effects, backups and cross-border review. Restrict PII in QA to synthetic; do not copy production snapshot into dev/staging without approved isolated procedure.
- External actions: intake/Google Calendar/TikTok/Zalo/DAT/national APIs remain disabled for newly configured channels until account scope, legal purpose, source terms, credentials, costs and payload validated. Preserve current approved production behavior only after parity checks. No real sending, crawling or scraping as part of dev. Use existing sandbox/fixtures. No automated bypass of platform limits or consent.

## 7. Runtime configuration and feature flags (proposed names)

| Setting | Default / purpose |
|---|---|
| `V3__Enabled` | false; master UI gate, not a substitute for auth |
| `V3__Student360`, `V3__Catalog`, `V3__Finance`, `V3__Workflow`, `V3__Exams`, `V3__Reports` | false initially; enable independently on staging; server checks write availability |
| `V3__ExternalActionsEnabled` | false; preserve separate approved V2 configuration and existing source guard |
| `V3__DocumentStorageEnabled` | false; only metadata in scope; no raw uploads |
| `DataDir` | preserve actual configured mount and path; never point QA at production |
| `Live__Mode`, `Intake__Token`, `GoogleCalendar__*`, `Proxy__TrustedIp` | Preserve existing config contract; no secret values in docs |

Feature flags must distinguish hiding UI from denying new mutations; don't silently hide historical V3 data if flag off. Read and export by authorized roles for already-created rows, with maintenance mode if necessary. Flag off cannot guarantee old binary compatibility after schema changes. Implement safe startup guard on exact DB schema, write gate/migration lock, readiness separate from liveness (existing `/health` compatibility preserved). Do not run Seed or auto-upgrade production as a side effect of test, container entrypoint, or app start.

## 8. Deployment topology

Current source `deploy/compose.yml` binds 127.0.0.1:5085 to 8080, `manager-data:/data`, `manager-backups:/backups`, limits 1 CPU/1GB, restart and 30s grace. Actual Coolify configuration may differ; do not copy example over production. Preserve reverse proxy, HTTPS, DNS/noindex, named volumes and credentials. Staging isolated network/database/key ring/queues, no real integrations, no production mount. One native ARM64 application instance (unless runtime verified differently); no paid storage/API/resource changes. Docker image tag by immutable commit/digest; keep old image and verified rollback materials within free headroom. Backups protected; backup+restore drill and free-space check before migration; do not store real student backup in repository or public storage. See 03/04.
