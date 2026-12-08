# 03 — Data model, database migration & reconciliation

**Status:** technical migration specification, not executable DDL. Do not run against live DB. Names/DDL need confirmation against actual schema and EF mappings. Source currently SQLite schema 4, not MariaDB. Proposed target schema 5 only if unused. If deployed provider or schema differs, report blocker and design the appropriate migration separately; no conversion by guess.

## 1. Existing model to preserve

| Existing entity / table (verify actual name) | Existing responsibility | V3 action |
|---|---|---|
| Contact, Lead, Enrollment | Person, need, enrollment; LeadId unique when set | No new Student table. Preserve PKs, relationships, consent, timestamps, service strings, owners, status, version. |
| Partner, Course, Sessions | Partner/courses/schedule | Extend, do not copy duplicate training schools. |
| JourneyTemplate, TemplateStep, StudentStep | Version and step snapshot | Preserve current chain/IDs/order/status and snapshot. Extend policy metadata; no auto republish. |
| DocumentCheck | Checklist + Complete | Keep original value; append verification metadata without asserting historical verification. |
| Activity, ActivityChange, AssignmentChange, AttributionEvent | Work, CTV history, attribution | Preserve original linkage/times, no reconstructing missing events. |
| Payment | Immutable tuition/referral receipts/refunds, Recipient, OperationId | Preserve every row and exact amount/kind; append only, no re-key. |
| AuditLog, SchemaInfo | Audit + DB version | Preserve old audit, add migration history and new events only. |
| Identity tables, AppUser | Users/password hash/role/portal linkage | Do not reinitialize accounts, salts or role membership; key ring separate. |
| IntegrationClient, LiveChannel, LiveSetting, LiveSession, LiveGap, LiveInteraction, SocialIdentity, ContactPermission, Conversation, CustomerMessage, CareChange, FollowUpRule, FollowUpExecution | Source data, queue, consent, inbox, automation | Preserve raw source IDs, queues, statuses, permissions, history, hashes and retry/gap state. Do not reset worker cursors or replay externally. |

Source references: `Data/AppDb.cs`, `Domain/Entities.cs`, `Domain/CustomerChannels.cs`, `Data/LiveV4.sql`, `docs/MODEL.md`, `Services/Rules.cs`. Table names are often DbSet names rather than singular entity names, e.g. `Schema`, `Templates`, `Sessions`, `Documents`, `Messages`; verify sqlite_master and model before writing SQL.

## 2. Logical relationship after expansion

```mermaid
erDiagram
 CONTACT ||--o{ LEAD : has
 CONTACT ||--o{ ENROLLMENT : registers
 LEAD o|--o| ENROLLMENT : converts
 CONTACT ||--o{ SOCIAL_IDENTITY : identifies
 CONTACT ||--o{ LIVE_INTERACTION : links
 CONTACT ||--o{ CONVERSATION : has
 ENROLLMENT ||--o{ STUDENT_STEP : snapshots
 JOURNEY_TEMPLATE ||--o{ TEMPLATE_STEP : defines
 JOURNEY_TEMPLATE ||--o{ ENROLLMENT : version
 SERVICE_DEFINITION ||--o{ PRICE_VERSION : catalog
 SERVICE_DEFINITION ||--o{ DOCUMENT_TEMPLATE_VERSION : checklist
 PARTNER ||--o{ PARTNER_SITE : operates
 PARTNER ||--o{ COURSE : provides
 PARTNER ||--o{ PARTNER_AGREEMENT_VERSION : terms
 ENROLLMENT ||--o{ HANDOVER_EVENT : history
 COURSE ||--o{ COURSE_WAITLIST : waits
 COURSE ||--o{ COURSE_SESSION : schedules
 ENROLLMENT ||--o{ COURSE_ASSIGNMENT_CHANGE : moves
 ENROLLMENT ||--o{ DOCUMENT_CHECK : contains
 ENROLLMENT ||--o{ TRAINING_PROGRESS_RECORD : observes
 ENROLLMENT ||--o{ EXAM_ATTEMPT : attempts
 EXAM_EVENT ||--o{ EXAM_ATTEMPT : schedules
 EXAM_ATTEMPT ||--o{ EXAM_COMPONENT_RESULT : records
 ENROLLMENT ||--o{ PAYMENT : ledger
 ENROLLMENT ||--o{ INSTALLMENT : plan
 ENROLLMENT ||--o{ RECEIVABLE_ADJUSTMENT : adjusts
 PAYMENT ||--o{ PAYMENT_ALLOCATION : allocates
 INSTALLMENT ||--o{ PAYMENT_ALLOCATION : allocated
 PARTNER ||--o{ PARTNER_SETTLEMENT : reconciles
 PARTNER_SETTLEMENT ||--o{ SETTLEMENT_LINE : items
```

