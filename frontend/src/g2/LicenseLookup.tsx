import { useEffect, useRef, useState } from 'react'
import type { Host } from '../contract.ts'
import { call } from './api.ts'
import { confirmDialog } from '../confirmation.ts'
import { scanCccdQr, combineQrResults, type QrIdentity } from './cccdQr.ts'

type LookupRow={id:number;contactId:number;name:string;last4:string;scope:string;state:string;attempt:number;batchId:number|null;createdAt:string;sentAt:string|null;resultAt:string|null;resultKind:string;customerFee:number|null;partnerFee:number|null;customerReceived:number;customerRefunded:number;partnerPaid:number;refundIfNotFound:boolean;version:string}
type Doc={id:number;kind:string;createdAt:string}
type LookupDetail=LookupRow&{previousId:number|null;result:string;retryReason:string;docs:Doc[];history:{action:string;at:string;actor:string|null;detail:string}[]}
type ListPayload={rows:LookupRow[];total:number;page:number;size:number;stats:{state:string;count:number}[];scopes:string[]}
type Batch={id:number;partner:string;createdAt:string;sentAt:string|null;cancelledAt:string|null;awaitingConfirmation:boolean;exportCount:number;receipt:string|null;count:number;returned:number;partnerFee:number;customerFee:number}
type Contact={id:number;name:string}
type FormValue={contactId:number;cccd:string;scope:string;confirmed:boolean;consent:boolean;customerFee:string;partnerFee:string;refundIfNotFound:boolean;retryId?:number;retryReason:string;legacyReviewed:boolean}
const labels:Record<string,string>={Draft:'Chờ đủ hồ sơ',Ready:'Chờ gửi',Prepared:'Đã gom lô, chưa gửi',Exported:'Đã xuất · chờ đối chiếu',Sent:'Đã gửi / đang tra',Found:'Có kết quả',NotFound:'Không tìm thấy',Completed:'Hoàn tất',Cancelled:'Hủy hồ sơ chưa gửi'}
const actionLabels:Record<string,string>={LookupCreatedConsentConfirmed:"Nhận hồ sơ và xác nhận đồng ý",LookupRetryApproved:"Duyệt tra lại",LookupDocumentAdded:"Lưu ảnh",LookupDocumentOpened:"Xem/tải ảnh",LookupBatchPrepared:"Gom lô chờ gửi",LookupBatchDownloaded:"Tải lô",LookupBatchExported:"Xuất lô, khóa gửi trùng",LookupBatchReopenedSameCode:"Đối tác xác nhận chưa nhận, mở lại đúng mã",LookupUnsentBatchCancelled:"Hủy lô chưa gửi",LookupSentConfirmed:"Xác nhận đã gửi",LookupResultRecorded:"Lưu kết quả",LookupFinanceReconciled:"Ghi đối soát phí",LookupCompleted:"Hoàn tất",LookupOldServiceReviewed:"Đối chiếu dịch vụ cũ",LookupDraftCancelled:"Hủy hồ sơ nháp"}
const kindLabel:Record<string,string>={Front:'CCCD mặt trước',Back:'CCCD mặt sau',Result:'Ảnh kết quả'}
const code=(id:number)=>'TC-'+String(id).padStart(6,'0')
const batchCode=(id:number)=>'LO-TC-'+String(id).padStart(6,'0')
const money=(x:number|null)=>x===null?'Chưa chốt':x.toLocaleString('vi-VN')+' đ'
const formatHistory=(detail:string)=>{try{const x=JSON.parse(detail);return 'Thu '+money(x.CustomerReceived??0)+' · Hoàn '+money(x.CustomerRefunded??0)+' · Đối tác '+money(x.PartnerPaid??0)}catch{return ''}}
const amount=(x:string)=>x.trim()===''?null:Number(x)
const safeErr=(e:unknown)=>e instanceof Error?e.message:'Không thực hiện được. Thử tải lại.'
const no = ():AbortSignal=>new AbortController().signal

// Re-encode locally to JPEG. Removes source EXIF; never send original to a third-party OCR service.
export async function jpeg(file:File,quarterTurns=0,upscaleForOcr=false):Promise<string>{
  if(!Number.isInteger(quarterTurns)||quarterTurns<0||quarterTurns>3)throw Error('Hướng ảnh không hợp lệ.')
  if(file.size>20*1024*1024||!file.type.startsWith('image/'))throw Error('Chọn ảnh tối đa 20 MB.')
  const bitmap=await createImageBitmap(file)
  try{
    const scale=Math.min(upscaleForOcr?2:1,2000/Math.max(bitmap.width,bitmap.height),Math.sqrt(3500000/(bitmap.width*bitmap.height)))
    const canvas=document.createElement('canvas');const w=Math.max(1,Math.floor(bitmap.width*scale)),h=Math.max(1,Math.floor(bitmap.height*scale));canvas.width=quarterTurns%2?h:w;canvas.height=quarterTurns%2?w:h
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('Không đọc được hình ảnh.')
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);if(quarterTurns){ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(quarterTurns*Math.PI/2);ctx.drawImage(bitmap,-w/2,-h/2,w,h)}else ctx.drawImage(bitmap,0,0,w,h)
    for(const quality of [.86,.76,.64,.52,.4]){
      const result=canvas.toDataURL('image/jpeg',quality).split(',')[1]??''
      if(result.length>0&&result.length<=900000)return result
    }
    throw Error('Ảnh sau khi nén vẫn quá lớn. Hãy chụp lại rõ nét, gọn hơn.')
  }finally{bitmap.close()}
}

