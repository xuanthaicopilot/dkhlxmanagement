"""Sample read latency over 6,000 synthetic leads on localhost."""

import json
import os
import sqlite3
import statistics
import tempfile
import time
from contextlib import closing
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import smoke_api as api
import windows_acceptance as qa
from operations_migration import checkpoint


def populate(path, owner, count):
    with closing(sqlite3.connect(path)) as db:
        db.execute("PRAGMA foreign_keys=ON")
        db.executemany("INSERT INTO Contacts(Name,Phone,Email,Area,CreatedAt,ConsentEvidence,ConsentChannel) "
                       "VALUES(?,?,'','','2026-10-01 00:00:00','','')",
                       ((f"QA Benchmark {n:04}", f"0901{n:06}") for n in range(count)))
        db.execute("INSERT INTO Leads(ContactId,Service,Source,Campaign,LostReason,Score,Grade,ManualGrade,ReferralSource,"
                   "Status,Notes,OwnerId,CreatedAt,Version) "
                   "SELECT Id,'A1','QA Benchmark','','',0,'Unqualified',0,'','New','',?,'2026-10-01 00:00:00',? FROM Contacts",
                   (owner, str(uuid4())))
        db.commit()


def measure(actor, path, expected, samples=30):
    for _ in range(3):
        assert actor.get(path)["total"] == expected
    elapsed = []
    for _ in range(samples):
        mark = time.perf_counter()
        assert actor.get(path)["total"] == expected
        elapsed.append(1000 * (time.perf_counter() - mark))
    return {"n": samples, "p50_ms": round(statistics.median(elapsed), 1),
            "p95_ms": round(statistics.quantiles(elapsed, n=100, method="inclusive")[94], 1)}


def probe(directory, dll, candidate):
    directory.mkdir()
    database = directory / "data" / "dkhlx.db"
    count = 6000
    with patch.object(qa, "APP", ["dotnet", dll]), qa.server(directory):
        actor = api.Client()
        identity = actor.login("admin")
        populate(database, identity["id"], count)
        baseline = measure(actor, "/leads?q=QA+Benchmark&page=2&size=30", count)
        v3 = measure(actor, "/v3/students?q=QA+Benchmark&page=2&size=30", count) if candidate else None
    checkpoint(database)
    return {"size_bytes": database.stat().st_size, "lead_list": baseline, "student_list": v3}


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-v3-perf-") as tmp:
        root = Path(tmp)
        print(json.dumps({"rows_per_fixture": 6000,
            "baseline": probe(root / "before", os.environ["DKHLX_V2_TEST_DLL"], False),
            "v3": probe(root / "after", os.environ["DKHLX_V3_TEST_DLL"], True)}))
