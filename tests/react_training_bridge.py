"""React G2 → G3 integration, disposable .NET data only. Build the combined frontend first."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from react_leads import sign_in
from windows_acceptance import api, server


def run():
    admin = api.Client()
    admin.login("admin")
    admin.put("/pricing/service", dict(service="A1", defaultQuote=1_000_000, baseCost=650_000))
    template = next(r["id"] for r in admin.get("/templates") if r["active"] and r["service"] == "A1")
    user = admin.post("/admin/users", dict(
        username="qa_advisor", displayName="QA Tư vấn", role="Advisor", password=api.PASS))["id"]
    lead = admin.post("/leads", dict(name="QA Lead", phone="0900012222", service="A1", source="QA"))
    existing = admin.post("/contacts", dict(name="QA Contact", phone="0900012223", consent=False))
    own = admin.post("/leads", dict(
        name="QA Advisor", phone="0900012224", service="A1", source="QA", ownerId=user))
    cases = [
        ("admin", "leads", lead["id"], "QA Lead", 1370),
        ("admin", "contacts", existing["id"], "QA Contact", 390),
        ("qa_advisor", "leads", own["id"], "QA Advisor", 390),
    ]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("DKHLX_TEST_BROWSER"), args=["--no-sandbox"])
        for number, (account, route, key, student, width) in enumerate(cases, start=1):
            p = browser.new_page(viewport=dict(width=width, height=830), locale="vi-VN")
            p.set_default_timeout(8000)
            errors, writes = [], []
            p.on("pageerror", lambda e: errors.append(str(e)))
            p.on("request", lambda r: writes.append((urlsplit(r.url).path, bool(r.headers.get("x-csrf-token"))))
                 if r.method != "GET" and "/api/" in r.url else None)
            root = p.locator("#content")
            try:
                sign_in(p, account, f"/?ui=react#/{route}/{key}")
                expect(root).to_contain_text(student)
                root.get_by_role("button", name="Ghi danh", exact=True).first.click()
                editor = root.locator(".tr-edit")
                expect(editor).to_contain_text(student)
                select = editor.locator("[name=templateId]")
                if route == "contacts":
                    select.select_option(str(template))
                expect(select).to_have_value(str(template))
                expect(editor).to_contain_text("1.000.000")
                if account != "admin":
                    expect(editor.locator("[name=manualQuote], [name=serviceCost], [name=quotedPrice]")).to_have_count(0)
                if route == "contacts":
                    editor.locator("[name=manualQuote]").check()
                    editor.locator("[name=quotedPrice]").fill("900000")
                editor.get_by_role("button", name="Ghi danh", exact=True).dblclick()
                expect(root.locator(".dk-training")).to_contain_text(f"HV-{number:06}")
                expect(root).to_contain_text(student)
                assert [x for x in writes if x[0] == "/api/enrollments"] == [("/api/enrollments", True)], writes
                assert not errors, errors
                assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
                finance = admin.get(f"/finance/{number}")
                assert finance["adjustedTotal"] == (900_000 if route == "contacts" else 1_000_000)
                assert not finance["payments"]
                if route == "leads":
                    assert admin.get(f"/leads/{key}")["status"] == "Converted"
                api.check(f"{account} {route} → students at {width}px, one CSRF write, price verified, no payments")
            finally:
                p.close()
        browser.close()


if __name__ == "__main__":
    flags = {"V3__Enabled": "true", "Live__Mode": "Disabled"}
    for module in ["Recruitment", "Operations", "Documents", "Finance", "Exams", "Reporting"]:
        flags[f"V3__Modules__{module}"] = "true"
    with patch.dict(os.environ, flags), TemporaryDirectory(prefix="g3-bridge-") as tmp, server(Path(tmp)):
        run()
