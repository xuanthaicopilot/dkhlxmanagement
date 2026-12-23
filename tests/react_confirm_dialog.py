"""Actual React/Playwright UI, synthetic SQLite only. A JS browser dialog is a failure."""
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import re
from playwright.sync_api import expect, sync_playwright
from windows_acceptance import api, server

def run():
    admin=api.Client()
    admin.login('admin')
    lead=admin.post('/leads',dict(name='QA popup',phone='0900801234',service='A1',source='QA'))['id']
    endpoint='/api/leads/'+str(lead)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('DKHLX_TEST_BROWSER'),args=['--no-sandbox'])
        p=browser.new_page(viewport=dict(width=390,height=875),locale='vi-VN')
        native=[]; writes=[]
        def native_dialog(d):
            native.append(d.type)
            d.dismiss()  # avoid deadlock; the test still fails if one exists
        p.on('dialog',native_dialog)
        p.on('request',lambda req: writes.append(req.method) if req.url.endswith(endpoint) and req.method=='PUT' else None)
        p.goto(api.BASE+'/Login?ui=react#/leads/'+str(lead))
        p.locator('#username').fill('admin');p.locator('#password').fill(api.PASS)
        p.get_by_role('button',name='Đăng nhập',exact=True).click()
        p.get_by_role('button',name='Chỉnh sửa',exact=True).click()
        form=p.locator('dialog.g2-dialog')
        expect(form).to_be_visible()
        form.locator('[name=source]').fill('QA draft')
        close=form.get_by_role('button',name='Đóng',exact=True)
        close.click()
        modal=p.get_by_role('dialog',name='Xác nhận thao tác',exact=True)
        expect(modal).to_contain_text('Bỏ dữ liệu chưa lưu')
        expect(modal.get_by_role('button',name='Hủy',exact=True)).to_be_focused()
        p.keyboard.press('Escape')
        expect(modal).to_have_count(0)
        expect(close).to_be_focused()
        expect(form.locator('[name=source]')).to_have_value('QA draft')
        close.click()
        modal.get_by_role('button',name='Xác nhận',exact=True).click()
        expect(form).to_have_count(0)
        assert writes==[]
        api.check('Nested dirty form: Escape keeps draft, returns focus, confirmed discard sends no request')

        p.get_by_role('button',name='Chỉnh sửa',exact=True).click()
        form.locator('[name=status]').select_option('Lost')
        form.locator('[name=lostReason]').fill('QA lý do')
        save=form.locator('button[type=submit]').first
        save.click()
        expect(modal).to_contain_text('Không tiếp tục')
        modal.get_by_role('button',name='Hủy',exact=True).click()
        expect(form.locator('[name=lostReason]')).to_have_value('QA lý do')
        assert writes==[] and admin.get('/leads/'+str(lead))['status']=='New'
        save.click()
        confirm=modal.get_by_role('button',name='Xác nhận',exact=True)
        confirm.focus()
        p.keyboard.press('Enter')
        expect(form).to_have_count(0)
        assert writes==['PUT'] and admin.get('/leads/'+str(lead))['status']=='Lost'
        assert native==[], f'Unexpected JavaScript dialogs: {native}'
        api.check('Business confirmation cancel sends nothing, keyboard confirmation writes once, no JS popups')
        browser.close()

if __name__=='__main__':
    with TemporaryDirectory(prefix='dkhlx-react-dialog-qa-') as root,server(Path(root)):
        run()
