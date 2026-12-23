"""Real API integration suite. Run ONLY against isolated empty test data. Python stdlib."""
import argparse, datetime, html, http.cookiejar, json, os, re, secrets, subprocess, sys, tempfile, time, urllib.error, urllib.parse, urllib.request, uuid
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
BASE='http://127.0.0.1:5097'
PASS='Test!'+secrets.token_urlsafe(18)+'aA9'
TOKEN=secrets.token_hex(24)
NOW=datetime.datetime.now(datetime.timezone.utc).isoformat()
count=0
class Client:
    def __init__(self):
        self.opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.csrf=None
    def request(self,path,method='GET',body=None,expected=200,csrf=True,headers=None,raw=False):
        h={'Accept':'application/json',**(headers or {})}
        if method!='GET' and csrf and self.csrf:h['X-CSRF-TOKEN']=self.csrf
        data=None
        if isinstance(body,dict):h['Content-Type']='application/json';data=json.dumps(body).encode()
        elif isinstance(body,bytes):data=body
        elif method!='GET':data=b''
        req=urllib.request.Request(BASE+path,data=data,headers=h,method=method)
        try:
            with self.opener.open(req,timeout=25) as r:code=r.status;payload=r.read()
        except urllib.error.HTTPError as e:code=e.code;payload=e.read()
        assert code==expected,f'{method} {path}: expected {expected}, got {code}, {payload[:300]!r}'
        if raw:return payload
        return json.loads(payload) if payload else None
    def login(self,user,password=PASS):
        page=self.request('/Login',raw=True).decode();m=re.search(r'name="__RequestVerificationToken"[^>]*value="([^"]+)"',page);assert m,'Login antiforgery missing'
        self.request('/Login','POST',urllib.parse.urlencode({'Username':user,'Password':password,'__RequestVerificationToken':html.unescape(m[1])}).encode(),headers={'Content-Type':'application/x-www-form-urlencoded'},raw=True)
        page=self.request('/',raw=True).decode();m=re.search(r'data-csrf="([^"]+)"',page);assert m,'Authenticated shell missing';self.csrf=html.unescape(m[1]);return self.request('/api/me')
    def get(self,p,**kw):return self.request('/api'+p,**kw)
    def post(self,p,b=None,**kw):return self.request('/api'+p,'POST',b,**kw)
    def put(self,p,b,**kw):return self.request('/api'+p,'PUT',b,**kw)

def check(name):
    global count
    count+=1;print(f'PASS {count:02d}: {name}',flush=True)
def confirm_documents(client,enrollment):
    row=client.get(f'/enrollments/{enrollment}')
    for doc in row['documents']:
        if doc['required'] and not doc['complete']:
            client.put(f'/enrollments/{enrollment}/documents/{doc["id"]}',{'complete':True})
    return client.get(f'/enrollments/{enrollment}')

