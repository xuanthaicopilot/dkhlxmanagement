"""Browser smoke tests with mocked API, not a substitute for .NET integration tests."""
from pathlib import Path
import json, os, re
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
WEB=ROOT/'src/DKHLX.Web'
css=(WEB/'wwwroot/css/app.css').read_text()
razor=(WEB/'Pages/Index.cshtml').read_text(encoding="utf-8")
scripts=re.findall(r'<script src="~/js/([^"]+)"',razor)
js='\n'.join((WEB/'wwwroot/js'/script).read_text(encoding="utf-8") for script in scripts if script!="v3.js")
shell=(razor[razor.index('<div id="app"'):razor.index('@section Scripts')]
       .replace('@token','mock-token').replace('@Html.AntiForgeryToken()','')
       .replace('data-v3="@(v3Enabled ? "on" : "off")"', 'data-v3="off"'))
html='<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/css/app.css"></head><body>'+shell+'<script src="/js/app.js" defer></script></body></html>'
meta={'services':['A1','A','B tự động','B số sàn','C1'],'leadStates':['New','Consulting','Quoted','Appointment','OnHold','Lost','Converted'],'enrollmentStates':['Pending','Active','Completed','Cancelled'],'stepStates':['Pending','InProgress','Done','Skipped','Blocked'],'handoverStates':['NotSent','Sent','Accepted','Rejected'],'paymentKinds':['TuitionReceipt','TuitionRefund','ReferralReceipt','ReferralRefund']}
rows=[{'id':1,'name':'Nguyễn Văn An','phone':'0900000001','service':'B tự động','source':'Website','status':'New','followUpAt':'2026-12-05T02:00:00Z'},{'id':2,'name':'Trần Thị Bình','phone':'0900000002','service':'A1','source':'Zalo','status':'Consulting'},{'id':3,'name':'<img src=x onerror=alert(1)>','phone':'0900000003','service':'A','source':'Hotline','status':'Quoted'}]
student={'id':1,'contact':{'id':1,'name':'Nguyễn Văn An','phone':'0900000001'},'service':'B tự động','status':'Active','handoverStatus':'Accepted','partner':'Đối tác mẫu','course':'B-T12','template':'Mẫu B','templateVersion':1,'progress':33,'createdAt':'2026-12-01T01:00:00Z','version':'123','steps':[{'id':1,'title':'Ghi danh','position':1,'status':'Done','version':'123'},{'id':2,'title':'Hoàn thiện hồ sơ','position':2,'status':'InProgress','version':'123'},{'id':3,'title':'Đào tạo','position':3,'status':'Pending','version':'123'}],'documents':[],'activities':[]}
role='Admin'; requests=[]; errors=[]
page_data=lambda x:{'rows':x,'page':1,'size':30,'total':len(x)}
def mock_data():
    data={
      '/api/me':{'id':'mock','displayName':'Tài khoản demo','userName':'demo','role':role},'/api/meta':meta,
      '/api/dashboard':{'leads':128,'newLeads':32,'converted':37,'conversion':28.9,'students':86,'tasks':15,'overdueTasks':5,'overdueSteps':7,'sources':[{'name':'Website','count':58},{'name':'Zalo','count':36},{'name':'TikTok','count':20},{'name':'Giới thiệu','count':14}],'stages':[{'name':'New','count':32},{'name':'Consulting','count':45},{'name':'Quoted','count':14},{'name':'Converted','count':37}]},
      '/api/leads':page_data(rows),'/api/contacts':page_data([]),'/api/enrollments':page_data([{'id':1,'name':student['contact']['name'],'phone':'0900000001','service':student['service'],'status':'Active','partner':'Đối tác mẫu','course':'B-T12','steps':3,'done':1}]),'/api/enrollments/1':student,
      '/api/partners':[{'id':1,'name':'Đối tác mẫu','active':True}],'/api/courses':[{'id':1,'name':'B-T12','active':True,'service':'B tự động','partner':'Đối tác mẫu','partnerId':1,'capacity':20,'enrolled':1}],'/api/templates':[{'id':1,'name':'Mẫu B','service':'B tự động','version':1,'active':True,'steps':[{'title':'Ghi danh','position':1,'dueDays':None}]}],'/api/admin/users':[{'id':'mock','displayName':'Tài khoản demo','role':'Admin','disabled':False}],'/api/sessions':[],'/api/activities':[], '/api/finance':page_data([{'id':1,'name':'Nguyễn Văn An','service':'B tự động','partner':'Đối tác mẫu','tuitionAgreed':18000000,'tuitionPaid':10000000,'tuitionRemaining':8000000,'tuitionDkhlx':0,'tuitionPartner':10000000,'referralAgreed':1000000,'referralPaid':500000,'referralRemaining':500000}]), '/api/finance/1':{'id':1,'name':'Nguyễn Văn An','service':'B tự động','partner':'Đối tác mẫu','tuitionAgreed':18000000,'referralAgreed':1000000,'version':'123','payments':[{'kind':'TuitionReceipt','recipient':'Partner','amount':10000000,'paidAt':'2026-12-01T01:00:00Z'}]},'/api/calendar/status':{'configured':False},'/api/admin/audit':page_data([]),'/api/portal/enrollments':[{'id':1,'name':'Nguyễn Văn An','service':'B tự động','status':'Active','course':'B-T12','progress':33}],'/api/portal/enrollments/1':{**student,'name':'Nguyễn Văn An','sessions':[],'tuitionAgreed':18000000,'tuitionPaid':10000000,'payments':[]}
    }
    data.update({
        '/api/enrollments/1/training': {'exams': [], 'attendance': [], 'license': None},
        '/api/finance/1/details': {'baseCostAgreed': None, 'installments': [], 'examFees': []},
        '/api/finance/partners': [{'id': 1, 'name': 'Đối tác mẫu'}],
    })
    data['/api/finance']['totals'] = {'tuitionPaid': 10000000, 'tuitionRemaining': 8000000,
        'referralPaid': 500000, 'referralRemaining': 500000, 'overdueAmount': 0, 'overdueCount': 0}
    return data
