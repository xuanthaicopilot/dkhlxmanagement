"""Real API and Edge smoke test for the help and connector bundle."""
from io import BytesIO
import json
import os
from pathlib import Path
import tempfile
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright
import windows_acceptance as qa


def guide_check(folder):
    with qa.server(folder), sync_playwright() as pw:
        admin = qa.api.Client()
        admin.login("admin")
        qa.api.Client().get("/integrations/connector-kit", expected=401)
        sample_lead = admin.post("/leads", {"name":"QA học viên", "phone":"0900000777",
                                             "service":"A1", "source":"QA"})
        admin.post("/admin/users", {"username":"qa_guide_student", "displayName":"QA học viên",
                                   "password":qa.api.PASS, "role":"Student", "contactId":sample_lead["contactId"]})
        student = qa.api.Client()
        student.login("qa_guide_student")
        student.get("/integrations/connector-kit", expected=403)

        browser = pw.chromium.launch(channel="msedge")
        page = browser.new_page(viewport={"width":390,"height":844})
        errors = []
        page.on("pageerror", lambda exc: errors.append(type(exc).__name__))

        def sign_in(target,name):
            target.goto(qa.api.BASE+"/Login")
            target.get_by_label("Tên đăng nhập").fill(name)
            target.get_by_label("Mật khẩu").fill(qa.api.PASS)
            target.get_by_role("button", name="Đăng nhập", exact=True).click()

        def mobile_nav(target, name):
            target.get_by_role("button",name="Mở menu").click()
            target.get_by_role("button",name=name,exact=True).click()

        sign_in(page,"admin")
        page.get_by_role("button", name="Mở menu").click()
        navigation = page.locator("#navigation")
        expect(navigation.locator(".nav-group")).to_have_text([
            "Công việc hằng ngày", "Tuyển sinh & chăm sóc", "Học viên & đào tạo",
            "Đối tác & quy trình", "Tài chính", "Báo cáo", "Quản trị", "Trợ giúp"
        ])
        expect(navigation.locator('[aria-current="page"]')).to_have_text("◫Tổng quan")
        v3_enabled = os.getenv("V3__Enabled", "").lower() == "true"
        expected_version = "V3.0" if v3_enabled else "V2.2"
        expect(page.locator("footer.footer")).to_contain_text(expected_version)
        if v3_enabled:
            expect(navigation.get_by_role("button", name="Học viên 360", exact=True)).to_be_visible()
        page.screenshot(path=str(Path(tempfile.gettempdir()) / f"dkhlx-menu-{expected_version}-390.png"))
        page.get_by_role("button", name="Mở menu").click()
        mobile_nav(page,"Hướng dẫn sử dụng")
        if v3_enabled:
            page.get_by_role("button", name="Học viên 360 và lịch sử theo phiên LIVE", exact=True).click()
            page.get_by_role("button", name="Mở Học viên 360", exact=True).click()
            expect(page.locator("h1", has_text="Học viên 360")).to_be_visible()
            mobile_nav(page,"Hướng dẫn sử dụng")
        find = page.get_by_label("Tìm chức năng hoặc thao tác")
        find.fill("kiem tra live dien thoai")
        find.press("Enter")
        page.get_by_role("button", name="Kết nối LIVE từ Windows", exact=True).click()
        expect(page.get_by_role("heading", name="Kết nối LIVE từ Windows")).to_be_visible()
        expect(page.get_by_role("heading",name="Kiểm tra LIVE điện thoại")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        png = Path(tempfile.gettempdir())/"dkhlx-huong-dan-390.png"
        page.screenshot(path=str(png),full_page=True)

        page.get_by_role("button",name="Mở Ứng dụng tích hợp").click()
        with page.expect_download() as transfer:
            page.get_by_role("link",name="Tải bộ kết nối Windows").click()
        download = transfer.value
        assert download.suggested_filename == "DKHLX-Connector-Windows.zip"
        with ZipFile(BytesIO(Path(download.path()).read_bytes())) as archive:
            assert archive.testzip() is None
            assert set(archive.namelist()) == {"Start-Live.cmd","connector/Start-Live.ps1",
                "connector/community-live.mjs","connector/TikFinity.cmd","connector/TikFinity.ps1",
                "connector/tikfinity.mjs","sample-live-qa.json","HUONG-DAN.txt"}
            assert "Kiểm tra LIVE điện thoại" in archive.read("connector/Start-Live.ps1").decode("utf-8-sig")
            assert len(json.loads(archive.read("sample-live-qa.json"))["events"])==3

        mobile_nav(page,"TikTok LIVE")
        page.get_by_role("button",name="Hướng dẫn kết nối",exact=True).click()
        expect(page.get_by_role("heading",name="Kết nối LIVE từ Windows")).to_be_visible()
        mobile_nav(page,"Hướng dẫn sử dụng")
        page.get_by_role("button",name="Mục lục",exact=True).click()
        page.get_by_role("button",name="Xếp lớp, lịch học và điểm danh",exact=True).click()
        demo=page.get_by_role("img",name="Màn hình điểm danh trên điện thoại với dữ liệu minh họa")
        expect(demo).to_be_visible()
        demo.scroll_into_view_if_needed()
        assert demo.evaluate("image => image.decode().then(() => image.naturalWidth)") == 390
        other=browser.new_page(viewport={"width":390,"height":844})
        sign_in(other,"qa_guide_student")
        other.get_by_role("button", name="Mở menu").click()
        student_navigation = other.locator("#navigation")
        expect(student_navigation.get_by_role("button", name="Tài khoản", exact=True)).to_have_count(0)
        expect(student_navigation.get_by_role("button", name="TikTok LIVE", exact=True)).to_have_count(0)
        expect(student_navigation.locator(".nav-group", has_text="Quản trị")).to_have_count(0)
        other.get_by_role("button", name="Hướng dẫn sử dụng", exact=True).click()
        expect(other.get_by_role("button",name="Cổng học viên và đối tác")).to_be_visible()
        expect(other.get_by_role("button",name="Vai trò, phân quyền và dữ liệu cá nhân")).to_be_visible()
        expect(other.get_by_role("button",name="Kết nối LIVE từ Windows",exact=True)).to_have_count(0)
        assert not errors,errors
        browser.close()
        print("PASS: Edge 390px help, accent-insensitive search, two entry points, scoped download, ZIP integrity and student isolation")
        print("Screenshot:",png)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-guide-qa-") as d:
        guide_check(Path(d))
