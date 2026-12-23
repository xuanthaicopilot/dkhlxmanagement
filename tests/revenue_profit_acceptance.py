"""Real API regression on disposable SQLite; never point this at production."""
import csv
import io
import os
import sqlite3
import tempfile
import uuid
from contextlib import closing
from pathlib import Path
from urllib.parse import urlencode
from unittest.mock import patch
from xml.etree import ElementTree
from zipfile import ZipFile

import smoke_api as api
from windows_acceptance import server

DAY = "2025-01-06"  # Monday, midnight VN maps to 17:00 UTC the day before.
OPEN = "2025-01-05T17:00:00Z"
CLOSE = "2025-01-06T17:00:00Z"
EARLIER = "2025-01-05T16:59:59Z"
SCOPE = {"from": DAY, "to": DAY, "bucket": "week"}


def exercise(folder):
    a, fin, ctv = api.Client(), api.Client(), api.Client()
    a.login("admin")
    for username, role, display in [("qa_owner", "Advisor", "=CTV QA"), ("qa_recorder", "Finance", "Người ghi QA")]:
        a.post("/admin/users", {"username": username, "displayName": display, "password": api.PASS, "role": role})
    ctv.login("qa_owner")
    fin.login("qa_recorder")
    with closing(sqlite3.connect(folder / "data" / "dkhlx.db")) as sql:
        owner = sql.execute("SELECT Id FROM AspNetUsers WHERE UserName='qa_owner'").fetchone()[0]
    partner = a.post("/partners", {"name": "QA Partner", "active": True})["id"]
    template = next(t["id"] for t in a.get("/templates") if t["service"] == "B tự động" and t["active"])

    def create(n, source, expanded=True):
        lead = a.post("/leads", {"name": f"Synthetic QA {n}", "phone": f"090000010{n}", "service": "B tự động", "source": source})
        return a.post("/enrollments", {"leadId": lead["id"], "templateId": template,
            "ownerId": owner if expanded else None, "partnerId": partner, "tuitionAgreed": 1000, "referralAgreed": 0})["id"]

    current, older, missing, outside, cancelled = (
        create(1, "Website"), create(2, "Website"), create(3, "Zalo", False), create(4, "Website"), create(5, "Phone", False)
    )

    def pay(id_, amount, at=OPEN, kind="TuitionReceipt", recipient="DKHLX"):
        p = fin.post("/finance/payments", {"enrollmentId": id_, "kind": kind, "recipient": recipient, "method": "Bank",
            "amount": amount, "reference": f"QA{uuid.uuid4().hex}", "notes": "Not in the report",
            "paidAt": at, "operationId": str(uuid.uuid4())})
        return p["id"]

    pay(current, 50, EARLIER)
    pay(current, 400)
    pay(current, 200, recipient="Partner")
    pay(current, 50, kind="TuitionRefund")
    pay(current, 10, CLOSE)
    pay(older, 250)
    pay(outside, 500, CLOSE)
    cancelled_id = pay(cancelled, 100)
    with sqlite3.connect(folder / "data" / "dkhlx.db") as sql:
        # Boundary instants, legacy price snapshots and uncertain ownership are set only in the synthetic fixture.
        sql.executemany("UPDATE Enrollments SET CreatedAt=?, BaseCostAgreed=? WHERE Id=?",
            [("2025-01-05 17:00:00", 999, current), ("2025-01-05 16:59:59", 100, older),
             ("2025-01-06 16:59:59", None, missing), ("2025-01-06 17:00:00", 200, outside),
             ("2025-01-06 10:00:00", 30, cancelled)])
        sql.execute("UPDATE Enrollments SET Service='Cấp đổi GPLX' WHERE Id=?", (current,))
        sql.execute("UPDATE Enrollments SET OwnerId='' WHERE Id=?", (missing,))
        sql.execute("UPDATE Enrollments SET Status='Cancelled' WHERE Id=?", (cancelled,))
        sql.execute("UPDATE Payments SET CreatedBy='' WHERE Id=?", (cancelled_id,))
        sql.execute("""INSERT INTO EnrollmentDeals (EnrollmentId, Procedure, LicenseClass, FromClass, Medical,
            MedicalFee, LookupFee, CorrectionFee, QuotedPrice, ServiceCost, MedicalCost, LookupCost, CorrectionCost, RevenueBasis)
            VALUES (?, 'Lost', 'A1', '', 'Center', 100, 100, 0, 800, 300, 50, 50, 0, 'Service')""", (current,))
        change_table = sql.execute("SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE 'V3ReceivableChange%'").fetchone()[0]
        assert change_table in ("V3ReceivableChanges", "V3ReceivableChange")
        sql.execute(f"""INSERT INTO {change_table} (EnrollmentId, Amount, ReasonRef, ActorId, OperationId, At)
            VALUES (?, 100, 'Synthetic', ?, ?, '2025-01-06 11:00:00')""", (current, owner, str(uuid.uuid4())))

    def report(client, **filters):
        return client.get("/reports/revenue?" + urlencode({**SCOPE, **filters}))

    report(a)  # Assert endpoint runs for Admin too.
    all_rows = report(fin)
    assert all_rows["totals"] == {"enrolled": 2, "cancelled": 1, "due": 2100, "outstanding": 1500,
        "receipts": 550, "refunds": 50, "net": 500, "partnerNet": 200, "knownCost": 330, "otherCost": 100,
        "missingCost": 1, "missingOtherCost": 0, "profit": None}, all_rows
    assert all_rows["cash"] == {"receipts": 750, "refunds": 50, "partnerNet": 200, "net": 700, "transactions": 5}, all_rows
    assert {x["label"] for x in all_rows["cashByActor"]} == {"Người ghi QA", "Không rõ người ghi"}
    assert all_rows["byDate"][0]["key"] == DAY and all_rows["cashByDate"][0]["key"] == DAY
    assert report(fin, bucket="month")["byDate"][0]["key"] == "2025-01-01"
    api.check("VN day boundaries, legacy deal Lost, canonical cost, V3 receivable, cancellation and separate cash period")

    only_current = report(fin, service="Cấp mất GPLX", owner=owner, source="Website")
    assert only_current["totals"]["profit"] == 0 and only_current["totals"]["outstanding"] == 500
    assert only_current["byService"][0]["label"] == "Cấp mất GPLX"
    assert only_current["byOwner"][0]["label"] == "=CTV QA"
    assert report(fin, owner="unassigned")["totals"]["missingCost"] == 1
    assert report(fin, source="Phone")["totals"]["profit"] == 70
    assert report(fin, service="B tự động", owner=owner)["cash"]["net"] == 250
    assert report(fin, source="Zalo")["totals"]["profit"] is None
    assert report(fin, source="nonexistent")["totals"]["enrolled"] == 0
    api.check("filters combine, owner and recorder never conflated, no learner identity")

    ctv.get("/reports/revenue", expected=403)
    ctv.post("/reports/revenue.xlsx", {"filter": SCOPE, "reason": "QA export"}, expected=403)
    api.Client().get("/reports/revenue", expected=401)
    fin.get("/reports/revenue?from=2020-01-01&to=2025-01-01", expected=400)
    payload = {"filter": SCOPE, "reason": "Synthetic audit check"}
    fin.post("/reports/revenue.csv", payload, csrf=False, expected=400)
    raw = fin.post("/reports/revenue.csv", payload, raw=True)
    assert raw.startswith(b"\xef\xbb\xbf")
    rows = list(csv.reader(io.StringIO(raw.decode("utf-8-sig"))))
    assert any(r[:2] == ["Ghi danh / Phụ trách", "'=CTV QA"] for r in rows)
    assert not any("Synthetic QA" in str(r) or "Not in the report" in str(r) for r in rows)
    raw = fin.post("/reports/revenue.xlsx", payload, raw=True)
    with ZipFile(io.BytesIO(raw)) as excel:
        assert excel.testzip() is None
        sheet = ElementTree.fromstring(excel.read("xl/worksheets/sheet1.xml"))
        ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
        assert not sheet.findall(".//s:f", ns)
        assert any(e.text == "=CTV QA" for e in sheet.findall(".//s:t", ns))
        assert any(e.text == "2100" for e in sheet.findall(".//s:c[@t='n']/s:v", ns))
    with closing(sqlite3.connect(folder / "data" / "dkhlx.db")) as sql:
        assert {r[0] for r in sql.execute("SELECT Action FROM AuditLogs WHERE Entity='RevenueProfit'")} == {"ExportCsv", "ExportXlsx"}
        assert sql.execute("SELECT COUNT(*), SUM(Amount) FROM Payments").fetchone() == (8, 1560)
    api.check("Admin/Finance-only with CSRF; audited BOM CSV & numeric non-formula XLSX; ledger unchanged")
    if os.getenv("DKHLX_TEST_BROWSER"):
        browser_exercise(owner)


