import {useEffect,useRef,useState} from 'react'
import type {Host} from '../contract.ts'
import {call} from './api.ts'
import {confirmDialog} from '../confirmation.ts'
import {LookupCreatePanel,LookupDetailPanel,jpeg} from './LicenseLookup.tsx'
import {scanSharedCccd} from './cccdQr.ts'
import './zalo-bridge.css'

declare global { interface Window { dkhlxPwaShareToken?:string; dkhlxBridgeDirty?:boolean } }
type Shared={text:string;files:File[];linkOnly:boolean}
type SharedScan=NonNullable<Awaited<ReturnType<typeof scanSharedCccd>>>
type ScanState={files:File[];phase:'running'|'done';result?:SharedScan}
type OcrOutcome={available:boolean;candidates:string[];suggestedName?:string}
type OcrState={files:File[];index:number;turns:number;result:OcrOutcome}
type Contact={id:number;name:string;phone:string;area:string}
type Overview={contact:Contact;leads:{id:number;service:string;status:string}[];enrollments:{id:number;service:string;status:string}[]}
type Lookup={id:number;contactId:number;state:string;batchId:number|null;last4:string;scope:string}
type Category='consult'|'appointment'|'cccd'|'result'|'payment'
const categories:Record<Category,string>={consult:'Tin tư vấn / chăm sóc',appointment:'Lịch hẹn',cccd:'Hai mặt CCCD / tra cứu',result:'Kết quả tra cứu',payment:'Đề xuất đối soát thanh toán'}
const empty=():Shared=>({text:'',files:[],linkOnly:false})
const err=(e:unknown)=>e instanceof Error?e.message:'Không thực hiện được. Thử lại.'
const liveSignal=()=>new AbortController().signal
const allowed=(f:File)=>['image/jpeg','image/png','image/webp'].includes(f.type)&&f.size>0
const cleanNote=(s:string)=>s.replace(/(?<!\d)\d{12}(?!\d)/g,'[đã ẩn số CCCD]').slice(0,2000)
const canPick=(files:File[])=>files.length<=2&&files.every(allowed)&&files.reduce((a,f)=>a+f.size,0)<=20*1024*1024
function suggest(text:string,files:File[]):Category{
  if(/không tìm thấy|đã tra xong|kết quả tra cứu|TC-\d+/i.test(text))return 'result'
  if(/cccd|căn cước|tra cứu/i.test(text)||files.length===2)return 'cccd'
  if(/chuyển khoản|đã chuyển|đã thanh toán|đã đóng/i.test(text))return 'payment'
  if(/hẹn|\bghé\b|\blúc\b|thứ .+giờ/i.test(text))return 'appointment'
  return 'consult'
}
function workerMessage(data:Record<string,string>):Promise<any>{
  return new Promise((resolve,reject)=>{
    const controller=navigator.serviceWorker?.controller
    if(!controller){reject(new Error('PWA chưa sẵn sàng. Mở Manager trong Chrome, tải lại rồi thử chia sẻ.'));return}
    const channel=new MessageChannel()
    const timer=window.setTimeout(()=>{channel.port1.close();reject(new Error('Không nhận được nội dung cục bộ. Vui lòng chia sẻ lại.'))},3500)
    channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data)}
    controller.postMessage(data,[channel.port2])
  })
}
const lookupCode=(x:number)=>'TC-'+String(x).padStart(6,'0')
function ImagePreview({file,index,turns=0}:{file:File;index:number;turns?:number}){
  const [src,setSrc]=useState('')
  useEffect(()=>{
    let alive=true;const reader=new FileReader()
    reader.onload=()=>{if(alive)setSrc(String(reader.result??''))}
    reader.readAsDataURL(file)
    return()=>{alive=false;reader.abort();setSrc('')}
  },[file])
  return <figure className="zb-photo">{src&&<div className={turns?'zb-rotated-preview':'zb-normal-preview'}><img src={src} alt={'Ảnh được chọn '+(index+1)} style={turns?{transform:`rotate(${turns*90}deg)`}:undefined}/></div>}<figcaption>Ảnh {index+1} · {(file.size/1024/1024).toFixed(2)} MB · chỉ xem tại thiết bị</figcaption></figure>
}

