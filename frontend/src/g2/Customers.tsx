import { useState } from 'react'
import type { Host, Lead } from '../contract.ts'
import { List } from '../List.tsx'
import { Detail } from '../Detail.tsx'
import { Contacts, PersonActions } from './Daily.tsx'
import { Read } from './Ui.tsx'
import { Timeline } from './Care.tsx'
import type { Person } from './Intake.tsx'
import { LiveQuarantineReview } from './LiveQuarantine.tsx'
import { LicenseLookupRegister } from './LicenseLookup.tsx'
import { ZaloBridge } from './ZaloBridge.tsx'
import { confirmDialog } from '../confirmation.ts'

type Demand = { id:number; service:string; source:string; status:string; followUpAt:string|null }
type Enrollment = { id:number; service:string; status:string; createdAt:string }
type Overview = { contact:Person; quarantined?:boolean; leads:Demand[]; enrollments:Enrollment[]; tiktok?:{username:string;displayName:string;externalUserId:string} | null }

export function CustomerHome({ host, route }: { host:Host; route:'leads'|'contacts' }) {
  const allowed=host.role==='Admin'||host.role==='Advisor'
  const [tab,setTab] = useState<'normal'|'review'|'lookup'|'bridge'>(()=>allowed&&window.dkhlxPwaShareToken?'bridge':'normal')
  async function change(next:'normal'|'review'|'lookup'|'bridge',target?:'leads'|'contacts'){
    if(tab==='bridge'&&next!=='bridge'&&window.dkhlxBridgeDirty&&!await confirmDialog('Rời Zalo Bridge và bỏ nội dung nháp đang giữ trên thiết bị?'))return
    setTab(next)
    if(target&&route!==target)host.go(target)
  }
  return <>
    <div className="g2-row" role="group" aria-label="Khách">
      {host.menu.includes('leads') && <button aria-pressed={tab==='normal'&&route==='leads'} className={tab==='normal'&&route==='leads'?'primary':''} onClick={()=>void change('normal','leads')}>Bảng chăm sóc</button>}
      <button aria-pressed={tab==='normal'&&route==='contacts'} className={tab==='normal'&&route==='contacts'?'primary':''} onClick={()=>void change('normal','contacts')}>Danh sách người</button>
      {host.role==='Admin' && <button aria-pressed={tab==='review'} className={tab==='review'?'primary':''} onClick={()=>void change('review')}>Lead cách ly</button>}
      {allowed&&<button className={tab==='lookup'?'primary':''} aria-pressed={tab==='lookup'} onClick={()=>void change('lookup')}>Tra cứu GPLX</button>}
      {allowed&&<button className={tab==='bridge'?'primary':''} aria-pressed={tab==='bridge'} onClick={()=>void change('bridge')}>Zalo Bridge</button>}
    </div>
    {tab==='bridge'&&allowed ? <ZaloBridge host={host} openLookup={()=>setTab('lookup')}/> : tab==='lookup' ? <LicenseLookupRegister host={host}/> : tab==='review' ? <LiveQuarantineReview/> : route==='leads' ? <List host={host} /> : <Contacts id={0} />}
  </>
}

