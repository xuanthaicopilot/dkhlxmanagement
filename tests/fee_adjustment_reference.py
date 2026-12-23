"""Locked V3 fee edits mint references without using production data."""
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4
import os
import re
import sqlite3

from playwright.sync_api import expect, sync_playwright
from react_g5 import seed
from windows_acceptance import api, server

flags = {"V3__Enabled": "true", "V3__Modules__Finance": "true",
         "V3__Modules__Reporting": "true", "V3__Modules__Recruitment": "true",
         "Live__Mode": "Sandbox", "Live__OwnerUsername": "admin",
         "EulerAlerts__Manage": "false", "EulerWebhook__AutoConnect": "false",
         "OfficeAutomation__Enabled": "false"}
with patch.dict(os.environ, flags), TemporaryDirectory() as root, server(Path(root)), sync_playwright() as pw:
    a, eid, _ = seed("B tự động", include_exam=False)
    path = f"/finance/{eid}"
    def deal_payload(price, ref=None):
        x = a.get(path)
        return dict(deal=dict(procedure="Standard", medical="Self", revenueBasis="Service", quotedPrice=price),
                    referralAgreed=x["referralAgreed"], tuitionDueOn=x["tuitionDueOn"],
                    version=x["version"], reasonRef=ref)
    assert a.get(path)["locked"]
    a.put(path + "/deal", deal_payload(1200000, "QA:EXISTING-REF"))
    a.post("/finance/payments", dict(enrollmentId=eid, kind="TuitionReceipt", recipient="DKHLX",
        amount=1000000, reference="QA-ONLY", paidAt=datetime.now(timezone.utc).isoformat(),
        operationId=str(uuid4()), method="Cash"))
    a.put(path + "/deal", deal_payload(999999), expected=400)
    a.put(path + "/deal", deal_payload(1100000, "invalid free text"), expected=400)
    assert a.get(path)["adjustedTotal"] == 1200000
    browser = pw.chromium.launch(executable_path=os.getenv("DKHLX_TEST_BROWSER"), args=["--no-sandbox"])
    page = browser.new_page(viewport={"width": 390, "height": 844}, locale="vi-VN")
    native = []
    page.on("dialog", lambda d: (native.append(d.type), d.dismiss()))
    page.goto(api.BASE + "/Login?ui=react#/finance/" + str(eid))
    page.locator("#username").fill("admin")
    page.locator("#password").fill(api.PASS)
    page.get_by_role("button", name="Đăng nhập", exact=True).click()
    page.get_by_role("button", name="Thỏa thuận phí", exact=True).click()
    modal = page.locator("dialog.g5-modal[open]")
    expect(modal.locator("[name=reasonRef]")).to_have_count(0)
    modal.locator("[name=quotedPrice]").fill("1000000")
    modal.get_by_role("button", name="Kiểm tra thỏa thuận", exact=True).click()
    expect(modal.get_by_role("heading", name="Kiểm tra trước khi lưu")).to_be_visible()
    with page.expect_response(lambda r: r.url.endswith(path + "/deal") and r.request.method == "PUT") as result:
        modal.get_by_role("button", name="Lưu thỏa thuận", exact=True).click()
    assert result.value.status == 200 and not native
    generated = result.value.json()["adjustmentReference"]
    expect(page.locator(".g5-message")).to_contain_text("Đã lưu thỏa thuận. Mã điều chỉnh: " + generated)
    expect(modal).to_have_count(0)
    x = a.get(path)
    assert x["adjustedTotal"] == 1000000 and len(x["payments"]) == 1
    a.put(path + "/deal", deal_payload(1000000))
    with sqlite3.connect(Path(root) / "data" / "dkhlx.db") as db:
        name = db.execute("SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE '%ReceivableChange%'").fetchone()[0]
        assert name in ("V3ReceivableChanges", "V3ReceivableChange")
        rows = db.execute(f'SELECT Amount, ReasonRef, OperationId FROM "{name}" WHERE EnrollmentId=? ORDER BY Id', (eid,)).fetchall()
    assert rows[1][1] == generated
    assert len(rows) == 2 and rows[0][:2] == (200000, "QA:EXISTING-REF") and rows[1][0] == -200000
    assert re.fullmatch(r"HS:DC-(?:[0-9a-f]{8}-){3}[0-9a-f]{8}", rows[1][1])
    assert rows[1][1][6:].replace("-", "") == rows[1][2].replace("-", "").lower()
    browser.close()
    print("PASS: legacy reference, generated reference, 1.2M→1M after 1M paid, floor, no extra no-op entry, no native dialog.")
