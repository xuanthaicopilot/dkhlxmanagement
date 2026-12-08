"""Rehearse schema 2 through 7 and rollback on a disposable database."""
from contextlib import closing
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
import hashlib
import json
import os
import shutil
import uuid
import sqlite3
import subprocess
import tempfile
from unittest.mock import patch
from zipfile import ZipFile

import windows_acceptance as qa

ROOT = qa.api.ROOT
V2 = "278f3ce"


def checkpoint(path):
    with closing(sqlite3.connect(path)) as db:
        assert db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0] == 0
    assert not Path(str(path)+"-wal").exists() and not Path(str(path)+"-shm").exists()


def verify(path, version, amounts=(400000,)):
    with closing(sqlite3.connect(path.as_uri()+"?mode=ro&immutable=1", uri=True)) as db:
        assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        assert db.execute("SELECT Version FROM Schema").fetchone() == (version,)
        assert tuple(row[0] for row in db.execute("SELECT Amount FROM Payments ORDER BY Id")) == amounts


def verify_schema_command(path, env, version):
    fingerprint = hashlib.sha256(path.read_bytes()).digest()
    result = subprocess.run([*qa.APP, "schema-version"], cwd=qa.WEB, env=env, capture_output=True, check=True, timeout=30)
    assert result.stdout.strip() == str(version).encode("ascii")
    assert hashlib.sha256(path.read_bytes()).digest() == fingerprint
    assert not Path(str(path)+"-wal").exists() and not Path(str(path)+"-shm").exists()


def old_release(folder):
    zip_data = subprocess.check_output(["git","archive","--format=zip",V2],cwd=ROOT)
    with ZipFile(BytesIO(zip_data)) as archive:
        archive.extractall(folder)
    web = folder / "src" / "DKHLX.Web"
    subprocess.run(["dotnet","build",str(web/"DKHLX.Web.csproj"),"-c","Release","--nologo"],check=True,cwd=folder)
    return ["dotnet",str(web/"bin"/"Release"/"net10.0"/"DKHLX.Web.dll")], web


def login():
    client = qa.api.Client()
    client.login("admin")
    return client


def rehearse_startup_upgrade(root, snapshot, env):
    staging = root/"staging-rehearsal"
    data = staging/"data"
    backup = staging/"backups"
    data.mkdir(parents=True)
    backup.mkdir()
    db_path = data/"dkhlx.db"
    shutil.copy2(snapshot, db_path)
    marker = data/".approve-dkhlx-v22-upgrade.json"
    username = "qa_currently_streaming"
    client = uuid.uuid4().hex
    secret = qa.api.TOKEN
    keyhash = hashlib.sha256(secret.encode()).hexdigest().upper()
    marker.write_text(json.dumps({"BackupDirectory": str(backup), "ChannelUsername": username,
                                  "ClientId": client, "KeyHash": keyhash}), encoding="utf8")

    # Proof that the offline gate does not write through a live WAL connection.
    with closing(sqlite3.connect(db_path)) as reader:
        assert reader.execute("PRAGMA journal_mode=WAL").fetchone()==("wal",)
        reader.execute("BEGIN")
        assert reader.execute("SELECT Version FROM Schema").fetchone()==(2,)
        qa.backup_command({**env,"DataDir": str(data)},"schema-version",error="checkpoint SQLite")
        qa.backup_command({**env,"DataDir": str(data)},"upgrade-staging","--confirm-offline",error="database is locked")
        assert reader.execute("SELECT Version FROM Schema").fetchone()==(2,)
    assert marker.exists() and not list(backup.glob("*.db"))
    checkpoint(db_path)

    # The Production entry point applies the provisioned marker before serving health.
    with qa.server(staging, environment="Production"):
        with closing(sqlite3.connect(db_path)) as db:
            assert db.execute("SELECT Version FROM Schema").fetchone()==(7,)
            assert "ArchivedAt" in {row[1] for row in db.execute("PRAGMA table_info(LiveChannels)")}
            assert db.execute("SELECT Method FROM Payments").fetchone()==("Unclassified",)
            assert db.execute("SELECT SUM(Amount) FROM Payments").fetchone()==(400000,)
            values=db.execute("""SELECT c.Username,c.Enabled,i.Id,i.KeyHash,i.Scopes,i.Enabled
                FROM LiveChannels c JOIN IntegrationClients i ON c.Id=i.LiveChannelId""").fetchall()
            assert values==[(username,0,client,keyhash,"live.events.write",1)]
        assert not marker.exists()
    verify(next(backup.glob("staging-before-schema-3-*.db")),2)
    verify(next(backup.glob("staging-before-schema-4-*.db")),3)
    verify(next(backup.glob("staging-before-schema-5-*.db")),4)
    verify(next(backup.glob("staging-before-schema-6-*.db")),5)
    verify(next(backup.glob("staging-before-schema-7-*.db")),6)
    with qa.server(staging, environment="Production"):
        with closing(sqlite3.connect(db_path)) as db:
            assert db.execute("SELECT COUNT(*) FROM IntegrationClients").fetchone()==(1,)
    print("PASS: startup rejects a busy WAL and migrates a stopped schema 2 to 7 with backups.")


