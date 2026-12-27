"""QR + OCR synthetic browser acceptance; never run against production."""
import io,os,re,pathlib
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright,expect
base=os.environ.get('DKHLX_QA_BASE','http://127.0.0.1:5197')
assert base.startswith('http://127.0.0.1:')
pwd=os.environ['DKHLX_QA_PASSWORD'];fixtures=pathlib.Path(os.environ['DKHLX_QA_FIXTURES'])
font=ImageFont.truetype(r'C:\Windows\Fonts\arial.ttf',48)
def card(qr=None,printed='SYNTHETIC CARD ONLY',number=''):
 image=Image.new('RGB',(1250,780),'white');draw=ImageDraw.Draw(image)
 draw.rectangle((24,24,1225,752),outline='black',width=4);draw.text((60,60),printed,fill='black',font=font)
 if number:draw.text((60,190),number,fill='black',font=font);draw.text((60,290),'Full name: QA EXAMPLE',fill='black',font=font)
 if qr:
  q=Image.open(fixtures/qr).convert('RGB').resize((250,250),Image.Resampling.NEAREST)
  image.paste(q,(925,83))
 out=io.BytesIO();image.save(out,format='JPEG',quality=87);return out.getvalue()
front=card('lookup-qr-synthetic.png','SYNTHETIC QR FRONT','000000000177')
conflict=card('lookup-qr-conflict.png','SYNTHETIC CONFLICTING BACK')
back=card(None,'SYNTHETIC BACK ONLY')
ocr=card(None,'SYNTHETIC OCR ONLY','000000000199')
def f(name,data):return {'name':name+'.jpg','mimeType':'image/jpeg','buffer':data}
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ.get('DKHLX_TEST_BROWSER',r'C:\Program Files\Google\Chrome\Application\chrome.exe'),headless=True)
 page=browser.new_page(viewport={'width':1440,'height':900})
 errors=[];requests=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:requests.append(r.url))
 page.goto(base+'/Login?ui=react');page.locator('#username').fill('admin');page.locator('#password').fill(pwd)
 page.get_by_role('button',name='Đăng nhập',exact=True).click();expect(page.get_by_role('button',name='Khách',exact=True)).to_be_visible(timeout=20000)
 csrf=page.locator('[data-csrf]').first.get_attribute('data-csrf')
 def open_case(name,phone):
  ans=page.request.post(base+'/api/contacts',headers={'X-CSRF-TOKEN':csrf},data={'name':name,'phone':phone})
  assert ans.ok,ans.status;cid=ans.json()['id']
  page.goto(base+'/?ui=react#/contacts/'+str(cid));page.get_by_role('button',name='Tra cứu GPLX',exact=True).click();page.get_by_role('button',name='+ Hồ sơ tra cứu',exact=True).click()
  return page.get_by_role('dialog')
 dlg=open_case('SYNTHETIC QR QA','0900004477')
 before=sum('/api/license-lookups/ocr' in x for x in requests)
 dlg.get_by_label('Ảnh CCCD mặt trước',exact=True).set_input_files(f('front',front))
 expect(dlg.get_by_label('Số CCCD (12 số, đối chiếu ảnh)')).to_have_value('000000000177',timeout=30000)
 expect(dlg.get_by_text('Đã đọc QR cục bộ.',exact=False)).to_be_visible()
 card_result=dlg.get_by_role('region',name='Kết quả quét QR CCCD')
 expect(card_result).to_be_visible()
 photo=dlg.get_by_alt_text('Ảnh mặt trước đã chọn')
 left=photo.bounding_box();right=card_result.bounding_box()
 assert left and right and right['x']>=left['x']+left['width'],'desktop result must be to the right'
 page.set_viewport_size({'width':390,'height':844})
 left=photo.bounding_box();right=card_result.bounding_box()
 assert left and right and right['y']>=left['y']+left['height'],'mobile result must stack below'
 assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),'QR mobile overflow'
 page.set_viewport_size({'width':1440,'height':900})
 print('QR LAYOUT PASS desktop right, mobile below',flush=True)
 expect(card_result.locator('dt')).to_have_text(['Số CCCD','Số CMND','Họ và tên','Giới tính','Ngày sinh','Nơi thường trú','Ngày cấp CCCD'])
 expect(card_result.locator('dd')).to_have_text(['000000000177','000000000','QA QR EXAMPLE','Nam','01/01/2000','SYNTHETIC ADDRESS','01/01/2024'])
 assert sum('/api/license-lookups/ocr' in x for x in requests)==before
 assert sum('/api/license-lookups/ocr' in x for x in requests)==before
 assert any('jsQR-' in x for x in requests)
 print('QR UI PASS 01: seven fields from small card QR, no OCR upload',flush=True)
 dlg.get_by_label('Số CCCD (12 số, đối chiếu ảnh)').fill('000000000178')
 expect(dlg.get_by_text('Số đang nhập không khớp QR.',exact=False)).to_be_visible()
 expect(dlg.get_by_role('button',name='Kiểm tra trùng và lưu')).to_be_disabled()
 expect(card_result).not_to_be_visible()
 dlg.get_by_role('button',name='Chọn số nhận diện kết thúc 0177').click()
 expect(dlg.get_by_label('Số CCCD (12 số, đối chiếu ảnh)')).to_have_value('000000000177')
 dlg.get_by_label('Ảnh CCCD mặt sau',exact=True).set_input_files(f('wrong-back',conflict))
 expect(dlg.get_by_text('Thông tin QR giữa các ảnh không khớp.',exact=False)).to_be_visible(timeout=30000)
 expect(dlg.get_by_role('button',name='Kiểm tra trùng và lưu')).to_be_disabled()
 dlg.get_by_label('Ảnh CCCD mặt sau',exact=True).set_input_files(f('right-back',back))
 expect(dlg.get_by_role('button',name='Kiểm tra trùng và lưu')).to_be_enabled(timeout=30000)
 expect(dlg.get_by_label('Số CCCD (12 số, đối chiếu ảnh)')).to_have_value('000000000177')
 dlg.get_by_label('Tôi đã đối chiếu CCCD chính xác và đúng người.').check()
 dlg.get_by_label('Khách đồng ý dùng hai mặt CCCD cho việc tra cứu GPLX.').check()
 dlg.get_by_label('Phí thu khách (đ)').fill('200000');dlg.get_by_label('Giá gốc đối tác (đ)').fill('70000')
 dlg.get_by_role('button',name='Kiểm tra trùng và lưu').click()
 expect(page.get_by_role('heading',name=re.compile(r'Hồ sơ TC-'))).to_be_visible(timeout=20000)
 expect(page.get_by_role('dialog').get_by_text('Chờ gửi',exact=False).first).to_be_visible()
 print('QR UI PASS 02: mismatched input/back blocked, corrected pair saves one Ready record',flush=True)
 page.get_by_role('dialog').get_by_role('button',name='Đóng').click()
 dlg=open_case('SYNTHETIC OCR QA','0900004478')
 page.set_viewport_size({'width':390,'height':844})
 with page.expect_response(lambda r:r.url.endswith('/api/license-lookups/ocr'),timeout=30000) as saved:
  dlg.get_by_label('Ảnh CCCD mặt trước',exact=True).set_input_files(f('ocr',ocr))
 assert saved.value.ok
 expect(dlg.get_by_label('Số CCCD (12 số, đối chiếu ảnh)')).to_have_value('000000000199',timeout=30000)
 expect(dlg.get_by_text('OCR dự phòng',exact=False)).to_be_visible()
 assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),'mobile overflow'
 assert not errors,errors
 print('QR UI PASS 03: blurred/absent QR falls back to OCR, mobile, no fatal JS',flush=True)
 browser.close()
