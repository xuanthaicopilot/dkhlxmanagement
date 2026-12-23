"""Rehearse old-image backup / new-image startup / compatible rollback with synthetic SQLite only.

DKHLX_BASE_TEST_DLL and DKHLX_TEST_DLL must point to their own real Release builds.
"""
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4
import os
import sqlite3

import windows_acceptance as qa

FLAGS = {"V3__Enabled": "true", "V3__Modules__Finance": "true",
         "V3__Modules__Recruitment": "true", "V3__Modules__Reporting": "true",
         "Live__Mode": "Sandbox", "Live__OwnerUsername": "admin",
         "EulerAlerts__Manage": "false", "EulerWebhook__AutoConnect": "false",
         "OfficeAutomation__Enabled": "false"}
old_app = ["dotnet", os.environ["DKHLX_BASE_TEST_DLL"]]
new_app = ["dotnet", os.environ["DKHLX_TEST_DLL"]]
tables = ("Schema", "Enrollments", "Payments", "StudentSteps", "Documents")


def state(path):
    with sqlite3.connect(path.as_uri() + "?mode=ro", uri=True) as db:
        assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        return {t: db.execute(f'SELECT * FROM "{t}" ORDER BY Id').fetchall() for t in tables}


with TemporaryDirectory(prefix="dkhlx-service-upgrade-") as temp, patch.dict(os.environ, FLAGS):
    root = Path(temp)
    running, test = root/"old", root/"restored"
    running.mkdir()
    test.mkdir()
    snapshot = root/"before.db"
    with patch.object(qa, "APP", old_app), qa.server(running) as env:
        a = qa.api.Client()
        a.login("admin")
        contact = a.post("/leads", {"name": "Synthetic upgrade learner", "phone": "0900592117",
                      "service": "A1", "source": "QA"})["contactId"]
        t = next(t["id"] for t in a.get("/templates") if t["service"] == "A1" and t["active"])
        e = a.post("/enrollments", {"contactId": contact, "templateId": t,
                                  "tuitionAgreed": 1_200_000})["id"]
        document = a.get(f"/enrollments/{e}")["documents"][0]
        a.put(f"/enrollments/{e}/documents/{document['id']}", {"complete": True})
        for amount in (100_000, 300_000):
            a.post("/finance/payments", {"enrollmentId": e, "kind": "TuitionReceipt",
                   "recipient": "DKHLX", "method": "Cash", "amount": amount,
                   "paidAt": datetime.now(timezone.utc).isoformat(), "operationId": str(uuid4())})
        qa.backup_command(env, "backup", snapshot)
        prior = state(snapshot)

    with patch.object(qa, "APP", new_app):
        restore_env = {**env, "DataDir": str(test/"data")}
        qa.backup_command(restore_env, "restore", snapshot, "--confirm-offline")
        for _ in range(2):
            with qa.server(test):
                a = qa.api.Client()
                a.login("admin")
                assert a.get(f"/enrollments/{e}")["service"] == "A1"
                assert state(test/"data"/"dkhlx.db") == prior, "Startup rewrote existing business data or schema stamp"
        print("PASS old backup restores; two new starts leave existing installments, documents, steps, schema and ledger unchanged.")

    with patch.object(qa, "APP", old_app), qa.server(test):
        a = qa.api.Client()
        a.login("admin")
        assert a.get(f"/enrollments/{e}")["service"] == "A1"
        assert state(test/"data"/"dkhlx.db") == prior
        print("PASS prior binary can open post-upgrade SQLite without restoring over live data.")
