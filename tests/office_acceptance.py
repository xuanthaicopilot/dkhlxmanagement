"""P0 checks on real Release hosts with disposable SQLite and fabricated records."""
import base64
from contextlib import closing
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import secrets
import sqlite3
import tempfile
import time
import uuid
from unittest.mock import patch

import windows_acceptance as qa

api=qa.api


def client(name):
    browser=api.Client()
    browser.login(name)
    return browser


def verify_api(folder):
    now=datetime.now(timezone.utc)
    day=now.astimezone(timezone(timedelta(hours=7))).date()
    backup=folder/"backups"
    with qa.server(folder) as env:
        admin=client("admin")
        adv_id=admin.post("/admin/users",{"username":"qa_advisor","displayName":"QA Advisor","role":"Advisor","password":api.PASS})["id"]
        admin.post("/admin/users",{"username":"qa_fin","displayName":"QA Finance","role":"Finance","password":api.PASS})
        advisor,finance=client("qa_advisor"),client("qa_fin")
        identity="000000000001"
        example={"name":"QA P0","service":"A1","source":"Website","phone":"0900000801","ownerId":adv_id}
        for field in ({"consent":True,"consentAt":now.isoformat(),"consentEvidence":"QA"},
                      {"consent":True,"consentChannel":"Paper","consentEvidence":"QA"},
                      {"consent":True,"consentChannel":"Paper","consentAt":now.isoformat()}):
            admin.post("/leads",{**example,**field},expected=400)
        admin.post("/leads",{**example,"phone":"123"},expected=400)
        advisor.post("/leads",{**example,"cccd":identity},expected=400)
        lead=admin.post("/leads",{**example,"cccd":identity,"consent":True,"consentChannel":"Paper",
                                 "consentAt":now.isoformat(),"consentEvidence":"QA form"})
        admin.post("/leads",{**example,"phone":"0900000802","cccd":identity},expected=400)
        assert admin.post("/contacts/check-identity",{"cccd":identity})["match"]["id"]==lead["contactId"]
        advisor.post("/contacts/check-identity",{"cccd":identity},expected=403)
        admin.post("/leads",{**example,"phone":"+84 900 000 801"},expected=400)
        matches=advisor.get("/contacts/duplicates?phone=0900000801")
        assert matches["count"]==1 and matches["visible"][0]["id"]==lead["contactId"]
        assert advisor.get("/leads")["rows"][0]["phone"]=="•••••••801"
        assert advisor.get("/contacts")["rows"][0]["phone"]=="•••••••801"
        assert advisor.get(f"/leads/{lead['id']}")["contact"]["phone"]=="0900000801"
        detail=admin.get(f"/contacts/{lead['contactId']}")
        assert "cccd" not in detail and "identityFingerprint" not in detail and detail["consentChannel"]=="Paper"
        advisor.get(f"/contacts/{lead['contactId']}",expected=403)
        advisor.post("/leads",{"contactId":lead["contactId"],"service":"A1","source":"Zalo"})
        assert admin.get("/contacts")["total"]==1
        api.check("Masked lists, scoped duplicate suggestions, authorized detail, duplicate CCCD and full consent validation")

        root="/reports/leads.csv"
        admin.get(root,expected=405)
        admin.post(root,{},expected=400)
        admin.post(root,{"reason":"QA"},csrf=False,expected=400)
        advisor.post(root,{"reason":"QA"},expected=403)
        result=admin.post(root,{"reason":"QA đối chiếu trước khi xuất"},raw=True).decode("utf-8-sig")
        assert "0900000801" in result and identity not in result
        assert any(x["action"]=="ExportCsv" and x["entity"]=="Lead"
                   and x["detail"]=="QA đối chiếu trước khi xuất" for x in admin.get("/admin/audit")["rows"])
        api.check("CSV protected by role, CSRF and reason with a persisted audit entry")

        partner=admin.post("/partners",{"name":"QA Đối tác","active":True})["id"]
        template=next(x["id"] for x in admin.get("/templates") if x["service"]=="A1")
        enrollments=[]
        for amount,assigned_partner in [(1000000,partner),(2000000,partner),(3000000,None)]:
            payload={"contactId":lead["contactId"],"templateId":template,"partnerId":assigned_partner,"tuitionAgreed":amount}
            enrollments.append(admin.post("/enrollments",payload)["id"])
        first=finance.get(f"/finance/{enrollments[0]}")
        finance.put(f"/finance/{enrollments[0]}/fees",{
            "tuitionAgreed":1000000,"referralAgreed":0,"version":first["version"],"updateDueDate":True,
            "tuitionDueOn":(day-timedelta(days=8)).isoformat()
        })
        def pay(enrollment,kind,amount,method,when):
            return finance.post("/finance/payments",{
                "enrollmentId":enrollment,"kind":kind,"recipient":"DKHLX","amount":amount,
                "method":method,"paidAt":when.isoformat(),"operationId":str(uuid.uuid4())
            })
        pay(enrollments[0],"TuitionReceipt",400000,"Cash",now)
        pay(enrollments[0],"TuitionRefund",100000,"Cash",now)
        pay(enrollments[1],"TuitionReceipt",500000,"Bank",now)
        pay(enrollments[1],"TuitionReceipt",250000,"Bank",now-timedelta(days=1))
        query=f"/finance?size=1&partnerId={partner}&from={day}&to={day}"
        one,two=finance.get(query+"&page=1"),finance.get(query+"&page=2")
        assert one["total"]==two["total"]==2 and one["totals"]==two["totals"]
        assert one["totals"]["tuitionPaid"]==1050000 and one["totals"]["tuitionRemaining"]==1950000
        assert two["rows"][0]["overdueDays"]==8 and two["totals"]["overdueAmount"]==700000
        assert finance.get(f"/finance?to={day-timedelta(days=1)}")["totals"]["tuitionPaid"]==0
        rows=finance.get(f"/finance/reconciliation?day={day}&partnerId={partner}")["rows"]
        assert {(r["method"],r["kind"]):r["amount"] for r in rows}=={
            ("Cash","TuitionReceipt"):400000,("Cash","TuitionRefund"):100000,("Bank","TuitionReceipt"):500000}
        finance.post("/finance/payments.csv",{"reason":"QA đối soát","partnerId":partner,"from":str(day),"to":str(day)},raw=True)
        advisor.get("/finance/reconciliation",expected=403)
        api.check("Financial totals cover the full filter across pages; debt age and daily cash/bank reconciliation match the ledger")

    with patch.dict(os.environ,{"Backup__Directory":str(backup),"Backup__HourVietnam":"0"}),qa.server(folder):
        admin=client("admin")
        client("qa_fin").get("/admin/backups/status",expected=403)
        for _ in range(40):
            state=admin.get("/admin/backups/status")
            if state["lastVerifiedAt"]:break
            time.sleep(.2)
        assert state["enabled"] and state["lastVerifiedAt"] and not state["lastFailure"]
        snapshot,=backup.glob("dkhlx-auto-*.db")
    restored=folder/"restore-demo"
    qa.backup_command({**env,"DataDir":str(restored/"data")},"restore",snapshot,"--confirm-offline")
    with qa.server(restored):
        assert client("admin").get("/finance")["totals"]["tuitionPaid"]==1050000
    with closing(sqlite3.connect(restored/"data/dkhlx.db")) as db:
        assert db.execute("PRAGMA foreign_key_check").fetchall()==[]
        fingerprint,=db.execute("SELECT IdentityFingerprint FROM Contacts WHERE Phone='0900000801'").fetchone()
        assert len(fingerprint)==64 and identity not in fingerprint
    api.check("Scheduled SQLite backup verified, then restored and opened with the same ledger")


