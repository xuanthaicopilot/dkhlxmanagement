"""Run V3 contract checks on a local Release server and generated records."""

from datetime import datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
import os
import json
from pathlib import Path
import tempfile
import time
import sqlite3
from contextlib import closing
from unittest.mock import patch
from urllib.parse import urlencode
from uuid import uuid4

import smoke_api as api
import windows_acceptance as qa


def iso():
    return datetime.now(timezone.utc).isoformat()


def admin():
    client = api.Client()
    client.login("admin")
    return client


def test_recruitment(client):
    api.Client().get("/v3/students", expected=401)
    modules = client.get("/v3/features")["modules"]
    assert "Recruitment" in modules and "Documents" in modules
    with client.opener.open(api.BASE + "/api/v3/features") as response:
        assert "noindex" in response.headers["X-Robots-Tag"]
        assert "no-store" in response.headers["Cache-Control"]
        assert "script-src 'self'" in response.headers["Content-Security-Policy"]
    users = []
    for name in ("owner_a", "owner_b"):
        user = client.post("/admin/users", {"username": name, "displayName": name, "password": api.PASS, "role": "Advisor"})
        advisor = api.Client()
        advisor.login(name)
        users.append((user["id"], advisor))
    first = client.post("/leads", {"name": "QA Contact", "phone": "0900000099", "service": "A1", "source": "Website",
                                   "ownerId": users[0][0]})
    cid = first["contactId"]
    second = client.post("/leads", {"contactId": cid, "service": "B tự động", "source": "TikTok", "ownerId": users[1][0]})
    for info, title in ((first, "Tư vấn riêng A"), (second, "Tư vấn riêng B")):
        client.post("/activities", {"title": title, "kind": "Call", "leadId": info["id"]})
    contacts = client.get("/v3/students?sort=name")
    assert next(x for x in contacts["rows"] if x["id"] == cid)["leads"] == 2
    projection = client.get(f"/v3/students/{cid}")
    assert {r["id"] for r in projection["leads"]} == {first["id"], second["id"]}
    for info, (_, advisor) in zip((first, second), users):
        assert [x["id"] for x in advisor.get(f"/v3/students/{cid}")["leads"]] == [info["id"]]
        timeline = advisor.get(f"/v3/students/{cid}/timeline?size=1")
        seen = []
        while True:
            assert all(x["leadId"] in (None, info["id"]) for x in timeline["rows"])
            seen.extend((x["id"], x["source"]) for x in timeline["rows"])
            if timeline["next"] is None:
                break
            timeline = advisor.get(f"/v3/students/{cid}/timeline?size=1&cursor={timeline['next']}")
        assert len(seen) >= 2 and len(seen) == len(set(seen))
        advisor.get(f"/v3/students/{cid}/timeline?cursor=invalid", expected=400)
    print("QA-L03 PASS: contact shared by two owners, each sees only assigned lead and activity history")
    return first, second