Cardinality for legacy nullable links (Lead/Partner/Course) must stay nullable when existing data unknown. New tables can be optional until features enabled. Only adopt tables justified by FR/acceptance; reuse current entities if equivalent. A read projection is not a duplicated data store.

## 3. Proposed data dictionary / migration groups

Conventions: retain existing int PKs/Identity string IDs; new tables int PK or long for high volume, GUID string for concurrency/operation, SQLite TEXT for external IDs. UTC timestamps consistent with existing EF mapping. VND INTEGER (Int64). Actor references Identity id when known; nullable for legacy and system. Version on mutable aggregate; immutable events have op/source id instead. `FK` restrict/no-action for historical records; no broad cascading delete. Indexes scoped to supported queries, all actual names verified before DDL. Use unique composite scopes only after data review; no fake defaults for dates, finances, verified status. If actual model differs, adapt to it.

### Catalog / partner / organization

| New or expanded structure | Fields (logical) | Keys / guard |
|---|---|---|
| ServiceDefinition | Id, Code, LegacyCode, DisplayName, Type, Active, effective dates, PolicyRef, Version | Unique stable Code; legacy mapping exact; keep legacy Service columns |
| Partner (extend) | Code nullable, verificationStatus nullable, verifiedAt/By nullable | Existing ID; keep Name/Phone/Address/Notes/Active |
| PartnerRole | PartnerId, RoleCode | Unique (PartnerId, RoleCode); roles Training/Exam/etc only verified/configured |
| PartnerSite | Id, PartnerId, Name, Address, Active, Version | FK, index PartnerId/Active; no fabricated site from missing address |
| PartnerCredentialMeta (optional) | PartnerId, type, reference masked, status, effective/expiry, evidenceRef | Metadata only, no raw docs; unknown old status |
| PartnerAgreementVersion | Id, PartnerId, ServiceDefinitionId, SiteId nullable, VersionNo, ValidFrom/To, state, TermsRef, approvedBy/At, fields for approved financial terms | Unique family+version; no overlap active scope; published immutable |
| Organization/Branch (optional gated) | Id, Code, Name, Active; Branch.OrganizationId | Default single org only if mapping confirmed; explicit grants/scope; no SaaS tenant migration required |

### Enrollment / documents / workflow

| New or expanded structure | Fields (logical) | Keys / guard |
|---|---|---|
| Lead, Course, Enrollment (extend) | nullable ServiceDefinitionId; optional new BranchId only after approved mapping; Enrollment.PriceVersionId nullable, AgreementVersionId nullable, terms snapshot reference; retain legacy strings/amounts | FK nullable; no rename or reset old columns; no historic price fabricated |
| DocumentTemplateVersion | ServiceDefinitionId, family/version, state, effective dates, approved metadata | Unique family+version; old immutable |
| DocumentTemplateItem | VersionId, Code, Title, Required, ApplicabilityCode, evidence/expiry rule | Unique (version,code); structured whitelist |
| DocumentCheck (extend) | TemplateItemId nullable, Status nullable, RequiredSnapshot nullable, VerifiedAt/By, ExpiryAt, Reason, EvidenceRef, Version | Preserve Complete; legacy Complete maps to UI `Legacy recorded`, not Verified; new states validated |
| JourneyTemplate/TemplateStep (extend) | Publication metadata nullable, effective dates, PolicyRef; StepCode, Required, Prerequisite, DueAnchor, EvidenceRule, allowed role | Keep PreviousId and Position uniqueness; legacy versions cannot be auto marked verified |
| StudentStep (extend) | step metadata snapshot nullable, completion source, verifier, optional evidenceRef | Keep IDs, Version, status/order/times; no rewrite titles |
| StepTransitionEvent | EnrollmentId, StudentStepId, From/To, ActorId, At, Reason, Source, OperationId | Unique op; immutable, nested FK/validation |
| HandoverEvent | EnrollmentId, PreviousPartnerId?, PartnerId?, Action, At, ActorId?, PermissionRef/EvidenceRef, reason, OperationId | Immutable, new actions only; no invented past events |