export function CustomerDemand({host,id}:{host:Host;id:number}) {
  // Resolve only via authorized exact Lead ID; no fuzzy linking.
  return <Read<Lead> path={'/leads/'+id}>{lead=>lead.contact?.id
    ? <CustomerPerson host={host} contactId={lead.contact.id} leadId={id} />
    : <><p role="alert">Chưa nối được hồ sơ người. Giữ mã nhu cầu #{id}.</p><Detail host={host} id={id}/></>}</Read>
}

export function CustomerPerson({host,contactId,leadId}:{host:Host;contactId:number;leadId?:number}) {
  const [emptyCare,setEmptyCare] = useState(false)
  const [lookup,setLookup] = useState(false)
  return <Read<Overview> path={'/contacts/'+contactId+'/overview'}>{d=>{
    const selected = leadId ? d.leads.find(x=>x.id===leadId) : undefined
    const care = !!leadId || emptyCare
    const choices = [...d.leads].sort((a,b)=>Number(['Converted','Lost'].includes(a.status))-Number(['Converted','Lost'].includes(b.status)) || b.id-a.id)
    const first=choices[0]
    const student = d.enrollments.length > 0
    return <>
      <header className="dk-head"><button onClick={()=>host.go(leadId?'leads':'contacts')}>← Danh sách</button><span className="dk-hint">Mã người #{contactId}</span></header>
      <div className="dk-record"><div><h2>{d.contact.name}</h2>
        <p>{d.contact.phone || 'Chưa có số'} · {d.contact.area || 'Chưa có khu vực'}</p>
        <p>{d.leads.length} nhu cầu · {d.enrollments.length} ghi danh trong phạm vi được xem</p>
        {d.tiktok && <p>TikTok: @{d.tiktok.username} · {d.tiktok.displayName} · ID {d.tiktok.externalUserId}</p>}
      </div><PersonActions person={d.contact}/></div>
      {d.quarantined && <p role="status" className="dk-status warn">Có bản ghi LIVE cách ly chưa xác minh. Lịch sử được giữ riêng; không tự chuyển thành nhu cầu chăm sóc.</p>}
      <div className="g2-row" role="group" aria-label="Hồ sơ Khách">
        <button className={care?'primary':''} aria-pressed={care} onClick={()=>{setLookup(false);if(!care)(first ? host.open(first.id) : setEmptyCare(true))}}>Nhu cầu &amp; chăm sóc</button>
        <button className={!care?'primary':''} aria-pressed={!care} onClick={()=>{setLookup(false);if(leadId)host.go('contacts/'+contactId);else setEmptyCare(false)}}>Thông tin</button>
        {(host.role==='Admin'||host.role==='Advisor')&&<button className={lookup?'primary':''} aria-pressed={lookup} onClick={()=>setLookup(true)}>Tra cứu GPLX</button>}
        {student && <button onClick={()=>host.menu.includes('hoc-vien')?host.go('hoc-vien/'+contactId):host.go('students/'+d.enrollments[0]!.id)}>Học viên ({d.enrollments.length} ghi danh) →</button>}
      </div>
      {lookup?<LicenseLookupRegister host={host} contactId={contactId}/>:care ? <>
        {choices.length ? <section className="dk-box"><h3>Nhu cầu riêng ({choices.length})</h3>
          <div className="g2-row" role="group" aria-label="Chọn nhu cầu">
            {choices.map(r=><button key={r.id} aria-pressed={r.id===leadId} className={r.id===leadId?'primary':''} onClick={()=>host.open(r.id)}>
              #{r.id} · {r.service || 'Chưa rõ nhu cầu'} · {host.label(r.status)}{r.followUpAt ? ' · Hẹn '+host.date(r.followUpAt) : ''}
            </button>)}
          </div></section> : <p className="dk-hint">Chưa có nhu cầu được nối trong phạm vi.</p>}
        {leadId && selected ? <Detail host={host} id={leadId} embedded/> : leadId ? <p role="alert">Nhu cầu #{leadId} chưa nối được trong phạm vi truy cập. Không tự gộp.</p> : null}
        {host.menu.includes('leads') && (host.role==='Admin'||d.leads.length>0) && <Timeline id={contactId} scope="contacts"/>}
      </> : <>
        <section className="dk-box"><h3>Thông tin người</h3><dl>
          <dt>Điện thoại</dt><dd>{d.contact.phone||'—'}</dd><dt>Khu vực</dt><dd>{d.contact.area||'—'}</dd>
          {d.contact.email && <><dt>Email</dt><dd>{d.contact.email}</dd></>}
          <dt>Đồng ý chia sẻ</dt><dd>{d.contact.consentAt ? host.date(d.contact.consentAt) : 'Chưa ghi nhận'}</dd>
        </dl></section>
        {host.menu.includes('leads') && <section className="dk-box"><h3>Nhu cầu ({d.leads.length})</h3>
          {choices.length ? choices.map(r=><p key={r.id}><button onClick={()=>host.open(r.id)}>#{r.id} · {r.service||'Chưa rõ nhu cầu'} · {host.label(r.status)}</button>{r.followUpAt ? ' · Hẹn '+host.date(r.followUpAt):''}</p>) : <p>Chưa có nhu cầu được nối trong phạm vi.</p>}
        </section>}
        <section className="dk-box"><h3>Ghi danh ({d.enrollments.length})</h3>
          {d.enrollments.length ? d.enrollments.map(e=><p key={e.id}><button onClick={()=>host.go('students/'+e.id)}>#{e.id} · {e.service} · {host.label(e.status)}</button> · {host.date(e.createdAt)}</p>) : <p>Chưa có ghi danh trong phạm vi.</p>}</section>
      </>}
    </>
  }}</Read>
}