def test_documents(client, first, second):
    templates = client.get("/templates")
    a1 = next(x["id"] for x in templates if x["service"] == "A1" and x["active"])
    b = next(x["id"] for x in templates if x["service"] == "B tự động" and x["active"])
    older = client.post("/enrollments", {"leadId": first["id"], "templateId": a1})["id"]
    before = api.confirm_documents(client, older)["documents"]
    input = {"serviceCode": "B-AUTO", "policyRef": "QA:CHECKLIST-01", "effectiveAt": iso(),
             "items": [{"code": "identity", "title": "Xác minh danh tính", "required": True}]}
    Client = api.Client
    client.post("/v3/document-templates", input, csrf=False, expected=400)
    own_token = client.csrf
    try:
        client.csrf = "invalid-test-token"
        client.post("/v3/document-templates", input, expected=400)
    finally:
        client.csrf = own_token
    published = client.post("/v3/document-templates", input)["id"]
    enrollment = client.post("/enrollments", {"leadId": second["id"], "templateId": b})["id"]
    doc, = client.get(f"/v3/enrollments/{enrollment}/documents")["rows"]
    assert doc["templateId"] == published and doc["status"] == "Missing"
    assert client.get(f"/enrollments/{older}")["documents"] == before
    assert "LegacyRecorded" in {d["status"] for d in client.get(f"/v3/enrollments/{older}/documents")["rows"]}
    path = f"/v3/enrollments/{enrollment}/documents/{doc['id']}"
    client.put(path, {"status": "NotApplicable", "version": doc["version"], "reason": "NotRequired"}, expected=400)
    client.put(path, {"status": "Verified", "version": doc["version"], "evidenceRef": "123456789012"}, expected=400)
    past = (datetime.now(timezone.utc).date() - timedelta(days=3)).isoformat()
    client.put(path, {"status": "Verified", "version": doc["version"], "expiresOn": past, "evidenceRef": "QA:V01"}, expected=400)
    received = client.put(path, {"status": "Received", "version": doc["version"]})
    client.put(path, {"status": "Rejected", "version": received["version"], "reason": "Incorrect"})
    rejected = client.get(f"/v3/enrollments/{enrollment}/documents?status=Rejected")["rows"][0]
    client.put(path, {"status": "Verified", "version": doc["version"], "evidenceRef": "QA:V01"}, expected=409)
    expired = client.put(path, {"status": "Expired", "version": rejected["version"], "reason": "Outdated"})
    assert client.get(f"/v3/enrollments/{enrollment}/documents?status=Expired")["total"] == 1
    client.put(path, {"status": "Verified", "version": expired["version"], "evidenceRef": "QA:V01"})
    client.put(f"/enrollments/{enrollment}/documents/{doc['id']}", {"complete": False}, expected=409)
    assert not Client().get("/v3/features", expected=401)
    client.get("/v3/students?" + urlencode({"q": "Q" * 101}), expected=400)
    client.get("/v3/students?" + urlencode({"q": "QA ' [] %"}))
    assert any(row["action"] == "Verified" for row in client.get("/v3/audit?scope=Document")["rows"])
    student_name = "v3_student"
    client.post("/admin/users", {"username": student_name, "displayName": "QA học viên", "password": api.PASS,
        "role": "Student", "contactId": first["contactId"]})
    student = Client()
    student.login(student_name)
    learner = student.get(f"/v3/students/{first['contactId']}")
    assert learner["leadTotal"] == 0 and learner["enrollmentTotal"] == 2
    assert all({"agreed", "paid"} <= set(r) and "referral" not in json.dumps(r).lower() for r in learner["enrollments"])
    student.get(f"/v3/students/{first['contactId']}/timeline", expected=403)
    student.put(path, {"status": "Missing", "version": rejected["version"]}, expected=403)
    client.request("/api/v3/enrollments/" + str(enrollment) + "/documents/" + str(doc["id"]), "PUT",
        b"synthetic-document", expected=415, headers={"Content-Type": "application/octet-stream"}, raw=True)
    assert "123456789012" not in json.dumps(client.get("/v3/audit"))
    print("QA-S01 PASS: two service enrollments, one Contact and two Lead records; student DTO hides Lead")
    print("QA-D03 PASS: LegacyRecorded remains unverified and raw document requests are rejected")
    print("QA-D01 subset PASS: checklist version snapshot and legacy completion preserved")
    print("QA-D02 PASS: received, rejected, expired, verified, required guard, restricted evidence, stale update, audit and role")
    print("QA-X02 PASS: CSRF missing/invalid, CSP, noindex and no-store, binding limits and search punctuation")
    return older, enrollment


def new_enrollment(client, service, phone, partner=None, price=None, source="QA", prev=None, tuition=0, owner=None):
    lead = client.post("/leads", {"name": "QA Hồ sơ", "phone": phone, "service": service, "source": source,
        "consent": True, "consentEvidence": "Synthetic", "consentChannel": "InPerson", "consentAt": iso()})
    template = prev or next(x["id"] for x in client.get("/templates") if x["service"] == service and x["active"])
    enrolled = client.post("/enrollments", {"leadId": lead["id"], "templateId": template, "partnerId": partner,
                                           "priceVersionId": price, "tuitionAgreed": tuition, "ownerId": owner})["id"]
    return lead, enrolled


