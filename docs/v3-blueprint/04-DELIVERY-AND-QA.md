# 04 — Kế hoạch triển khai, QA và release gates

## 1. Quy trình thực hiện trên project hiện tại

Không tạo project mới hoặc thay thế repository. Đọc `AGENTS.md`, `README.md`, `docs/{MODEL,API,DEPLOY,QA,V22,BA-OPERATIONS}.md` và source thực tế; kiểm tra Git status/branch/HEAD. Ghi lại thay đổi chưa commit và bảo toàn chúng. Nếu workspace dirty hoặc không đúng repository, không reset/stash/checkout phá dữ liệu; dùng nhánh/worktree riêng nếu an toàn, báo blocker nếu chưa thể tạo. Baseline hiện có là tree SHA trong 00; pin commit thực tế. Chỉ commit các thay đổi của task vào branch do Codex tạo nếu workflow đã cho phép; không push main, merge, mở quyền production hoặc deploy khi chưa được duyệt.

### Milestones

| Mốc | Công việc | Đầu ra bắt buộc | Gate |
|---|---|---|---|
| M0 — Discovery | Repo/runtime inventory read-only; data model/API/feature baseline; QA cũ trên synthetic; xác định phụ thuộc, rủi ro, schema thực tế | `baseline.md`, `feature-parity.md`, `schema-inventory` (sanitized), baseline test output, ADR, effort breakdown | G0: đúng repo + không đụng production; blocker runtime không cản dev synthetic |
| M1 — Foundation | Scope policies, contracts, feature flags, catalog skeleton, migration framework/backup compatibility, fresh DB parity, migration fixture | Migration plan diff + code trên branch; tests schema 2/3/4/target, rollback, legacy API | G1: backup/restore + invariant checks trên copy PASS; no unexplained discrepancies |
| M2 — Recruitment & Student 360 | Lead filters/timeline, identity link, student projection, document checklist, preserve portals/LIVE | Màn hình/tab API, cross-owner/consent tests, review evidence | G2: lead conversion and LIVE parity, roles negative tests PASS |
| M3 — Catalog & operations | Partner sites/roles, agreement versions, course/intake/waitlist/transfer, workflow publication, progress, appointment/reminders | Modules incremental, source evidence, policy defaults safe/off | G3: concurrency + old workflow snapshot + handover/withdrawal tests PASS |
| M4 — Finance | Price version/snapshot, installments, payment adjustments, partner settlement draft, audit | Reconciliation exact ledger; finance role tests; no payment/edit/delete | G4: financial invariant and historical sums exact; policy pending => draft/off |
| M5 — Exam & reporting | Exam event/attempt/retry, verified progress, reports definitions/filters/exports, UI polish | Exam tracking, role-scoped dashboard, CSV security, mobile tests | G5: feature acceptance, scope and aggregation PASS |
| M6 — Release candidate | All regressions, dependency review, real-host browser, synthetic migration scale, ARM64 staging image if approved, documentation | PR-ready diff, release notes, QA report, signed-off runbook; no production action | G6: build + tests + restore + security + ARM64 verified; unresolved critical blockers NO-GO |
| M7 — Production cutover (separate authorization) | Verify cost/legal/privacy/rollback/readiness, approved maintenance, snapshot/migrate/verify, staged flags | Approval record, immutable image ref, recon report, operator sign-off, rollback readiness | G7: owner explicit approval, production reconciliation PASS before writes; verify cost after usage posted |

Dependency order: M1 establishes safe schema. Later features may add tables in development, but avoid shipping partial target schema; either bundle a reviewed V3 migration before staging/cutover or allocate explicit additional versions if already applied to any shared DB. Never change contents of a published migration script/hash. M2–M5 implement independently where practical; no unnecessary refactor. At end of every milestone run affected tests and baseline smoke; release full regression. Use synthetic fixtures only. Do not wait for permission to implement local safe changes, but stop at irreversible, external, production or cost gates.

## 2. Baseline tests from repository

