"""Exercise V2.2 against a Release host with an explicitly isolated QA data directory."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import sqlite3
import tempfile
import sys
import time
from unittest.mock import patch

import windows_acceptance as qa

sys.path.insert(0,str(qa.api.ROOT/"connector"))
from import_live import deliver

api=qa.api
now=datetime.now(timezone.utc)
start=(now-timedelta(hours=1)).isoformat()
at=now.isoformat()

def poll(fn, timeout=45):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        result=fn()
        if result:return result
        time.sleep(.2)
    raise AssertionError("Timed out waiting for queue")

def check(folder):
    with qa.server(folder):
        admin=api.Client();admin.login("admin")
        anon=api.Client()
        channel=admin.post("/live/channels",{"channelExternalId":"qa-channel","username":"qa-channel","displayName":"Kênh thử"})["id"]
        admin.put(f"/live/channels/{channel}",{"enabled":True})
        def issue(scopes,ch=channel):
            return admin.post("/integrations/clients",{"channelId":ch,"name":"QA adapter","scopes":scopes,"days":1})
        live=issue(["live.events.write"])
        messaging=issue(["messaging.events.write"])
        def headers(token):
            return {"Authorization":"Bearer "+token,"X-Request-Time":str(int(time.time()))}
        def room(key):
            return anon.post("/intake/live/sessions",{"externalRoomId":key,"startedAt":start},headers=headers(live["token"]))["id"]
        session=room("room-1")
        assert room("room-1")==session
        def event(key,uid="12345678901234567891",**updates):
            return {"sourceEventId":str(key),"externalUserId":uid,"username":"old","displayName":"QA Khách","kind":"Comment",
                    "content":"học bằng A1, học phí bao nhiêu?","occurredAt":at,"origin":"QA",**updates}
        def batch(events,s=session,expected=200):
            return anon.post("/intake/live/interactions/batch",{"sessionId":s,"events":events},headers=headers(live["token"]),expected=expected)
        def settled(s=session):
            return poll(lambda:admin.get(f"/live/sessions/{s}")["pending"]==0)
        rule={"name":"Kiểm tra nhu cầu","trigger":"LeadCreated","condition":"MissingPhone","mode":"ApprovalRequired","enabled":True,"revision":0}
        admin.post("/automations",rule)
        t=time.monotonic()
        assert batch([event(i) for i in range(100)])=={"accepted":100,"duplicates":0}
        latency=time.monotonic()-t
        settled();elapsed=time.monotonic()-t
        assert batch([event(0)]*100)=={"accepted":0,"duplicates":100}
        skipped=[event("skipped-"+kind,kind=kind) for kind in ("Join","Gift","Like","Share","Follow")]
        assert batch([event(0),*skipped])=={"accepted":0,"duplicates":1,"ignored":5}
        assert admin.get("/contacts")["total"]==admin.get("/leads")["total"]==1
        row=admin.get("/leads")["rows"][0]; lid=row["id"];cid=row["contactId"]
        assert row["phone"]=="" and row["grade"]=="Warm" and row["service"]=="A1"
        assert admin.get(f"/leads/{lid}/care")["comments"]==100
        assert len(admin.get(f"/leads/{lid}/interactions"))==50
        batch([event(101),event(0,content="other")],expected=409)
        assert admin.get(f"/live/sessions/{session}")["comments"]==100
        for origin in ["NPC","Preview","Mock","Authorized"]:
            batch([event(102,origin=origin)],expected=400)
        batch([event(102,uid="")],expected=400)
        batch([event(i) for i in range(101)],expected=400)
        api.check("100 original comments -> 1 Contact and 1 Lead; 100 retries deduplicated; atomic conflict and invalid origin rejected")
        print(f"METRIC 100 events enqueue {latency:.3f}s, drained in {elapsed:.3f}s ({100/elapsed:.1f} events/s)")
        run=admin.get("/automations")["runs"][0]
        admin.post(f"/automations/executions/{run['id']}/approve")
        admin.post(f"/automations/executions/{run['id']}/approve",expected=400)
        s2=room("room-2")
        batch([event("return",username="renamed"),event("different","different-id",content="xin chào")],s2)
        settled(s2)
        assert admin.get("/contacts")["total"]==admin.get("/leads")["total"]==2
        care=admin.get(f"/leads/{lid}/care")
        assert care["profile"]["username"]=="renamed" and care["sessions"]==2
        assert admin.get("/live/analytics")["returning"]==1
        assert not care["permissions"]
        batch([event("new-need",content="học bằng C1")],s2);settled(s2)
        assert admin.get("/contacts")["total"]==2 and admin.get("/leads")["total"]==3
        with ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(lambda n:batch([event("race"+str(n),"race",content="xin chào")],s2),range(2)))
        settled(s2)
        assert admin.get("/contacts")["total"]==3 and admin.get("/leads")["total"]==4
        template=next(t["id"] for t in admin.get("/templates") if t["service"]=="A1")
        learner=admin.post("/enrollments",{"leadId":lid,"templateId":template,"tuitionAgreed":500000})["id"]
        packet=event("converted",content="học bằng A1")
        batch([packet],s2);settled(s2)
        assert admin.get(f"/leads/{lid}")["status"]=="Converted" and admin.get("/leads")["total"]==4
        api.check("Cross-room rename, identical display names, concurrent intake, distinct demand, conversion preservation")
        admin.put(f"/reports/live-finance/{session}",{"amount":80000})
        admin.post("/finance/payments",{"enrollmentId":learner,"kind":"TuitionReceipt","recipient":"DKHLX",
            "method":"Cash","amount":200000,"paidAt":at,"operationId":"8dfda3af-4151-42e0-82be-d7884f5c7b81"})
        cost={row["id"]:row for row in admin.get("/reports/live-finance")["rows"]}
        assert cost[session]["cost"]==80000 and cost[session]["tuition"]==200000
        assert cost[session]["afterSessionCost"]==-80000 and cost[s2]["tuition"]==0
        api.check("LIVE report assigns enrolled revenue once to the first known session and preserves explicit session cost")
        convo=admin.post("/conversations",{"leadId":lid,"channelId":channel,"provider":"TikTok","externalId":"qa-thread","evidence":"QA verified binding"})["id"]
        def inbound(mid,body,expected=200,thread="qa-thread"):
            return anon.post("/intake/messaging/events",{"externalConversationId":thread,"externalMessageId":mid,"provider":"TikTok",
                "content":body,"occurredAt":at,"origin":"QA"},headers=headers(messaging["token"]),expected=expected)
        inbound("bad","hello",404,"unlinked")
        for i,body in enumerate(["số của mẹ 0900000100","0900000100 hoặc 0900000101","Số của mình 0123456789"]):
            assert inbound(f"ambiguous-{i}",body)["phoneReview"]=="Review"
        assert inbound("phone","SĐT của mình là +84 900 000 111")["phoneReview"]=="SelfReported"
        assert inbound("phone","SĐT của mình là +84 900 000 111")["duplicate"]
        assert inbound("conflict","SĐT của mình là 0900000222")["phoneReview"]=="Review"
        assert admin.get(f"/leads/{lid}")["contact"]["phone"]=="0900000111"
        assert not admin.get(f"/leads/{lid}/care")["permissions"]
        api.check("Private message capture, duplicate message, ambiguous and conflicting numbers, no implied consent")
        draft={"content":"QA tư vấn","idempotencyKey":"once"}
        msg=admin.post(f"/conversations/{convo}/messages/draft",draft)["id"]
        assert admin.post(f"/conversations/{convo}/messages/draft",draft)["id"]==msg
        approve=f"/conversations/{convo}/messages/{msg}/approve"
        admin.post(approve,expected=400)
        grant={"channel":"TikTok","purpose":"Consultation","state":"Granted","evidence":"QA voluntary request"}
        admin.post(f"/leads/{lid}/permission",grant);admin.post(approve)
        admin.post(f"/conversations/{convo}/messages/send",expected=503)
        inbound("stop","STOP")
        msgs=admin.get(f"/conversations/{convo}/messages")
        assert msgs["paused"] and next(m for m in msgs["rows"] if m["id"]==msg)["state"]=="Cancelled"
        assert admin.get("/live/analytics")["sent"]==0
        assert admin.get("/leads?phone=yes&permission=Withdrawn&provider=TikTok")["total"]==2
        csv=admin.post("/reports/leads.csv?status=Converted&phone=yes",{"reason":"QA báo cáo LIVE"},raw=True).decode("utf-8-sig")
        assert len(csv.splitlines())==2 and "0900000111" in csv
        api.check("Draft approval, opt-out cancels approved item, channel paused and no send")
        anon.get("/integrations/status",expected=401)
        anon.post("/intake/live/sessions",{"externalRoomId":"x","startedAt":start},headers=headers(messaging["token"]),expected=403)
        anon.post("/intake/live/sessions",{"externalRoomId":"x","startedAt":start},headers={**headers(live["token"]),"X-Request-Time":"0"},expected=401)
        other=admin.post("/live/channels",{"channelExternalId":"other","username":"other","displayName":"QA 2"})["id"]
        admin.put(f"/live/channels/{other}",{"enabled":True});client2=issue(["live.events.write"],other)
        anon.post("/intake/live/interactions/batch",{"sessionId":session,"events":[event(800)]},headers=headers(client2["token"]),expected=404)
        admin.post("/admin/users",{"username":"qa-other","displayName":"QA","role":"Advisor","password":api.PASS})
        outsider=api.Client();outsider.login("qa-other")
        outsider.get(f"/leads/{lid}/interactions",expected=404);outsider.get(f"/conversations/{convo}/messages",expected=404)
        outsider.get("/integrations/status",expected=403)
        outsider.post("/reports/leads.csv?phone=yes",{"reason":"QA"},expected=403)
        admin.post("/live/channels",{},csrf=False,expected=400)
        anon.post(f"/intake/live/sessions/{session}/end",{"endedAt":at},headers=headers(live["token"]))
        admin.post("/integrations/clients/"+live["id"]+"/rotate")
        anon.post("/intake/live/sessions",{"externalRoomId":"x","startedAt":start},headers=headers(live["token"]),expected=401)
        api.check("Scoped credentials, rotation, stale request, role, channel and record isolation, CSRF")
        assert admin.get("/live/analytics")["comments"]==106
        gap={"externalId":"qa-disconnected","startedAt":start,"endedAt":at}
        gap_url=f"/intake/live/sessions/{s2}/gaps"
        anon.post(gap_url,gap,headers=headers(client2["token"]),expected=404)
        # Recover with a newly issued client for the same channel.
        renewed=issue(["live.events.write"])
        assert not anon.post(gap_url,gap,headers=headers(renewed["token"]))["duplicate"]
        assert anon.post(gap_url,gap,headers=headers(renewed["token"]))["duplicate"]
        assert len(admin.get(f"/live/sessions/{s2}")["gaps"])==1
        export=folder/"fixture.json"
        import json
        export.write_text(json.dumps({"externalRoomId":"authorized-export-qa","startedAt":start,"endedAt":at,"events":[event("extra-fixture")]}),encoding="utf-8")
        with closing(sqlite3.connect(folder/"checkpoint.db")) as state:
            assert deliver(export,api.BASE,renewed["token"],state,sandbox=True)==1
            assert deliver(export,api.BASE,renewed["token"],state,sandbox=True)==1
        poll(lambda:admin.get("/integrations/status")["pending"]==0)
        assert admin.get("/contacts")["total"]==3 and admin.get("/leads")["total"]==4
        api.check("Adapter export commits once, closes the room and preserves disconnect history across retries")
        print("TOTAL comments=107 contacts=3 leads=4 enrolled=1 outboundDelivered=0")
        with closing(sqlite3.connect(folder/"data/dkhlx.db")) as db:
            assert db.execute("PRAGMA foreign_key_check").fetchall()==[]
            assert db.execute("SELECT COUNT(*) FROM IntegrationClients WHERE KeyHash=?",(live["token"].split(".")[1],)).fetchone()[0]==0
    with qa.server(folder):
        admin=api.Client();admin.login("admin")
        assert admin.get("/live/analytics")["comments"]==107
        api.check("Restart preserves committed events, lead history and conversation opt-out")

if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-live-qa-") as d,patch.dict(os.environ,{"Live__Mode":"Sandbox","Live__OwnerUsername":"admin"}):
        check(Path(d))
