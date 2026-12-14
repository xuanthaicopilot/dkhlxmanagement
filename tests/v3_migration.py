"""SQLite 7 -> 8 on independently initialized, disposable copies."""

import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import tempfile
import time
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlencode
from uuid import uuid4

import smoke_api as api
import windows_acceptance as qa
from operations_migration import checkpoint


def run_command(app, env, *args, succeeds=True, cwd=None, expected_error=None):
    result = subprocess.run([*app, *map(str, args)], cwd=cwd or qa.WEB, env=env,
                            capture_output=True, text=True, encoding="utf-8", timeout=90)
    assert (result.returncode == 0) == succeeds, result.stderr or result.stdout
    if expected_error:
        assert expected_error in result.stderr, result.stderr
    return result.stdout


def database(directory):
    return directory / "data" / "dkhlx.db"


def open_readonly(path):
    return closing(sqlite3.connect(path.as_uri() + "?mode=ro&immutable=1", uri=True))


def tables(path, v3=False):
    with open_readonly(path) as db:
        assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        return dict(db.execute("SELECT name, sql FROM sqlite_schema WHERE sql IS NOT NULL "
                               "AND name NOT LIKE 'sqlite_%' AND (substr(tbl_name,1,2)='V3') = ?", (v3,)))


def row_snapshot(path):
    with open_readonly(path) as db:
        return {name: db.execute(f'SELECT * FROM "{name}" ORDER BY rowid').fetchall()
                for name, in db.execute("SELECT name FROM sqlite_schema WHERE type='table' AND name!='Schema' "
                                        "AND name NOT LIKE 'sqlite_%' AND substr(name,1,2)!='V3'")}


def after_cutover(client):
    created = client.post("/leads", {"name": "QA After restore", "phone": "0900000089", "service": "A1", "source": "QA"})
    assert client.get(f"/leads/{created['id']}")["id"] == created["id"]
    enrollment = next(row for row in client.get("/finance")["rows"] if row["tuitionRemaining"] > 0)
    now = datetime.now(timezone.utc)
    payment = client.post("/finance/payments", {"enrollmentId": enrollment["id"], "amount": 1, "kind": "TuitionReceipt",
        "recipient": "DKHLX", "method": "Bank", "paidAt": now.isoformat(), "operationId": str(uuid4())})
    assert payment["id"]
    channel = client.post("/live/channels", {"channelExternalId": "migration-qa", "username": "migration_qa",
        "displayName": "QA synthetic"})["id"]
    client.put(f"/live/channels/{channel}", {"enabled": True})
    credentials = client.post("/integrations/clients", {"channelId": channel, "name": "QA migration",
        "scopes": ["live.events.write"], "days": 1})
    headers = {"Authorization": "Bearer " + credentials["token"], "X-Request-Time": str(int(time.time()))}
    ingestion = api.Client()
    room = ingestion.post("/intake/live/sessions", {"externalRoomId": "migration-room",
        "startedAt": (now - timedelta(minutes=5)).isoformat()}, headers=headers)
    event = {"sourceEventId": "migration-event", "externalUserId": "123456789012345678901", "username": "qa",
             "displayName": "QA khách", "kind": "Comment", "content": "Học bằng A1", "occurredAt": now.isoformat(), "origin": "QA"}
    def submit(row):
        return ingestion.post("/intake/live/interactions/batch", {"sessionId": room["id"], "events": [row]}, headers=headers)
    def processed():
        limit = time.monotonic() + 30
        while time.monotonic() < limit:
            status = client.get(f"/live/sessions/{room['id']}")
            if status["pending"] == 0:
                return
            time.sleep(0.2)
        raise AssertionError("LIVE worker did not drain")
    batch = submit(event)
    assert batch["accepted"] == 1
    processed()
    live_lead, = client.get(f"/live/sessions/{room['id']}/leads")
    initial = client.get(f"/leads/{live_lead['id']}")
    contact = initial["contactId"]
    last = client.get(f"/leads/{live_lead['id']}/care")["lastInteractionAt"]
    client.post("/leads", {"contactId": contact, "source": "QA", "service": "B tự động"})
    assert submit({**event, "sourceEventId": "migration-event-late", "content": "Chào",
                   "occurredAt": (now - timedelta(seconds=10)).isoformat()})["accepted"] == 1
    processed()
    unlinked, = client.get(f"/v3/live-review?sessionId={room['id']}")["rows"]
    assert unlinked["contactId"] == contact
    path = f"/v3/live-review/{unlinked['id']}/link"
    client.post(path, {"leadId": created["id"], "evidenceRef": "QA:LINK-01"}, expected=404)
    client.post(path, {"leadId": live_lead["id"], "evidenceRef": "invalid"}, expected=400)
    client.post(path, {"leadId": live_lead["id"], "evidenceRef": "QA:LINK-01"})
    client.post(path, {"leadId": live_lead["id"], "evidenceRef": "QA:LINK-01"}, expected=409)
    timeline_path = f"/v3/students/{contact}/timeline?sessionId={room['id']}&size=1"
    page = client.get(timeline_path)
    assert page["total"] == 2 and page["next"]
    later = client.get(timeline_path + "&cursor=" + page["next"])
    assert later["next"] is None and page["rows"][0]["occurredAt"] > later["rows"][0]["occurredAt"]
    assert client.get(f"/leads/{live_lead['id']}/care")["lastInteractionAt"] == last
    filters = {"phone": "no", "permission": "Unknown", "service": "A1", "source": initial["source"],
               "from": (now - timedelta(minutes=2)).isoformat(), "to": (now + timedelta(seconds=20)).isoformat(),
               "session": room["id"]}
    filtered = client.get("/leads?" + urlencode(filters))
    assert filtered["total"] == 1 and filtered["rows"][0]["id"] == live_lead["id"]
    print("QA-L02 subset PASS: review requires evidence and same Contact; ambiguous late comment links to one existing Lead")
    print("QA-L04 PASS: combined phone, consent, service, source, date and session filters; stable cursors and monotonic interaction")


