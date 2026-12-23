"""Finance confirmation regression; isolated loopback database, no production writes."""
from pathlib import Path
from tempfile import TemporaryDirectory
import os

from playwright.sync_api import expect, sync_playwright
from windows_acceptance import api, server


with TemporaryDirectory() as folder, server(Path(folder)), sync_playwright() as pw:
    admin = api.Client()
    admin.login("admin")
    lead = admin.post("/leads", dict(name="QA synthetic", phone="0900450001", service="B tự động", source="QA"))
    template = next(t["id"] for t in admin.get("/templates") if t["active"] and t["service"] == "B tự động")
    enrollment = admin.post("/enrollments", dict(leadId=lead["id"], templateId=template,
                                              tuitionAgreed=1200000, referralAgreed=0))["id"]
    browser = pw.chromium.launch(executable_path=os.getenv("DKHLX_TEST_BROWSER"), args=["--no-sandbox"])
    page = browser.new_page(viewport={"width": 390, "height": 844}, locale="vi-VN")
    native = []
    page.on("dialog", lambda d: (native.append(d.type), d.dismiss()))
    page.goto(api.BASE + "/Login?ui=react#/finance/" + str(enrollment))
    page.locator("#username").fill("admin")
    page.locator("#password").fill(api.PASS)
    page.get_by_role("button", name="Đăng nhập", exact=True).click()
    page.get_by_role("button", name="+ Giao dịch", exact=True).click()
    form = page.locator("dialog.g5-modal[open]")
    button = lambda name: form.get_by_role("button", name=name, exact=True)
    form.locator("[name=method]").select_option("Cash")
    for k, v in [("amount", "800000"), ("reference", "IMPORT1750COC"), ("notes", "Ghi chú dài hơn 2026")]:
        form.locator(f"[name={k}]").fill(v)
    posts = []
    def payment(request):
        return request.method == "POST" and request.url.endswith("/api/finance/payments")
    page.on("request", lambda r: posts.append(r.post_data_json) if payment(r) else None)
    button("Hủy").click()
    expect(form.get_by_text("Bỏ bản nháp đang sửa?", exact=True)).to_be_visible()
    button("Tiếp tục nhập").click()
    button("Kiểm tra giao dịch").click()
    expect(form.get_by_text("Chứng từ: IMPORT1750COC", exact=True)).to_be_visible()
    assert not posts
    button("Quay lại").click()
    expect(form.locator("[name=notes]")).to_have_value("Ghi chú dài hơn 2026")
    form.locator("[name=reference]").fill("0001750123456")
    button("Kiểm tra giao dịch").click()
    expect(form.get_by_text("Chứng từ: 0001750123456", exact=True)).to_be_visible()
    def lost_reply(route):
        assert route.fetch().status == 200
        route.abort()
    page.route("**/api/finance/payments", lost_reply, times=1)
    button("Ghi vào sổ").evaluate("b => { b.click(); b.click() }")
    expect(form.get_by_role("alert")).to_contain_text("Chưa xác nhận")
    assert len(posts) == 1
    button("Gửi lại cùng mã").click()
    expect(form.get_by_text("Đối chiếu trước khi gửi lại", exact=True)).to_be_visible()
    assert len(posts) == 1
    with page.expect_response(lambda r: payment(r.request)) as result:
        button("Gửi lại đúng giao dịch").click()
    assert result.value.json()["duplicate"] is True
    expect(form).to_have_count(0)
    rows = admin.get("/finance/" + str(enrollment))["payments"]
    assert not native and len(posts) == 2 and posts[0] == posts[1]
    assert len(rows) == 1 and rows[0]["reference"] == "0001750123456" and rows[0]["notes"] == "Ghi chú dài hơn 2026"
    browser.close()
    print("PASS: inline cancel/review, exact values, lost-response replay and one ledger entry.")
