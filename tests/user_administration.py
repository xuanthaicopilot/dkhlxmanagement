"""Account lifecycle acceptance with an isolated Release host and synthetic users."""
import json
import os
import secrets
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright, expect
from windows_acceptance import api, server


def login(name="admin"):
    client = api.Client()
    client.login(name)
    return client


def accounts(admin, name):
    return next(r for r in admin.get("/admin/users") if r["userName"] == name)


def edit(row, role, **extra):
    return {"displayName": row["displayName"], "version": row["version"], "role": role, **extra}


def api_checks():
    a = login()
    self_row = accounts(a, "admin")
    path_self = f"/admin/users/{self_row['id']}"
    a.put(path_self, edit(self_row, "Advisor"), expected=400)
    a.post(path_self+"/disable", expected=400)
    fake = {"username":"qa_account", "displayName":"QA tài khoản", "password":api.PASS, "role":"Advisor"}
    cid = a.post("/admin/users", fake)["id"]
    path = f"/admin/users/{cid}"
    original = accounts(a,"qa_account")
    assigned = a.post("/leads", {"name":"QA lưu liên kết", "phone":"0900012345",
        "source":"QA", "service":"A1", "ownerId":cid})
    contact = assigned["contactId"]
    partner_id = a.post("/partners", {"name":"QA Đối tác", "active":True})["id"]
    employee = login("qa_account")
    employee.put(path, edit(original, "Admin"), expected=403)
    api.Client().put(path, edit(original, "Admin"), expected=401)
    a.put(path, edit(original, "Finance"), csrf=False, expected=400)
    a.put(path, edit(original, "Root"), expected=400)
    a.put(path, edit(original, "Student", contactId=999999), expected=400)
    a.put(path, edit(original, "Partner", partnerId=999999), expected=400)
    a.put(path, {"displayName":"QA", "role":"Finance"}, expected=409)
    assert accounts(a,"qa_account") == original
    employee.get(f"/leads/{assigned['id']}")
    api.check("Admin-only and CSRF, runtime role validation and self-lockout guard")

    a.put(path, edit(original, "Finance", contactId=contact, partnerId=partner_id, displayName="QA Finance"))
    employee.get("/me", expected=401)
    latest = accounts(a,"qa_account")
    assert latest["id"] == cid and latest["role"] == "Finance" and latest["contactId"] is None and latest["partnerId"] is None
    assert latest["displayName"] == "QA Finance"
    finance = login("qa_account")
    finance.get("/finance")
    finance.get("/leads", expected=403)
    a.put(path, edit(original, "Admin"), expected=409)
    detail = a.get(f"/leads/{assigned['id']}")
    assert detail["ownerId"] == cid
    api.check("Change one role on same ID; old session revoked, new permissions only, stale edit refused, owner preserved")

    a.post(path+"/disable")
    finance.get("/me", expected=401)
    duplicate = a.post("/admin/users", {**fake,"username":"QA_ACCOUNT"}, expected=409)
    assert "Kích hoạt lại" in duplicate["error"]
    a.put(path, edit(accounts(a,"qa_account"), "Student", contactId=contact, partnerId=partner_id))
    current = accounts(a,"qa_account")
    assert current["disabled"] and current["contactId"] == contact and current["partnerId"] is None
    a.put(path, edit(current, "Partner", partnerId=partner_id, contactId=contact))
    current = accounts(a,"qa_account")
    assert current["disabled"] and current["contactId"] is None and current["partnerId"] == partner_id
    a.post(path+"/enable")
    a.post(path+"/enable")
    p = login("qa_account")
    assert p.get("/me")["role"] == "Partner" and p.get("/portal/enrollments") == []
    a.put(path, edit(accounts(a,"qa_account"), "Student", contactId=contact))
    p.get("/me", expected=401)
    assert login("qa_account").get("/me")["role"] == "Student"
    assert "đã tồn tại" in a.post("/admin/users",fake,expected=409)["error"]
    changes = [x for x in a.get("/admin/audit?entity=User")["rows"] if x["recordId"] == cid]
    assert [x["action"] for x in changes] == ["Update","Enable","Update","Update","Disable","Update","Create"]
    assert all(x["actorId"]==self_row["id"] for x in changes)
    diff = json.loads(changes[-2]["detail"])
    assert diff["before"]["roles"]==["Advisor"] and diff["after"]["roles"]==["Finance"]
    assert api.PASS not in json.dumps(changes)
    api.check("Inactive edit and case-insensitive duplicate; reactivation preserves ID/password, clears old scopes and retains audit")

    elevated = a.post("/admin/users", {**fake, "username":"qa_second_admin", "role":"Admin"})["id"]
    second = login("qa_second_admin")
    a.put(f"/admin/users/{elevated}", edit(accounts(a,"qa_second_admin"), "Advisor"))
    second.get("/me", expected=401)
    login("qa_second_admin").get("/admin/users", expected=403)
    a.get("/admin/users")
    api.check("Admin demotion invalidates old session without locking out acting Admin")

    reset_path = f"/admin/users/{elevated}/reset-password"
    a.post(path_self+"/reset-password", {"password":api.PASS}, expected=400)
    staff = login("qa_second_admin")
    new_password = "Test!"+secrets.token_urlsafe(16)+"aA9"
    a.post(reset_path, {"password":new_password})
    staff.get("/me", expected=401)
    reset_user = api.Client()
    assert reset_user.login("qa_second_admin", new_password)["id"] == elevated
    assert new_password not in json.dumps(a.get("/admin/audit?entity=User"))
    api.check("Password reset still works and invalidates old session without changing ID or logging secrets")


