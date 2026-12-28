"""Synthetic consent/rotate/real OCR UI test against a disposable localhost app with Tesseract."""
import base64,io,os
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright,expect
base=os.environ.get('DKHLX_QA_BASE','http://127.0.0.1:5223')
assert base.startswith('http://127.0.0.1:')
pwd=os.environ['DKHLX_QA_PASSWORD']
im=Image.new('RGB',(1100,700),'white');d=ImageDraw.Draw(im)
font=ImageFont.truetype(os.environ.get('DKHLX_QA_FONT',r'C:\Windows\Fonts\arial.ttf'),52)
d.rectangle((20,20,1080,680),outline='black',width=4)
d.text((72,70),'SYNTHETIC QA ONLY',font=font,fill='black');d.text((75,190),'000000000177',font=font,fill='black');d.text((75,300),'Full name: QA EXAMPLE',font=font,fill='black')
im=im.rotate(-90,expand=True).resize((525,825));buf=io.BytesIO();im.save(buf,format='JPEG',quality=55);photo=base64.b64encode(buf.getvalue()).decode()
with sync_playwright() as w:
    browser=w.chromium.launch(executable_path=os.environ.get('DKHLX_TEST_BROWSER',r'C:\Program Files\Google\Chrome\Application\chrome.exe'),headless=True)
    page=browser.new_page(viewport={'width':390,'height':844});posts=[];errors=[]
    page.on('request',lambda r:posts.append(r.url) if r.method=='POST' and '/api/' in r.url else None);page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(base+'/Login?ui=react');page.locator('#username').fill('admin');page.locator('#password').fill(pwd);page.locator('button[type=submit]').first.click()
    page.wait_for_function('document.getElementById("app") !== null',timeout=20000);page.wait_for_function('!!navigator.serviceWorker.controller',timeout=20000)
    page.evaluate("""s=>{const f=document.createElement('form');f.method='POST';f.enctype='multipart/form-data';f.action='/pwa/receive';const i=document.createElement('input');i.type='file';i.name='images';const dt=new DataTransfer();dt.items.add(new File([Uint8Array.from(atob(s),c=>c.charCodeAt(0))],'synthetic.jpg',{type:'image/jpeg'}));i.files=dt.files;f.append(i);document.body.append(f);f.submit()}""",photo)
    region=page.get_by_role('region',name='OCR nội bộ dự phòng');expect(region).to_be_visible(timeout=60000);assert not posts
    region.get_by_role('button',name='Xoay trái 90°').click();region.get_by_role('button',name='Quét OCR nội bộ').click();dlg=page.get_by_role('dialog',name='Xác nhận thao tác');dlg.get_by_role('button',name='Hủy').click();assert not posts
    region.get_by_role('button',name='Quét OCR nội bộ').click();dlg.get_by_role('button',name='Xác nhận',exact=True).click();result=page.get_by_role('region',name='Kết quả OCR nội bộ');expect(result).to_be_visible(timeout=60000)
    expect(result.get_by_role('button',name='Dùng số 000000000177')).to_be_visible();expect(result.get_by_text('QA EXAMPLE',exact=False)).to_be_visible()
    result.get_by_role('button',name='Dùng số 000000000177').click();page.get_by_role('button',name='Xem thử QR và ảnh giả').click();lookup=page.get_by_role('dialog')
    expect(lookup.get_by_label('Số CCCD (12 số, đối chiếu ảnh)')).to_have_value('000000000177',timeout=20000);expect(lookup.get_by_role('button',name='Kiểm tra trùng và lưu')).to_be_disabled()
    assert posts==[base+'/api/license-lookups/ocr'] and not errors;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    print('PASS synthetic OCR consent, upright JPEG, correct candidate, preview only')
    browser.close()