def test_operations(client, workers):
    school = client.post("/partners", {"name": "QA Trường", "active": True})["id"]
    yard = client.post("/partners", {"name": "QA Sân thi", "active": True})["id"]
    client.put(f"/v3/partners/{school}/roles/Training", {})
    client.put(f"/v3/partners/{yard}/roles/Exam", {})
    for n in range(2):
        client.post(f"/v3/partners/{school}/sites", {"code": f"qa-{n}", "name": f"Cơ sở {n}", "active": True})
    assert len(client.get(f"/v3/partners/{school}")["sites"]) == 2
    assert client.get(f"/v3/partners/{yard}")["roles"] == ["Exam"]
    today = (datetime.now(timezone.utc) + timedelta(hours=7)).date()
    client.post(f"/v3/partners/{school}/agreements", {"serviceCode": "A1", "startsOn": today.isoformat(),
        "endsBefore": (today + timedelta(days=1)).isoformat(), "termsRef": "QA:AGREEMENT-01"})
    print("QA-P01 PASS: distinct training and exam partners, two sites, and no inferred credential")

    prev = next(x["id"] for x in client.get("/templates") if x["service"] == "A1" and x["active"])
    draft = client.post("/v3/workflows", {"previousId": prev, "name": "QA Lộ trình", "policyRef": "QA:JOURNEY-01",
        "steps": [{"code": "first", "title": "Bước bắt buộc", "required": True, "role": "Coordinator", "anchor": "Enrollment",
                   "dueDays": 1, "evidenceRequired": True},
                  {"code": "after", "title": "Bước sau", "required": False, "role": "Coordinator", "anchor": "PreviousStep",
                   "dueDays": 2, "prerequisite": "first", "evidenceRequired": False}]})
    before_lead, before = new_enrollment(client, "A1", "0900000071", school, prev=prev)
    assert len(client.get(f"/enrollments/{before}")["steps"]) > 2
    client.put(f"/v3/workflows/{draft['id']}/publish", {"version": draft["version"], "effectiveAt": iso()})
    after_lead, after = new_enrollment(client, "A1", "0900000072", school, prev=prev)
    first, second = client.get(f"/enrollments/{after}")["steps"]
    client.put(f"/v3/enrollments/{after}/steps/{second['id']}", {"version": second["version"], "status": "Done"}, expected=400)
    client.put(f"/v3/enrollments/{after}/steps/{first['id']}", {"version": first["version"], "status": "Skipped", "reasonCode": "Other"}, expected=400)
    first_path = f"/v3/enrollments/{after}/steps/{first['id']}"
    def step_race(c):
        try:
            c.put(first_path, {"version": first["version"], "status": "Done", "evidenceRef": "QA:CHECK-01"})
            return True
        except AssertionError as error:
            assert "got 409" in str(error), error
            return False
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(step_race, workers)) == [False, True]
    client.put(f"/v3/enrollments/{after}/steps/{first['id']}", {"version": first["version"], "status": "Blocked", "reasonCode": "Other"}, expected=409)
    assert client.get(f"/enrollments/{after}")["steps"][1]["dueAt"] is not None
    assert client.get(f"/enrollments/{before}")["templateVersion"] == 1
    print("QA-W01 PASS: draft and new effective version on new enrollments, legacy steps unchanged")
    print("QA-W02 subset PASS: prerequisite, required step, evidence and whitelisted transitions")
    print("QA-W03 PASS: concurrent step updates accept exactly one version")
    print("QA-W04 subset PASS: due anchor is calculated from completion of the previous step")

    for eid in (before, after):
        api.confirm_documents(client, eid)
    course = client.post("/courses", {"partnerId": school, "name": "QA Lớp", "service": "A1", "capacity": 1,
                                       "active": True, "startAt": iso()})["id"]
    intake = client.put(f"/v3/courses/{course}/intake", {"code": "QA-A1", "state": "Open"})
    wait = client.post(f"/v3/courses/{course}/waitlist/{after}", {})
    assert client.get(f"/v3/courses/{course}/waitlist")["total"] == 1
    versions = {eid: client.get(f"/enrollments/{eid}")["version"] for eid in (before, after)}
    choices = {before: {"courseId": course, "version": versions[before], "reasonCode": "Assignment"},
               after: {"courseId": course, "version": versions[after], "reasonCode": "Waitlist",
                       "waitId": wait["id"], "waitVersion": wait["version"]}}
    def assign(request):
        eid, actor = request
        try:
            actor.put(f"/v3/enrollments/{eid}/course", choices[eid])
            return True
        except AssertionError as error:
            assert "got 409" in str(error), error
            return False
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(assign, zip((before, after), workers))) == [False, True]
    assert sum(client.get(f"/enrollments/{eid}")["courseId"] == course for eid in (before, after)) == 1
    enrolled = next(eid for eid in (before, after) if client.get(f"/enrollments/{eid}")["courseId"] == course)
    other_course = client.post("/courses", {"partnerId": yard, "name": "QA Không đúng nơi", "service": "A1", "capacity": 3,
                                            "active": True, "startAt": iso()})["id"]
    wrong_move = {"courseId": other_course, "version": client.get(f"/enrollments/{enrolled}")["version"], "reasonCode": "Schedule"}
    client.put(f"/v3/enrollments/{enrolled}/course", wrong_move, expected=400)
    client.put(f"/v3/enrollments/{enrolled}/course", {**wrong_move, "version": versions[enrolled]}, expected=409)
    wrong_service = client.post("/courses", {"partnerId": school, "name": "QA Khác hạng", "service": "B tự động",
        "capacity": 2, "active": True, "startAt": iso()})["id"]
    client.put(f"/v3/enrollments/{enrolled}/course", {**wrong_move, "courseId": wrong_service}, expected=400)
    waiting = after if enrolled == before else before
    client.put(f"/v3/enrollments/{waiting}/course", {"courseId": course, "version": versions[waiting], "reasonCode": "Schedule"},
        expected=409)
    assert client.get(f"/enrollments/{enrolled}")["courseId"] == course
    closed_intake = client.put(f"/v3/courses/{course}/intake", {"code": "QA-A1", "state": "Closed", "version": intake["version"]})
    client.put(f"/v3/enrollments/{before}/course", choices[before], expected=409 if client.get(f"/enrollments/{before}")["courseId"] == course else 400)
    client.put(f"/v3/courses/{course}/intake", {"code": "QA-A1", "state": "Open", "version": closed_intake["version"]})
    queued = client.post(f"/v3/courses/{course}/waitlist/{waiting}", {})
    assigned = client.get(f"/enrollments/{enrolled}")
    client.put(f"/enrollments/{enrolled}", {"partnerId": school, "status": "Cancelled", "handoverStatus": "NotSent",
        "version": assigned["version"]})
    client.put(f"/v3/enrollments/{waiting}/course", {"courseId": course, "version": versions[waiting],
        "reasonCode": "Waitlist", "waitId": queued["id"], "waitVersion": queued["version"]})
    assert client.get(f"/enrollments/{waiting}")["courseId"] == course
    assert client.get(f"/v3/courses/{course}/waitlist?state=Promoted")["total"] >= 1
    print("QA-C01 PASS: parallel requests for one seat return one success and one 409; waitlist does not overbook")
    print("QA-C03 PASS: opening and closing intake, cancellation frees seat, waitlist promotion is atomic")
    print("QA-C02 PASS: wrong partner, service, stale version and full course preserve existing placement")

    before = waiting
    progress = {"category": "Theory", "verification": "Verified", "evidenceRef": "QA:ATTEND-01",
                "occurredAt": iso(), "minutes": 60, "operationId": str(uuid4())}
    row = client.post(f"/v3/enrollments/{before}/progress", progress)
    assert client.post(f"/v3/enrollments/{before}/progress", progress) == row
    client.post(f"/v3/enrollments/{before}/progress", {**progress, "minutes": 75}, expected=409)
    client.post(f"/v3/enrollments/{before}/progress", {**progress, "minutes": 30, "operationId": str(uuid4()), "supersedesId": row["id"]})
    current = client.get(f"/v3/enrollments/{before}/progress")
    assert current["legalEligibility"] == "Unknown"
    assert [r["verification"] for r in current["rows"]] == ["Verified", "Superseded"]
    print("QA-T02 PASS: duplicate replay and correction preserve previous evidence, with one current result")
    return school, yard, before, before_lead