def rehearse(folder, legacy, web):
    appdir=folder/"test"
    appdir.mkdir()
    database=appdir/"data"/"dkhlx.db"
    old_backup=folder/"pre-upgrade-v2.db"
    new_backup=folder/"post-upgrade-v7.db"
    v6_backup=folder/"pre-training-v6.db"
    v3_backup=folder/"pre-live-v3.db"
    v4_backup=folder/"pre-live-channels-v4.db"
    v5_backup=folder/"pre-office-v5.db"
    now=datetime.now(timezone.utc).isoformat()
    with patch.object(qa,"APP",legacy), patch.object(qa,"WEB",web), qa.server(appdir) as env:
        admin=login()
        lead=admin.post("/leads",{"name":"QA lịch cũ","phone":"0900000701","source":"QA","service":"A1","followUpAt":now})["id"]
        task=admin.post("/activities",{"leadId":lead,"title":"QA cuộc hẹn đã có","kind":"Appointment","dueAt":now})["id"]
        history=admin.post("/activities",{"leadId":lead,"title":"QA việc đã hoàn thành","kind":"Call","dueAt":now})["id"]
        item=next(r for r in admin.get("/activities") if r["id"]==history)
        admin.put(f"/activities/{history}",{"done":True,"version":item["version"]})
        extra=admin.post("/leads",{"name":"QA lịch chưa tạo việc","phone":"0900000703","source":"QA","service":"A1","followUpAt":now})["id"]
        paid_lead=admin.post("/leads",{"name":"QA sổ thu cũ","phone":"0900000702","source":"QA","service":"A1"})["id"]
        template=next(x["id"] for x in admin.get("/templates") if x["service"]=="A1")
        enrollment=admin.post("/enrollments",{"leadId":paid_lead,"templateId":template,"tuitionAgreed":1000000})["id"]
        admin.post("/finance/payments",{"enrollmentId":enrollment,"kind":"TuitionReceipt","recipient":"DKHLX",
            "amount":400000,"paidAt":now,"operationId":"5a2d142a-047d-4408-820c-1009d1b407cd","reference":"QA-SO-CU"})

    checkpoint(database)
    verify(database,2)
    verify_schema_command(database,env,2)
    qa.backup_command(env,"migrate-operations",old_backup,error="confirm-offline")
    verify(database,2)
    qa.backup_command(env,"migrate-operations",old_backup,"--confirm-offline")
    verify(old_backup,2)
    rehearse_startup_upgrade(folder, old_backup, env)
    verify(database,3)
    qa.backup_command(env,"migrate-operations",old_backup,"--confirm-offline")

    def counts():
        with closing(sqlite3.connect(database)) as db:
            return {name:db.execute("SELECT COUNT(*) FROM "+name).fetchone()[0]
                    for name in ("Contacts","Leads","Activities","Enrollments","Payments","AssignmentChanges")}
    before=counts()
    qa.backup_command(env,"migrate-live",v3_backup,"--confirm-offline")
    verify(database,4)
    verify(v3_backup,3)
    assert counts()==before
    qa.backup_command(env,"migrate-live",v3_backup,"--confirm-offline")
    qa.backup_command(env,"restore",v3_backup,"--confirm-offline")
    verify(database,3)
    assert counts()==before
    qa.backup_command(env,"migrate-live",folder/"second-v3.db","--confirm-offline")
    qa.backup_command(env,"migrate-live-channels",v4_backup,"--confirm-offline")
    verify(v4_backup,4)
    verify(database,5)
    assert counts()==before
    qa.backup_command(env,"restore",v4_backup,"--confirm-offline")
    verify(database,4)
    qa.backup_command(env,"migrate-live-channels",folder/"second-v4.db","--confirm-offline")
    qa.backup_command(env,"migrate-office",v5_backup,"--confirm-offline")
    verify(v5_backup,5)
    verify(database,6)
    qa.backup_command(env,"restore",v5_backup,"--confirm-offline")
    verify(database,5)
    qa.backup_command(env,"migrate-office",folder/"second-v5.db","--confirm-offline")
    qa.backup_command(env,"migrate-training",v6_backup,"--confirm-offline")
    verify(v6_backup,6)
    verify(database,7)
    verify_schema_command(database,env,7)
    qa.backup_command(env,"restore",v6_backup,"--confirm-offline")
    verify(database,6)
    qa.backup_command(env,"migrate-training",folder/"second-v6.db","--confirm-offline")
    with qa.server(appdir):
        admin=login()
        owner=admin.get(f"/assignments/Lead/{lead}")["history"][0]
        assert owner["legacyBaseline"] and owner["actorId"] is None
        rows={r["id"]:r for r in admin.get("/activities")}
        assert rows[history]["done"] and rows[history]["closedBy"] is None
        assert len([r for r in rows.values() if r["leadId"]==lead and r["kind"]=="Appointment"])==1
        assert rows[task]["originalDueAt"] == rows[task]["dueAt"]
        generated, = [r for r in rows.values() if r["leadId"]==extra and r["kind"]=="Appointment"]
        admin.post(f"/activities/{generated['id']}/action",{"version":generated["version"],"action":"Cancel","reason":"QA lịch chuyển từ RC"})
        admin.post(f"/activities/{task}/action",{"version":rows[task]["version"],"action":"Complete",
            "outcome":"Met","actualAt":now,"nextStep":"QA ghi nhận muộn"})
        event=admin.get("/reports/attribution")["rows"][0]["attribution"]
        assert event["ownerId"] is None and event["assignmentId"] is None
        assert admin.get(f"/finance/{enrollment}")["payments"][0]["amount"] == 400000
        qa.backup_command(env,"backup",new_backup)
    checkpoint(database)
    verify(new_backup,7)
    qa.backup_command(env,"restore",old_backup,"--confirm-offline")
    verify(database,2)
    with patch.object(qa,"APP",legacy), patch.object(qa,"WEB",web), qa.server(appdir):
        assert login().get(f"/finance/{enrollment}")["payments"][0]["amount"] == 400000
    checkpoint(database)
    qa.backup_command(env,"restore",new_backup,"--confirm-offline")
    verify(database,7)
    with qa.server(appdir):
        assert login().get("/reports/attribution")["total"] == 1
    print("PASS: schema 2 through 7 migrations and restores preserve ledger data.")
    if os.environ.get("DKHLX_V3_TEST_DLL"):
        checkpoint(database)
        with patch.object(qa, "APP", ["dotnet", os.environ["DKHLX_V3_TEST_DLL"]]):
            qa.backup_command(env, "migrate-v3", folder / "schema-7-final.db", "--confirm-offline")
            verify(database, 8)
            verify(folder / "schema-7-final.db", 7)
            with qa.server(appdir):
                assert login().get(f"/finance/{enrollment}")["payments"][0]["amount"] == 400000
        print("QA-M01 PASS: historical schema 2 through schema 8, separate snapshots and preserved ledger.")


if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-migration-") as directory:
        folder=Path(directory)
        rehearse(folder,*old_release(folder))
