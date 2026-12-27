import { useState } from 'react'
import { Read, useWork, Rows, Pager } from './Ui.tsx'

type Candidate = { id:number;contactId:number;externalUserId:string;createdAt:string;service:string;score:number;name:string;sessionId:number;trigger:string;reason:string }
type Page = {count:number;limit:number;remaining:number;deadline:string;status:'Expired'|'CapReached'|'Open';total:number;page:number;size:number;rows:Candidate[] }
export function LiveQuarantineReview() {
  const {host} = useWork()
  const [term,setTerm] = useState('')
  const [q,setQ] = useState('')
  const [page,setPage] = useState(1)
  if(host.role!=='Admin') return null
  const label = {Expired:'Đã hết 30 ngày',CapReached:'Đã đạt giới hạn',Open:'Đang tiếp nhận cách ly'}
  return <section className="dk-box">
    <h2>Lead cách ly (chưa xác minh)</h2>
    <p>Chỉ quản trị viên kiểm tra. Không phải nhu cầu đang chăm sóc, không tự chuyển sang Lead thường và không tự liên hệ. Mọi tương tác vẫn được lưu trong lịch sử LIVE.</p>
    <form className="g2-row" onSubmit={e=>{e.preventDefault();setQ(term.trim());setPage(1)}}>
      <label className="g2-fill">Tìm theo người, UID hoặc mã <input type="search" value={term} maxLength={100} onChange={e=>setTerm(e.target.value)}/></label>
      <button type="submit">Tìm</button>
    </form>
    <Read<Page> path={'/live/quarantine?page='+page+'&q='+encodeURIComponent(q)}>
      {d=><>
        <p role="status"><strong>{label[d.status]}</strong> · {d.count.toLocaleString('vi-VN')}/{d.limit.toLocaleString('vi-VN')} Lead cách ly · còn {d.remaining} · hạn {host.date(d.deadline)} (giờ Việt Nam)</p>
        <Rows rows={d.rows} cols={{
          'Mã cách ly':r=>r.id,
          'Người':r=><button onClick={()=>host.go('contacts/'+r.contactId)}>{r.name} · #{r.contactId}</button>,
          'TikTok ID':r=>r.externalUserId,
          'Nhu cầu nhận diện':r=>r.service||'Chưa rõ',
          'Điểm':r=>r.score,
          'Bình luận kích hoạt':r=>r.trigger,
          'Phiên':r=><button onClick={()=>host.go('live/'+r.sessionId)}>#{r.sessionId}</button>,
          'Ghi nhận':r=>host.date(r.createdAt),
        }}/>
        <Pager page={d.page} go={setPage} next={d.page*d.size<d.total}/>
      </>}
    </Read>
  </section>
}
