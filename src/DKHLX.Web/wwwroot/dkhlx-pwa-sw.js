// Service worker captures only an explicit Web Share Target navigation.
// No app/API traffic is cached or forwarded by this worker.
const endpoint = '/pwa/receive';
const TTL = 5 * 60_000, MAX_TEXT=8000, MAX_BYTES=20*1024*1024;
const pending = new Map();
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
function purge() { const now=Date.now(); for (const [key,v] of pending) if(v.expires<=now)pending.delete(key); }
const redirect = suffix => Response.redirect(new URL('/#/zalo-bridge/'+suffix,self.location.origin),303);
function token() { return Array.from(crypto.getRandomValues(new Uint8Array(24)),x=>x.toString(16).padStart(2,'0')).join(''); }
// Register image/* with Android to match sender MIME variants, but keep the payload boundary narrow.
// Check signatures before normalizing aliases/generic metadata; this is not a full image decode.
async function rasterType(file) {
  const b=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const starts=s=>b.length>=s.length&&s.every((v,i)=>v===b[i]);
  const type=starts([255,216,255])?'image/jpeg':starts([137,80,78,71,13,10,26,10])?'image/png':
    b.length>=12&&starts([82,73,70,70])&&[87,69,66,80].every((v,i)=>b[i+8]===v)?'image/webp':null;
  if(!type)return null;
  const alias={'image/jpg':'image/jpeg','image/pjpeg':'image/jpeg','image/x-png':'image/png'};
  const declared=alias[file.type]||file.type;
  return declared===type||['','image/*','application/octet-stream'].includes(declared)?type:null;
}
async function receive(request) {
  purge();
  if (request.mode !== 'navigate' || !(request.headers.get('content-type')||'').toLowerCase().startsWith('multipart/form-data')) return redirect('invalid');
  try {
    const form = await request.formData();
    const raw = form.get('text'); const title=form.get('title'); const url=form.get('url');
    const text = typeof raw==='string' ? raw : '';
    const heading = typeof title==='string' ? title : '';
    // Never fetch links. Text may include a URL, but attachment URLs are not downloaded.
    const link = typeof url==='string' && url.trim() ? true : false;
    // Native form submissions include a zero-byte, nameless placeholder when no file is selected.
    const files=form.getAll('images').filter(x=>!(x instanceof File&&x.name===''&&x.size===0));
    if (text.length>MAX_TEXT || heading.length>300 || files.length>2 || files.some(x=>!(x instanceof File)||x.size<1) ||
       files.reduce((sum,x)=>sum+x.size,0)>MAX_BYTES) return redirect('unsupported');
    const types=await Promise.all(files.map(rasterType));
    if(types.some(t=>!t))return redirect('unsupported');
    if(!text.trim()&&!heading.trim()&&!files.length&&!link)return redirect('invalid');
    while(pending.size>=3) pending.delete(pending.keys().next().value);
    const key=token();
    pending.set(key,{expires:Date.now()+TTL,data:{text:text||heading,files:files.map((x,i)=>new File([x],'shared-'+(i+1)+'.'+({'image/jpeg':'jpg','image/png':'png','image/webp':'webp'})[types[i]],{type:types[i]})),linkOnly:link&&!files.length}});
    // Keep payload in volatile worker memory, not Cache API, IndexedDB, URL or server.
    return redirect(key);
  } catch { return redirect('invalid'); }
}
self.addEventListener('fetch', event => {
  const url=new URL(event.request.url);
  if(url.origin===self.location.origin&&url.pathname===endpoint&&event.request.method==='POST') event.respondWith(receive(event.request));
});
self.addEventListener('message', event => {
  purge();
  const port=event.ports?.[0]; if(!port)return;
  const client=event.source;
  if(!client || client.type!=='window' || new URL(client.url).origin!==self.location.origin || new URL(client.url).pathname!=='/')return;
  if(event.data?.type==='dkhlx-share-ping') {port.postMessage({ready:true,version:1});return;}
  if(event.data?.type!=='dkhlx-share-take' || !/^[a-f0-9]{48}$/.test(event.data?.token||'')){port.postMessage({ok:false});return;}
  const row=pending.get(event.data.token);pending.delete(event.data.token);
  port.postMessage(row?{ok:true,data:row.data}:{ok:false});
});
