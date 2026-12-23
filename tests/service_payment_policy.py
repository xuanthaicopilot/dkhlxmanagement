"""Check service-specific payment policy on disposable SQLite with optional Chromium."""
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

from windows_acceptance import api, server

NOW = datetime.now(timezone.utc).isoformat()
FLAGS = {"V3__Enabled": "true", "V3__Modules__Finance": "true", "Live__Mode": "Sandbox",
         "OfficeAutomation__Enabled": "false", "EulerAlerts__Manage": "false", "EulerWebhook__AutoConnect": "false"}


def verify(folder):
    admin, advisor, other = api.Client(), api.Client(), api.Client()
    admin.login("admin")
    def staff(username):
        return admin.post("/admin/users", {"username": username, "displayName": "Synthetic Advisor", "password": api.PASS, "role": "Advisor"})["id"]
    owner = staff("payment_owner")
    staff("payment_other")
    advisor.login("payment_owner")
    other.login("payment_other")
    templates = {row["service"]: row["id"] for row in admin.get("/templates") if row["active"]}

    def enroll(n, service):
        row = admin.post("/leads", {"name": f"QA policy {n}", "phone": f"090000044{n}", "service": service, "source": "QA", "ownerId": owner})
        return admin.post("/enrollments", {"leadId": row["id"], "templateId": templates[service], "tuitionAgreed": 1000000})["id"]

    fast = enroll(1, "B tự động")
    manual = enroll(2, "B số sàn")
    c1 = enroll(3, "C1")
    a1 = enroll(4, "A1")
    unknown = enroll(5, "Khác")
    lost = enroll(6, "Cấp mất GPLX")

    def ledger(eid):
        return admin.get(f"/finance/{eid}")

    def plan(eid, lines, expected=200):
        return admin.put(f"/finance/{eid}/installments", {"version": ledger(eid)["version"], "lines": lines}, expected=expected)

    def payload(eid, amount, kind="TuitionReceipt"):
        return {"enrollmentId": eid, "kind": kind, "recipient": "DKHLX", "method": "Bank", "amount": amount,
                "paidAt": NOW, "reference": str(uuid4()), "operationId": str(uuid4())}

    lines = [{"dueOn": "2040-01-01", "amount": 400000}, {"dueOn": "2040-01-02", "amount": 600000}]
    for eid in (fast, manual, c1):
        assert ledger(eid)["allowsInstallments"]
        plan(eid, lines)
        admin.post("/finance/payments", payload(eid, 400000))
        assert ledger(eid)["installments"][0]["remaining"] == 0

    for eid in (a1, unknown, lost):
        assert ledger(eid)["allowsInstallments"] is False
        plan(eid, lines, 400)
        admin.post("/finance/payments", payload(eid, 400000), expected=400)
        assert not ledger(eid)["payments"]

    # Simulate a historical A1 opened before this policy; old plan + partial receipt must be preserved.
    with sqlite3.connect(folder / "data" / "dkhlx.db") as db:
        db.execute("UPDATE Enrollments SET Service='A1' WHERE Id=?", (fast,))
    assert ledger(fast)["requiresFullPaymentForProcessing"]
    plan(fast, [], 400)
    plan(fast, lines, 400)
    assert len(ledger(fast)["installments"]) == 2
    assert advisor.get(f"/finance/{fast}/tuition-receipt-options") == {"allowsInstallments": False, "outstanding": 600000, "pendingQuote": False}
    other.get(f"/finance/{fast}/tuition-receipt-options", expected=404)
    advisor.post("/finance/payments", payload(fast, 300000), expected=400)
    final = payload(fast, 600000)
    first = advisor.post("/finance/payments", final)
    assert advisor.post("/finance/payments", final)["id"] == first["id"]
    admin.post("/finance/payments", payload(fast, 50000, "TuitionRefund"))
    assert advisor.get(f"/finance/{fast}/tuition-receipt-options")["outstanding"] == 50000
    assert len(ledger(fast)["installments"]) == 2
    advisor.post("/finance/payments", payload(fast, 50000))
    api.check("B automatic/manual and C1 allow installments and partial receipts; others refuse them; legacy schedules, payments and refunds survive")

    action = {"version": ledger(a1)["version"], "amount": 200000, "reasonRef": "QA:FULL-PRICE", "operationId": str(uuid4())}
    admin.post(f"/v3/finance/receivables/{a1}/adjustments", action)
    admin.post("/finance/payments", payload(a1, 1000000), expected=400)
    assert advisor.get(f"/finance/{a1}/tuition-receipt-options")["outstanding"] == 1200000
    admin.post("/finance/payments", payload(lost, 1000000))
    assert advisor.get(f"/finance/{lost}/tuition-receipt-options")["outstanding"] == 0
    api.check("A single full receipt succeeds for a restricted service")

    def lead_for_zero(n):
        return advisor.post("/leads", {"name": f"QA zero {n}", "phone": f"090000044{n}", "service": "A1", "source": "QA"})["id"]

    pending_zero = advisor.post("/enrollments", {"leadId": lead_for_zero(7), "templateId": templates["A1"], "tuitionAgreed": 0})["id"]
    free_deal = admin.post("/enrollments", {"leadId": lead_for_zero(8), "templateId": templates["A1"], "operationId": str(uuid4()),
        "deal": {"procedure": "Standard", "medical": "Self", "revenueBasis": "Service", "quotedPrice": 0}})["id"]
    with sqlite3.connect(folder / "data" / "dkhlx.db") as db:
        records = db.execute("SELECT RecordId FROM AuditLogs WHERE Entity='ServicePaymentQuote' AND Action='RequireExplicitQuote'").fetchall()
    assert records == [(str(pending_zero),)], records
    assert ledger(free_deal)["deal"]["quotedPrice"] == 0 and advisor.get(f"/finance/{free_deal}/tuition-receipt-options")["outstanding"] == 0
    assert ledger(pending_zero)["pendingQuote"] and not ledger(free_deal)["pendingQuote"]
    assert advisor.get(f"/finance/{pending_zero}/tuition-receipt-options")["pendingQuote"]
    rows = {row["id"]: row for row in admin.get("/finance")["rows"]}
    assert rows[pending_zero]["pendingQuote"] and not rows[free_deal]["pendingQuote"]
    api.check("New ambiguous zero is marked and shown as pending; explicit completed free quote is not marked")

    bundled_lead = admin.post("/leads", {"name": "QA bundled", "phone": "0900000449", "service": "Cấp mất GPLX", "source": "QA"})
    bundled = admin.post("/enrollments", {"leadId": bundled_lead["id"], "templateId": templates["Cấp mất GPLX"],
        "operationId": str(uuid4()), "deal": {"procedure": "Lost", "licenseClass": "A1", "medical": "Self",
            "lookup": True, "correction": True, "revenueBasis": "Service", "quotedPrice": 1000000}})["id"]
    assert ledger(bundled)["adjustedTotal"] == 1400000
    admin.post("/finance/payments", payload(bundled, 1000000), expected=400)
    admin.post("/finance/payments", payload(bundled, 1400000))
    assert len(ledger(bundled)["payments"]) == 1
    api.check("Settling bundled lookup and correction uses the complete agreed amount exactly once")

    if os.getenv("DKHLX_TEST_BROWSER"):
        verify_ui(a1, manual, pending_zero)


