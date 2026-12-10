"""Run the main → consolidated upgrade on synthetic V3 data, then restore to a separate copy."""
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import os
import sqlite3

import windows_acceptance as qa

FEATURES = ("LEAD_SCORING_ENABLED", "CARE_COPILOT_ENABLED", "LEGAL_KB_ENABLED")


def snapshot(path, names=None):
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        tables = tuple(r[0] for r in db.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        )) if names is None else names
        return {name: sorted(db.execute('SELECT * FROM "' + name.replace('"', '""') + '"').fetchall(),
                             key=repr) for name in tables}


def run(root):
    old = Path(os.environ["DKHLX_MAIN_TEST_DLL"]).resolve()
    assert old.is_file(), old
    candidate = root / "candidate"
    candidate.mkdir()
    file = candidate / "data" / "dkhlx.db"
    client = qa.api.Client()
    scopes = {k: "false" for k in FEATURES}
    with patch.object(qa, "APP", ["dotnet", str(old)]), patch.dict(os.environ, scopes), qa.server(candidate):
        actor = client.login("admin")["id"]
        lead = client.post("/leads", {"name": "QA Upgrade", "phone": "0900000049", "service": "A1", "source": "QA"})["id"]
        client.post("/activities", {"leadId": lead, "title": "QA historical timeline", "kind": "Call", "dueAt": qa.api.NOW})
    base = snapshot(file)
    assert base["Schema"] == [(1, 8)], base["Schema"]
    with patch.dict(os.environ, scopes), qa.server(candidate) as env:
        assert client.get("/me")["id"] == actor
        assert client.get(f"/leads/{lead}")["id"] == lead
        for route in ("/lead-intelligence", "/care-copilot/queue", "/admin/legal-kb/items"):
            client.get(route, expected=404)
    assert snapshot(file) == base
    with closing(sqlite3.connect(file)) as db:
        assert db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0] == 0
    backup = root / "main-v3-before.db"
    qa.backup_command(env, "migrate-live-replay", backup, "--confirm-offline")
    assert snapshot(backup) == base
    before_init = snapshot(file)
    assert "LeadIntelligenceScoreV1" in before_init and "LegalKbVersions" not in before_init
    assert snapshot(file, tuple(base)) == base
    with patch.dict(os.environ, dict.fromkeys(FEATURES, "true")), qa.server(candidate) as new_env:
        assert client.get("/me")["id"] == actor
        assert client.get(f"/leads/{lead}/intelligence")["history"] == []
        assert client.get(f"/care-copilot/queue?leadId={lead}")[0]["leadId"] == lead
        client.post("/admin/legal-kb/init", {})
        assert client.get("/admin/legal-kb/items")["items"] == []
        assert client.get(f"/leads/{lead}")["id"] == lead
    after_init = snapshot(file)
    assert "LegalKbVersions" in after_init
    assert snapshot(file, tuple(base)) == base
    restored = root / "restored" / "data"
    restored.mkdir(parents=True)
    qa.backup_command({**new_env, "DataDir": str(restored)}, "restore", backup, "--confirm-offline")
    assert snapshot(restored / "dkhlx.db") == base
    assert snapshot(file) == after_init
    print(f"PASS main schema 8 → consolidated with {len(base)} original tables preserved; "
          "old login, lead, score, Care, KB and separate rollback verified")


if __name__ == "__main__":
    with TemporaryDirectory(prefix="dkhlx-main-to-consolidated-") as folder:
        run(Path(folder))
