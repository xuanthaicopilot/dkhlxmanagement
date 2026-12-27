"""Synthetic isolated HTTP acceptance test, never run against a live database."""
from datetime import datetime,timedelta,timezone
import time,sys,urllib.parse,os
import smoke_api as api
api.BASE=sys.argv[1]
api.PASS=os.environ["DKHLX_QA_PASSWORD"]
a=api.Client(); a.login("admin",api.PASS)
anon=api.Client()
now=datetime.now(timezone.utc)
start=(now-timedelta(minutes=20)).isoformat()
def iso(n): return (now-timedelta(minutes=10)+timedelta(seconds=n)).isoformat()
def channel(name):
    ch=a.post("/live/channels",{"channelExternalId":name,"username":name,"displayName":name})["id"]
    a.put(f"/live/channels/{ch}",{"enabled":True})
    t=a.post("/integrations/clients",{"channelId":ch,"name":"synthetic","scopes":["live.events.write"],"days":1})["token"]
    return ch,t
def hdr(t): return {"Authorization":"Bearer "+t,"X-Request-Time":str(int(time.time()))}
def room(t,k): return anon.post("/intake/live/sessions",{"externalRoomId":k,"startedAt":start},headers=hdr(t))["id"]
def ev(k,kind,n,uid="7123456789012345678",name="old_name",content="",avatar=""):
    return {"sourceEventId":k,"externalUserId":uid,"username":name,"displayName":name,"kind":kind,
            "content":content,"occurredAt":iso(n),"origin":"QA","avatarUrl":avatar}
def batch(t,s,events,expected=200):
    return anon.post("/intake/live/interactions/batch",{"sessionId":s,"events":events},headers=hdr(t),expected=expected)
def settle(*sessions):
    for _ in range(160):
        if all(a.get(f"/live/sessions/{s}")["pending"]==0 for s in sessions):
            assert all(a.get(f"/live/sessions/{s}")["failed"]==0 for s in sessions)
            return
        time.sleep(.25)
    raise AssertionError("queue did not drain")
ch1,t1=channel("qa_channel1");ch2,t2=channel("qa_channel2")
s1=room(t1,"room1"); s2=room(t2,"room2");s3=room(t1,"room3")
join=ev("join1","Join",1)
assert batch(t1,s1,[join,join])=={"accepted":1,"duplicates":1}
settle(s1)
assert a.get("/contacts")["total"]==1 and a.get("/leads")["total"]==0
api.check("join creates only Contact; identical replay counted once")
gift=ev("gift1","Gift",2,name="new_name",content="Rose",avatar="https://example.invalid/new")
follow=ev("follow1","Follow",3,name="new_name")
hello=ev("hello1","Comment",4,name="new_name",content="xin chào")
share=ev("share1","Share",5,name="new_name")
assert batch(t2,s2,[gift,follow,hello,share])["accepted"]==4
settle(s2)
assert a.get("/contacts")["total"]==1 and a.get("/leads")["total"]==0
assert a.get("/contacts?q=old_name")["rows"][0]["id"]==a.get("/contacts?q=new_name")["rows"][0]["id"]
cid=a.get("/contacts")["rows"][0]["id"]
assert a.get(f"/contacts/{cid}")["tiktok"]["avatarUrl"]=="https://example.invalid/new"
api.check("same user across two channels, 5 events, aliases and latest avatar, no lead")
intent=ev("ask1","Comment",6,name="new_name",content="học bằng A1 học phí bao nhiêu?")
assert batch(t2,s2,[intent])["accepted"]==1;settle(s2)
assert a.get("/leads")["total"]==0
candidates=a.get("/live/quarantine")
assert candidates["count"]==1 and candidates["rows"][0]["contactId"]==cid
candidate=candidates["rows"][0]
other=ev("ask2","Comment",7,name="new_name",content="học bằng C1 học phí bao nhiêu?")
assert batch(t1,s3,[other,other])["duplicates"]==1;settle(s3)
assert a.get("/leads")["total"]==0
after=a.get("/live/quarantine")
assert after["count"]==1 and after["rows"][0]["id"]==candidate["id"]
assert after["rows"][0]["service"]==candidate["service"]=="A1"
assert len(a.get(f"/contacts/{cid}/interactions"))>=7
api.check("same candidate across service changes and three sessions, prior interactions available; no ordinary leads")
missing=ev("unknown","Comment",8,uid="",name="new_name",content="học bằng A1")
assert batch(t2,s2,[missing,missing])["duplicates"]==1;settle(s2)
row=next(x for x in a.get(f"/live/sessions/{s2}")["rows"] if x["kind"]=="Comment" and not x["identityLinked"])
assert row["contactId"] is None and "Chưa nối" in row["reason"]
assert a.get("/leads")["total"]==0 and a.get("/live/quarantine")["count"]==1
api.check("missing UID is retained but unlinked; same username never merges")
other_uid=ev("different","Join",9,uid="7123456789012345679",name="new_name")
assert batch(t2,s2,[other_uid])["accepted"]==1;settle(s2)
rows=a.get(f"/live/sessions/{s2}")["rows"]
distinct={x["contactId"] for x in rows if x["identityLinked"]}
assert len(distinct)==2 and cid in distinct
batch(t2,s2,[{**intent,"content":"different"}],expected=409)
assert a.get("/leads")["total"]==0 and a.get("/live/quarantine")["count"]==1
api.check("same username different IDs remain separate; conflicting event rejected")
# An explicit manual demand, not automatic quarantine release. Preserve the
# separately stored candidate and append later manual demand to the ordinary Lead.
lead=a.post("/leads",{"contactId":cid,"service":"A1","source":"Zalo","notes":"synthetic explicit manual request"})
lid=lead["id"]
assert a.get("/leads")["total"]==1 and a.get("/live/quarantine")["count"]==1
manual=a.post("/leads",{"contactId":cid,"service":"C1","source":"TikTok LIVE","notes":"synthetic manual request"})
assert manual["id"]==lid and manual["demandAppended"] and a.get("/leads")["total"]==1
assert any("synthetic manual request" in x.get("detail","") for x in a.get(f"/contacts/{cid}/interactions"))
assert a.get("/leads?q=old_name")["rows"][0]["id"]==a.get("/leads?q=new_name")["rows"][0]["id"]==lid
before=a.get(f"/leads/{lid}")
returning=ev("return-normal","Comment",10,name="new_name",content="học bằng C1 học phí bao nhiêu?")
assert batch(t2,s2,[returning])["accepted"]==1;settle(s2)
assert a.get("/leads")["total"]==1 and a.get("/live/quarantine")["count"]==1
assert a.get(f"/live/sessions/{s2}")["rows"][0]["leadId"]==lid
after=a.get(f"/leads/{lid}")
for field in ("contactId","service","status","ownerId","source","notes"):
    assert before.get(field)==after.get(field),(field,before.get(field),after.get(field))
api.check("explicit manual demand creates ordinary Lead only by user action; later manual/live history uses existing Lead, candidate remains immutable")
api.check("synthetic regression complete")
