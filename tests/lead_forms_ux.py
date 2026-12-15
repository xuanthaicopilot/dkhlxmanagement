"""Regression test against a disposable DKHLX host and synthetic Lead data."""
import os
import re
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from windows_acceptance import api, server


def run():
    admin = api.Client()
    admin.login("admin")
    lead = admin.post("/leads", {"name":"QA kiểm tra biểu mẫu", "phone":"0900024923", "source":"QA", "service":"A1"})["id"]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("DKHLX_TEST_BROWSER"), args=["--no-sandbox"])
        page = browser.new_page(locale="en-US", viewport={"width":1280,"height":900})
        page.goto(api.BASE+"/Login")
        page.get_by_label("Tên đăng nhập").fill("admin")
        page.get_by_label("Mật khẩu").fill(api.PASS)
        page.get_by_role("button",name="Đăng nhập").click()
        expect(page.locator("#profile")).not_to_be_empty()
        page.goto(api.BASE+"/#/leads")
        page.get_by_role("button",name="Kanban",exact=True).click()
        col = page.locator(".kanban-title").filter(has_text="Lead mới").first
        expect(col.locator(".kanban-count")).to_have_text("1")
        expect(col.locator("span").first).to_have_text("Lead mới")
        assert col.evaluate("(n)=>n.children[1].getBoundingClientRect().x>n.children[0].getBoundingClientRect().right")
        api.check("Kanban count displayed as a separate visible badge")
        page.get_by_role("button",name="+ Thêm Lead",exact=True).click()
        modal = page.locator("#modal")
        fullname = modal.get_by_label("Họ tên",exact=True)
        assert "*" in fullname.evaluate("(n)=>getComputedStyle(n.closest('label').firstElementChild,'::after').content")
        modal.get_by_role("button",name="Lưu",exact=True).click()
        expect(modal.get_by_role("alert")).to_have_text("Vui lòng nhập: Họ tên.")
        expect(fullname).to_be_focused()
        expect(fullname).to_have_attribute("aria-invalid","true")
        fullname.fill("QA Tên")
        modal.get_by_role("button",name="Lưu",exact=True).click()
        expect(modal.get_by_role("alert")).to_have_text("Vui lòng nhập: Số điện thoại.")
        page.once("dialog",lambda d:d.accept())
        modal.get_by_role("button",name="Hủy",exact=True).click()
        expect(modal).not_to_be_visible()
        api.check("Blank Lead form uses marked, localised and focused validation even on en-US Chromium")
        page.goto(api.BASE+f"/#/leads/{lead}")
        page.get_by_role("button",name="Chỉnh sửa",exact=True).click()
        notes=modal.get_by_label("Ghi chú",exact=True)
        notes.fill("QA nháp chưa lưu")
        seen=[]
        def dismiss(d):
            seen.append(d.message);d.dismiss()
        page.once("dialog",dismiss)
        modal.get_by_role("button",name="Đóng",exact=True).click()
        expect(notes).to_have_value("QA nháp chưa lưu")
        page.once("dialog",dismiss)
        page.keyboard.press("Escape")
        expect(modal).to_be_visible()
        assert len(seen)==2 and all("chưa lưu" in s for s in seen)
        page.once("dialog",lambda d:d.accept())
        modal.get_by_role("button",name="Hủy",exact=True).click()
        expect(modal).not_to_be_visible()
        assert admin.get(f"/leads/{lead}")["notes"]==""
        api.check("Close, Escape and Cancel protect dirty Lead form; discarded draft never writes")
        page.get_by_role("button",name="Chỉnh sửa",exact=True).click()
        modal.get_by_label("Trạng thái",exact=True).select_option("Lost")
        modal.get_by_role("button",name="Lưu",exact=True).click()
        expect(modal.get_by_role("alert")).to_have_text("Vui lòng nhập lý do chuyển Lead sang Không tiếp tục.")
        modal.get_by_label("Lý do mất Lead",exact=True).fill("QA lý do đóng")
        page.once("dialog",dismiss)
        modal.get_by_role("button",name="Lưu",exact=True).click()
        expect(modal).to_be_visible()
        assert "không thể ghi danh" in seen[-1]
        assert admin.get(f"/leads/{lead}")["status"]=="New"
        page.once("dialog",lambda d:d.accept())
        modal.get_by_role("button",name="Lưu",exact=True).click()
        expect(modal).not_to_be_visible()
        assert admin.get(f"/leads/{lead}")["status"]=="Lost"
        api.check("Closing a Lead requires reason and confirmation, and only acceptance mutates")
        page.goto(api.BASE+"/#/tasks")
        page.get_by_role("button",name=re.compile("Tạo công việc|Ghi nhận công việc")).first.click()
        modal.get_by_role("button",name="Lưu",exact=True).click()
        expect(modal.get_by_role("alert")).to_have_text("Vui lòng nhập: Nội dung.")
        expect(modal.get_by_label("Nội dung",exact=True)).to_be_focused()
        api.check("Required work title is validated in Vietnamese on the real work form")
        browser.close()


if __name__=="__main__":
    with TemporaryDirectory(prefix="dkhlx-lead-forms-") as folder, server(Path(folder)):
        run()