Repo QA notes dated 06–07/12/2026 report successful local .NET/Windows, API, operations/LIVE/browser and backup tests with synthetic data, but Docker CLI absent and ARM64 Coolify execution unverified. These are historical reports; Codex must re-run on the actual branch, distinguish real execution, fixture/mock, blocked and not run. Never claim successful production deploy from local publish or cross-compile.

Inspect each script first (especially launch, env overrides, file paths, network and reset behavior), use dedicated `DataDir`, temporary ports, isolated keyring, sandbox/disabled external integrations. No real DB, no secret, no network calls to actual provider in test. Representative local commands (run only if environment supports; use exact syntax from current repo):

```powershell
dotnet --info
dotnet restore src/DKHLX.Web/DKHLX.Web.csproj
dotnet build src/DKHLX.Web/DKHLX.Web.csproj -c Release --no-restore
py -3.12 tests/smoke_api.py
py -3.12 tests/windows_acceptance.py
py -3.12 tests/operations_acceptance.py
py -3.12 tests/operations_migration.py
py -3.12 tests/live_acceptance.py
py -3.12 tests/live_ui.py
py -3.12 tests/direct_live_acceptance.py
py -3.12 tests/community_live_acceptance.py
py -3.12 tests/guide_acceptance.py
node --test tests/community-live.test.mjs tests/tikfinity.test.mjs tests/live-worker.test.mjs
node --check src/DKHLX.Web/wwwroot/js/app.js
node --check src/DKHLX.Web/wwwroot/js/live.js
node --check src/DKHLX.Web/wwwroot/js/guide.js
dotnet list src/DKHLX.Web/DKHLX.Web.csproj package --vulnerable --include-transitive
```

Use `python`/`python3` equivalent on Linux where appropriate. `tests/ui_mock.py` supplements, never substitutes, real backend/UI. Node worker install/audit only in isolated temp environment, lockfile `npm ci` and audit registry under allowed network; document offline blockers. Validate PowerShell launcher syntax, bash syntax, Docker Compose config, image build and run on real ARM64 staging when authorized; synthetic routes only. Check dependency audit for direct/transitive and relevant image components; no blanket dependency upgrades.

## 3. Acceptance test matrix (FR traceability)

Each test must record case ID, build commit, DB version, environment, dataset synthetic, steps, expected vs actual, exit status, evidence location, PASS/FAIL/BLOCKED/NOT RUN. Required tests include API and real-host UI where relevant; concurrency cases use parallel requests and real SQLite, not mocks. Expected outcomes are specifications, not results already achieved.