def verify_ui(a1, manual, pending_zero):
    from playwright.sync_api import expect, sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ["DKHLX_TEST_BROWSER"], args=["--no-sandbox"])
        page = browser.new_page(locale="vi-VN")
        page.goto(api.BASE + f"/Login?ui=react#/finance/{a1}")
        page.locator("#username").fill("admin")
        page.locator("#password").fill(api.PASS)
        page.get_by_role("button", name="Đăng nhập", exact=True).click()
        expect(page.get_by_text("Không chia đợt. Thu đủ số tiền còn lại trong một lần.", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="Đặt kế hoạch đóng tiền")).to_have_count(0)
        page.get_by_role("button", name="+ Giao dịch", exact=True).click()
        expect(page.get_by_role("dialog").locator("[name=amount]")).to_have_value("1200000")
        page.goto(api.BASE + f"/?ui=react#/finance/{manual}")
        expect(page.get_by_role("button", name="Đặt kế hoạch đóng tiền")).to_be_visible()
        page.goto(api.BASE + f"/?ui=razor#/finance/{a1}")
        expect(page.get_by_text("Không chia đợt. Thu đủ số tiền còn lại trong một lần.", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="Đặt kế hoạch đóng tiền")).to_have_count(0)
        page.get_by_role("button", name="+ Giao dịch", exact=True).click()
        expect(page.get_by_role("dialog").locator("[name=amount]")).to_have_value("1200000")
        page.goto(api.BASE + f"/?ui=react#/finance/{pending_zero}")
        expect(page.get_by_text("Chờ chốt phí", exact=True).first).to_be_visible()
        expect(page.get_by_role("button", name="+ Giao dịch", exact=True)).to_have_count(0)
        assigned = browser.new_page(locale="vi-VN")
        assigned.goto(api.BASE + f"/Login?ui=react#/students/{pending_zero}")
        assigned.locator("#username").fill("payment_owner")
        assigned.locator("#password").fill(api.PASS)
        assigned.get_by_role("button", name="Đăng nhập", exact=True).click()
        assigned.get_by_role("button", name="Ghi nhận học phí", exact=True).click()
        expect(assigned.get_by_text("Chờ chốt phí. Nhờ Tài chính chốt học phí trước khi ghi nhận khoản thu.")).to_be_visible()
        browser.close()
        api.check("React Finance, classic Finance and assigned CTV: restricted schedule absent, full outstanding prefilled, unpriced zero held")


if __name__ == "__main__":
    with patch.dict(os.environ, FLAGS), TemporaryDirectory(prefix="dkhlx-pay-policy-") as root:
        with server(Path(root), startup_steps=900):
            verify(Path(root))