def test_finance(client, school, workers):
    today = (datetime.now(timezone.utc) + timedelta(hours=7)).date()
    price = {"serviceCode": "A1", "partnerId": school, "startsOn": today.isoformat(), "tuition": 700000, "referral": 150000,
             "baseCost": 450000, "termsRef": "QA:PRICE-V1", "endsBefore": (today + timedelta(days=1)).isoformat()}
    row = client.post("/v3/finance/prices", price)
    client.post("/v3/finance/prices", price, expected=400)
    source = "=SYNTHETIC"
    lead, enrollment = new_enrollment(client, "A1", "0900000073", school, row["id"], source=source)
    client.post("/v3/finance/prices", {**price, "startsOn": price["endsBefore"], "endsBefore": None,
                                      "tuition": 900000, "termsRef": "QA:PRICE-V2"})
    financial = client.get(f"/v3/enrollments/{enrollment}/receivable")
    assert financial["terms"]["tuition"] == financial["tuitionAgreed"] == 700000
    assert financial["terms"]["priceId"] == row["id"] and financial["terms"]["agreementId"]
    assert not financial["hasDueDates"]
    version = client.get(f"/enrollments/{enrollment}")["version"]
    adj = {"operationId": str(uuid4()), "amount": -100000, "reasonRef": "QA:DISCOUNT-01", "version": version}
    client.post(f"/v3/finance/receivables/{enrollment}/adjustments", adj)
    client.post(f"/v3/finance/receivables/{enrollment}/adjustments", {**adj, "amount": -80000}, expected=409)
    payment = client.post("/finance/payments", {"enrollmentId": enrollment, "kind": "TuitionReceipt", "recipient": "Partner",
        "method": "Bank", "amount": 200000, "paidAt": iso(), "operationId": str(uuid4())})
    fin = client.get(f"/v3/enrollments/{enrollment}/receivable")
    assert fin["signedBalance"] == 400000 and fin["tuitionNet"] == 200000
    when = iso()
    payment_payload = {"enrollmentId": enrollment, "kind": "TuitionReceipt", "recipient": "DKHLX", "method": "Bank",
                       "amount": 300000, "paidAt": when, "operationId": str(uuid4())}
    def same_operation(actor):
        return actor.post("/finance/payments", payment_payload)["id"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert len(set(pool.map(same_operation, workers))) == 1
    client.post("/finance/payments", {**payment_payload, "amount": 50000}, expected=400)
    def attempt_refund(actor):
        args = {**payment_payload, "kind": "TuitionRefund", "amount": 250000, "operationId": str(uuid4())}
        try:
            actor.post("/finance/payments", args)
            return True
        except AssertionError as error:
            assert "got 400" in str(error), error
            return False
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(attempt_refund, workers)) == [False, True]
    assert client.get(f"/v3/enrollments/{enrollment}/receivable")["tuitionNet"] == 250000
    client.post("/finance/payments", {"enrollmentId": enrollment, "kind": "ReferralReceipt", "recipient": "DKHLX",
        "method": "Bank", "amount": 120000, "paidAt": when, "operationId": str(uuid4())})
    print("QA-F03 PASS: simultaneous identical receipts and competing refunds leave exactly the expected ledger total")
    print("QA-F01 subset PASS: immutable price and term snapshots; effective dates and overlap guard")
    period = {"partnerId": school, "from": today.isoformat(), "to": (today + timedelta(days=1)).isoformat()}
    settlement = client.post("/v3/finance/settlements", period)
    path = f"/v3/finance/settlements/{settlement['id']}"
    attached = client.put(path, {"version": settlement["version"], "paymentId": payment["id"]})
    client.put(path, {"version": attached["version"], "paymentId": payment["id"]}, expected=409)
    review = client.put(path, {"version": attached["version"], "state": "Reviewed"})
    closed = client.put(path, {"version": review["version"], "state": "Closed"})
    client.put(path, {"version": closed["version"], "paymentId": payment["id"]}, expected=400)
    next_day = datetime.fromisoformat(period["to"] + "T00:00:10+07:00")
    correction = client.post("/finance/payments", {"enrollmentId": enrollment, "kind": "TuitionRefund", "recipient": "Partner",
        "method": "Bank", "amount": 1000, "paidAt": next_day.isoformat(), "operationId": str(uuid4()), "reference": "QA:REFUND-01"})
    new_period = client.post("/v3/finance/settlements", {**period, "from": period["to"], "to": (today + timedelta(days=2)).isoformat()})
    new_path = f"/v3/finance/settlements/{new_period['id']}"
    client.put(new_path, {"version": new_period["version"], "paymentId": correction["id"]})
    assert client.get(new_path + "/lines")["rows"][0]["signedAmount"] == -1000
    assert client.get(path + "/lines")["rows"][0]["signedAmount"] == 200000
    print("QA-F05 PASS: draft, review/close, duplicate source guard and subsequent refund reconciled in a new period")
    return lead, enrollment, period, source