| ID | Scenario | Expected |
|---|---|---|
| QA-R01 | V2 login/logout/password, disabled account and portal | Same behavior, no default password; scope and session restrictions intact |
| QA-R02 | Lead list/Kanban/filter/import/export | Old UI, API contracts, pagination, CSV preview/dedupe and phone as text work |
| QA-R03 | Lead conversion + activities/CTV attribution | One enrollment, old task transfer rules and attribution snapshot intact |
| QA-R04 | Existing payments/tuition/referral and cancellations | Ledger and workflow parity; no automatic refund |
| QA-R05 | LIVE adapter, worker, intake, retries and gaps | Same event IDs, ACK after durable write, DLQ/restart, no real external send |
| QA-R06 | Existing student/partner portal + ICS | Row/field restrictions, handover, withdrawal, and calendar contract preserved |
| QA-R07 | Windows one-click launcher and connectors, existing documentation | Start/connect on isolated DB, no config rewrite, no new exposure |
| QA-R08 | V3 flags off on migrated DB | V2-compatible API/UI, existing data, no new side effects; authorized reads of existing V3 rows remain possible |
| QA-L01 | Duplicate replay 100 events; same identity across sessions | No duplicates; stable IDs, queue state preserved |
| QA-L02 | Same name/phone shared, absent phone, 64-bit provider id, unverified link | No false merge; admin evidence guard; text ID preserved |
| QA-L03 | Many leads one contact, different owner/service | Timeline scoped row-by-row, no exposure or overwritten lead |
| QA-L04 | Filter phone/consent/service/source/date, cursor paging and late event | Counts/order correct; last interaction monotonic |
| QA-L05 | Withdraw contact/marketing permission while draft pending | Cancel/disallow corresponding send and partner access per purpose; audit |
| QA-L06 | Unauthorized intake/timestamp/replay/cross-channel, malformed payload | Existing guards reject; no unexpected rows/secret in response |
| QA-S01 | Contact has A1 enrollment and B lead/enrollment | Single contact, correct cards and tab counts |
| QA-S02 | Student/Advisor/Coordinator/Finance/Partner views and direct nested API | Only permitted DTO/rows; no chat/referral/internal notes leakage |
| QA-S03 | Parallel conversion with same LeadId/operation and 1 seat | Exactly one enrollment; all tasks/seat writes atomic; replay safe |
| QA-D01 | Publish checklist version with required item; old enrollment | Old items/Complete unchanged, new snapshot matches version |
| QA-D02 | Receive/reject/expire/verify, unauthorized actor, skip required | Proper validation, audit, version conflicts and evidence |
| QA-D03 | Legacy complete and raw health/CCCD upload attempt | No inferred verified status; no raw upload/storage/export |
| QA-P01 | Training partner, multiple sites and separate Exam partner | Correct roles, no duplicated partner and no assumed license |
| QA-P02 | Versioned agreement and historical enrollment | New terms effective only for new/explicit approved amendments |
| QA-P03 | Accepted handover -> revoke/cancel/transfer/inactive | Immediate old portal access loss, history retained |
| QA-P04 | Cross-partner nested id/export/aggregate | No leakage, 403/404 by existing contract |
| QA-F01 | Change active price, enroll before/after, legacy manual fee | Exact immutable snapshot; legacy amounts unchanged |
| QA-F02 | Tuition/referral with different Recipient, installment/unknown due date | Correct separate sums and debt; no fake overdue; no double count |
| QA-F03 | Duplicate operation, differing payload, concurrent receipts/refunds | Only one committed write per op; exact totals and bound checks |
| QA-F04 | Cancel after partial pay, manual approved refund/adjustment | Finance task; no auto debit/refund; append-only references; totals correct |
| QA-F05 | Settlement draft, duplicate allocation, close, correction | No double allocation, immutable close; unsupported terms remain draft |
| QA-F06 | Historical ledger comparison + restricted roles/export | Count/PK/Kind/Recipient/Amount/OperationId exact; student own tuition only |
| QA-C01 | 1 remaining seat, 2 requests; waitlist | One winner; waitlist no seat; 409 conflict handling |
| QA-C02 | Move course with invalid partner/service/full or stale version | No partial move; old class retained |
| QA-C03 | Promote waitlist, cancel enrollment, capacity and intake dates | Atomic promotion, policy-aligned count, no phantom seats |
| QA-C04 | Invalid dates, retired course, session edits, portal visibility | Validation; historical sessions retained, only correct class visible |
| QA-W01 | Publish workflow vN+1 and create enrollment after effective date | Old template/step snapshot unchanged; correct new version |
| QA-W02 | Invalid prerequisite, unauthorized transition/skip/reopen | Rejected; audit valid transitions; no arbitrary code execution |
| QA-W03 | Parallel step updates | One wins; stale version returns 409; no lost update |
| QA-W04 | Repeat rule execution and due anchor calculation | Stable SourceKey, single task per event; no external send |
| QA-T01 | Record manual/partner/import progress with verification | Source and verification labeled; no fake official eligible state |
| QA-T02 | Supersede/correct duplicate progress | No double-count; old history remains |
| QA-T03 | Unauthorized partner and incomplete required steps | Reject write; internal % distinct from legal condition |
| QA-A01 | Appointment scheduled, rescheduled, no-show, Waiting review | Old history and owner preserved, VN timezone correct |
| QA-A02 | Handover CTV/disable user and finance specialist tasks | Correct task scope; old owner cannot access; no false attribution |
| QA-A03 | Reminder repeat/restart, cancellation, calendar disabled | Dedup, no wrong reminders; no external data transmission |
| QA-E01 | One exam event for multiple training partners | Attempts correct; no forced same partner |
| QA-E02 | Failed/absent then re-register, cancelled event | New attempt; prior history intact; no fake failure |
| QA-E03 | Result per component and overall verification, correction | No unverified pass; versioned policy components; corrections audited |
| QA-E04 | GPLX status unknown and exam passed | No inference issued/received; only documented state updates |
| QA-B01 | Known synthetic funnel/cohort, lead vs contact/event | Correct numerator/denominator and cutoff, no mix of cohorts |
| QA-B02 | Revenue/receipts/debt/settlement and exam pass rate | Exact definitions, unknowns separate, tuition not referral revenue |
| QA-B03 | Filter date boundary at midnight VN, owner/partner/course | Correct [from,to) and scoped counts; no hidden-row aggregate |
| QA-B04 | CSV malicious values and exports with restricted fields | Formula escaping, no unauthorized PII, audit, VND/text safe |
| QA-X01 | Unauthenticated, wrong role, nested IDOR, bulk/export/timeline | 401/403/404 per contract, no data leaks |
| QA-X02 | CSRF missing/invalid, XSS payload, SQL injection, invalid enum/size | Rejected or escaped; CSP/no-store/noindex intact |
| QA-X03 | Token rotation/revoke, scoped integration identity, secrets | Old token invalid; no raw key after issue; no log exposure |
| QA-X04 | Disabled user and consent withdrawal during active session | Scope re-evaluated on requests; revocation effective |
| QA-X05 | Audit mutation/access/export and privacy minimization | Actor/action/trace/record/time correct; no raw PII/secret |
| QA-X06 | Backup path/permissions, no raw docs, staging/production isolation | Unsafe path/actions refused; synthetic DB/keys/ports separate |
| QA-M01 | Migrate schema 2→3→4→target, separate backups | Correct historical guard, full reconciliation, no intermediate data loss |
| QA-M02 | Migrate 4→target, re-run, unsupported/corrupt/missing schema and injected failure | Idempotent verified no-op; invalid case fail closed; rollback transaction |
| QA-M03 | Fresh target vs migrated target | Intended schema/index/constraint parity; no silent seed reset |
| QA-M04 | Backup/restore every supported version, old/new binaries, keyring plan | All valid supported backups work, wrong binary/version rejected safely |
| QA-M05 | Full disk/DB busy/migration lock/active writers/WAL (simulate on synthetic) | Refuse unsafe migration; original protected; no WAL deletion |
| QA-M06 | Pre-write rollback and post-write rollback simulation with synthetic new payment/lead/event | Pre-write restore clean; post-write requires delta reconciliation or roll-forward, no committed write lost |

