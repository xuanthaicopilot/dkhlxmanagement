"""Real Chromium + SQLite, isolated administrative workflow with synthetic evidence only."""
import json, os, sqlite3, tempfile
from pathlib import Path
from unittest.mock import patch
from playwright.sync_api import sync_playwright, expect
import windows_acceptance as qa

def run(root):
    with patch.dict(os.environ, LEGAL_KB_ENABLED="true"), qa.server(root), sync_playwright() as pw:
        a=qa.api.Client(); a.login('admin'); prefix='/admin/legal-kb'
        a.post(prefix+'/init',{})
        with sqlite3.connect(root/'data'/'dkhlx.db') as db:
            db.execute("INSERT INTO LegalKbVersions VALUES(?,?,?,?,?,?,?,?,?,?)",
                ('qa-kb',1,'Hồ sơ giả lập','Dữ liệu kiểm thử','Unverified','quarantine','{}','[]','fixture','Quarantine'))
        browser=pw.chromium.launch(executable_path=os.environ.get('DKHLX_CHROMIUM') or None)
        page=browser.new_page(); errors=[]; page.on('pageerror',lambda err:errors.append(str(err)))
        page.goto(qa.api.BASE+'/Login')
        page.get_by_label('Tên đăng nhập').fill('admin');page.get_by_label('Mật khẩu').fill(qa.api.PASS)
        button=lambda name:page.get_by_role('button',name=name,exact=True)
        button('Đăng nhập').click();page.goto(qa.api.BASE+'/#/leads');button('Kho tri thức GPLX').click()
        button('Cách ly').click();button('Hồ sơ giả lập').click()
        expect(page.get_by_text('Dữ liệu kiểm thử',exact=True)).to_be_visible()
        expect(button('Xuất bản cho trợ lý')).to_have_count(0)
        button('Về kho').click();button('Đăng ký nguồn').click();button('Thêm nguồn').click()
        expect(page.get_by_label('Trạng thái nguồn')).to_have_value('Unverified')
        button('Hủy').click()
        body='Văn bản giả lập dùng riêng cho kiểm thử.'
        a.post(prefix+'/sources',dict(id='SRC1',title='QA',documentNumber='TEST',url='https://fixture.gov.vn/test',
            status='VerifiedEffective',effectiveFrom='2020-01-01',body=body,reason='QA setup'))
        a.post('/admin/users',dict(username='qa_legal',displayName='QA reviewer',role='Admin',password=qa.api.PASS))
        second=qa.api.Client();second.login('qa_legal')
        button('Về kho').click();button('Hồ sơ giả lập').click();button('Sửa thành phiên bản mới').click()
        page.get_by_label('Các khẳng định và bằng chứng (JSON)').fill(json.dumps([dict(id='C1',question='QA?',text=body,sourceId='SRC1',
            provision='TEST',quote=body,region='*',service='*',effectiveFrom='2020-01-01')],ensure_ascii=False))
        page.get_by_label('Lý do / căn cứ cho thao tác').fill('QA new revision')
        page.get_by_role('dialog').get_by_role('button',name='Lưu',exact=True).click()
        button('Xác minh khẳng định').click();page.get_by_label('Lý do / căn cứ cho thao tác').fill('QA verified')
        page.get_by_role('dialog').get_by_role('button',name='Xác minh khẳng định').click()
        expect(button('Phê duyệt')).to_be_visible(); version=dict(version=2,reason='QA independent review')
        second.post(prefix+'/items/qa-kb/approve',version)
        button('Về kho').click();button('Hồ sơ giả lập').click();button('Xuất bản cho trợ lý').click()
        page.get_by_label('Lý do / căn cứ cho thao tác').fill('QA published')
        page.get_by_role('dialog').get_by_role('button',name='Xuất bản cho trợ lý').click()
        expect(button('Ngừng xuất bản')).to_be_visible()
        button('Ngừng xuất bản').click();page.get_by_label('Lý do / căn cứ cho thao tác').fill('QA suspended')
        page.get_by_role('dialog').get_by_role('button',name='Ngừng xuất bản').click()
        expect(page.get_by_text('Unpublished',exact=True).first).to_be_visible()
        assert not errors,errors;browser.close()

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as base:run(Path(base))
    print('PASS: real Chromium admin workbench, quarantine, provenance source form, no publication shortcut')