def browser_checks():
    a = login()
    uid = a.post("/admin/users", {"username":"qa_ui_lifecycle", "displayName":"QA màn hình tài khoản",
        "role":"Advisor", "password":api.PASS})["id"]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("DKHLX_TEST_BROWSER"), args=["--no-sandbox"])
        page = browser.new_page(viewport={"width":390,"height":844}, is_mobile=True, has_touch=True)
        page.goto(api.BASE + "/Login?ui=razor")
        page.get_by_label("Tên đăng nhập").fill("admin")
        page.get_by_label("Mật khẩu").fill(api.PASS)
        page.get_by_role("button",name="Đăng nhập").click()
        expect(page.locator("#profile")).not_to_be_empty()
        page.goto(api.BASE + "/?ui=razor#/users")
        row = page.get_by_role("row").filter(has_text="qa_ui_lifecycle")
        expect(row).to_be_visible()
        row.get_by_role("button",name="Vô hiệu hóa",exact=True).click()
        page.locator("#business-confirmation-accept").click()
        page.get_by_label("Trạng thái", exact=True).select_option("disabled")
        expect(row).to_be_visible()
        row.get_by_role("button",name="Chỉnh sửa").click()
        dialog = page.get_by_role("dialog")
        expect(dialog.get_by_label("Tên đăng nhập")).to_be_disabled()
        expect(dialog.get_by_label("Mã hồ sơ cá nhân")).not_to_be_visible()
        dialog.get_by_label("Vai trò").select_option("Student")
        expect(dialog.get_by_label("Mã hồ sơ cá nhân")).to_be_visible()
        dialog.get_by_label("Vai trò").select_option("Finance")
        dialog.get_by_role("button",name="Lưu",exact=True).click()
        page.locator("#business-confirmation-accept").click()
        expect(dialog).not_to_be_visible()
        expect(row.get_by_role("button",name="Kích hoạt lại")).to_be_visible()
        row.get_by_role("button",name="Kích hoạt lại").click()
        page.locator("#business-confirmation-accept").click()
        expect(row).not_to_be_visible()
        page.get_by_label("Trạng thái", exact=True).select_option("active")
        expect(row.get_by_role("button",name="Vô hiệu hóa",exact=True)).to_be_visible()
        live = accounts(a,"qa_ui_lifecycle")
        assert live["id"] == uid and not live["disabled"] and live["role"]=="Finance"
        browser.close()
    api.check("Real mobile browser: disable, filter, edit roles, preserve disabled state, reactivate")


if __name__ == "__main__":
    with TemporaryDirectory(prefix="dkhlx-account-") as folder, server(Path(folder)):
        api_checks()
    # A fresh host keeps the browser check independent of login rate limits in the API suite.
    with TemporaryDirectory(prefix="dkhlx-account-ui-") as folder, server(Path(folder)):
        browser_checks()