### Classes, progress and exam

| Structure | Fields (logical) | Keys / guard |
|---|---|---|
| Course (extend) | Code?, SiteId?, IntakeOpenAt/CloseAt?, State?, Version | Keep Capacity/Service/Partner; derive legacy state from Active only as compatibility view; validate Capacity>0 |
| CourseSession (extend) | Version, optional site/type | Existing start/end/location untouched; End>Start for new writes |
| CourseWaitlist | Id, CourseId, EnrollmentId, State, RequestedAt, ActorId, Version | At most one active entry/course/enrollment; waitlist not seat |
| CourseAssignmentChange | EnrollmentId, OldCourseId?, NewCourseId?, At, ActorId, Reason, OperationId | Immutable, unique op; no manufactured historic transfers |
| TrainingProgressRecord | EnrollmentId, StudentStepId?, Category, Amount nullable (scaled integer or decimal representation), Unit nullable, OccurredAt?, RecordedAt, Source, SourceRecordId?, VerificationStatus, Actor, EvidenceRef, SupersedesId?, OperationId | No duplicate source record per approved scope; supersedes link, correction audit; no assumed official data |
| ExamEvent | Id, ExamPartnerId, SiteId?, ServiceCode/definition, ScheduledAt, capacity nullable, State, Source, Reference?, Version | FK training partner not required equal exam partner; event capacity only if known |
| ExamAttempt | Id, EnrollmentId, ExamEventId, AttemptNo, PriorAttemptId?, registration/attendance/outcome states, VerifiedAt/By?, source/evidenceRef, Version, OperationId | Unique (EnrollmentId,AttemptNo), op key, prior belongs to same enrollment; no fictitious attempts |
| ExamComponentResult | Id, AttemptId, ComponentCode, PolicyVersionRef, Outcome, Score nullable/unit, Source, VerifiedAt/By?, SupersedesId?, OperationId | Unique logical current component per attempt with append-only corrections; verify component applicability |
| LicenceTrackingEvent | EnrollmentId, state, source/ref, timestamp nullable, actor | No raw GPLX number by default; no inference from exam result |

### Price and finance

| Structure | Fields (logical) | Keys / guard |
|---|---|---|
| PriceBook / PriceVersion | book scope Service, Partner?, Site?; VersionNo, EffectiveFrom/To, Tuition/Referral/approved partner terms, included/excluded terms, state, approval | Stable scope key; no overlapping active price; nonnegative validated fields; Published immutable |
| EnrollmentTermsSnapshot | EnrollmentId, PriceVersionId?, AgreementVersionId?, snapshot VND and terms, source Manual/Catalog/Legacy, CapturedAt?, Actor? | One original snapshot + explicit amendment events, legacy original amounts retained as authoritative; no unknown price infer |
| Installment | Id, EnrollmentId, Amount, DueAt, State, Version, TermsSnapshotRef | Due date only when approved/known; schedule totals reconcile to terms and adjustment policy |
| ReceivableAdjustment | EnrollmentId, SignedAmount, Kind, Reference, Reason, At, Actor, approved metadata, OperationId | Append-only; nonzero amount, checked sum, unique op; don't double-count agreements |
| PaymentAllocation | PaymentId, InstallmentId, amount, operation/event ID, correction reference | Source same enrollment; allocations within payment net + approved refund policy; append-only corrections |
| PartnerSettlement | PartnerId, PeriodStart/End, State Draft/Reviewed/Closed, approval metadata, Version | Period non-overlap policy; immutable Closed snapshot |
| SettlementLine | SettlementId, EnrollmentId?, PaymentId? or approved source/ref, Amount, bucket, rule version, op key | Prevent duplicate source; no fabricated payable; verify aggregate allocations |

### Core / migration / operations

| Structure | Fields (logical) | Keys / guard |
|---|---|---|
| AuditLog (extend) | CorrelationId?, Outcome?, Purpose?, field allowlist, source?, optional target scope | No raw PII/token; old rows untouched; index At and Entity/RecordId if needed |
| CommandReceipt (if needed) | scope/action/operation ID, request fingerprint, result reference, CreatedAt | Unique operation within scope; no sensitive payload; same key/different payload conflict |
| SchemaMigrationHistory | FromVersion, ToVersion, script hash, AppliedAt, application commit, migration ID | Unique migration identity; no sensitive inventory; update Schema.Version last in transaction |
| MigrationIssue (restricted report, preferably external safe file) | Table, legacy PK or anonymized ref, issue code, reason, resolution | No auto merge/fix; don't log PII; resolve blocking issues before activation |

