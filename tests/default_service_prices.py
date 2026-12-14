"""Test catalog defaults, role isolation and history through Release with synthetic SQLite."""
import argparse
import os
import tempfile
import uuid
from pathlib import Path

import windows_acceptance as qa

api=qa.api
op=lambda: str(uuid.uuid4())

def cases():
    admin=api.Client(); admin.login('admin')
    admin.post('/admin/users',{'username':'qa_catalog_advisor','displayName':'QA Pricing Advisor','role':'Advisor','password':api.PASS})
    advisor=api.Client(); advisor.login('qa_catalog_advisor')
    def set_price(service,quote,cost):
        admin.put('/pricing/service',{'service':service,'defaultQuote':quote,'baseCost':cost})
    set_price('A1',1250000,650000)
    set_price('Cấp đổi GPLX',1700000,850000)
    set_price('Cấp mất GPLX',1550000,750000)
    quote=next(x for x in advisor.get('/pricing/quotes') if x['service']=='A1')
    assert quote['defaultQuote']==1250000 and 'baseCost' not in quote
    advisor.get('/pricing',expected=403)
    advisor.put('/pricing/service',{'service':'A1','defaultQuote':1,'baseCost':0},expected=403)
    api.check('config offers separate lost/exchange prices; only Finance/Admin see or edit base cost')
    templates={x['service']:x['id'] for x in reversed(admin.get('/templates')) if x['active']}
    def payload(service, phone, **deal):
        return dict(newContact=dict(name='QA Default',phone=phone),templateId=templates[service],operationId=op(),
                    deal=dict(procedure='Standard',medical='Unspecified',revenueBasis='Unconfirmed',useGeneralPrice=True,
                              expectedGeneralQuote=1250000) | deal)
    get=lambda id: admin.get(f'/finance/{id}')
    a=advisor.post('/enrollments',payload('A1','0900021011'))['id']
    row=get(a)
    assert row['adjustedTotal']==1250000 and row['baseCostAgreed']==650000
    assert row['deal']['medicalFee']==0 and row['deal']['medical']=='Unspecified'
    advisor.get(f'/finance/{a}',expected=403)
    advisor.post('/enrollments',payload('A1','0900021012',quotedPrice=1400000),expected=400)
    advisor.post('/enrollments',payload('A1','0900021012',medical='Center'),expected=400)
    api.check('Advisor uses the common price but cannot override fees or view cost; no unrequested health fee')
    lost=admin.post('/enrollments',payload('Cấp đổi GPLX','0900021013',procedure='Lost',licenseClass='B',
                      expectedGeneralQuote=1550000,medical='Self',lookup=True,revenueBasis='Service'))['id']
    assert get(lost)['adjustedTotal']==1750000 and get(lost)['deal']['serviceCost']==750000
    exchange=admin.post('/enrollments',payload('Cấp đổi GPLX','0900021014',procedure='Exchange',licenseClass='B',
                          expectedGeneralQuote=1700000,medical='Self'))['id']
    assert get(exchange)['adjustedTotal']==1700000 and get(exchange)['deal']['serviceCost']==850000
    api.check('lost/exchange snapshots use their own rows and applicable 200k extras only')
    manual=admin.post('/enrollments',payload('A1','0900021015',useGeneralPrice=False,quotedPrice=1400000,useCatalogCost=True))['id']
    assert get(manual)['adjustedTotal']==1400000 and get(manual)['deal']['serviceCost']==650000
    stale=payload('A1','0900021016')
    set_price('A1',1560000,740000)
    admin.post('/enrollments',stale,expected=409)
    assert admin.get('/contacts?q=0900021016')['total']==0
    assert get(a)['adjustedTotal']==1250000 and get(a)['deal']['serviceCost']==650000
    new=admin.post('/enrollments',payload('A1','0900021016',expectedGeneralQuote=1560000))['id']
    assert get(new)['adjustedTotal']==1560000 and get(new)['deal']['serviceCost']==740000
    api.check('manual override keeps catalog cost; stale preview rejected atomically; historical amounts unchanged')
    lead=advisor.post('/leads',{'name':'QA catalog lead','phone':'0900021017','source':'QA','service':'A1'})
    e=advisor.post('/enrollments',{'leadId':lead['id'],'templateId':templates['A1'],'useGeneralPrice':True,'expectedGeneralQuote':1560000})['id']
    assert get(e)['adjustedTotal']==1560000 and get(e)['baseCostAgreed']==740000
    api.check('Lead conversion also snapshots common quote and cost')


def browser():
    from playwright.sync_api import sync_playwright,expect
    with sync_playwright() as pw:
        path=os.environ.get('DKHLX_TEST_BROWSER')
        b=pw.chromium.launch(**({'executable_path':path} if path else {'channel':'msedge'}))
        p=b.new_page(viewport={'width':390,'height':844}); fails=[]
        p.on('pageerror',lambda e:fails.append(str(e)))
        p.goto(api.BASE+'/Login')
        p.get_by_label('Tên đăng nhập').fill('admin');p.get_by_label('Mật khẩu').fill(api.PASS)
        p.get_by_role('button',name='Đăng nhập',exact=True).click()
        p.goto(api.BASE+'/#/pricing')
        expect(p.get_by_role('heading',name='Giá gốc và giá báo mặc định')).to_be_visible()
        expect(p.get_by_role('row').filter(has_text='Cấp mất GPLX')).to_contain_text('1.550.000')
        p.goto(api.BASE+'/#/students')
        p.get_by_role('button',name='+ Thêm học viên',exact=True).click()
        d=p.get_by_role('dialog')
        f=lambda name:d.locator('[name="'+name+'"]')
        f('name').fill('QA Chrome catalog');f('phone').fill('0900021021')
        d.get_by_role('button',name='Tiếp tục',exact=True).click()
        a=f('templateId').locator('option').filter(has_text='A1 ·').first
        f('templateId').select_option(a.get_attribute('value'))
        expect(f('quotedPrice')).to_have_value('1560000')
        expect(f('quotedPrice')).to_have_attribute('readonly','')
        expect(f('serviceCost')).to_have_value('740000')
        f('manualQuote').check()
        f('quotedPrice').fill('1450000')
        expect(d.locator('.deal-preview')).to_contain_text('1.450.000')
        f('manualQuote').uncheck()
        expect(f('quotedPrice')).to_have_value('1560000')
        d.get_by_role('button',name='Ghi danh',exact=True).click()
        p.locator('#content').get_by_role('button',name='Tài chính',exact=True).click()
        expect(p.locator('#content')).to_contain_text('1.560.000')
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert not fails,fails
        b.close()
    api.check('Chromium 390px: table → auto-fill → override toggle → saved standard amount')


if __name__=='__main__':
    p=argparse.ArgumentParser(); p.add_argument('--browser',action='store_true')
    args=p.parse_args()
    with tempfile.TemporaryDirectory(prefix='dkhlx-price-catalog-') as tmp,qa.server(Path(tmp)):
        cases()
        if args.browser:browser()
