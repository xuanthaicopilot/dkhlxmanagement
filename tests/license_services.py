"""Verify the new explicit services on a real local host and a disposable SQLite database."""
import os
import sqlite3
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.parse import urlencode
from uuid import uuid4

from windows_acceptance import api, server

LOST = "Cấp mất GPLX"
LOOKUP = "Tra cứu GPLX"
FLAGS = {"Live__Mode": "Disabled", "V3__Enabled": "true", "V3__Modules__Finance": "true",
         "V3__Modules__Recruitment": "true", "V3__Modules__Documents": "true"}


def verify(root):
    with server(root):
        a = api.Client()
        a.login("admin")
        assert {LOST, LOOKUP} <= set(a.get("/meta")["services"])
        templates = {r["service"]: r["id"] for r in a.get("/templates") if r["active"]}
        cid = a.post("/contacts", {"name": "QA mới", "phone": "0900000980"})["id"]
        lost_id = a.post("/enrollments", {"contactId": cid, "templateId": templates[LOST],
                         "operationId": str(uuid4()), "deal": {"procedure": "Lost", "licenseClass": "B",
                         "medical": "Unspecified", "quotedPrice": 1_300_000, "revenueBasis": "Service"}})["id"]
        lead = a.post("/leads", {"contactId": cid, "source": "Test", "service": LOOKUP})["id"]
        lookup_id = a.post("/enrollments", {"leadId": lead, "templateId": templates[LOOKUP],
                           "tuitionAgreed": 200_000})["id"]
        loss = a.get(f"/enrollments/{lost_id}")
        assert LOST in loss["serviceLabel"]
        assert [step["title"] for step in loss["steps"]] == ["Kiểm tra hồ sơ", "Ghi danh", "Theo dõi kết quả"]
        assert "license-record" in {x["code"] for x in loss["documents"]}
        assert "health" not in {x["code"] for x in a.get(f"/enrollments/{lookup_id}")["documents"]}
        assert {r["service"] for r in loss["serviceHistory"]} == {LOST, LOOKUP}
        profile = a.get(f"/v3/students/{cid}?size=1")
        assert len(profile["enrollments"]) == 1 and len(profile["serviceHistory"]) == 2
        for service, eid, cost in ((LOST, lost_id, 700_000), (LOOKUP, lookup_id, 70_000)):
            assert a.get(f"/finance/{eid}")["baseCostAgreed"] == cost
            rows = a.get("/enrollments?" + urlencode({"service": service}))["rows"]
            assert [r["id"] for r in rows] == [eid]
        assert a.get(f"/finance/{lost_id}")["deal"]["serviceCost"] == 700_000

    db_path = root / "data" / "dkhlx.db"
    with sqlite3.connect(db_path) as db:
        stamp = db.execute("SELECT ScriptHash FROM V3SchemaHistory").fetchone()[0]
        # Simulate a pre-addition catalog and a historical lost-license record with no license class.
        db.execute("UPDATE V3DocumentStates SET TemplateId=NULL WHERE TemplateId IN (SELECT Id FROM V3DocumentTemplates WHERE ServiceCode IN ('REPLACEMENT','LICENSE-LOOKUP'))")
        db.execute("DELETE FROM V3DocumentTemplates WHERE ServiceCode IN ('REPLACEMENT','LICENSE-LOOKUP')")
        db.execute("DELETE FROM V3Services WHERE LegacyCode IN (?, ?)", (LOST, LOOKUP))
        db.execute("UPDATE EnrollmentDeals SET Procedure='Standard', LicenseClass='' WHERE EnrollmentId=?", (lost_id,))

    for _ in range(2):
        with server(root):
            a = api.Client()
            a.login("admin")
            account = a.get(f"/finance/{lost_id}")
            assert account["serviceLabel"] == LOST
            a.put(f"/finance/{lost_id}/deal", {"version": account["version"], "referralAgreed": 0,
                  "deal": {"procedure": "Standard", "medical": "Unspecified", "quotedPrice": 1_300_000,
                           "serviceCost": 700_000, "revenueBasis": "Service"}})
        with sqlite3.connect(db_path) as db:
            assert db.execute("SELECT ScriptHash FROM V3SchemaHistory").fetchone()[0] == stamp
            assert db.execute("SELECT COUNT(*) FROM V3Services WHERE LegacyCode IN (?, ?)", (LOST, LOOKUP)).fetchone()[0] == 2
            assert db.execute("SELECT COUNT(*) FROM V3DocumentTemplates WHERE ServiceCode IN ('REPLACEMENT','LICENSE-LOOKUP')").fetchone()[0] == 2
    print("PASS: lead and intake, histories, filters, documents, costs, idempotent catalog, historical deal edits.")


if __name__ == "__main__":
    with patch.dict(os.environ, FLAGS), TemporaryDirectory(prefix="dkhlx-license-services-") as tmp:
        verify(Path(tmp))
