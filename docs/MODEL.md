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