## 4. Non-functional acceptance and UI

Proposed targets, not claims about current performance. Measure baseline on same machine/dataset and report median/p95, memory/disk and failures, not only happy path. Start synthetic scale e.g. 10k contacts, 20k leads, 5k enrollments, 100k interactions; adapt to actual volumes without using actual PII. Query page default 20–50, bounded 100 if existing API differs preserve V2; timeline keyset, no unbounded full scan. Aim p95 staff list/summary under 1s, dashboard under 2s, mutation under 1s outside queue backlog on representative staging; no unexplained regression >20% vs baseline. These targets may need adjustment after M0 benchmark. Measure live burst (100 events/batch, repeats/restart, durable ack/queue latency), sustained load, write contention, native ARM64 CPU/RAM, disk use and app memory within actual deployment limit. Do not raise OCI resources or change Compose resource settings without approval; resolve performance by bounded queries and scheduling first. Migration time/disk measured, not guaranteed.

Browser actual backend test: desktop 1366+ and mobile 390px; Chrome/Edge available; Firefox if available. Confirm Vietnamese diacritics, VND format, dates and midnight boundaries, keyboard/focus, labeled form fields, no horizontal overflow, loading/empty/error, disabled role tabs, search/CSV, confirmation for sensitive changes, 409 UX. Screenshot evidence synthetic only. UI mocked tests are supplementary. Accessibility baseline (labels, focus, color contrast, navigation); no claim WCAG certification without dedicated audit.

## 5. Deployment plan (staging first; production approval separate)

### Before staging