Indexes to review: (Lead.OwnerId,Status,CreatedAt), (Enrollment.OwnerId,Status,CreatedAt), (Enrollment.ContactId,CreatedAt), (Enrollment.CourseId,Status), existing unique LeadId, (Activity.OwnerId,State,DueAt), (Payment.EnrollmentId,Kind,Recipient,PaidAt), existing unique OperationId, (ExamAttempt.EnrollmentId,AttemptNo), (ExamEvent.ScheduledAt,State), (Progress.EnrollmentId,RecordedAt), scoped source event/identity indexes unchanged, (DocumentCheck.EnrollmentId,Status). Add only with query plan and safe preflight; avoid duplicating indexes. Cross-row constraints enforced in transactions plus DB unique indexes/checks. Keep `PRAGMA foreign_keys=ON` on connections, verify `foreign_key_check` after migration. Review SQLite ALTER constraints/table rebuild risk; prefer additive nullable columns/table creation, no `DROP TABLE`, no destructive table recreation in V3 migration without separate approved plan.

## 4. Known migration code hazards to address (from repository)

1. `SchemaInfo.CurrentVersion = 4`; `Services/Seed.cs` uses `EnsureCreatedAsync` then checks version; fresh database creation and upgrading existing DB are different paths. Do not use EnsureCreated to upgrade. Guard before seed/writes: validate existing file schema and nonempty version row, fail closed unknown/corrupt; never silently initialize a new DB in wrong mount. New empty DB schema parity with migrated DB must be tested. No seed of fake learners/payments.
2. `Services/OperationsMigration.cs` checks `is 3 or SchemaInfo.CurrentVersion`. Bumping current to 5 loses explicit recognition of version 4. Fix via explicit historical version predicates and test 2/3/4/5 behavior; preserve semantics and guard against mis-running old migration. Do not blindly swap version checks.
3. `Services/LiveMigration.cs` expects schema 3 and knows schema 4; ensure it recognizes already completed migration safely without accidentally applying to 5. `StagingUpgrade.cs` approval marker `.approve-dkhlx-v22-upgrade.json` accepts 2/3/4 and invokes legacy migration; do not reuse marker for V3 or auto-upgrade prod. Preserve legacy marker behavior for approved V2 staging, explicit guard on current target, no auto execution under wrong environment.
4. `BackupTool.Verify` accepts 2, 3 or `CurrentVersion`. After bump to 5, existing v4 snapshot could be rejected. Explicit support matrix 2,3,4,5 for backup/restore with integrity + FK validation; restore must also verify binary/schema compatibility and target path, not auto start old/new app wrong version. Test all snapshots. Key ring/config not included by SQLite BackupDatabase; protect and verify separately.
5. `Program.cs` CLI command dispatch and error message in Seed list old commands; add new offline command to explicit args path, keep old commands, update docs/launcher and version guard. Existing `/health` CanConnect does not prove schema/worker readiness; add separate readiness check before traffic and keep compatible `/health`.
6. Existing migration refuses WAL/SHM. Stop all writers including web/hosted worker/legacy containers, close DB connections, checkpoint through SQLite tooling; never `rm -wal/-shm` to force migration. Never copy only main DB while WAL active. Use BackupTool/SQLite backup API for consistent snapshots and confirm integrity.

## 5. Migration plan — expand, backfill, verify, activate

### M0 read-only discovery (no production secrets or row data)

- Record HEAD commit, image digest, runtime OS/arch, provider/engine/version, deployed schema, app config keys without values, mount and key directory, current resource baseline. Check staging vs production identification; never infer from domain name. Verify integration modes, queue/worker state and approvals. If permissions missing, report `BLOCKED` for runtime inspection; continue local planning and synthetic testing only.
- On approved database copy or through read-only access, inventory sqlite_master objects/columns/indexes/FKs, `Schema.Id=1` version, schema history, SQLite version, journal mode, DB file sizes + available storage, table counts, orphan counts, duplicate keys, unknown service/status values, existing capacities, current ledger totals grouped by kind/recipient and enrollment, active vs cancelled counts, distinct Contact/Lead/Enrollment/Identity, source queues/states, role membership counts. Do not output names/phones/messages or secrets to Codex logs. Use hashes or restricted machine-side reports for per-row comparisons.
- If runtime is schema 2 or 3, rehearse historical 2→3→4 chain with current and previous binaries on separate copies. If no safe compatible path, stop. If provider not SQLite or unknown schema, do not run SQLite SQL on it; create specific new migration proposal. If runtime already schema 5 or newer, select actual next version after diff, do not downgrade.