def test_permissions(client, school, yard, enrollment, lead):
    partner_name = "v3_partner"
    other_name = "v3_other"
    for name, pid in [(partner_name, school), (other_name, yard)]:
        client.post("/admin/users", {"username": name, "displayName": name, "password": api.PASS,
            "role": "Partner", "partnerId": pid})
    partner, other = api.Client(), api.Client()
    partner.login(partner_name)
    other.login(other_name)
    doc_path = f"/v3/enrollments/{enrollment}/documents"
    partner.get(doc_path, expected=404)
    other.get(doc_path, expected=404)
    row = client.get(f"/enrollments/{enrollment}")
    client.put(f"/enrollments/{enrollment}", {"partnerId": school, "courseId": row["courseId"], "status": "Active",
        "handoverStatus": "Sent", "handoverEvidence": "QA:ACCEPT-01", "version": row["version"]})
    current = partner.get(f"/portal/enrollments/{enrollment}")
    partner.put(f"/portal/enrollments/{enrollment}/handover", {"status": "Accepted", "version": current["version"]})
    assert partner.get(doc_path)["total"] > 0
    progress = {"category": "Theory", "verification": "Unverified", "occurredAt": iso(), "minutes": 15,
                "operationId": str(uuid4())}
    progress_path = f"/v3/enrollments/{enrollment}/progress"
    other.post(progress_path, progress, expected=404)
    partner.post(progress_path, {**progress, "verification": "Verified", "evidenceRef": "QA:PARTNER"}, expected=400)
    partner.post(progress_path, progress)
    snapshot = partner.get(progress_path)
    assert snapshot["operationalComplete"] < snapshot["operationalTotal"] and snapshot["legalEligibility"] == "Unknown"
    assert snapshot["rows"][0]["verification"] == "Unverified" and snapshot["rows"][0]["source"] == "Partner"
    print("QA-T03 PASS: cross-partner write blocked, an accepted partner can only log unverified progress")
    partner.get(f"/v3/enrollments/{enrollment}/receivable", expected=404)
    other.get(f"/v3/enrollments/{enrollment}/progress", expected=404)
    other.get(f"/v3/enrollments/{enrollment}/exams", expected=404)
    other.get(f"/v3/students/{lead['contactId']}", expected=404)
    other.get("/v3/reports/cohort?from=2026-01-10&to=2026-01-11", expected=404)
    other.post("/v3/reports/cohort/export", {"from": "2026-01-10", "to": "2026-01-11", "reasonRef": "QA:EXPORT-01"}, expected=403)
    client.put(f"/contacts/{lead['contactId']}", {"name": "QA Hồ sơ", "phone": "0900000073", "consent": False})
    partner.get(doc_path, expected=404)
    assert [x["state"] for x in client.get(f"/v3/enrollments/{enrollment}/handovers")["rows"]] == ["Accepted", "Sent"]
    account = client.post("/admin/users", {"username": "v3_finance", "displayName": "QA tài chính", "password": api.PASS, "role": "Finance"})
    fin = api.Client()
    fin.login("v3_finance")
    card = fin.get(f"/v3/students/{lead['contactId']}")
    assert card["name"] is None and card["consentAt"] is None and card["leadTotal"] == 0
    assert card["enrollments"][0]["totalSteps"] is None
    fin.get(f"/v3/students/{lead['contactId']}/timeline", expected=403)
    client.post(f"/admin/users/{account['id']}/disable", {})
    fin.get(f"/v3/enrollments/{enrollment}/receivable", expected=401)
    assigned = client.post("/admin/users", {"username": "v3_coord", "displayName": "QA điều phối", "password": api.PASS,
        "role": "Coordinator"})
    coordinated_lead, coordinated = new_enrollment(client, "A1", "0900000078", school, owner=assigned["id"])
    coordinator = api.Client()
    coordinator.login("v3_coord")
    card = coordinator.get(f"/v3/students/{coordinated_lead['contactId']}")
    assert card["enrollmentTotal"] == 1 and card["leadTotal"] == 0 and card["enrollments"][0]["agreed"] is None
    assert coordinator.get(f"/v3/enrollments/{coordinated}/documents")["total"]
    coordinator.get(f"/v3/enrollments/{enrollment}/documents", expected=404)
    coordinator.get(f"/v3/enrollments/{coordinated}/receivable", expected=404)
    print("QA-X04 PASS: disabled authenticated finance user and consent withdrawal take effect immediately")
    print("QA-P03 subset PASS: accepted handover history and withdrawal deny access immediately")
    print("QA-S02 PASS: scoped Student, Advisor, Coordinator, Finance and Partner projections and nested APIs")
    print("QA-P04 PASS: cross-partner nested reads, aggregate and export are denied without data leakage")


