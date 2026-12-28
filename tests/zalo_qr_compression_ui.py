"""Synthetic QR compression regression; uses local Vite and disposable Chrome only."""
import base64, io, os, pathlib, subprocess, time, urllib.request
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT=pathlib.Path(__file__).resolve().parents[1]
BASE="http://127.0.0.1:5221/lead-ui"
QR=Image.open(ROOT/"tests/fixtures/lookup-qr-synthetic.png").convert("RGB")

def card(size):
    image=Image.new("RGB",(720,960),(133,71,35)); draw=ImageDraw.Draw(image)
    draw.rounded_rectangle((140,130,570,820),radius=15,fill=(124,203,211))
    for y in range(180,620,27): draw.text((180,y),"SYNTHETIC QA CARD ONLY 000000000177",fill="black")
    if size:
        qr=QR.resize((size,size),Image.Resampling.BICUBIC).rotate(90)
        image.paste(qr,(465-size//2,730-size//2))
    buf=io.BytesIO();image.save(buf,format="JPEG",quality=45)
    return base64.b64encode(buf.getvalue()).decode()

proc=subprocess.Popen(["node",str(ROOT/"frontend/node_modules/vite/bin/vite.js"),"--host","127.0.0.1","--port","5221","--strictPort"],cwd=ROOT/"frontend",creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0),stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
    for _ in range(50):
        if proc.poll() is not None: raise RuntimeError("Local Vite exited")
        try:
            if urllib.request.urlopen(BASE+"/src/g2/cccdQr.ts",timeout=1).status==200: break
        except Exception: time.sleep(.2)
    else: raise RuntimeError("Local Vite not ready")
    with sync_playwright() as w:
        chrome=os.environ.get("DKHLX_TEST_BROWSER",r"C:\Program Files\Google\Chrome\Application\chrome.exe")
        browser=w.chromium.launch(executable_path=chrome,headless=True)
        page=browser.new_page();page.goto(BASE+"/src/g2/cccdQr.ts")
        for size in [80,92,104,116,128,0]:
            observed=page.evaluate("""async data=>{const {scanCccdQr}=await import('/lead-ui/src/g2/cccdQr.ts');const f=new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],'synthetic.jpg',{type:'image/jpeg'});const rows=await scanCccdQr(f);return {hits:rows.length,correct:rows.some(r=>r.cccd==='000000000177')}}""",card(size))
            assert observed["hits"]==bool(size) and observed["correct"]==bool(size), (size, observed)
            print("PASS synthetic rotated QR",size,observed,flush=True)
        browser.close()
finally:
    proc.terminate();proc.wait(timeout=15)