def verify_wizard(folder):
    from playwright.sync_api import expect,sync_playwright
    with qa.server(folder),sync_playwright() as pw:
        browser=pw.chromium.launch(channel="msedge")
        page=browser.new_page(viewport={"width":390,"height":844})
        button=lambda name:page.get_by_role("button",name=name,exact=True)
        heading=lambda name:page.get_by_role("heading",name=name,exact=True)
        page.goto(api.BASE+"/Login")
        page.get_by_label("Tên đăng nhập",exact=True).fill("admin")
        page.get_by_label("Mật khẩu",exact=True).fill(api.PASS)
        button("Đăng nhập").click()
        lead=client("admin").post("/leads",{"name":"QA ghi danh","phone":"0900000991","source":"Website","service":"A1"})
        button("Mở menu").click()
        button("Lớp & lịch học").click()
        button("+ Tạo lịch").click()
        expect(heading("Thiết lập lịch đào tạo")).to_be_visible()
        button("+ Tạo lớp").last.click()
        expect(heading("Thiết lập lớp học")).to_be_visible()
        button("Quay lại").click()
        button("Mở menu").click()
        button("Lead").click()
        button("QA ghi danh").click()
        button("Ghi danh").click()
        page.get_by_label("Học phí thỏa thuận (VND)").fill("1230000")
        button("+ Đối tác mới").click()
        page.get_by_label("Tên đơn vị").fill("QA tạo nhanh")
        button("Lưu").click()
        expect(heading("Ghi danh học viên")).to_be_visible()
        expect(page.get_by_label("Học phí thỏa thuận (VND)")).to_have_value("1230000")
        button("+ Lớp mới").click()
        page.get_by_label("Tên lớp / mã lớp").fill("QA A1")
        button("Lưu").click()
        expect(heading("Ghi danh học viên")).to_be_visible()
        expect(page.get_by_label("Lớp dự kiến")).not_to_have_value("")
        button("Lưu").click()
        expect(heading("Hồ sơ ghi danh")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert client("admin").get(f"/leads/{lead['id']}")["status"]=="Converted"
        browser.close()
    api.check("Edge 390 px: empty setup guides the user, quick partner and class creation preserves the enrollment draft")


if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-office-") as path,patch.dict(os.environ,
            {"Privacy__CccdKey":base64.b64encode(secrets.token_bytes(32)).decode("ascii")},clear=False):
        verify_api(Path(path))
    with tempfile.TemporaryDirectory(prefix="dkhlx-office-ui-") as path:
        verify_wizard(Path(path))