def test_exams_reports(client, yard, exam_enrollment, report_period, source, finance_enrollment):
    def event(starts):
        row = client.post("/v3/exam-events", {"partnerId": yard, "service": "A1", "title": "QA Sát hạch",
            "startsAt": starts.isoformat(), "sourceRef": "QA:SCHEDULE-01", "policyRef": "QA:EXAM-01",
            "capacity": 3, "components": ["theory"]})
        confirmed = client.put(f"/v3/exam-events/{row['id']}/state", {"version": row["version"], "state": "Confirmed"})
        return row["id"], confirmed["version"]
    alternate = client.post("/partners", {"name": "QA Trường thứ hai", "active": True})["id"]
    _, second_learner = new_enrollment(client, "A1", "0900000079", alternate)
    api.confirm_documents(client, second_learner)
    start = datetime.now(timezone.utc) + timedelta(seconds=6)
    first, _ = event(start)
    payload = {"enrollmentId": exam_enrollment, "operationId": str(uuid4()), "feeAgreed": 0}
    attempt = client.post(f"/v3/exam-events/{first}/attempts", payload)
    other = client.post(f"/v3/exam-events/{first}/attempts", {**payload, "enrollmentId": second_learner, "operationId": str(uuid4())})
    assert client.post(f"/v3/exam-events/{first}/attempts", payload) == attempt
    view = client.get(f"/v3/enrollments/{exam_enrollment}/exams")["rows"][0]
    assert view["attemptNo"] == 1 and not view["verified"]
    time.sleep(max(0, (start - datetime.now(timezone.utc)).total_seconds()) + 0.1)
    path = f"/v3/exam-attempts/{attempt['id']}/result"
    client.put(path, {"version": view["version"], "outcome": "Passed"}, expected=400)
    client.put(path, {"version": view["version"], "outcome": "Absent", "evidenceRef": "QA:ABSENT-01"})
    other_view, = client.get(f"/v3/enrollments/{second_learner}/exams")["rows"]
    other_path = f"/v3/exam-attempts/{other['id']}/result"
    passed = {"outcome": "Passed", "evidenceRef": "QA:EXAM-RESULT", "components": [{"code": "theory", "outcome": "Passed"}]}
    client.put(other_path, {**passed, "version": other_view["version"], "components": [{"code": "unknown", "outcome": "Passed"}]}, expected=400)
    first_result = client.put(other_path, {**passed, "version": other_view["version"]})
    client.put(other_path, {**passed, "version": first_result["version"], "evidenceRef": "QA:CORRECTION"})
    other_exams = client.get(f"/v3/enrollments/{second_learner}/exams")
    assert other_exams["license"] == "Unknown" and other_exams["rows"][0]["verified"]
    assert client.get("/v3/audit?scope=ExamAttempt&recordId=" + str(other["id"]))["total"] == 3
    license_url = f"/v3/enrollments/{second_learner}/license-status"
    version = client.get(f"/enrollments/{second_learner}")["version"]
    client.post(license_url, {"state": "Received", "evidenceRef": "QA:LIC-01", "version": version}, expected=400)
    updated = client.post(license_url, {"state": "Issued", "evidenceRef": "QA:LIC-01", "version": version})
    client.post(license_url, {"state": "Received", "evidenceRef": "QA:LIC-02", "version": updated["version"]})
    assert client.get(f"/v3/enrollments/{second_learner}/exams")["license"] == "Received"
    second, version = event(datetime.now(timezone.utc) + timedelta(hours=1))
    retake = client.post(f"/v3/exam-events/{second}/attempts", {**payload, "operationId": str(uuid4()), "feeAgreed": 40000})
    assert retake["attemptNo"] == 2
    view = client.get(f"/v3/enrollments/{exam_enrollment}/exams")
    assert view["license"] == "Unknown" and view["rows"][1]["result"] == "Absent" and view["rows"][0]["priorAttemptId"] == attempt["id"]
    client.put(f"/v3/exam-events/{second}/state", {"version": version, "state": "Cancelled"})
    view = client.get(f"/v3/enrollments/{exam_enrollment}/exams")
    assert [x["result"] for x in view["rows"]] == ["Withdrawn", "Absent"]
    print("QA-E01 PASS: two training partners register in the same independent exam center")
    print("QA-E02 PASS: replay-safe registration, absence, numbered retake and event cancellation with history")
    print("QA-E03 PASS: policy component allowlist, evidence before pass and audited result correction")
    print("QA-E04 PASS: verified pass keeps GPLX Unknown until separately recorded Issued and Received")
    start, end = report_period["from"], report_period["to"]
    data = client.get(f"/v3/reports/cohort?from={start}&to={end}&sort=converted")
    assert data["leads"] >= 5 and data["converted"] >= 4 and data["definition"] == "cohort-v1"
    assert (data["verifiedPassed"], data["verifiedAttended"]) == (1, 1)
    assert {(row["kind"], row["recipient"]): (row["amount"], row["transactions"]) for row in data["payments"]} == {
        ("ReferralReceipt", "DKHLX"): (120000, 1), ("TuitionReceipt", "DKHLX"): (300000, 1),
        ("TuitionReceipt", "Partner"): (200000, 1), ("TuitionRefund", "DKHLX"): (250000, 1)
    }
    receivable = client.get(f"/v3/enrollments/{finance_enrollment}/receivable")
    assert receivable["tuitionNet"] == 249000 and receivable["signedBalance"] == 351000
    assert receivable["hasDueDates"] is False
    closed, = client.get(f"/v3/finance/settlements?partnerId={report_period['partnerId']}&state=Closed")["rows"]
    closed_line, = client.get(f"/v3/finance/settlements/{closed['id']}/lines")["rows"]
    assert closed_line["kind"] == "TuitionReceipt" and closed_line["signedAmount"] == 200000
    print("QA-B02 PASS: verified exam denominator, separate referral/tuition buckets, receivable and closed settlement")
    artifact = client.post("/v3/reports/cohort/export",
        {"from": start, "to": end, "source": source, "reasonRef": "QA:EXPORT-01"}, raw=True).decode("utf-8-sig")
    assert "\"'=SYNTHETIC\"" in artifact and "0900000073" not in artifact
    assert client.get("/v3/audit?scope=CohortReport")["total"] == 1
    print("QA-B01 subset PASS: cohort groups, distinct leads and conversion counts")
    print("QA-B04 PASS: audit and formula escaping with a synthetic source, no phone in aggregate CSV")