def run():
    # This fixture exercises split tuition and class capacity: B is an installment-eligible service.
    anon=Client();anon.get('/me',expected=401);check('anonymous API denied')
    a=Client();assert a.login('admin')['role']=='Admin';check('admin login + antiforgery token')
    payload={'name':'QA Alpha','phone':'0900000011','service':'B tự động','source':'Website','consent':True,
             'consentChannel':'Website','consentAt':NOW,'consentEvidence':'synthetic test consent'}
    a.post('/leads',payload,csrf=False,expected=400);check('CSRF mutation rejected')
    l=a.post('/leads',payload);a.post('/leads',payload,expected=400);check('duplicate phone blocked')
    l2=a.post('/leads',{'contactId':l['contactId'],'service':'B tự động','source':'Zalo'});assert l2['contactId']==l['contactId'];check('multiple leads share one contact')
    lead=a.get('/leads/'+str(l['id']));a.put('/leads/'+str(l['id']),{'status':'Consulting','service':'B tự động','source':'Website','notes':'qa','version':lead['version']});a.put('/leads/'+str(l['id']),{'status':'Quoted','service':'B tự động','source':'Website','version':lead['version']},expected=409);check('optimistic concurrency')
    partner=a.post('/partners',{'name':'QA Partner','active':True})['id'];other=a.post('/partners',{'name':'Other Partner','active':True})['id']
    course=a.post('/courses',{'name':'QA B tự động','service':'B tự động','partnerId':partner,'capacity':1,'startAt':NOW,'active':True})['id'];a.post('/sessions',{'courseId':course,'title':'QA session','startAt':NOW,'endAt':(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=2)).isoformat()});check('course and schedule')
    t=next(x for x in a.get('/templates') if x['service']=='B tự động' and x['active']);enrollment={'leadId':l['id'],'templateId':t['id'],'partnerId':partner,'courseId':course,'tuitionAgreed':1000000,'referralAgreed':200000};e=a.post('/enrollments',enrollment)['id'];a.post('/enrollments',enrollment,expected=400);assert a.get(f'/enrollments/{e}')['requestedCourseId']==course;check('conversion once, course held as planned until checks')
    before=a.get('/enrollments/'+str(e));t2=a.post('/templates',{'name':'QA new template','service':'B tự động','previousId':t['id'],'steps':[{'title':'New step'}]});after=a.get('/enrollments/'+str(e));assert len(before['steps'])==len(after['steps']) and after['templateVersion']==before['templateVersion'];check('template version preserves old journey')
    b=confirm_documents(a,e);a.put('/enrollments/'+str(e),{'partnerId':partner,'courseId':course,'status':'Completed','handoverStatus':'NotSent','version':b['version']},expected=400);a.put('/enrollments/'+str(e),{'partnerId':partner,'courseId':course,'status':'Active','handoverStatus':'Sent','handoverEvidence':'QA handover','version':b['version']});check('completion and handover guard')
    e2=a.post('/enrollments',{'leadId':l2['id'],'templateId':t2['id'],'tuitionAgreed':0,'referralAgreed':0})['id']
    pending=confirm_documents(a,e2);a.put(f'/enrollments/{e2}',{'partnerId':partner,'courseId':course,'status':'Active','handoverStatus':'NotSent','version':pending['version']},expected=400)
    l3=a.post('/leads',{'name':'QA Beta','phone':'0900000012','service':'B tự động','source':'QA'});e3=a.post('/enrollments',{'leadId':l3['id'],'templateId':t2['id'],'tuitionAgreed':0,'referralAgreed':0})['id']
    for user,role,extra in [('qa_student','Student',{'contactId':l['contactId']}),('qa_partner','Partner',{'partnerId':partner}),('qa_other','Partner',{'partnerId':other}),('qa_advisor','Advisor',{}),('qa_finance','Finance',{})]:a.post('/admin/users',{'username':user,'displayName':user,'password':PASS,'role':role,**extra})
    student=Client();student.login('qa_student');assert {x['id'] for x in student.get('/portal/enrollments')}=={e,e2};student.get('/portal/enrollments/'+str(e3),expected=404);student.get('/leads',expected=403);student.get('/finance',expected=403);assert 'referralAgreed' not in student.get('/portal/enrollments/'+str(e));check('student isolation and financial field filtering')
    p=Client();p.login('qa_partner');assert {x['id'] for x in p.get('/portal/enrollments')}=={e};p.get('/portal/enrollments/'+str(e2),expected=404);px=p.get('/portal/enrollments/'+str(e));p.put(f'/portal/enrollments/{e}/handover',{'status':'Accepted','version':px['version']});px=p.get('/portal/enrollments/'+str(e));step=px['steps'][0];p.put(f'/portal/enrollments/{e}/steps/{step["id"]}',{'status':'Done','version':step['version']});assert a.get('/enrollments/'+str(e))['steps'][0]['status']=='Done';other_client=Client();other_client.login('qa_other');other_client.get('/portal/enrollments/'+str(e),expected=404);check('partner handover and cross-partner isolation')
    advisor=Client();advisor.login('qa_advisor');advisor.get('/leads/'+str(l['id']),expected=404);advisor.get('/enrollments/'+str(e),expected=404);advisor.get('/admin/users',expected=403);check('assigned-record access control')
    fin=Client();fin.login('qa_finance');fin.get('/leads',expected=403);fin.get('/finance');check('finance role separation')
    pay={'enrollmentId':e,'kind':'TuitionReceipt','recipient':'Partner','method':'Bank','amount':600000,'paidAt':NOW,'operationId':str(uuid.uuid4())};first=fin.post('/finance/payments',pay);again=fin.post('/finance/payments',pay);assert first['id']==again['id'];fin.post('/finance/payments',{**pay,'amount':500000,'operationId':str(uuid.uuid4())},expected=400);fin.post('/finance/payments',{**pay,'kind':'TuitionRefund','amount':700000,'operationId':str(uuid.uuid4())},expected=400);fin.post('/finance/payments',{**pay,'kind':'TuitionRefund','amount':100000,'operationId':str(uuid.uuid4())});fin.post('/finance/payments',{**pay,'kind':'ReferralReceipt','recipient':'DKHLX','amount':100000,'operationId':str(uuid.uuid4())});row=next(x for x in fin.get('/finance')['rows'] if x['id']==e);assert row['tuitionPaid']==500000 and row['tuitionRemaining']==500000 and row['referralPaid']==100000;check('payment idempotency, overpayment/refund guard, separate ledger')
    c=student.get('/portal/enrollments/'+str(e));assert c['tuitionPaid']==500000 and all(not x['kind'].startswith('Referral') for x in c['payments']);check('student sees own tuition only')
    a.put('/contacts/'+str(l['contactId']),{'name':'QA Alpha','phone':'0900000011','consent':False});p.get('/portal/enrollments/'+str(e),expected=404);check('withdrawn consent revokes partner access')
    intake={'externalId':'qa-unique','name':'QA Intake','phone':'0900000013','service':'B tự động','source':'Website','consent':True,'consentEvidence':'QA policy'};anon.post('/intake/leads',intake,expected=401);anon.post('/intake/leads',intake,headers={'Authorization':'Bearer '+TOKEN});assert anon.post('/intake/leads',intake,headers={'Authorization':'Bearer '+TOKEN})['duplicate'];check('website intake token and idempotency')
    csvrow={'name':'QA Import','phone':'0900000014','service':'B tự động','source':'CSV'};d=a.post('/reports/import-leads',{'rows':[csvrow],'dryRun':True});assert d['valid']==1;assert a.get('/contacts?q=0900000014')['total']==0;a.post('/reports/import-leads',{'rows':[csvrow],'dryRun':False});assert a.get('/contacts?q=0900000014')['total']==1;check('CSV dry run is read-only, commit imports')
    assert b'BEGIN:VCALENDAR' in a.get('/calendar/export.ics',raw=True);assert a.get('/admin/audit')['total']>0;check('ICS and audit')