### M1 create migration code on branch

- Proposed CLI: `dotnet DKHLX.Web.dll migrate-v3 <new-backup-file> --confirm-offline` and optional `inspect-schema`/`migrate-v3 --dry-run` (new commands to implement, **not available today**). Dry run should use a temporary copy only, output DDL inventory, counts, blocking issues, disk estimate, expected version, no writes to source; no secret/PII. Design fail-closed path validation: existing DB, approved directory, no symlink escape/production alias in QA, distinct new backup path, explicit schema check, exclusive offline lock.
- Reuse BackupTool with version compatibility improvements. Take standalone consistent snapshot of schema 4, verify integrity+foreign keys+version, record checksum and secure path; backup file must be new. Verify old binary startup and restore drill on isolated copy before any actual change. Use transaction for additive DDL/backfill; validate shape, expected row counts/invariants, update version + MigrationHistory atomically last, commit, verify reopened DB. If error, roll back transaction and record failed code without PII; keep backup. Idempotence: already migrated exact expected schema -> no-op with verification; partial or mismatched -> fail closed, never silently rerun arbitrary SQL. If version guard fails, no changes.
- Preserve old tables and columns. Only add nullable fields and new tables initially. Use EF configuration and explicit SQL matching conventions; review generated schema for fresh install. No blind `EnsureDeleted`, `DROP`, destructive updates, delete/merge/reset, forced schema stamping, backfill of false facts. No hidden changes on startup. Record migration hash/commit/source version, count and check results.

### M2 backfill rules

| Old state | New state | Validation |
|---|---|---|
| Service strings in Lead/Course/Enrollment/Templates | Exact dictionary mapping, legacy string preserved; unknown codes stay unmapped + report | Counts unchanged, each recognized mapping matches exact legacy code; no automatic recoding |
| Existing Partner | Keep original PartnerId; role/site unknown until verified | No duplicate partner or license assertion; no forced new IDs |
| Existing Enrollment | Keep fees, course, template, partner, handover, owner, status, version | Do not recompute historical price/plan; optional `Legacy` marker/snapshot based only on existing amounts, no new effective date claims |
| Existing DocumentCheck.Complete | Preserve flag; verification source unknown unless stored evidence | No Verified status from boolean; all old checks preserved |
| Existing templates/steps | Preserve family, previous link, version, active, order/status, dates | Snapshot hash unchanged for old fields; new metadata nullable |
| Existing Payments | No changes to rows or amounts/recipients/kinds/op IDs; schedule/allocations absent until explicit enrollment-level approval | Exact money and row equality; duplicates/orphans block or quarantine by review, not auto fix |
| Existing handover, progress, exam info | Current flags remain; no backdated events, no derived attempts | History starts on migration/event time only if needed and clearly `BaselineObserved`, not past action |
| Existing LIVE identities/events/messages/queue | No backfill copies or reset; timeline projection reads current sources | IDs, unique source keys, contents, counts/status checks, no external sending |
| Existing users and access | Preserve roles, links, keyring; optional branch mapping only explicit | No privilege escalation or fabricated membership; old access remains same until approved |

Backfill chunked if volume warrants on copy; production V3 schema change offline. If unable to guarantee full atomic migration or downtime acceptable, split expand/backfill into separately reviewed schema versions, with resume checkpoints and compatible app behavior. No random generated new event IDs for old rows; use deterministic mapping keys. Reconciliation compares legacy column projections by ordered PK and hashed canonical representation inside secure environment; do not disclose row data in reports.

### M3 reconciliation contract (mandatory)

