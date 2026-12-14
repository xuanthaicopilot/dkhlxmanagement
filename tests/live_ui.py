"""Edge acceptance on real localhost backend and disposable synthetic SQLite."""
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import tempfile
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright
import windows_acceptance as qa


def browser_flow(folder):
    with qa.server(folder),sync_playwright() as pw:
        browser=pw.chromium.launch(channel="msedge")
        page=browser.new_page(viewport={"width":1440,"height":960})
        errors=[]
        page.on("pageerror",lambda exc: errors.append(type(exc).__name__))
        page.goto(qa.api.BASE+"/Login")
        page.get_by_label("Tên đăng nhập").fill("admin")
        page.get_by_label("Mật khẩu").fill(qa.api.PASS)
        def button(name): return page.get_by_role("button",name=name,exact=True)
        button("Đăng nhập").click()
        button("TikTok LIVE").click()
        button("Thêm kênh").click()
        page.get_by_label("ID kênh ổn định").fill("qa-demo")
        page.get_by_label("Username",exact=True).fill("qa_demo")
        page.get_by_label("Tên hiển thị").fill("Kênh thử nghiệm")
        button("Lưu").click()
        button("Cho phép nhận").click()
        button("Nhập tệp JSON").click()
        now=datetime.now(timezone.utc)
        payload={"externalRoomId":"qa-room","startedAt":(now-timedelta(minutes=3)).isoformat(),"events":[
            {"sourceEventId":"qa-1","externalUserId":"987654321","username":"qa_nguoi_hoc","displayName":"Khách thử nghiệm",
             "kind":"Comment","content":"Học bằng A1, em muốn đăng ký.","occurredAt":now.isoformat(),"origin":"QA"}]}
        page.get_by_label("Tệp sự kiện JSON").set_input_files({"name":"events.json","mimeType":"application/json","buffer":json.dumps(payload).encode()})
        button("Nhập vào hàng đợi").click()
        expect(page.get_by_role("heading",name="Phiên qa-room")).to_be_visible()
        page.wait_for_timeout(1300)
        button("Làm mới").click()
        button("Khách thử nghiệm").click()
        expect(page.get_by_role("heading",name="Chăm sóc Khách thử nghiệm")).to_be_visible()
        expect(page.get_by_text("Học bằng A1, em muốn đăng ký.",exact=True)).to_be_visible()
        button("Quyền liên hệ").click()
        page.get_by_label("Quyết định").select_option("Granted")
        page.get_by_label("Bằng chứng").fill("Minh chứng đồng ý tư vấn cho bài thử")
        button("Lưu").click()
        expect(page.get_by_text("TikTok · Tư vấn · Đã đồng ý",exact=True)).to_be_visible()
        button("Liên kết hội thoại").click()
        page.get_by_label("ID hội thoại từ nền tảng").fill("qa-inbox")
        page.get_by_label("Bằng chứng xác minh đúng khách").fill("Đã xác minh trong bài thử")
        button("Lưu").click()
        button("Soạn nháp").click()
        page.get_by_label("Nội dung",exact=True).fill("Nội dung nháp thử nghiệm.")
        button("Lưu").click()
        button("Duyệt").click()
        expect(page.get_by_text("Đã duyệt",exact=True)).to_be_visible()
        button("Tự động hóa").click()
        button("Duyệt tạo việc").first.click()
        expect(page.get_by_text("Đã tạo việc",exact=True).first).to_be_visible()
        button("LIVE · Báo cáo chăm sóc").click()
        expect(page.get_by_text("Khách duy nhất",exact=True)).to_be_visible()
        page.set_viewport_size({"width":390,"height":844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        png=Path(tempfile.gettempdir())/"dkhlx-v22-analytics-390.png"
        page.screenshot(path=str(png))
        assert not errors,errors
        print("PASS Edge UI: create channel, import JSON, open timeline, scoped consent, verified thread, draft approval, task approval and analytics at 390px")
        print("Screenshot:",png)
        browser.close()


if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-v22-ui-") as d,patch.dict(os.environ,{"Live__Mode":"Sandbox","Live__OwnerUsername":"admin"}):
        browser_flow(Path(d))