def load_mock(page):
    payload=json.dumps(mock_data(),ensure_ascii=False).replace("<", "\\u003c")
    shim="const mockData="+payload+"; window.fetch=async (url,options)=>{const path=String(url).split('?')[0]; const data=mockData[path]; return new Response(JSON.stringify(data??{error:'Mock not configured'}),{status:data===undefined?404:200,headers:{'Content-Type':'application/json'}});}; if(!crypto.randomUUID)crypto.randomUUID=()=>'12345678-1234-4234-8234-123456789012';"
    page.route("http://dkhlx.test/", lambda route: route.fulfill(content_type="text/html", body="<!doctype html><html></html>"))
    page.goto("http://dkhlx.test/")
    page.set_content(html.replace('<link rel="stylesheet" href="/css/app.css">','<style>'+css+'</style>').replace('<script src="/js/app.js" defer></script>','<script>'+shim+'</script><script>'+js+'</script>'))
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1440,'height':1000},device_scale_factor=1)
    page.set_default_timeout(5000);page.on('pageerror',lambda e: errors.append(str(e)))
    load_mock(page);page.get_by_text('Lead tháng này',exact=True).wait_for();assert page.get_by_text('128',exact=True).count()==1
    if os.getenv('PREVIEW_DIR'):
        out=Path(os.environ['PREVIEW_DIR']);out.mkdir(parents=True,exist_ok=True);page.screenshot(path=str(out/'dashboard-demo.png'),full_page=True)
    page.get_by_role('button',name='Lead',exact=True).click();page.get_by_text('Nguyễn Văn An',exact=True).wait_for();assert page.locator('img').count()==0;page.evaluate("mockData['/api/leads'].rows[2].name='Lê Văn Cường'")
    page.get_by_role('button',name='Kanban',exact=True).click();page.locator('.kanban').wait_for();assert page.locator('.lead-card').count()==3
    if os.getenv('PREVIEW_DIR'):page.screenshot(path=str(out/'kanban-demo.png'),full_page=True)
    page.get_by_role('button',name='+ Thêm Lead',exact=True).click();page.get_by_role('dialog').wait_for();assert page.get_by_label('Số điện thoại',exact=True).is_visible();page.get_by_role('button',name='Hủy',exact=True).click()
    page.get_by_role('button',name='Học viên',exact=True).click();page.get_by_role('button',name='Nguyễn Văn An',exact=True).click();page.get_by_text('Lộ trình học viên',exact=True).wait_for();assert page.locator('.step').count()==3
    if os.getenv('PREVIEW_DIR'):page.screenshot(path=str(out/'student-demo.png'),full_page=True)
    page.get_by_role('button',name='Tài chính',exact=True).first.click();page.get_by_text('Học phí đã thu',exact=True).wait_for();page.get_by_role('button',name='Nguyễn Văn An',exact=True).click();page.get_by_text('Sổ giao dịch',exact=True).wait_for();page.get_by_role('button',name='+ Giao dịch',exact=True).click();page.get_by_label('Số tiền (VND)',exact=True).wait_for();page.get_by_role('button',name='Hủy',exact=True).click()
    for name,heading in [('Hồ sơ cá nhân','Hồ sơ cá nhân'),('Công việc','Công việc & lịch sử'),('Lớp & lịch học','Khóa / lớp đào tạo'),('Đối tác','Đơn vị ghi danh / đào tạo'),('Mẫu lộ trình','Mẫu lộ trình'),('Lịch & tích hợp','Lịch & Google Calendar'),('Import / Export','Import Lead (CSV)'),('Tài khoản','Quản lý tài khoản'),('Nhật ký','Nhật ký thao tác')]:
        page.get_by_role('button',name=name,exact=True).first.click();page.get_by_role('heading',name=heading,exact=True).last.wait_for()
    page.set_viewport_size({'width':390,'height':844});page.get_by_role('button',name='Mở menu').click();page.get_by_role('button',name='Tổng quan',exact=True).click();page.get_by_text('Lead tháng này',exact=True).wait_for();assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    if os.getenv('PREVIEW_DIR'):page.screenshot(path=str(out/'mobile-demo.png'),full_page=True)
    role='Student';page=browser.new_page(viewport={'width':390,'height':844});page.set_default_timeout(5000);page.on('pageerror',lambda e: errors.append(str(e)));load_mock(page);page.get_by_text('Các lần ghi danh của tôi',exact=True).wait_for()
    assert set(page.locator('#navigation button').evaluate_all('(nodes) => nodes.map(node => node.dataset.view)'))=={'portal','guide'}
    page.get_by_role('button',name='Xem chi tiết').click();page.get_by_role('heading',name='Học phí',exact=True).wait_for();assert not page.get_by_text('Phí giới thiệu',exact=True).count()
    assert not errors, errors
    browser.close()
print('PASS: mocked Chromium UI: dashboard, Kanban, forms, enrollment, finance, all admin navigation, mobile overflow, student portal, escaped HTML. Backend not exercised.')