| Check | PASS condition |
|---|---|
| DB integrity | `PRAGMA integrity_check` returns `ok`; `PRAGMA foreign_key_check` 0 rows; schema exactly expected |
| Preservation | Every existing table row count and original PK set match before/after (new authorized rows explained separately); compare hash of legacy fields for protected tables; old FKs and status/versions unchanged unless approved specific mapping |
| Money | Exact sums and counts for each EnrollmentId/Kind/Recipient (and global); net tuition/referral identical; same Payment OperationId set; no inferred balances, no cents rounding; compare legacy reporting |
| Contact & enrollment | Contacts/Leads/Enrollments and lead→enrollment links same, shared phones preserved, no orphan or duplicate conversion |
| Workflow | Same Template IDs/versions, StudentStep order/title/state, deadlines and completed timestamps; original work and CTV history untouched |
| LIVE and auth | Same social/source IDs, raw event count/hash, gap/queue state, permissions, messages, integration metadata/hashes, user/role/portal mappings; no extra sends or replay |
| Schema parity | New blank DB initialized by reviewed code and migrated copy have matching intended schema/constraints/indexes, excluding benign sqlite_sequence values; V2 APIs functional on migrated copy |
| Restore | Verified schema 4 snapshot opens with correct old binary in isolated environment; new snapshot opens with V3; both integrity checks, login + financial/lead read/write synthetic probes |
| Operational readiness | Re-run all tests, explain differences; migration duration/disk measured on representative synthetic scale; no blocker/unknown critical scope |

Any unexplained discrepancy in protected data is NO-GO. A documented baseline anomaly is not permission to repair it; fix separately with explicit mapping/approval. Save structured `migration-report.json` + markdown summary, schema diff, backup hash/path redacted, old/new commit/digest, duration and check exit codes. No personal values in reports.

## 6. Cutover and rollback boundaries

- **Before cutover:** staging fresh + upgraded synthetic DB; test old/new binaries and migration scripts. Take final consistent production snapshot only after explicit approval, stop ingestion safely (durable adapter queue if approved, record any gap), stop writers and verify no active SQLite sidecars after safe checkpoint. Snapshot DB + encrypted key/config backup as authorized. Ensure disk free for DB + backup + temp/recovery + old/new images + queue; no new OCI resources. Record commit/digest/version and pause write traffic. Migration under exclusive lock; no parallel container writers.
- **Before resuming writes:** if migration or readiness fails, keep app offline, restore verified pre-upgrade snapshot via approved tool and restart verified old image on same mount; preserve failed copy securely for diagnosis, test identity/permissions/health and source queue parity. Use compatible backup tool and explicit offline confirmation. Rollback drill on staging first.
- **After writes resumed:** old snapshot restore would discard new leads, payments, assignments and events. Prefer roll-forward fix or flags off plus V3 compatible read path. If full rollback is unavoidable, stop writers, take verified V3 snapshot, produce explicit delta/reconciliation and reviewed replay/transform plan covering every post-cutover write and queue ack, obtain owner approval, test on copy; only then restore/replay if feasible. Do not simply restore schema 4 over V3 after writes; if lossless rollback not proven, do not execute it. Keep new DB and old snapshot until incident resolved.
- RPO target: no loss of committed data at planned migration boundary; actual disaster recovery objective requires approved backup policy. RTO/downtime measured from rehearsal and approved, not promised. No auto-delete backups or volumes; retention after approval. Backup same VPS alone is not disaster recovery; offsite encrypted copy to approved free destination only after privacy/cost review.

## 7. Example read-only checks (only on authorized SQLite copy)

These are illustrative checks using source-observed names, not migration SQL. Verify table/column names first. Prefer SQLite connection in read-only mode; do not open production with a write-enabled client. Output counts, not PII.

```sql
PRAGMA query_only = ON;
PRAGMA integrity_check;
PRAGMA foreign_key_check;
SELECT Version FROM Schema WHERE Id = 1;
SELECT COUNT(*) AS ContactsCount FROM Contacts;
SELECT COUNT(*) AS LeadsCount FROM Leads;
SELECT COUNT(*) AS EnrollmentsCount FROM Enrollments;
SELECT Kind, Recipient, COUNT(*) AS TxCount, SUM(Amount) AS TotalVnd
FROM Payments GROUP BY Kind, Recipient ORDER BY Kind, Recipient;
SELECT COUNT(*) AS DuplicateLeadGroups FROM (
  SELECT LeadId FROM Enrollments WHERE LeadId IS NOT NULL
  GROUP BY LeadId HAVING COUNT(*) > 1
);
SELECT COUNT(*) AS DuplicateOperationGroups FROM (
  SELECT OperationId FROM Payments GROUP BY OperationId HAVING COUNT(*) > 1
);
```

Do not print per-person financial details or `SELECT *` in a support log. Use protected equality checks locally for per-enrollment totals. No actual DB or SQL migration has been executed in this blueprint.