export function LicenseLookupRegister({host,contactId}:{host:Host;contactId?:number}){
  const admin=host.role==='Admin'
  const [status,setStatus]=useState(''),[query,setQuery]=useState(''),[page,setPage]=useState(1),[view,setView]=useState<ListPayload|null>(null)
  const [batches,setBatches]=useState<Batch[]>([]),[mode,setMode]=useState<'rows'|'batches'>('rows')
  const [handoff,setHandoff]=useState<{batch:Batch;mode:'sent'|'not-received'}|null>(null),[evidence,setEvidence]=useState('')
  const [selected,setSelected]=useState<number[]>([]),[partner,setPartner]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('')
  const [detailId,setDetailId]=useState<number|null>(null),[form,setForm]=useState(false),[retry,setRetry]=useState<LookupDetail|null>(null)
  const batchRequest=useRef<{id:string;signature:string}|null>(null)
  const load=async()=>{
    const params=new URLSearchParams({page:String(page)});if(contactId)params.set('contactId',String(contactId));if(status)params.set('status',status);if(query.trim())params.set('q',query.trim())
    const result=await call<ListPayload>(host,no(),'/license-lookups?'+params)
    setView(result)
    setSelected(old=>old.filter(id=>result.rows.some(x=>x.id===id&&x.state==='Ready')))
    if(admin) setBatches(await call<Batch[]>(host,no(),'/license-lookups/batches'))
  }
  useEffect(()=>{setError('');load().catch(e=>setError(safeErr(e)))},[contactId,status,page,query])
  async function process(action:()=>Promise<void>){setBusy(true);setError('');setMessage('');try{await action();await load()}catch(e){setError(safeErr(e))}finally{setBusy(false)}}
  const createBatch=async()=>{
    if(!selected.length||!partner.trim())return setError('Chọn hồ sơ Chờ gửi và nhập đối tác.')
    if(!await confirmDialog('Gom các hồ sơ đã chọn thành lô riêng? Chỉ xác nhận Đã gửi sau khi gửi đối tác thực tế.'))return
    const signature=JSON.stringify([partner.trim(),[...selected].sort((a,b)=>a-b)])
    if(batchRequest.current?.signature!==signature)batchRequest.current={signature,id:crypto.randomUUID()}
    await process(async()=>{
      const r=await call<{id:number}>(host,no(),'/license-lookups/batches','POST',{operationId:batchRequest.current!.id,ids:selected,partner})
      setMessage('Đã gom '+batchCode(r.id)+'. Chưa gửi đối tác.');setSelected([]);setPartner('');setMode('batches');batchRequest.current=null
    })
  }
  function editHandoff(batch:Batch,mode:'sent'|'not-received'){setEvidence('');setHandoff({batch,mode})}
  async function exportBatch(b:Batch){
    if(!await confirmDialog("Xuất ZIP chứa ảnh CCCD riêng tư cho đúng đối tác. Lô sẽ khóa xuất lại và hủy ngay cả khi tải thất bại. Chỉ mở lại khi đối tác đã kiểm tra mã lô và xác nhận chưa nhận."))return
    await process(async()=>{
      const res=await fetch('/api/license-lookups/batches/'+b.id+'/download',{method:'POST',cache:'no-store',credentials:'same-origin',redirect:'error',headers:{'X-CSRF-TOKEN':host.csrf}})
      if(!res.ok){const err=await res.json().catch(()=>null);throw Error(err?.error??'Không xuất được. Kiểm tra trạng thái lô trước khi thử lại.')}
      if(!res.headers.get('Content-Type')?.startsWith('application/zip'))throw Error('Không nhận được ZIP. Đối chiếu trạng thái lô.')
      const blob=await res.blob(),url=URL.createObjectURL(blob),a=document.createElement('a')
      try{a.href=url;a.download='LO-TC-'+String(b.id).padStart(6,'0')+'.zip';document.body.append(a);a.click();a.remove()}finally{window.setTimeout(()=>URL.revokeObjectURL(url),30000)}
      setMessage('Lô đã xuất và chờ đối chiếu. Dùng nguyên mã '+batchCode(b.id)+' khi gửi; không gửi lại nếu chưa xác minh.')
    })
    // On interrupted response, still reload to show the durable hold.
    await load().catch(()=>{})
  }
  return <section className="dk-box lookup-register" aria-label="Sổ tra cứu GPLX">
    <header className="dk-head"><div><h2>Sổ tra cứu GPLX</h2><p className="dk-hint">CCCD mã hóa; mỗi lượt có mã riêng. Không tự gửi đối tác hay tạo giao dịch học phí.</p></div><button className="primary" onClick={()=>{setRetry(null);setForm(true)}} disabled={busy}>+ Hồ sơ tra cứu</button></header>
    {error&&<p role="alert" className="dk-status warn">{error}</p>}{message&&<p role="status" className="dk-confirm">{message}</p>}
    <div className="g2-row">
      <button className={mode==='rows'?'primary':''} onClick={()=>setMode('rows')}>Hồ sơ</button>
      {admin&&<button className={mode==='batches'?'primary':''} onClick={()=>setMode('batches')}>Lô gửi đối tác</button>}
      <button disabled={busy} onClick={()=>process(async()=>{})}>Làm mới</button>
    </div>
    {mode==='rows'?<>
      <div className="g2-row">{['',...Object.keys(labels)].map(s=><button key={s||'all'} aria-pressed={status===s} className={status===s?'primary':''} onClick={()=>{setStatus(s);setPage(1);setSelected([])}}>{s?labels[s]:'Tất cả'} ({s?view?.stats.find(x=>x.state===s)?.count??0:view?.stats.reduce((n,x)=>n+x.count,0)??0})</button>)}</div>
      <label>Tìm theo mã tra cứu hoặc tên khách<input value={query} onChange={e=>{setQuery(e.target.value);setPage(1);setSelected([])}} placeholder="TC-000001 hoặc tên"/></label>
      {admin&&<div className="g2-row"><label>Đối tác cho lô mới<input value={partner} maxLength={120} onChange={e=>setPartner(e.target.value)}/></label><button disabled={busy||!selected.length} onClick={createBatch}>Gom lô ({selected.length}/20)</button></div>}
      <div className="g2-scroll lookup-table"><table className="dk-table"><thead><tr>{admin&&<th>Chọn</th>}<th>Mã</th><th>Khách / CCCD</th><th>Phạm vi</th><th>Trạng thái</th><th>Lô / thời gian</th><th>{admin?"Phí khách / đối tác":"Phí khách"}</th><th>Hoàn phí</th></tr></thead><tbody>
      {view?.rows.map(r=><tr key={r.id}>{admin&&<td><input aria-label={'Chọn '+code(r.id)} type="checkbox" disabled={r.state!=='Ready'||busy} checked={selected.includes(r.id)} onChange={e=>setSelected(old=>e.target.checked?[...old,r.id].slice(0,20):old.filter(x=>x!==r.id))}/></td>}
      <td><button onClick={()=>setDetailId(r.id)}>{code(r.id)}</button>{r.attempt>1&&<small> · lượt {r.attempt}</small>}</td><td><button onClick={()=>host.go('contacts/'+r.contactId)}>{r.name}</button> · ••••••••{r.last4}</td><td>{r.scope}</td><td>{labels[r.state]??r.state}</td><td>{r.batchId?batchCode(r.batchId):'—'}{r.sentAt?' · '+host.date(r.sentAt):''}</td><td>{money(r.customerFee)}{admin?" / "+money(r.partnerFee):""}</td><td>{r.resultKind==='NotFound'&&r.refundIfNotFound?money(r.customerReceived-r.customerRefunded):'—'}</td></tr>)}
      </tbody></table></div>
      {view?.rows.length===0&&<p>Không có hồ sơ phù hợp.</p>}
      <div className="g2-row"><button disabled={page===1} onClick={()=>setPage(p=>p-1)}>Trước</button><span>Trang {page} · {view?.total??0} hồ sơ</span><button disabled={!view||page*view.size>=view.total} onClick={()=>setPage(p=>p+1)}>Sau</button></div>
    </>:<div className="g2-scroll lookup-table"><table className="dk-table"><thead><tr><th>Lô</th><th>Đối tác</th><th>Đã trả</th><th>Phí khách / đối tác</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>{batches.map(b=><tr key={b.id}><td>{batchCode(b.id)} · {host.date(b.createdAt)}</td><td>{b.partner}</td><td>{b.returned}/{b.count}</td><td>{b.cancelledAt?"—":money(b.customerFee)+" / "+money(b.partnerFee)}</td><td>{b.cancelledAt?'Đã hủy trước khi gửi':b.sentAt?'Đã gửi '+host.date(b.sentAt):b.awaitingConfirmation?'Đã xuất / chờ đối chiếu':'Chờ xuất'}{b.receipt&&<p>Tham chiếu: {b.receipt}</p>}</td><td>{!b.sentAt&&!b.cancelledAt&&<>{b.awaitingConfirmation?<><button disabled={busy} onClick={()=>editHandoff(b,'sent')}>Xác nhận đã gửi</button> <button disabled={busy} onClick={()=>editHandoff(b,'not-received')}>Đối tác xác nhận chưa nhận</button></>:<><button disabled={busy} onClick={()=>exportBatch(b)}>{b.exportCount>0?'Xuất lại đúng mã lô':'Xuất ZIP và khóa lô'}</button>{b.exportCount===0&&<button disabled={busy} onClick={async()=>{if(await confirmDialog('Chỉ hủy lô chưa từng xuất. Các hồ sơ trở lại Chờ gửi.'))await process(async()=>{await call(host,no(),'/license-lookups/batches/'+b.id+'/cancel','POST',{});setMessage('Đã hủy lô chưa xuất.')})}}>Hủy lô chưa xuất</button>}</>}</>}</td></tr>)}</tbody></table></div>}
    {handoff&&<Modal title={handoff.mode==='sent'?'Xác nhận đã gửi '+batchCode(handoff.batch.id):'Đối chiếu chưa nhận '+batchCode(handoff.batch.id)} close={()=>setHandoff(null)} busy={busy}>
      <p>{handoff.mode==='sent'?'Chỉ xác nhận khi đã thực sự gửi đúng mã lô; nhập tham chiếu tối thiểu của lần bàn giao.':'Chỉ mở lại khi đối tác đã kiểm tra chính mã lô này và xác nhận chưa nhận. Không tạo lô khác.'}</p>
      <label>Tham chiếu bàn giao / xác minh (không nhập CCCD)<textarea maxLength={250} value={evidence} onChange={e=>setEvidence(e.target.value)}/></label>
      <button disabled={busy||!evidence.trim()} onClick={()=>process(async()=>{await call(host,no(),'/license-lookups/batches/'+handoff.batch.id+'/'+handoff.mode,'POST',{evidence});setMessage(handoff.mode==='sent'?'Đã ghi nhận bàn giao.':'Đã mở lại đúng mã lô, không phát sinh yêu cầu mới.');setHandoff(null)})}>Xác nhận</button>
    </Modal>}
    {form&&<LookupCreatePanel host={host} contactId={retry?.contactId??contactId} retry={retry} close={()=>{setForm(false);setRetry(null)}} saved={async(id,duplicate)=>{setForm(false);setRetry(null);setDetailId(id);setMessage(duplicate?'Đã có yêu cầu tra cứu. Mở hồ sơ cũ, không tạo mới.':'Đã tạo hồ sơ. Kiểm tra trạng thái và đủ hai ảnh trước khi gửi.');await load()}}/>}
    {detailId!==null&&<LookupDetailPanel key={detailId} host={host} id={detailId} close={()=>setDetailId(null)} changed={()=>load()} retry={r=>{setDetailId(null);setRetry(r);setForm(true)}}/>}
  </section>
}
function Modal({title,close,children,busy=false}:{title:string;close:()=>void;children:React.ReactNode;busy?:boolean}){
  const ref=useRef<HTMLDialogElement>(null);useEffect(()=>{ref.current?.showModal()},[])
  return <dialog ref={ref} aria-label={title} className="g2-dialog" onCancel={e=>{e.preventDefault();if(!busy)close()}}><header className="dk-head"><h2>{title}</h2><button disabled={busy} onClick={close}>Đóng</button></header>{children}</dialog>
}
export function LookupCreatePanel({host,contactId,retry,close,saved,sharedFiles,previewOnly=false}:{host:Host;contactId?:number;retry:LookupDetail|null;close:()=>void;saved:(id:number,duplicate:boolean)=>Promise<void>;sharedFiles?:{front?:File;back?:File;frontQr?:QrIdentity[];backQr?:QrIdentity[];frontOcr?:string};previewOnly?:boolean}){
  const [v,setV]=useState<FormValue>({contactId:contactId??0,cccd:'',scope:retry?.scope??'Toàn bộ GPLX',confirmed:false,consent:false,customerFee:'',partnerFee:'',refundIfNotFound:true,retryId:retry?.id,retryReason:'',legacyReviewed:false})
  const [contacts,setContacts]=useState<Contact[]>([]),[search,setSearch]=useState(''),[front,setFront]=useState(''),[back,setBack]=useState('')
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[ocr,setOcr]=useState(''),[candidates,setCandidates]=useState<string[]>([])
  const [legacyCount,setLegacyCount]=useState(0)
  const qrFront=useRef<QrIdentity[]>([]),qrBack=useRef<QrIdentity[]>([])
  const [qrConflict,setQrConflict]=useState(false),[qrNumbers,setQrNumbers]=useState<string[]>([])
  const [qrDetails,setQrDetails]=useState<QrIdentity[]>([])
  const qrMismatch=qrNumbers.length>0&&!qrNumbers.includes(v.cccd)
  const qrDetail=!qrConflict&&!qrMismatch&&!busy?qrDetails.find(q=>q.cccd===v.cccd):undefined
  useEffect(()=>{setLegacyCount(0);if(v.contactId&&!previewOnly)call<{count:number}>(host,no(),'/license-lookups/legacy-check?contactId='+v.contactId).then(r=>setLegacyCount(r.count)).catch(()=>{})},[v.contactId])
  const update=<K extends keyof FormValue>(k:K,s:FormValue[K])=>setV(old=>({...old,[k]:s}))
  async function searchContacts(){try{const r=await call<{rows:Contact[]}>(host,no(),'/contacts?q='+encodeURIComponent(search));setContacts(r.rows)}catch(e){setError(safeErr(e))}}
  async function filePicked(file:File|undefined,kind:'Front'|'Back',knownQr?:QrIdentity[],knownOcr?:string){
    if(!file)return;setError('');setBusy(true)
    try{
      const data=await jpeg(file)
      setV(old=>({...old,confirmed:false,cccd:kind==='Front'&&sharedFiles?.frontOcr&&!knownOcr&&old.cccd===sharedFiles.frontOcr?'':old.cccd}))
      if(kind==='Front'){setFront(data);qrFront.current=[];setCandidates([])}
      else {setBack(data);qrBack.current=[]}
      setQrDetails([]);setOcr('Đang quét mã QR trên thiết bị…')
      let found:QrIdentity[]=[]
      try{found=knownQr??await scanCccdQr(file)}catch{/* Invalid/unsupported QR still allows OCR or manual entry. */}
      if(kind==='Front')qrFront.current=found;else qrBack.current=found
      const frontIds=new Set(qrFront.current.map(x=>x.cccd)),backIds=new Set(qrBack.current.map(x=>x.cccd))
      const idConflict=frontIds.size>0&&backIds.size>0&&![...frontIds].some(x=>backIds.has(x))
      const qr=[...qrFront.current,...qrBack.current].filter(q=>!frontIds.size||!backIds.size||(frontIds.has(q.cccd)&&backIds.has(q.cccd)))
      const merged=combineQrResults(qr),conflict=idConflict||merged.conflict
      setQrConflict(conflict)
      if(conflict){setQrNumbers([]);setCandidates([]);setOcr('Thông tin QR giữa các ảnh không khớp. Chọn lại ảnh đúng của cùng một người trước khi lưu.');return}
      setQrDetails(merged.rows)
      const ids=merged.rows.map(q=>q.cccd)
      setQrNumbers(ids)
      if(ids.length){
        setCandidates(ids)
        if(ids.length===1){
          setV(old=>({...old,cccd:!old.cccd||old.cccd===ids[0]?ids[0]!:old.cccd,confirmed:false}))
          setOcr('Đã đọc QR cục bộ. Đối chiếu bảng kết quả với thẻ gốc.')
        }else setOcr('Có nhiều mã định danh QR. Chọn đúng số và đối chiếu trực tiếp trên thẻ trước khi lưu.')
        return
      }
      if(kind==='Front'){
        if(sharedFiles){if(knownOcr&&/^[0-9]{12}$/.test(knownOcr)){setCandidates([knownOcr]);setV(old=>({...old,cccd:knownOcr,confirmed:false}));setOcr('Số CCCD gợi ý từ OCR nội bộ. Đối chiếu trực tiếp trên ảnh trước khi lưu.')}else setOcr('Không đọc được QR. Nhập số CCCD thủ công hoặc quay lại Bridge dùng OCR nội bộ có xác nhận.');return}
        setOcr('Không đọc được QR. Đang OCR trên máy chủ nội bộ…')
        try{
          const result=await call<{available:boolean;candidates:string[];suggestedName?:string}>(host,no(),'/license-lookups/ocr','POST',{image:data})
          setCandidates(result.candidates);setOcr((result.available?result.candidates.length?'OCR dự phòng: chọn số nhận diện và đối chiếu trên ảnh.':'Không đọc chắc chắn số CCCD; nhập thủ công.':'OCR chưa sẵn sàng; nhập thủ công.')+(result.suggestedName?' Họ tên gợi ý: '+result.suggestedName+' (đối chiếu thủ công).':''))
          if(result.candidates.length===1)setV(old=>({...old,cccd:!old.cccd||old.cccd===result.candidates[0]?result.candidates[0]!:old.cccd,confirmed:false}))
        }catch{setOcr('OCR không thành công. Vui lòng nhập số CCCD thủ công.')}
      }else setOcr('Không có QR hợp lệ ở mặt sau. Đối chiếu số đã nhận diện từ mặt trước hoặc nhập thủ công.')
    }catch(e){setError(safeErr(e))}finally{setBusy(false)}
  }
  // The user explicitly chose which shared file is each side before opening this form.
  // Keep scans local; do not automatically send photos to OCR.
  const receivedShare=useRef(false)
  useEffect(()=>{
    if(!sharedFiles||receivedShare.current)return
    receivedShare.current=true
    void (async()=>{await filePicked(sharedFiles.front,'Front',sharedFiles.frontQr,sharedFiles.frontOcr);await filePicked(sharedFiles.back,'Back',sharedFiles.backQr)})()
  },[])
  async function submit(){
    if(previewOnly)return
    if(qrConflict||qrMismatch){setError('Số CCCD không khớp QR trên ảnh. Vui lòng kiểm tra đúng thẻ trước khi lưu.');return}
    if(!v.contactId||!/^[0-9]{12}$/.test(v.cccd)||!v.confirmed||!v.consent){setError('Chọn khách, xác nhận đúng CCCD và sự đồng ý.');return}
    setBusy(true);setError('')
    try{
      const r=await call<{id:number;duplicate:boolean}>(host,no(),'/license-lookups','POST',{...v,customerFee:amount(v.customerFee),partnerFee:host.role==='Admin'?amount(v.partnerFee):null})
      if(!r.duplicate&&(front||back)){
        try{
          let d=await call<LookupDetail>(host,no(),'/license-lookups/'+r.id)
          for(const [kind,image] of [['Front',front],['Back',back]]as const)if(image){
            const up=await call<{version:string}>(host,no(),'/license-lookups/'+r.id+'/documents','POST',{version:d.version,kind,image})
            d={...d,version:up.version}
          }
        }catch{await saved(r.id,false);return}
      }
      await saved(r.id,r.duplicate)
    }catch(e){setError(safeErr(e))}finally{setBusy(false)}
  }
  return <Modal title={retry?'Tra lại '+code(retry.id):'Nhận hồ sơ tra cứu'} close={close} busy={busy}>
    {error&&<p role="alert" className="dk-status warn">{error}</p>}
    {previewOnly?<p className="dk-status warn">Chế độ kiểm thử: chỉ xem QR và ảnh giả, không lưu dữ liệu.</p>:!contactId?<><div className="g2-row"><label>Tìm người đã có trong Khách<input value={search} onChange={e=>setSearch(e.target.value)}/></label><button disabled={busy} onClick={searchContacts}>Tìm</button></div><label>Chọn Khách<select value={v.contactId||''} onChange={e=>{update('contactId',Number(e.target.value));update('legacyReviewed',false)}}><option value="">Chọn hồ sơ</option>{contacts.map(c=><option key={c.id} value={c.id}>#{c.id} {c.name}</option>)}</select></label></>:<p>Mã Khách #{contactId}</p>}
    {legacyCount>0&&<p role="status" className="dk-status warn">Khách có {legacyCount} ghi danh/dịch vụ tra cứu cũ; kiểm tra kết quả cũ trước khi phát sinh phí mới.</p>}
    {legacyCount>0&&<label><input type="checkbox" checked={v.legacyReviewed} onChange={e=>update('legacyReviewed',e.target.checked)}/> Đã đối chiếu lịch sử và xác nhận cần tra cứu mới.</label>}
    <label>Ảnh CCCD mặt trước<input type="file" accept="image/*" disabled={busy} onChange={e=>filePicked(e.target.files?.[0],'Front')}/></label>
    <div className={qrDetail?"lookup-qr-layout has-result":"lookup-qr-layout"}><div className="lookup-qr-images">
      {front&&<figure><img className="lookup-preview" src={"data:image/jpeg;base64,"+front} alt="Ảnh mặt trước đã chọn"/><figcaption>Đối chiếu số CCCD trên ảnh.</figcaption></figure>}{ocr&&<p role={qrConflict?'alert':'status'}>{ocr}</p>}{!qrConflict&&qrMismatch&&<p role="alert" className="dk-status warn">Số đang nhập không khớp QR. Chọn số nhận diện hoặc nhập đúng số trên mã QR trước khi lưu.</p>}
    {candidates.length>0&&<div className="g2-row">{candidates.map(n=><button aria-label={'Chọn số nhận diện kết thúc '+n.slice(-4)} key={n} disabled={busy||qrConflict} onClick={()=>setV(old=>({...old,cccd:n,confirmed:false}))}>{'Chọn ••••••••'+n.slice(-4)}</button>)}</div>}
    <label>Ảnh CCCD mặt sau<input type="file" accept="image/*" disabled={busy} onChange={e=>filePicked(e.target.files?.[0],'Back')}/></label>{back&&<figure><img className="lookup-preview" src={"data:image/jpeg;base64,"+back} alt="Ảnh mặt sau đã chọn"/></figure>}
      </div>
    {qrDetail&&<section className="lookup-qr-card" aria-label="Kết quả quét QR CCCD">
      <h3>Kết quả quét QR CCCD</h3>
      <dl>
        {([['Số CCCD',qrDetail.cccd],['Số CMND',qrDetail.oldId],['Họ và tên',qrDetail.name],['Giới tính',qrDetail.gender],['Ngày sinh',qrDetail.birthDate],['Nơi thường trú',qrDetail.address],['Ngày cấp CCCD',qrDetail.issueDate]] as const).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'Không có trong QR'}</dd></div>)}
      </dl>
      <p className="dk-hint">Dữ liệu đọc từ QR, chưa xác minh danh tính. Chỉ hiển thị trong form đang mở; không lưu thêm các trường này vào hệ thống.</p>
    </section>}</div>
    <label>Số CCCD (12 số, đối chiếu ảnh)<input value={v.cccd} maxLength={12} inputMode="numeric" autoComplete="off" onChange={e=>{update('cccd',e.target.value);update('confirmed',false)}}/></label>
    <label>Phạm vi<select value={v.scope} onChange={e=>update('scope',e.target.value)}>{['Toàn bộ GPLX','Xe máy','Ô tô'].map(s=><option key={s}>{s}</option>)}</select></label>
    <label><input type="checkbox" checked={v.confirmed} onChange={e=>update('confirmed',e.target.checked)}/> Tôi đã đối chiếu CCCD chính xác và đúng người.</label>
    <label><input type="checkbox" checked={v.consent} onChange={e=>update('consent',e.target.checked)}/> Khách đồng ý dùng hai mặt CCCD cho việc tra cứu GPLX.</label>
    <div className="g2-row"><label>Phí thu khách (đ)<input type="number" min={0} value={v.customerFee} onChange={e=>update('customerFee',e.target.value)}/></label>{host.role==='Admin'&&<label>Giá gốc đối tác (đ)<input type="number" min={0} value={v.partnerFee} onChange={e=>update('partnerFee',e.target.value)}/></label>}</div>
    <label><input type="checkbox" checked={v.refundIfNotFound} onChange={e=>update('refundIfNotFound',e.target.checked)}/> Hoàn lại tiền đã thu nếu không tìm thấy theo thỏa thuận.</label>
    {retry&&<label>Lý do tra lại và chấp nhận phát sinh phí<textarea value={v.retryReason} onChange={e=>update('retryReason',e.target.value)}/></label>}
    <button className="primary" disabled={previewOnly||busy||qrConflict||qrMismatch} onClick={submit}>Kiểm tra trùng và lưu</button>
  </Modal>
}
export function LookupDetailPanel({host,id,close,changed,retry,sharedResult,sharedResultFile}:{host:Host;id:number;close:()=>void;changed:()=>Promise<void>;retry:(r:LookupDetail)=>void;sharedResult?:string;sharedResultFile?:File}){
  const admin=host.role==='Admin';const [d,setD]=useState<LookupDetail|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const [result,setResult]=useState(sharedResult?.slice(0,3000)??''),[resultKind,setResultKind]=useState(sharedResult!==undefined?'':'Found'),[cancelReason,setCancelReason]=useState('')
  const [fin,setFin]=useState({customerFee:'',partnerFee:'',customerReceived:'0',customerRefunded:'0',partnerPaid:'0',refundIfNotFound:true})
  const load=async()=>{const row=await call<LookupDetail>(host,no(),'/license-lookups/'+id);setD(row);setFin({customerFee:row.customerFee?.toString()??'',partnerFee:row.partnerFee?.toString()??'',customerReceived:String(row.customerReceived),customerRefunded:String(row.customerRefunded),partnerPaid:String(row.partnerPaid),refundIfNotFound:row.refundIfNotFound})}
  useEffect(()=>{load().catch(e=>setError(safeErr(e)))},[id])
  async function action(path:string,body:unknown){
    setBusy(true);setError('');try{await call(host,no(),'/license-lookups/'+id+path,'POST',body);await load();await changed()}catch(e){setError(safeErr(e))}finally{setBusy(false)}
  }
  async function upload(kind:string,file:File|undefined){if(!d||!file)return;setBusy(true);setError('');try{const image=await jpeg(file);await action('/documents',{kind,image,version:d.version})}catch(e){setError(safeErr(e));setBusy(false)}}
  const canUpload=d?.state==='Draft'||d?.state==='Ready'
  return <Modal title={'Hồ sơ '+code(id)} close={close} busy={busy}>{error&&<p role="alert" className="dk-status warn">{error}</p>}{!d?<p>Đang tải hồ sơ…</p>:<>
    <p><strong>{d.name}</strong> · CCCD ••••••••{d.last4} · {d.scope}</p><p>{labels[d.state]} · lượt {d.attempt} {d.batchId?' · '+batchCode(d.batchId):''}</p>
    {d.sentAt&&<p>Gửi: {host.date(d.sentAt)}</p>}{d.resultAt&&<p>Nhận kết quả: {host.date(d.resultAt)} · {labels[d.resultKind]}</p>}
    {d.previousId&&<p>Tra lại từ {code(d.previousId)}: {d.retryReason}</p>}
    <h3>Ảnh đã lưu riêng tư</h3>{d.docs.map(x=><p key={x.id}><a href={'/api/license-lookups/'+id+'/documents/'+x.id} download>{kindLabel[x.kind]} · {host.date(x.createdAt)}</a></p>)}
    {canUpload&&<>{['Front','Back'].map(k=><label key={k}>{kindLabel[k]}<input type="file" disabled={busy} accept="image/*" onChange={e=>upload(k,e.target.files?.[0])}/></label>)}</>}
    {admin&&sharedResultFile&&['Sent','Found','NotFound'].includes(d.state)&&<p><button disabled={busy} onClick={async()=>{if(await confirmDialog('Xác nhận ảnh này là kết quả của đúng hồ sơ tra cứu đang mở?'))await upload('Result',sharedResultFile)}}>Lưu ảnh kết quả đã chọn từ Zalo</button></p>}
    {admin&&['Sent','Found','NotFound'].includes(d.state)&&<label>Ảnh kết quả đối tác<input type="file" disabled={busy} accept="image/*" onChange={e=>upload('Result',e.target.files?.[0])}/></label>}
    {d.result&&<section><h3>{d.state==="Cancelled"?"Lý do hủy":"Kết quả tra cứu"}</h3><p>{d.result}</p></section>}
    {admin&&d.state==='Sent'&&<section><h3>Ghi nhận kết quả</h3><select value={resultKind} onChange={e=>setResultKind(e.target.value)}>{sharedResult!==undefined&&<option value="">Chọn kết quả sau đối chiếu</option>}<option value="Found">Có kết quả</option><option value="NotFound">Không tìm thấy</option></select><label>Thông tin đối tác trả về<textarea value={result} maxLength={3000} onChange={e=>setResult(e.target.value)}/></label><button disabled={busy||!result.trim()||!resultKind} onClick={()=>action('/result',{version:d.version,kind:resultKind,result})}>Lưu kết quả</button></section>}
    <section><h3>Đối soát phí riêng của lượt tra cứu</h3><p className="dk-hint">Chỉ ghi tổng tiền thực tế đã đối soát, không hạch toán thêm vào sổ Tài chính.</p>
    <p>Thu {money(d.customerReceived)} · Hoàn {money(d.customerRefunded)}{admin?" · Trả đối tác "+money(d.partnerPaid):""}</p>
    {d.resultKind==='NotFound'&&d.refundIfNotFound&&<p>Còn cần hoàn: {money(d.customerReceived-d.customerRefunded)}</p>}
    {admin&&!['Completed','Cancelled'].includes(d.state)&&<>
      {([['customerFee','Phí khách đã chốt'],['partnerFee','Giá gốc đối tác'],['customerReceived','Tổng khách đã trả'],['customerRefunded','Tổng đã hoàn khách'],['partnerPaid','Tổng đã trả đối tác']]as const).map(([k,l])=><label key={k}>{l}<input type="number" min={0} disabled={busy||(d.batchId!==null&&(k==='customerFee'||k==='partnerFee'))} value={fin[k]} onChange={e=>setFin(x=>({...x,[k]:e.target.value}))}/></label>)}
      <label><input type="checkbox" disabled={d.batchId!==null} checked={fin.refundIfNotFound} onChange={e=>setFin(x=>({...x,refundIfNotFound:e.target.checked}))}/> Hoàn nếu không tìm thấy.</label>
      <button disabled={busy} onClick={()=>action('/finance',{...fin,version:d.version,customerFee:amount(fin.customerFee),partnerFee:amount(fin.partnerFee),customerReceived:Number(fin.customerReceived),customerRefunded:Number(fin.customerRefunded),partnerPaid:Number(fin.partnerPaid)})}>Ghi nhận đối soát</button></>}
    </section>
    {admin&&canUpload&&d.batchId===null&&d.customerReceived===0&&d.partnerPaid===0&&<section><label>Lý do hủy hồ sơ nháp (nhập sai / không cần tra cứu)<textarea value={cancelReason} onChange={e=>setCancelReason(e.target.value)}/></label><button disabled={busy||!cancelReason.trim()} onClick={async()=>{if(await confirmDialog("Hủy hồ sơ chưa gửi và chưa thu phí? Hồ sơ cũ vẫn lưu, không gửi đối tác."))await action('/cancel-draft',{version:d.version,reason:cancelReason})}}>Hủy hồ sơ chưa gửi</button></section>}
    {admin&&['Found','NotFound'].includes(d.state)&&<button disabled={busy} onClick={()=>action('/complete',{version:d.version})}>Hoàn tất hồ sơ</button>}
    {admin&&sharedResult===undefined&&['Found','NotFound','Completed'].includes(d.state)&&<button disabled={busy} onClick={async()=>{if(await confirmDialog('Tra lại sẽ tạo lượt mới có khả năng phát sinh thêm phí. Chỉ tiếp tục khi thực sự cần.'))retry(d)}}>Yêu cầu tra lại</button>}
    <h3>Nhật ký xử lý</h3>{d.history.map((h,i)=><p key={i}>{host.date(h.at)} · {h.actor||'Hệ thống'} · {actionLabels[h.action]??h.action}{admin&&h.detail&&h.action==='LookupFinanceReconciled'?<small> · {formatHistory(h.detail)}</small>:null}</p>)}
  </>}</Modal>
}
