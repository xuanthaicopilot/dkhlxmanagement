"""Reclassification acceptance against a disposable SQLite database."""
import json
import sqlite3
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from datetime import datetime, timezone
from uuid import uuid4

from windows_acceptance import APP, WEB, api, server

with TemporaryDirectory(prefix="dkhlx-legacy-relabel-") as folder, server(Path(folder)) as env:
    a = api.Client()
    a.login("admin")
    original = next(t["id"] for t in a.get("/templates") if t["service"] == "Khác" and t["active"])
    data_path = Path(env["DataDir"]) / "dkhlx.db"

    def new(i, *references):
        lead = a.post("/leads", dict(name="Test only", phone=f"09005310{i:02d}", service="Khác", source="QA"))
        e = a.post("/enrollments", dict(leadId=lead["id"], templateId=original,
            tuitionAgreed=1000000, referralAgreed=0))["id"]
        # Imported split receipts predate the current full-payment rule. Fixture only:
        # the new API must not mint them for an ineligible current service.
        with sqlite3.connect(data_path) as db:
            actor = db.execute("SELECT Id FROM AspNetUsers WHERE NormalizedUserName='ADMIN'").fetchone()[0]
            ts = datetime.now(timezone.utc).isoformat()
            db.executemany(
                "INSERT INTO Payments (EnrollmentId, Kind, Recipient, Amount, Reference, Notes, PaidAt, CreatedAt, CreatedBy, OperationId, Method) "
                "VALUES (?, 'TuitionReceipt', 'DKHLX', 100000, ?, '', ?, ?, ?, ?, 'Cash')",
                [(e, ref, ts, ts, actor, str(uuid4())) for ref in references],
            )
        return e, lead["id"]

    cm, lead = new(1, "imp-qa-01-cm", "imp-qa-01-tra")
    tra, _ = new(2, "imp-qa-02-tra")
    keep, _ = new(3, "imp-qa-03")
    conflict, _ = new(4, "imp-qa-04-cm", "imp-qa-04-tra")
    with sqlite3.connect(data_path) as db:
        # These two metadata rows stand in for the independent service seed, only when not already installed.
        for service in ("Cấp mất GPLX", "Tra cứu GPLX"):
            db.execute('INSERT INTO Templates (Name,Service,Version,Active) SELECT ?,?,1,1 WHERE NOT EXISTS (SELECT 1 FROM Templates WHERE Service=? AND Active=1)',
                       (service, service, service))
        payments = db.execute("SELECT * FROM Payments ORDER BY Id").fetchall()
        steps = db.execute("SELECT * FROM StudentSteps ORDER BY Id").fetchall()

    def run(*argv):
        cp = subprocess.run([*APP,"reclassify-import-services",*map(str,argv)], env=env, cwd=WEB,
                            capture_output=True, text=True, timeout=60)
        rows = [json.loads(l) for l in cp.stdout.splitlines() if l.startswith("{")]
        return cp, rows

    p, rows = run("plan", cm, f"{tra},{conflict}")
    assert p.returncode == 2 and rows[0]["blocked"]
    assert "conflicting-payment-evidence" in [x["State"] for x in rows[0]["rows"]]
    p, rows = run("plan", cm, tra)
    assert p.returncode == 0 and not rows[0]["blocked"], (p.stderr, rows)
    assert a.get(f"/enrollments/{cm}")["service"] == "Khác"
    digest = rows[0]["digest"]
    p, _ = run("apply", cm, tra, "1"*64, Path(folder)/"wrong.db")
    assert p.returncode != 0 and a.get(f"/enrollments/{cm}")["service"] == "Khác"
    b = Path(folder)/"safe.db"
    p, rows = run("apply", cm, tra, digest, b)
    assert p.returncode == 0 and rows[-1] == dict(applied=2,ledgerUnchanged=True), (p.stderr, rows)
    assert a.get(f"/enrollments/{cm}")["service"] == "Cấp mất GPLX"
    assert a.get(f"/enrollments/{tra}")["service"] == "Tra cứu GPLX"
    assert a.get(f"/enrollments/{keep}")["service"] == "Khác"
    assert a.get(f"/leads/{lead}")["service"] == "Cấp mất GPLX"
    with sqlite3.connect(data_path) as db, sqlite3.connect(b) as old:
        assert old.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        assert old.execute("SELECT Service FROM Enrollments WHERE Id=?", (cm,)).fetchone()[0] == "Khác"
        assert db.execute("SELECT * FROM Payments ORDER BY Id").fetchall() == payments
        assert db.execute("SELECT * FROM StudentSteps ORDER BY Id").fetchall() == steps
        assert db.execute("SELECT BaseCostAgreed FROM Enrollments WHERE Id IN (?,?) ORDER BY Id",(cm,tra)).fetchall() == [(700000,),(70000,)]
        assert db.execute("SELECT COUNT(*) FROM AuditLogs WHERE Action='ReclassifyImportedService'").fetchone()[0] == 4
    p, rows = run("plan", cm, tra)
    assert p.returncode == 0 and all(x["State"] == "already-applied" for x in rows[0]["rows"])
    p, rows = run("apply", cm, tra, rows[0]["digest"], Path(folder)/"noop.db")
    assert p.returncode == 0 and rows[-1] == dict(applied=0,ledgerUnchanged=True)
    p, rows = run("audit", f"{cm},{tra},{keep},{conflict}")
    assert p.returncode == 0 and rows[0]["enrollments"] == 4
    assert rows[0]["tuitionReceiptCount"] == 6 and rows[0]["tuitionReceiptAmount"] == 600000
    assert rows[0]["duplicateReceiptReferences"] == 0
    print("PASS legacy relabel: preview/backup/digest, conflict refusal, exact costs, linked lead, ledger/steps invariants, idempotent replay.")