def capture_legacy(directory, old_app):
    with patch.object(qa, "APP", old_app), patch.dict(os.environ, {"Live__Mode": "Sandbox", "Live__OwnerUsername": "admin"}), qa.server(directory) as env:
        api.run()
        old_session = api.Client()
        old_identity = old_session.login("admin")["id"]
    checkpoint(database(directory))
    return env, old_session, old_identity


def reject_backup_paths(root, app, env, source):
    source_hash = hashlib.sha256(source.read_bytes()).digest()
    wwwroot = root / "wwwroot"
    private = root / "private"
    wwwroot.mkdir()
    private.mkdir()
    public_dest = wwwroot / "backup.db"
    existing = private / "existing.db"
    existing.write_bytes(b"QA existing destination")
    for destination in (source, public_dest, root / "missing" / "backup.db", existing, private / "backup.txt"):
        run_command(app, env, "migrate-v3", destination, "--confirm-offline", succeeds=False, cwd=root,
                    expected_error="Use a new .db file in an existing private backup directory.")
    assert not public_dest.exists() and not (root / "missing").exists()
    assert existing.read_bytes() == b"QA existing destination"

    alias = root / "alias"
    if os.name == "nt":
        result = subprocess.run(["cmd.exe", "/d", "/c", "mklink", "/J", str(alias), str(private)],
                                capture_output=True, timeout=10)
        assert result.returncode == 0, result.stderr
    else:
        alias.symlink_to(private, target_is_directory=True)
    run_command(app, env, "migrate-v3", alias / "backup.db", "--confirm-offline", succeeds=False, cwd=root,
                expected_error="does not follow symbolic links")
    assert not (private / "backup.db").exists()

    restricted = root / "restricted"
    restricted.mkdir()
    if os.name == "nt":
        subprocess.run(["icacls.exe", str(restricted), "/deny", "*S-1-1-0:(WD)"], capture_output=True, timeout=10, check=True)
    else:
        restricted.chmod(0o500)
    try:
        run_command(app, env, "migrate-v3", restricted / "backup.db", "--confirm-offline", succeeds=False, cwd=root)
        assert not list(restricted.iterdir())
    finally:
        if os.name == "nt":
            subprocess.run(["icacls.exe", str(restricted), "/remove:d", "*S-1-1-0"], capture_output=True, timeout=10, check=True)
        else:
            restricted.chmod(0o700)
    assert hashlib.sha256(source.read_bytes()).digest() == source_hash
    print("QA-X06 PASS: backup guards protect the source and reject existing, public, missing, linked and write-restricted destinations")