def test_browser(client, lead, enrollment):
    from playwright.sync_api import expect, sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge")
        page = browser.new_page(viewport={"width": 390, "height": 844})
        session = [cookie for handler in client.opener.handlers if hasattr(handler, "cookiejar")
                   for cookie in handler.cookiejar if cookie.name == "DKHLX.Auth"]
        assert len(session) == 1
        page.context.add_cookies([{"name": session[0].name, "value": session[0].value, "url": api.BASE, "httpOnly": True}])
        page.goto(api.BASE + "/#/hoc-vien/" + str(lead["contactId"]))
        expect(page.get_by_role("heading", name="QA Hồ sơ")).to_be_visible()
        page.get_by_role("button", name="Xem hồ sơ").click()
        expect(page.get_by_role("heading", name="Giấy tờ", exact=True)).to_be_visible()
        expect(page.get_by_role("searchbox", name="Lọc trong bảng").last).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        page.reload()
        expect(page.get_by_role("heading", name="QA Hồ sơ")).to_be_visible()
        browser.close()
    print("Mobile Edge PASS: bookmarked Student 360, drill-down, filter and no viewport overflow at 390 px")


def test_vietnam_day_boundary(client, folder):
    user = client.post("/admin/users", {"username": "qa_report_owner", "displayName": "QA Report Owner",
        "password": api.PASS, "role": "Advisor"})
    points = ["2026-01-09 16:59:59", "2026-01-09 17:00:00", "2026-01-10 16:59:59",
              "2026-01-10 17:00:00", "2026-01-10 16:00:00"]
    leads = [client.post("/leads", {"name": "QA Boundary", "phone": f"090000006{i}", "service": "A1",
        "source": "QA Boundary", **({"ownerId": user["id"]} if i != 4 else {})}) for i in range(len(points))]
    with closing(sqlite3.connect(folder / "data" / "dkhlx.db")) as db:
        db.executemany("UPDATE Leads SET CreatedAt=? WHERE Id=?", [(point, row["id"]) for point, row in zip(points, leads)])
        db.commit()
    advisor = api.Client()
    advisor.login("qa_report_owner")
    query = {"from": "2026-01-10", "to": "2026-01-11", "source": "QA Boundary"}
    get = lambda who, params: who.get("/v3/reports/cohort?" + urlencode(params))
    assert get(advisor, query)["leads"] == 2
    assert get(client, query)["leads"] == 3
    assert get(client, {**query, "owner": user["id"]})["leads"] == 2
    assert get(client, {**query, "partnerId": 50000, "courseId": 50000})["leads"] == 0
    print("QA-B03 PASS: UTC+7 midnight boundaries, owner scope, partner and course filters")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-v3-api-") as tmp, patch.object(
        qa, "APP", ["dotnet", os.environ["DKHLX_V3_TEST_DLL"]]
    ):
        with patch.dict(os.environ, {
            "V3__Enabled": "true", **{f"V3__Modules__{key}": "true" for key in
                                     ["Recruitment", "Documents", "Operations", "Finance", "Exams", "Reporting"]}
        }), qa.server(Path(tmp)):
            a = admin()
            _, active_checklist = test_documents(a, *test_recruitment(a))
            workers = (a, admin())
            school, yard, exam_enrollment, _ = test_operations(a, workers)
            lead, enrollment, period, source = test_finance(a, school, workers)
            test_permissions(a, school, yard, enrollment, lead)
            test_exams_reports(a, yard, exam_enrollment, period, source, enrollment)
            test_vietnam_day_boundary(a, Path(tmp))
            test_browser(a, lead, enrollment)
        with patch.dict(os.environ, {"V3__Enabled": "false"}), qa.server(Path(tmp)):
            a = admin()
            assert a.get("/v3/features")["modules"] == []
            assert b'data-v3="off"' in a.request("/", raw=True)
            assert a.get("/leads")["total"] >= 5
            docs = f"/v3/enrollments/{active_checklist}/documents"
            item, = a.get(docs)["rows"]
            assert item["status"] == "Verified"
            a.put(docs + "/" + str(item["id"]), {"status": "Missing", "version": item["version"]}, expected=404)
            assert a.get(docs)["rows"][0]["status"] == "Verified"
        print("QA-R08 PASS: flags-off compatibility and authorized reads of V3 rows, with V3 edits disabled")