export function ZaloBridge({host,openLookup}:{host:Host;openLookup:()=>void}){
  const [draft,setDraft]=useState<Shared>(empty),[source,setSource]=useState('Dán / chọn thủ công')
  const [category,setCategory]=useState<Category>('consult'),[notes,setNotes]=useState(''),[due,setDue]=useState('')
  const [q,setQ]=useState(''),[rows,setRows]=useState<Contact[]>([]),[contactId,setContactId]=useState(0)
  const [overview,setOverview]=useState<Overview|null>(null),[link,setLink]=useState(''),[verify,setVerify]=useState(false)
  const [front,setFront]=useState(''),[back,setBack]=useState(''),[resultId,setResultId]=useState(0),[lookups,setLookups]=useState<Lookup[]>([])
  const [photoResult,setPhotoResult]=useState(''),[lookupForm,setLookupForm]=useState(false),[resultForm,setResultForm]=useState(false)
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[ready,setReady]=useState(false)
  const operation=useRef(crypto.randomUUID()),selection=useRef(0),alive=useRef(true),received=useRef(false)
  const [scan,setScan]=useState<ScanState|null>(null)
  const [ocrIndex,setOcrIndex]=useState(0),[ocrTurns,setOcrTurns]=useState(0),[ocrState,setOcrState]=useState<OcrState|null>(null),[ocrChoice,setOcrChoice]=useState('')
  const [ocrBusy,setOcrBusy]=useState(false)
  const ocrGuard=useRef(0)
  const ocrCurrent=ocrState?.files===draft.files&&ocrState.index===ocrIndex&&ocrState.turns===ocrTurns?ocrState.result:null
  const categoryTouched=useRef(false),sidesTouched=useRef(false)
  const visibleScan=scan?.files===draft.files?scan:null
  const scanBusy=draft.files.length>0&&visibleScan?.phase!=='done'
  const scanResult=visibleScan?.result
  const writeEnabled=host.meta.zaloBridgeWriteEnabled===true
  const dirty=!!(draft.text.trim()||draft.files.length||draft.linkOnly||notes.trim())
  useEffect(()=>{window.dkhlxBridgeDirty=dirty;host.guard(busy||ocrBusy?'writing':dirty?'dirty':'clean');return()=>{window.dkhlxBridgeDirty=false;host.guard('clean')}},[dirty,busy,ocrBusy])
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;window.dkhlxBridgeDirty=false}},[])
  function resetOcr(){ocrGuard.current++;setOcrIndex(0);setOcrTurns(0);setOcrState(null);setOcrChoice('')}
  function resetSelection(keepSides=false){selection.current++;setContactId(0);setOverview(null);setLink('');setVerify(false);setResultId(0);setLookups([]);if(!keepSides){setFront('');setBack('')}setPhotoResult('')}
  function accept(x:Shared,label:string){
    operation.current=crypto.randomUUID();categoryTouched.current=false;sidesTouched.current=false;resetOcr()
    setDraft(x);setSource(label);setCategory(suggest(x.text,x.files));setNotes(cleanNote(x.text));setDue('')
    resetSelection();setRows([]);setQ('');setError('');setMessage('')
  }
  useEffect(()=>{
    const ping=()=>{workerMessage({type:'dkhlx-share-ping'}).then(r=>{if(alive.current)setReady(r.ready===true)}).catch(()=>{if(alive.current)setReady(false)})}
    ping();navigator.serviceWorker?.addEventListener('controllerchange',ping)
    if(!received.current){
      received.current=true
      const token=window.dkhlxPwaShareToken
      delete window.dkhlxPwaShareToken
      if(token){
        setBusy(true)
        if(!/^[a-f0-9]{48}$/.test(token)){setError('Nội dung chia sẻ không hỗ trợ hoặc vượt giới hạn. Chỉ nhận văn bản và tối đa hai ảnh JPG/PNG/WebP, tổng 20 MB.');setBusy(false)}
        else workerMessage({type:'dkhlx-share-take',token}).then(r=>{
          if(!alive.current)return
          if(!r.ok||!r.data||typeof r.data.text!=='string'||!Array.isArray(r.data.files)||!canPick(r.data.files))throw new Error('Nội dung đã hết hạn hoặc không hợp lệ. Chia sẻ lại từ Zalo.')
          accept(r.data,'Android · Chia sẻ vào PWA')
        }).catch(e=>{if(alive.current)setError(err(e))}).finally(()=>{if(alive.current)setBusy(false)})
      }
    }
    return()=>navigator.serviceWorker?.removeEventListener('controllerchange',ping)
  },[])
  useEffect(()=>{
    const files=draft.files;let cancelled=false
    if(!files.length){setScan(null);return}
    setScan({files,phase:'running'})
    // Paint the scan status first; one file at a time to limit phone memory.
    const timer=window.setTimeout(()=>{void scanSharedCccd(files,undefined,()=>cancelled).then(result=>{
      if(cancelled||!result)return
      setScan({files,phase:'done',result})
      if(result.identity){
        if(!categoryTouched.current)setCategory(old=>old==='consult'||old==='cccd'?'cccd':old)
        if(!sidesTouched.current&&result.frontIndex!==undefined)setFront(String(result.frontIndex))
      }
    }).catch(()=>{if(!cancelled)setScan({files,phase:'done',result:{byFile:[],failed:files.length,conflict:false,identity:undefined,frontIndex:undefined}})})},50)
    return()=>{cancelled=true;clearTimeout(timer)}
  },[draft.files])
  async function runOcr(){
    const files=draft.files,index=ocrIndex,turns=ocrTurns,file=files[index]
    if(!file||ocrBusy||busy||scanBusy||scanResult?.identity||scanResult?.conflict)return
    const guard=++ocrGuard.current
    setOcrBusy(true);setBusy(true);setError('');setOcrChoice('');setOcrState(null)
    try{
      if(!await confirmDialog('Gửi riêng ảnh '+(index+1)+' theo hướng đang hiển thị đến máy chủ DKHLX nội bộ để đọc số CCCD và gợi ý họ tên? Không dùng dịch vụ bên ngoài, không tự lưu ảnh hoặc hồ sơ. Chỉ xác nhận khi có quyền xử lý ảnh này.'))return
      if(!alive.current||guard!==ocrGuard.current)return
      const image=await jpeg(file,turns,true)
      if(!alive.current||guard!==ocrGuard.current)return
      const r=await call<OcrOutcome>(host,liveSignal(),'/license-lookups/ocr','POST',{image})
      if(!alive.current||guard!==ocrGuard.current)return
      const result:OcrOutcome={available:r.available===true,candidates:[...new Set((Array.isArray(r.candidates)?r.candidates:[]).filter(n=>typeof n==='string'&&/^[0-9]{12}$/.test(n)))].slice(0,5),suggestedName:typeof r.suggestedName==='string'?r.suggestedName.slice(0,80):''}
      setOcrState({files,index,turns,result})
    }catch(e){if(alive.current&&guard===ocrGuard.current)setError(err(e)+' Không lưu hồ sơ; có thể xoay ảnh rồi thử lại.')}
    finally{if(alive.current){setOcrBusy(false);setBusy(false)}}
  }
  function useOcrCandidate(n:string){
    if(!ocrCurrent?.candidates.includes(n)||!draft.files[ocrIndex]||scanResult?.identity||scanResult?.conflict)return
    categoryTouched.current=true;sidesTouched.current=true;setCategory('cccd');setFront(String(ocrIndex));setBack(old=>old===String(ocrIndex)?'':old);setOcrChoice(n);setVerify(false)
  }
  async function find(){
    if(!q.trim())return
    setError('');setBusy(true);resetSelection(true)
    const guard=selection.current
    try{const r=await call<{rows:Contact[]}>(host,liveSignal(),'/contacts?q='+encodeURIComponent(q.trim()));if(alive.current&&selection.current===guard)setRows(r.rows)}
    catch(e){if(alive.current)setError(err(e))}finally{if(alive.current)setBusy(false)}
  }
  async function choose(id:number){
    resetSelection(true);setContactId(id);setError('');if(!id)return
    setBusy(true);const guard=selection.current
    try{
      const r=await call<Overview>(host,liveSignal(),'/contacts/'+id+'/overview')
      if(!alive.current||guard!==selection.current)return
      if(r.contact.id!==id)throw Error('Không thể xác minh đúng hồ sơ Khách.')
      setOverview(r)
      if(category==='result'&&host.role==='Admin'){
        const v=await call<{rows:Lookup[]}>(host,liveSignal(),'/license-lookups?contactId='+id)
        if(alive.current&&guard===selection.current)setLookups(v.rows.filter(x=>x.contactId===id&&['Sent','Found','NotFound'].includes(x.state)))
      }
    }catch(e){if(alive.current&&guard===selection.current){setError(err(e));setOverview(null)}}finally{if(alive.current)setBusy(false)}
  }
  async function switchCategory(value:Category){
    categoryTouched.current=true;setCategory(value);setVerify(false);setLink('');setResultId(0);setLookups([]);setPhotoResult('')
    if(value==='result'&&contactId&&overview&&host.role==='Admin'){
      const guard=selection.current;setBusy(true)
      try{const v=await call<{rows:Lookup[]}>(host,liveSignal(),'/license-lookups?contactId='+contactId);if(alive.current&&guard===selection.current)setLookups(v.rows.filter(x=>x.contactId===contactId&&['Sent','Found','NotFound'].includes(x.state)))}
      catch(e){setError(err(e))}finally{setBusy(false)}
    }
  }
  function newFiles(files:File[]){
    if(!canPick(files)){setError('Tối đa 2 ảnh JPG/PNG/WebP, tổng 20 MB.');return}
    sidesTouched.current=false;resetOcr();setDraft(x=>({...x,files}));setFront('');setBack('');setPhotoResult('');setVerify(false);setError('')
    if(files.length&&category==='consult')setCategory('cccd')
  }
  function clear(receipt=''){
    categoryTouched.current=false;sidesTouched.current=false;resetOcr();setDraft(empty());setNotes('');setDue('');resetSelection();setRows([]);setQ('');setCategory('consult')
    setSource('Dán / chọn thủ công');setError('');setMessage(receipt);operation.current=crypto.randomUUID()
  }
  const isWork=category==='consult'||category==='appointment'||category==='payment'||category==='result'&&host.role!=='Admin'
  const eligibleLinks=overview?[...overview.leads.filter(x=>!['Lost','Converted'].includes(x.status)).map(x=>({value:'lead:'+x.id,label:'Nhu cầu #'+x.id+' · '+x.service})),...overview.enrollments.filter(x=>!['Cancelled','Completed'].includes(x.status)).map(x=>({value:'enrollment:'+x.id,label:'Ghi danh #'+x.id+' · '+x.service}))]:[]
  const bound=!!overview&&overview.contact.id===contactId&&verify
  const sidesOk=draft.files.length===0||((draft.files.length===2?front!==''&&back!=='':front!==''||back!=='')&&(front===''||back===''||front!==back)&&
    [front,back].filter(Boolean).every(i=>Number(i)<draft.files.length))
  async function saveWork(){
    if(!writeEnabled||!bound||!eligibleLinks.some(x=>x.value===link)||!notes.trim()||category==='appointment'&&!due)return
    const when=category==='appointment'?new Date(due+'+07:00'):null
    if(when&&(!Number.isFinite(when.valueOf()))){setError('Ngày giờ hẹn không hợp lệ.');return}
    if(/(?<!\d)\d{12}(?!\d)/.test(notes)){setError('Không ghi số CCCD đầy đủ trong công việc.');return}
    const [scope,id]=link.split(':')
    if(!await confirmDialog('Ghi nhận nội dung đã chọn thành công việc của đúng hồ sơ '+overview!.contact.name+'? Không gửi tin Zalo hoặc hạch toán tiền.'))return
    setBusy(true);setError('')
    try{
      const result=await call<{id:number;duplicate?:boolean}>(host,liveSignal(),'/activities','POST',{
        leadId:scope==='lead'?Number(id):null,enrollmentId:scope==='enrollment'?Number(id):null,
        title:category==='appointment'?'Hẹn từ Zalo':category==='payment'?'Đối soát thanh toán Zalo (chưa xác nhận)':category==='result'?'Kiểm tra kết quả tra cứu từ Zalo':'Chăm sóc từ Zalo',
        kind:category==='appointment'?'Appointment':category==='consult'?'FollowUp':'Other',
        notes:notes.trim(),dueAt:when?.toISOString()??null,zaloOperationId:operation.current,zaloContactId:contactId
      })
      clear((result.duplicate?'Đã có công việc ':'Đã lưu công việc ')+'#'+result.id+'. Không có giao dịch tài chính hoặc tin gửi đi.')
    }catch(e){setError(err(e)+' Giữ nguyên nội dung nếu thử lại để chống gửi trùng.')}finally{setBusy(false)}
  }
  return <section className="dk-box zb-root" aria-label="Zalo Bridge">
    <header className="dk-head"><div><h2>Zalo Bridge</h2><p className="dk-hint">Tiếp nhận chủ động từ Zalo cá nhân, không đăng nhập tài khoản Zalo vào hệ thống.</p></div><button onClick={()=>{void workerMessage({type:'dkhlx-share-ping'}).then(r=>setReady(r.ready===true)).catch(()=>setReady(false))}}>Kiểm tra PWA</button></header>
    <p role="status" className={ready?'dk-confirm':'dk-status warn'}>{ready?'PWA sẵn sàng nhận nội dung trong trình duyệt này.':'PWA chưa được điều khiển bởi service worker. Tải lại sau khi đăng nhập.'} Đang kiểm thử QR/OCR; chỉ dùng nội dung và ảnh giả khi kiểm thử.</p>
    {!writeEnabled&&<p className="dk-status warn">PILOT: cho phép xem trước và OCR nội bộ sau khi xác nhận từng ảnh; chức năng lưu từ Zalo Bridge vẫn bị khóa.</p>}
    <details><summary>Hướng dẫn cài trên Android</summary><ol><li>Mở DKHLX Manager trong Chrome và đăng nhập.</li><li>Menu Chrome → Cài đặt ứng dụng / Thêm vào màn hình chính; mở DKHLX.</li><li>Trong Zalo, giữ tin hoặc ảnh thử → Chuyển tiếp → App khác → DKHLX. Không thử CCCD thật trước khi xác minh.</li><li>Nếu không thấy DKHLX, mở app đã cài lại hoặc dùng dán/chọn ảnh bên dưới. Khi mất phiên, đăng nhập và chia sẻ lại.</li></ol></details>
    {error&&<p role="alert" className="dk-status warn">{error}</p>}{message&&<p role="status" className="dk-confirm">{message}</p>}
    <div className="zb-grid"><section className="zb-card"><h3>Nội dung nhận · {source}</h3>
      <p className="dk-hint">Chỉ giữ nháp trong phiên hiện tại; không tự tải lên khi xem, không lấy nội dung từ URL. Chọn Bỏ nháp trước khi đổi người.</p>
      {draft.linkOnly&&<p className="dk-status warn">Nguồn chia sẻ có liên kết, chưa nhận được ảnh trực tiếp. Hãy chọn tệp từ thiết bị; Manager không tự mở liên kết.</p>}
      <label>Văn bản đã chọn / dán<textarea value={draft.text} maxLength={8000} disabled={busy} onChange={e=>{const text=e.target.value;setDraft(x=>({...x,text}));setNotes(cleanNote(text));setVerify(false)}} rows={5}/></label>
      <label>Chọn hoặc bổ sung ảnh (JPG/PNG/WebP)<input key={draft.files.length+source} type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>newFiles([...draft.files,...Array.from(e.target.files??[])])}/></label>
      <div className={scanResult?.identity?"zb-qr-layout has-result":"zb-qr-layout"}><div className="zb-photos">{draft.files.map((f,i)=><div key={i}><ImagePreview file={f} index={i}/><button disabled={busy} onClick={()=>newFiles(draft.files.filter((_,n)=>n!==i))}>Bỏ ảnh {i+1}</button></div>)}</div>
      {scanResult?.identity&&<section className="lookup-qr-card" aria-label="Kết quả quét QR CCCD từ Zalo"><h3>Kết quả quét QR CCCD</h3><dl>{([['Số CCCD','cccd'],['Số CMND','oldId'],['Họ và tên','name'],['Giới tính','gender'],['Ngày sinh','birthDate'],['Nơi thường trú','address'],['Ngày cấp CCCD','issueDate']] as const).map(([label,key])=><div key={key}><dt>{label}</dt><dd>{scanResult.identity?.[key]||'Không có trong QR'}</dd></div>)}</dl><p className="dk-hint">Chỉ đọc trên thiết bị; đối chiếu ảnh gốc trước khi lưu. Không tự ghép người hoặc ghi hồ sơ.</p></section>}</div>
      {draft.files.length>0&&<p role={scanResult?.conflict?'alert':'status'} className={scanResult?.conflict?'dk-status warn':'dk-hint'}>{scanBusy?'Đang quét QR CCCD trên thiết bị…':scanResult?.conflict?'Các ảnh có thông tin QR không khớp. Bỏ ảnh không đúng trước khi tiếp tục.':scanResult?.identity?'Đã đọc QR CCCD. Kiểm tra kết quả bên cạnh ảnh.':scanResult?.failed?'Không đọc được ảnh hoặc QR. Thử ảnh rõ hơn.':'Không phát hiện QR CCCD. Nếu đây là CCCD, chọn loại nội dung Hai mặt CCCD / tra cứu để nhập hoặc bổ sung ảnh rõ hơn. Có thể dùng OCR nội bộ dự phòng sau khi xác nhận gửi ảnh.'}</p>}
      {draft.files.length>0&&!scanBusy&&!scanResult?.identity&&!scanResult?.conflict&&<section className="zb-action" aria-label="OCR nội bộ dự phòng"><h3>Đọc chữ trên CCCD (OCR dự phòng)</h3><p className="dk-hint">Chọn mặt trước, xoay để chữ nằm ngang và đọc thử. Chỉ ảnh được chọn sẽ gửi đến VPS DKHLX sau khi xác nhận; không tự lưu hồ sơ.</p><label>Ảnh cần OCR<select value={ocrIndex} disabled={busy} onChange={e=>{ocrGuard.current++;setOcrIndex(Number(e.target.value));setOcrTurns(0);setOcrState(null);setOcrChoice('')}}>{draft.files.map((_,i)=><option key={i} value={i}>Ảnh {i+1}</option>)}</select></label>
        {draft.files[ocrIndex]&&<ImagePreview file={draft.files[ocrIndex]!} index={ocrIndex} turns={ocrTurns}/>}
        <div className="g2-row"><button disabled={busy} onClick={()=>{ocrGuard.current++;setOcrTurns(v=>(v+3)%4);setOcrState(null);setOcrChoice('')}}>Xoay trái 90°</button><button disabled={busy} onClick={()=>{ocrGuard.current++;setOcrTurns(v=>(v+1)%4);setOcrState(null);setOcrChoice('')}}>Xoay phải 90°</button></div>
        <button className="primary" disabled={busy||ocrBusy} onClick={runOcr}>{ocrBusy?'Đang đọc chữ…':'Quét OCR nội bộ'}</button>
        {ocrCurrent&&<section className="lookup-qr-card" aria-label="Kết quả OCR nội bộ"><h3>Kết quả OCR dự phòng</h3><p>{!ocrCurrent.available?'OCR chưa sẵn sàng.':ocrCurrent.candidates.length?'Đối chiếu số CCCD với ảnh trước khi chọn.':'Không nhận diện chắc chắn số CCCD. Thử xoay ảnh hoặc ảnh rõ hơn.'}</p>{ocrCurrent.suggestedName&&<p><strong>Họ tên gợi ý: </strong>{ocrCurrent.suggestedName}</p>}{ocrCurrent.candidates.map(n=><button key={n} className={ocrChoice===n?'primary':''} disabled={busy} aria-pressed={ocrChoice===n} onClick={()=>useOcrCandidate(n)}>Dùng số {n}</button>)}<p className="dk-hint">OCR chỉ gợi ý số và họ tên, không thay thế 7 trường từ QR, không xác minh danh tính.</p></section>}
      </section>}
      <label>Loại nội dung (tự chọn lại nếu gợi ý sai)<select value={category} disabled={busy} onChange={e=>void switchCategory(e.target.value as Category)}>{Object.entries(categories).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
      <button disabled={busy||!dirty} onClick={async()=>{if(await confirmDialog('Bỏ nháp trên thiết bị? Không ảnh hưởng hồ sơ đã lưu.'))clear()}}>Bỏ nháp</button>
    </section><section className="zb-card"><h3>Gắn vào đúng người và hành động</h3>
      <div className="g2-row"><label className="g2-fill">Tìm Khách bằng tên / SĐT / mã<input value={q} onChange={e=>setQ(e.target.value)} disabled={busy} autoComplete="off"/></label><button disabled={busy||!q.trim()} onClick={find}>Tìm</button></div>
      <label>Chọn hồ sơ Khách<select value={contactId||''} onChange={e=>void choose(Number(e.target.value))} disabled={busy}><option value="">Chọn người, không tự gộp theo tên Zalo</option>{rows.map(c=><option key={c.id} value={c.id}>#{c.id} {c.name} · {c.phone||'Chưa có số'}</option>)}</select></label>
      {overview&&<p><strong>#{overview.contact.id} · {overview.contact.name}</strong> · {overview.contact.area||'Chưa có khu vực'}</p>}
      <p className="dk-hint">Khách mới chưa có trong danh sách: tạo hồ sơ/nhiều nhu cầu bằng luồng Khách hiện có, rồi chia sẻ lại. Tên Zalo không phải định danh.</p>
      <label><input type="checkbox" checked={verify} disabled={busy||!overview} onChange={e=>setVerify(e.target.checked)}/> Tôi đã xác minh đúng người, đúng nội dung và mục đích xử lý.</label>
      {category==='cccd'&&<section className="zb-action"><h3>Nhận vào Sổ tra cứu GPLX</h3>
        {draft.files.length>0&&<><label>Ảnh mặt trước<select value={front} disabled={busy} onChange={e=>{sidesTouched.current=true;setFront(e.target.value)}}><option value="">Chọn / bổ sung sau</option>{draft.files.map((_,i)=><option key={i} value={i}>Ảnh {i+1}</option>)}</select></label><label>Ảnh mặt sau<select value={back} disabled={busy} onChange={e=>{sidesTouched.current=true;setBack(e.target.value)}}><option value="">Chọn / bổ sung sau</option>{draft.files.map((_,i)=><option key={i} value={i}>Ảnh {i+1}</option>)}</select></label></>}
        <p className="dk-hint">Chọn rõ mặt trước/sau, quét QR cục bộ. Nếu chỉ nhận một ảnh, bổ sung ảnh thứ hai trong form. Không tự gửi đối tác hoặc phát sinh phí.</p>
        {!sidesOk&&<p className="dk-status warn">Chọn mặt trước và mặt sau khác nhau.</p>}
        <button className="primary" disabled={busy||scanBusy||!!scanResult?.conflict||(writeEnabled&&!bound)||(!writeEnabled&&!draft.files.length)||!sidesOk} onClick={()=>setLookupForm(true)}>{writeEnabled?"Mở form tra cứu đã điền ảnh":"Xem thử QR và ảnh giả"}</button>
      </section>}
      {category==='result'&&host.role==='Admin'&&<section className="zb-action"><h3>Gắn kết quả đối tác vào đúng lượt đã gửi</h3>
        <label>Chọn mã hồ sơ<select disabled={busy||!bound} value={resultId||''} onChange={e=>setResultId(Number(e.target.value))}><option value="">Chọn mã TC theo xác nhận của đối tác</option>{lookups.map(x=><option key={x.id} value={x.id}>{lookupCode(x.id)} · {x.scope} · {x.state} · ••••{x.last4}</option>)}</select></label>
        {draft.files.length>0&&<label>Ảnh kết quả (nếu có)<select value={photoResult} onChange={e=>setPhotoResult(e.target.value)}><option value="">Không lưu ảnh</option>{draft.files.map((_,i)=><option key={i} value={i}>Ảnh {i+1}</option>)}</select></label>}
        <p className="dk-hint">Kiểm tra mã TC và lô gửi. Kết quả chỉ được lưu khi quản trị xác nhận trong form hiện có; không tạo lần tra mới.</p>
        <button className="primary" disabled={!writeEnabled||busy||!bound||!lookups.some(x=>x.id===resultId)} onClick={()=>setResultForm(true)}>Mở chi tiết lượt tra cứu</button>
      </section>}
      {isWork&&<section className="zb-action"><h3>{category==='appointment'?'Ghi nhận lịch hẹn':category==='payment'?'Đề xuất đối soát, chưa hạch toán':'Ghi nhận công việc chăm sóc'}</h3>
        <label>Nhu cầu / ghi danh<select value={link} disabled={busy||!overview} onChange={e=>setLink(e.target.value)}><option value="">Chọn đúng lần ghi danh hoặc nhu cầu</option>{eligibleLinks.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select></label>
        {category==='appointment'&&<label>Ngày giờ hẹn theo giờ Việt Nam<input type="datetime-local" value={due} onChange={e=>setDue(e.target.value)} disabled={busy}/></label>}
        <label>Ghi chú cần lưu (chỉnh lại trước khi gửi, không nhập CCCD đầy đủ)<textarea rows={5} value={notes} onChange={e=>{setNotes(e.target.value);setVerify(false)}} maxLength={2000} disabled={busy}/></label>
        {draft.files.length>0&&<p className="dk-status warn">Ảnh không được tự lưu vào công việc. Hồ sơ CCCD và kết quả dùng Sổ tra cứu; chứng từ tài chính cần đối chiếu riêng.</p>}
        {category==='payment'&&<p className="dk-status warn">Chỉ tạo công việc đối soát; không cập nhật tiền đã thu, công nợ hay biên lai.</p>}
        <button className="primary" disabled={!writeEnabled||busy||!bound||!link||!notes.trim()||category==='appointment'&&!due} onClick={saveWork}>Xác nhận lưu công việc</button>
      </section>}
    </section></div>
    {lookupForm&&<LookupCreatePanel host={host} contactId={writeEnabled?contactId:undefined} retry={null} previewOnly={!writeEnabled} sharedFiles={{front:front===''?undefined:draft.files[Number(front)],back:back===''?undefined:draft.files[Number(back)],frontQr:front===''?undefined:scanResult?.byFile[Number(front)],backQr:back===''?undefined:scanResult?.byFile[Number(back)],frontOcr:front===String(ocrIndex)&&ocrCurrent?.candidates.includes(ocrChoice)?ocrChoice:undefined}} close={()=>setLookupForm(false)} saved={async(id,duplicate)=>{setLookupForm(false);clear(duplicate?'Đã có '+lookupCode(id)+'. Không tạo lượt mới.':'Đã nhận '+lookupCode(id)+'. Kiểm tra đủ ảnh trong Sổ tra cứu.')}}/>}
    {writeEnabled&&resultForm&&<LookupDetailPanel host={host} id={resultId} sharedResult={draft.text.slice(0,3000)} sharedResultFile={photoResult===''?undefined:draft.files[Number(photoResult)]} close={()=>setResultForm(false)} changed={async()=>setMessage('Đã cập nhật lượt tra cứu; kiểm tra trạng thái trong Sổ tra cứu.')} retry={()=>{}}/>}
    <button disabled={busy} onClick={async()=>{if(!dirty||await confirmDialog('Mở Sổ tra cứu và bỏ nháp chưa lưu trong Bridge?')){clear();openLookup()}}}>Mở Sổ tra cứu GPLX</button>
  </section>
}