if __name__=='__main__':
    if not __import__('shutil').which('dotnet'):sys.exit('BLOCKED: .NET 10 SDK unavailable; no API test executed.')
    with tempfile.TemporaryDirectory(prefix='dkhlx-qa-') as temp:
        env={**os.environ,'DataDir':str(Path(temp)/'data'),'Bootstrap__Username':'admin','Bootstrap__Password':PASS,'Intake__Token':TOKEN,'Intake__OwnerUsername':'admin','ASPNETCORE_ENVIRONMENT':'Development','ASPNETCORE_URLS':BASE}
        log=Path(temp)/'server.log';project=ROOT/'src/DKHLX.Web/DKHLX.Web.csproj'
        with log.open('wb') as output:
            proc=subprocess.Popen(['dotnet','run','--project',str(project),'--no-launch-profile'],env=env,stdout=output,stderr=subprocess.STDOUT)
            try:
                deadline=time.time()+180
                while time.time()<deadline:
                    if proc.poll() is not None:raise RuntimeError('dotnet run failed')
                    try:
                        with urllib.request.urlopen(BASE+'/health',timeout=2) as response:
                            if response.status==200:break
                    except Exception:time.sleep(1)
                else:raise RuntimeError('Server not ready')
                run();print(f'PASS: {count} API checks against isolated database.')
            except Exception:
                print(log.read_text(errors='replace')[-5000:],file=sys.stderr);raise
            finally:
                proc.terminate()
                try:proc.wait(timeout=15)
                except subprocess.TimeoutExpired:proc.kill();proc.wait()