def browser_exercise(owner):
    from playwright.sync_api import expect, sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ["DKHLX_TEST_BROWSER"], args=["--no-sandbox"])
        page = browser.new_page(viewport={"width": 1440, "height": 960}, locale="vi-VN", accept_downloads=True)
        page.goto(api.BASE + "/Login?ui=react#/bao-cao")
        page.locator("#username").fill("admin")
        page.locator("#password").fill(api.PASS)
        page.get_by_role("button", name="Đăng nhập", exact=True).click()
        report = page.locator("section.g5-panel").filter(has=page.get_by_role("heading", name="Doanh thu và lợi nhuận", exact=True))
        expect(report).to_be_visible()
        report.locator("[name=from]").fill(DAY)
        report.locator("[name=to]").fill(DAY)
        with page.expect_response(lambda r: "/reports/revenue?" in r.url and f"from={DAY}" in r.url) as loaded:
            report.get_by_role("button", name="Áp dụng", exact=True).click()
        assert loaded.value.status == 200
        report.get_by_label("Nhân viên phụ trách hiện tại").select_option(owner)
        with page.expect_response(lambda r: "/reports/revenue?" in r.url and f"owner={owner}" in r.url) as filtered:
            report.get_by_role("button", name="Áp dụng", exact=True).click()
        assert filtered.value.json()["totals"]["profit"] == 0
        report.get_by_label("Nhóm kết quả").select_option("service")
        expect(report.get_by_role("table", name="Kết quả ghi danh theo nhóm")).to_contain_text("Cấp mất GPLX")
        expect(report.get_by_role("table", name="Dòng tiền theo người ghi giao dịch")).to_contain_text("Người ghi QA")
        report.get_by_role("button", name="Xuất Excel doanh thu").click()
        dialog = page.get_by_role("dialog")
        dialog.get_by_label("Lý do xuất báo cáo").fill("QA browser")
        dialog.get_by_role("button", name="Xem lại", exact=True).click()
        with page.expect_download() as result:
            dialog.get_by_role("button", name="Xuất tệp", exact=True).click()
        assert result.value.suggested_filename == "doanh-thu-loi-nhuan.xlsx"
        page.goto(api.BASE + "/?ui=react#/funnel")
        expect(page.get_by_role("heading", name="Doanh thu và lợi nhuận", exact=True)).to_be_visible()
        browser.close()
        api.check("React #/bao-cao and #/funnel, advisor group/filter and actual XLSX download")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-revenue-") as t:
        directory = Path(t)
        with patch.dict(os.environ, {"V3__Enabled": "true", "V3__Modules__Finance": "true",
                                     "V3__Modules__Reporting": "true", "OfficeAutomation__Enabled": "false",
                                     "EulerAlerts__Manage": "false", "EulerWebhook__AutoConnect": "false",
                                     "Live__Mode": "Sandbox"}), server(directory):
            exercise(directory)