def rehearse(root, old_app, app):
    candidate = root / "candidate"
    candidate.mkdir()
    source = database(candidate)
    env, old_session, old_identity = capture_legacy(candidate, old_app)
    keys = candidate / "data" / "keys"
    key_hashes = {item.name: hashlib.sha256(item.read_bytes()).digest() for item in keys.glob("key-*.xml")}
    assert key_hashes
    baseline = row_snapshot(source)
    legacy_shape = tables(source)
    migration_backup = root / "before-v3.db"
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    inventory = json.loads(run_command(app, env, "inspect-schema"))
    assert inventory["version"] == 7 and inventory["provider"] == "SQLite"
    assert hashlib.sha256(source.read_bytes()).hexdigest() == before
    print(json.dumps({"baseline": {k: v for k, v in inventory.items() if k != "objects"},
                      "rowCounts": {k: len(v) for k, v in baseline.items()}}, ensure_ascii=False))
    reject_backup_paths(root, app, env, source)
    run_command(app, env, "migrate-v3", migration_backup, succeeds=False)
    for kind in ("missing", "corrupt", "unsupported", "schema-trigger", "sidecar"):
        isolated = root / kind
        isolated.mkdir()
        target = isolated / "dkhlx.db"
        target_env = {**env, "DataDir": str(isolated)}
        rejected_backup = root / (kind + "-backup.db")
        if kind == "corrupt":
            target.write_bytes(b"not a database")
        if kind in ("unsupported", "schema-trigger", "sidecar"):
            shutil.copy2(source, target)
            with closing(sqlite3.connect(target)) as db:
                db.execute("PRAGMA journal_mode=DELETE")
                if kind == "unsupported":
                    db.execute("UPDATE Schema SET Version=99")
                if kind == "schema-trigger":
                    db.execute("CREATE TRIGGER TestRejectMigration BEFORE UPDATE OF Version ON Schema "
                               "WHEN NEW.Version=8 BEGIN SELECT RAISE(ABORT,'simulated'); END")
                db.commit()
        if kind == "sidecar":
            Path(str(target) + "-wal").write_bytes(b"test sidecar sentinel")
        original = hashlib.sha256(target.read_bytes()).digest() if target.exists() else None
        run_command(app, target_env, "migrate-v3", rejected_backup, "--confirm-offline", succeeds=False)
        if kind == "schema-trigger":
            assert rejected_backup.exists() and not tables(target, v3=True)
            assert run_command(app, target_env, "schema-version").strip() == "7"
        else:
            assert not rejected_backup.exists()
            assert original == (hashlib.sha256(target.read_bytes()).digest() if target.exists() else None)
        if kind == "sidecar":
            assert Path(str(target) + "-wal").read_bytes() == b"test sidecar sentinel"
    with closing(sqlite3.connect(source)) as db:
        db.execute("BEGIN IMMEDIATE")
        run_command(app, env, "migrate-v3", migration_backup, "--confirm-offline", succeeds=False)
        db.rollback()
    assert not migration_backup.exists() and row_snapshot(source) == baseline
    print("QA-M05 subset PASS: confirmation and busy SQLite writer reject without creating backup")

    start = time.monotonic()
    report = run_command(app, env, "migrate-v3", migration_backup, "--confirm-offline")
    print(report.strip())
    print(f"Migration elapsed {time.monotonic() - start:.3f}s; snapshot bytes {migration_backup.stat().st_size}")
    assert run_command(app, env, "schema-version").strip() == "8"
    run_command(old_app, env, "schema-version", succeeds=False)
    assert tables(source) == tables(migration_backup) == legacy_shape
    assert row_snapshot(source) == row_snapshot(migration_backup) == baseline
    assert "already verified" in run_command(app, env, "migrate-v3", migration_backup, "--confirm-offline")
    print("QA-M02 subset PASS: schema 7 -> 8 preserves every original table and row; replay verifies and changes nothing")
    print("QA-M02 PASS: missing/corrupt/unknown source and an injected schema-update failure preserve the original")

    fresh = root / "fresh"
    fresh.mkdir()
    with patch.object(qa, "APP", app), qa.server(fresh):
        admin = api.Client()
        admin.login("admin")
        assert len(admin.get("/v3/services")) == 20
    checkpoint(database(fresh))
    assert tables(database(fresh), v3=True) == tables(source, v3=True)
    addon_backup = root / "before-student-finance.db"
    run_command(app, env, "migrate-student-finance", addon_backup, "--confirm-offline")
    assert tables(addon_backup) == legacy_shape
    assert row_snapshot(addon_backup) == baseline
    assert row_snapshot(source) == {**baseline, "EnrollmentDeals": []}
    assert "already installed" in run_command(app, env, "migrate-student-finance", addon_backup, "--confirm-offline")
    assert tables(database(fresh)) == tables(source)
    assert tables(database(fresh), v3=True) == tables(source, v3=True)
    print("QA-M03 PASS: fresh and migrated SQLite have identical legacy and V3 tables, constraints, and indexes")

    with patch.object(qa, "APP", app), qa.server(candidate):
        assert old_session.get("/me")["id"] == old_identity
        admin = api.Client()
        admin.login("admin")
        assert admin.get("/v3/features")["modules"] == []
        assert admin.get("/leads")["total"] >= 5
        assert admin.get("/finance")["rows"]
    checkpoint(source)
    v3_backup = root / "after-v3.db"
    run_command(app, env, "backup", v3_backup)
    checkpoint(source)
    run_command(app, env, "restore", migration_backup, "--confirm-offline")
    assert row_snapshot(source) == baseline
    with patch.object(qa, "APP", old_app), qa.server(candidate):
        assert old_session.get("/me")["id"] == old_identity
    checkpoint(source)
    run_command(app, env, "restore", v3_backup, "--confirm-offline")
    with patch.object(qa, "APP", app), patch.dict(os.environ, {"Live__Mode": "Sandbox", "Live__OwnerUsername": "admin",
            "V3__Enabled": "true", "V3__Modules__Recruitment": "true"}), qa.server(candidate):
        assert old_session.get("/me")["id"] == old_identity
        login = api.Client()
        login.login("admin")
        after_cutover(login)
    checkpoint(source)
    new_data = row_snapshot(source)
    assert all(len(new_data[name]) > len(baseline[name]) for name in ("Leads", "Payments", "LiveInteractions"))
    clone = root / "rollback-simulation"
    clone.mkdir()
    shutil.copy2(source, clone / "dkhlx.db")
    clone_env = {**env, "DataDir": str(clone)}
    run_command(app, clone_env, "restore", migration_backup, "--confirm-offline")
    assert row_snapshot(clone / "dkhlx.db") == baseline and row_snapshot(source) == new_data
    safe_snapshot = root / "after-new-writes.db"
    run_command(app, env, "backup", safe_snapshot)
    assert row_snapshot(safe_snapshot) == new_data
    assert {item.name: hashlib.sha256(item.read_bytes()).digest() for item in keys.glob("key-*.xml")} == key_hashes
    print("QA-M06 PASS: rollback in a separate copy shows new leads, receipts and LIVE events would be lost; current DB and a verified V3 snapshot preserve them")
    print("QA-M04 PASS: versions 2–8 covered with operations_migration; old/new binary restore and existing session verified against the original keyring")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-v3-db-") as tmp:
        rehearse(Path(tmp), ["dotnet", os.environ["DKHLX_V2_TEST_DLL"]],
                 ["dotnet", os.environ["DKHLX_V3_TEST_DLL"]])
