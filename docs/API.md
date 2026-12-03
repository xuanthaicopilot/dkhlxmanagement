# API and integrations

All staff and portal routes use ASP.NET Identity cookie plus `X-CSRF-TOKEN` for mutations. Fetch token from authenticated page `data-csrf`. Roles and record scope enforced server-side. No general public search or student API without auth.

## Main endpoints

| Path under /api | Purpose |
|---|---|
| GET /me, /meta | identity and enum data |
| GET/POST /leads; GET/PUT /leads/{id} | leads, pagination, update version |
| GET /contacts; PUT /contacts/{id} | visible contacts, admin edits |
| GET/POST /enrollments; GET/PUT /enrollments/{id} | enrollments |
| PUT /enrollments/{id}/steps/{stepId} | step status/due/notes and concurrency |
| POST/PUT /enrollments/{id}/documents[/{docId}] | checklist, no uploads |
| GET/POST/PUT /partners, /courses, /sessions | catalogs and schedule by permission |
| GET/POST /templates | immutable template versioning |
| GET/POST /activities; PUT /activities/{id} | follow-up/task log |
| GET /finance; GET /finance/{id}; PUT /finance/{id}/fees; POST /finance/payments | finance/admin only |
| GET /portal/enrollments[/{id}] | student or partner scoped |
| PUT /portal/enrollments/{id}/handover, /steps/{stepId} | partner scoped updates |
| GET/POST /admin/users; POST /admin/users/{id}/disable, /enable, /reset-password | account admin |
| GET /dashboard, /admin/audit | reporting |
| POST /reports/import-leads | admin, dryRun true then false |
| GET /reports/leads.csv, /reports/enrollments.csv, /finance/payments.csv | export |
| GET /calendar/export.ics; POST /calendar/publish | calendar |

Use current `version` GUID from GET when modifying concurrent records. HTTP 400 business validation, 401 auth, 403 role, 404 scope/missing, 409 conflict. Reload on conflicts. Money integer VND; UTC ISO date input, UI shows Vietnam UTC+7.

## WordPress intake

Endpoint `POST /api/intake/leads`, disabled without a 32+ character token and valid owner username. Use HTTPS server-to-server only. Generate high entropy token, store in WordPress server-side secret/config, set `INTAKE_TOKEN` on manager. Do not embed in a form/page, browser JS, public REST responses, or logs. Current manager does not change or install any WordPress code. Integrate only after local QA and form-level permission/consent review.

Example body (synthetic):

```json
{"externalId":"wp-form-unique-uuid","name":"QA Test","phone":"0900000015","service":"A1","source":"Website","campaign":"utm_source=test","consent":true,"consentEvidence":"Notice v1, form checkbox, synthetic QA"}
```

HTTP header `Authorization: Bearer <server-secret>`. Retry with same stable externalId; duplicate returns accepted without creating another record. Do not treat `accepted` as enrollment confirmation. Use durable sender-side retry with backoff and no PII in logs. Intake requires consent evidence; existing matching contact consent is not silently overwritten. 30 requests/min/IP sample rate limit. Proxy/IP trust and actual anti-spam should be validated. Public form security, retention, audit, matching shared phones, and ownership assignment need site-specific integration.

## Google Calendar

ICS export works without external credentials if app works. Optional `publish` is admin-initiated one-way upsert of active tasks and course sessions, only generic titles with internal IDs. No names/phones/notes. OAuth setup requires approved Google account/calendar, OAuth client and refresh token with authorized calendar event scope, calendar ID, stable unique instance ID per environment. Fill `.env` fields; test on a dedicated calendar only. Refresh token is a secret. Do not use production calendar during QA. No automatic event deletion, no event import/two-way sync. Live OAuth not tested. Use ICS fallback if disabled. Do not include personal data in calendar event titles.
