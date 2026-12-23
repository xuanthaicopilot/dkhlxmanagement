"""Local browser: CSV dry-run can't mutate on cancel; outbound is intercepted at the browser."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright
from windows_acceptance import api, server


def run():
    admin = api.Client()
    admin.login("admin")
    count = admin.get("/leads")["total"]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("DKHLX_TEST_BROWSER"), args=["--no-sandbox"])
        page = browser.new_page(viewport={"width": 390, "height": 844})
        native, attempted = [], []
        page.on("dialog", lambda dialog: (native.append(dialog.type), dialog.dismiss()))

        def intercept_publish(route):
            attempted.append(route.request.method)
            route.fulfill(json={"published": 1, "failed": 0, "message": "QA: browser-only substitute"})

        page.route("**/api/calendar/publish", intercept_publish)
        page.goto(api.BASE + "/Login?ui=razor#/import")
        page.get_by_label("Tên đăng nhập").fill("admin")
        page.get_by_label("Mật khẩu").fill(api.PASS)
        page.get_by_role("button", name="Đăng nhập", exact=True).click()
        page.locator('input[type=file]').set_input_files({
            "name": "qa-leads.csv", "mimeType": "text/csv",
            "buffer": b"name,phone,service,source\nQA Synthetic Import,0900073191,A1,QA\n",
        })
        page.get_by_role("button", name="Xem trước (dry-run)", exact=True).click()
        apply = page.get_by_role("button", name="Xác nhận nhập", exact=True)
        expect(apply).to_be_enabled()
        apply.click()
        confirmation = page.get_by_role("alertdialog")
        cancel = confirmation.get_by_role("button", name="Hủy", exact=True)
        expect(cancel).to_be_focused()
        cancel.click()
        expect(confirmation).not_to_be_visible()
        assert admin.get("/leads")["total"] == count
        apply.dblclick()
        expect(confirmation).to_have_count(1)
        confirmation.get_by_role("button", name="Nhập Lead", exact=True).click()
        expect(page.get_by_text("Đã nhập 1 Lead.", exact=True)).to_be_visible()
        assert admin.get("/leads")["total"] == count + 1
        expect(apply).to_be_disabled()

        page.goto(api.BASE + "/?ui=razor#/contacts")
        imported = page.get_by_role("row").filter(has_text="QA Synthetic Import")
        imported.get_by_role("button", name="Ghi danh", exact=True).click()
        draft = page.locator("#modal")
        template = next(t["id"] for t in admin.get("/templates") if t["service"] == "A1")
        draft.locator('select[name="templateId"]').select_option(str(template))
        draft.locator('[name="quotedPrice"]').fill("450000")
        draft.get_by_role("button", name="Hủy", exact=True).click()
        confirmation.get_by_role("button", name="Tiếp tục chỉnh sửa", exact=True).click()
        expect(draft.locator('[name="quotedPrice"]')).to_have_value("450000")
        draft.get_by_role("button", name="Hủy", exact=True).click()
        confirmation.get_by_role("button", name="Bỏ thay đổi", exact=True).click()
        expect(draft).not_to_be_visible()
        assert admin.get("/enrollments")["total"] == 0

        page.goto(api.BASE + "/?ui=razor#/calendar")
        publish = page.get_by_role("button", name="Đẩy lên Google Calendar", exact=True)
        publish.click()
        expect(confirmation).to_be_visible()
        page.keyboard.press("Escape")
        expect(confirmation).not_to_be_visible()
        expect(publish).to_be_focused()
        assert not attempted
        publish.dblclick()
        expect(confirmation).to_have_count(1)
        confirmation.get_by_role("button", name="Xác nhận", exact=True).dblclick()
        expect(page.get_by_text("Đã đẩy 1, lỗi 0.", exact=False)).to_be_visible()
        assert attempted == ["POST"]
        assert not native, native
        browser.close()
    api.check("Razor mobile CSV cancel and single import; existing-contact draft; outbound cancel and single simulated Calendar publish")


if __name__ == "__main__":
    with patch.dict(os.environ, {"Live__Mode": "Disabled"}), TemporaryDirectory(prefix="dkhlx-classic-popups-") as root, server(Path(root)):
        run()