- Verify actual environment through authorized read-only access: GitHub commit, Coolify project/environment/application UUID, OCI home region/tenancy entitlement and billing, compute shape/memory, volumes/backups, usage/cost/credits/limits, quota, budget alerts, current resource and disk headroom, reverse proxy/DNS/HTTPS/noindex. Do not infer free tier from shape/limit or claim zero cost from estimator/budget. Use minimal IAM/Coolify read scope, no root or secret extraction.
- If access/evidence unavailable or new cost risk, block the relevant infra step, report exact missing info. Continue local tests. Do not create resources, change billing, delete workloads, increase volume, enable third-party paid APIs, or upload real DB to staging.
- Native Linux ARM64 image: build from immutable commit, verify `linux/arm64` architecture, actual native SQLite and Node worker run, real HTTPS route + health, restart/persist volume, logs and noindex. Cross-platform publish is not equivalent. Staging must use separate volume/keyring/queue and synthetic data, flags off by default, no real messaging. Do not run staging on production volume or change DNS/WP/SEO.
- Rehearse upgrade and restore on synthetic old schema copies. Benchmark downtime and disk, measure old/new images and backups. Produce stage approval checklist. If ARM64 staging not available, status BLOCKED; no production deploy.

### Production (only after explicit approval)

1. Approve business templates, data protection/transfer/retention, integration scopes and cost; review release and QA report, assign operator, agree maintenance window and maximum outage. Verify exact image digest/commit, safe old image and schema, restore drill, backup destination, available disk and credentials.
2. Pause write ingress safely, preserve adapter durable pending queue, record observed gaps, stop all writer processes. Verify lock/sidecars, consistent snapshot and separate secure key/config backup; check hashes and old schema. Never remove a named volume, WAL, or keyring to make command succeed. See 03.
3. Execute reviewed migration once with explicit offline confirmation in target volume and correct binary, no auto upgrade. Verify version, integrity, FK, exact protected data reconciliation. Abort on discrepancy; pre-write rollback as in 03.
4. Start new app on existing authorized route with V3 flags off. Check `/health` plus readiness (schema, DB, migration status), login, old API/role/portal, read-only checks for ledger, lead and queue, error logs, proxy headers. Controlled synthetic probes only in isolated staging; no dummy transactions in production.
5. Approve resume of legitimate writes/ingestion with old approved scope. Enable V3 feature flags individually after owner validates; monitor queue ack/retry, errors, database locks, resource/disk/health, auth, no unexpected sends or financial changes. No new live providers automatically. If issues after writes, roll-forward or lossless rollback per 03, never blind restore pre-cutover snapshot.
6. Post-deploy evidence: exact digest, schema, checks and times; compare resource inventory and usage/cost once billing window posts. If cost evidence delayed, report pending, not zero. Keep verified rollback materials until approved retention. Rotate temporary credentials, revoke elevated access. No unsolicited changes to WordPress or other workloads.

## 6. Definition of Done / release report

- All 14 FR groups mapped to actual changes + acceptance tests; baseline features unchanged or intentional owner-approved compatible delta. No broad rewrite, no unnecessary dependency. Source review includes security, privacy, migration/rollback and concurrency. Document changed paths, feature flags, API examples, migration schema, operations/backup, UI user guide, known issues and compatibility.
- Build Release and required tests executed with evidence, no unexplained failures; BLOCKED/NOT RUN cannot be called PASS. Preserve historical QA evidence. Independent review pass: review diff against AGENTS, negative tests, logic/transaction edge cases and source leakage; implement fixes and re-test. Do not invent a second reviewer if one was not available.
- `release-report.md`: branch/HEAD, baseline vs target, changes per FR, exact commands/exit codes, environments, pass/fail/blocked table, migration and financial reconciliation, ARM64/deploy/cost/consent status, unresolved decisions/risks, approval gates, rollback runbook and follow-up. No actual data/keys or production snapshots committed. `git diff --check` and inspect only task files; preserve user changes. Mark RC when local done but staging/production blocked; never label production-ready solely from mock tests.
- Must fail closed for migration mismatch, data discrepancy, security leak, unproven backup restore, scope ambiguity affecting real data, unresolved high severity vulnerability, unverified cost for infra changes or missing explicit prod approval. Provide concrete next action/owner; do not bypass or claim completion.
