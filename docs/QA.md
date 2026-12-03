# V2.0 RC — QA and limitations

## Executed in authoring environment

| Test | Result |
|---|---|
| `node --check src/DKHLX.Web/wwwroot/js/app.js` | PASS |
| Chromium offline mock UI `tests/ui_mock.py` | PASS — Dashboard, Lead list, Kanban, Lead form, student detail, finance form, admin menu screens, 390px mobile overflow, student-only navigation, escaped HTML input |
| Python `py_compile` | PASS (test script syntax only) |
| Docker Compose YAML parse and csproj XML parse | PASS (syntax only; not docker compose config) |
| `bash -n deploy/backup.sh` | PASS (syntax only) |
| .NET SDK availability | BLOCKED — dotnet missing, network DNS download failed |
| `tests/smoke_api.py` | BLOCKED — not executed against live app; explicit SDK check |
| Docker build/native ARM64 | BLOCKED — Docker unavailable, VPS not accessed |
| WordPress intake/live Google OAuth | NOT RUN — no target credentials or permission |
| Backup/restore with real app DB | NOT RUN — requires .NET/SQLite runtime |

Initial Chromium URL navigation was blocked in this environment; test switched to static offline DOM and in-memory mock fetch. One accessible name issue was found and corrected; retest passed. Screenshots are actual mock UI rendered in Chromium, not production data. No production data or credentials included.

## Gate to pass on Windows

1. Restore/build .NET 10. Fix compilation, EF translation, Razor startup or dependencies. Record version/output. Test live browser, responsive layout and forms. Run Python real API smoke suite; cover unauthorized role, missing CSRF, duplicate contact, conversion, class capacity, template snapshots, partner/student scope, financial invariants, idempotency, consent withdrawal, intake auth, CSV dry run, ICS, audit. Script is authored but unexecuted.
2. Add real concurrency tests for simultaneous capacity, conversion, payment, template updates; API fuzz/negative tests; tests of stale tokens and password reset; injection and external security review. Review queries and permissions for the intended organization. UI mock is not proof of server security.
3. Simulate backup/restore offline with test data and verify hashes/counts/financial balances. Test data retention and account recovery. Implement required privacy and MFA/edge policy before live data.
4. Validate Docker ARM64 native build, compose config, HTTPS/Nginx/forwarded headers, resource usage, disk and monitoring, encrypted backup off-host, recovery, release rollback. Confirm legal review before using VPS for personal information. Integration QA only with dedicated test systems.

**Release decision: RC source delivery only; production GO is blocked.**
