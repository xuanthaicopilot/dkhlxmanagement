import { useState } from 'react'
import type { Host } from '../contract.ts'
import { EnrollmentForm } from './EnrollmentForm.tsx'
import { StudentDetail, type StudentPanel } from './Detail.tsx'
import { Documents, ExamView, Ledger, ProgressView, Timeline } from './Students.tsx'
import { Pager, Section, State, Stats, Table } from './core.tsx'
import { getFilter, remember, empty, type Filter } from './filters.ts'
import { label, metaList, money, params, staff, useData, type Page, type Partner } from './data.ts'
import type { StudentService } from './ServiceHistory.tsx'

type Person = {
  id: number
  name: string | null
  phone: string
  enrollments: number
  matchedEnrollments: number
  active: number
  pending: number
  leads: number
  services: string[]
  stage: string
}
type EnrollmentLink = {
  id: number
  service: string
  status: string
  createdAt: string
  completedSteps: number | null
  totalSteps: number | null
}
type Need = { id: number; service: string; source: string; status: string; followUpAt: string | null }
type Profile = {
  id: number
  name: string | null
  phone: string | null
  enrollmentTotal: number
  leadTotal: number
  serviceHistory: StudentService[]
  enrollments: EnrollmentLink[]
  leads: Need[]
  money: { agreed: number; net: number; outstanding: number; overpaid: number } | null
}

const name = (x: Pick<Person, 'id' | 'name'>) => x.name ?? 'Hồ sơ #' + x.id
const stage = (host: Host, value: string) => value === 'History' ? 'Đã có lịch sử dịch vụ' : label(host, value)
const tabs: [StudentPanel, string][] = [
  ['service', 'Dịch vụ & học tập'], ['documents', 'Hồ sơ giấy tờ'], ['money', 'Tiền'], ['history', 'Lịch sử'],
]
export function defaultStudentEnrollment(rows: EnrollmentLink[], requested?: number): number | undefined {
  if (requested !== undefined) return rows.some(r => r.id === requested) ? requested : undefined
  return (rows.find(r => r.status === 'Active') ?? rows.find(r => r.status === 'Pending') ?? rows[0])?.id
}

export function UnifiedStudents({ host, route }: { host: Host; route: string }) {
  const filterKey = host.menu.includes('students') ? 'students' : route
  const [filter, setFilter] = useState(() => getFilter(host, filterKey))
  const [draft, setDraft] = useState(filter)
  const [creating, create] = useState(false)
  const partner = useData<Partner[]>(host, staff(host) ? '/partners' : null)
  const { data, error, reload } = useData<Page<Person> & { enrollmentTotal: number }>(
    host, '/v3/student-workspace?' + params({ ...filter }),
  )
  function update(next: Filter) {
    remember(host, filterKey, next)
    setFilter(next)
    setDraft(next)
  }
  const open = (r: Person) => host.go('hoc-vien/' + r.id)
  if (creating) return <EnrollmentForm host={host} onCancel={() => create(false)} />
  return <Section title="Học viên" actions={staff(host) && <>
    <button onClick={() => host.go('contacts')}>Ghi danh từ hồ sơ</button>
    <button className="primary" onClick={() => create(true)}>+ Thêm học viên</button>
  </>}>
    <p>Mỗi dòng là <strong>một người</strong> có ghi danh trong phạm vi tài khoản. Các lần đăng ký được giữ riêng trong hồ sơ; không tự gộp theo tên hoặc điện thoại.</p>
    <form className="tr-section" onSubmit={e => { e.preventDefault(); update({ ...draft, page: 1 }) }}>
      <div className="tr-fields">
        <label className="tr-field">Tìm học viên
          <input type="search" value={draft.q} maxLength={100} placeholder={host.role === 'Finance' ? 'Mã hồ sơ hoặc HV-...' : 'Tên, điện thoại, mã HV-...'} onChange={e => setDraft({ ...draft, q: e.target.value })} />
        </label>
        <label className="tr-field">Sắp xếp
          <select value={draft.sort} onChange={e => setDraft({ ...draft, sort: e.target.value })}>
            <option value="newest">Mới nhất</option><option value="oldest">Cũ nhất</option>
            {host.role !== 'Finance' && <><option value="name">Tên A-Z</option><option value="progress">Số công đoạn đã xong</option></>}
          </select>
        </label>
        <label className="tr-field">Trạng thái ghi danh
          <select value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value })}>
            <option value="">Tất cả</option>
            {metaList(host, 'enrollmentStates').map(s => <option key={s} value={s}>{label(host, s)}</option>)}
          </select>
        </label>
        <label className="tr-field">Dịch vụ
          <select value={draft.service} onChange={e => setDraft({ ...draft, service: e.target.value })}>
            <option value="">Tất cả</option>
            {host.services.map(s => <option key={s}>{s}</option>)}
          </select>
        </label>
        {staff(host) && <>
          <label className="tr-field">Giấy tờ
            <select value={draft.docs} onChange={e => setDraft({ ...draft, docs: e.target.value })}>
              <option value="">Tất cả</option><option value="missing">Còn thiếu</option><option value="ready">Đã đủ</option>
            </select>
          </label>
          <label className="tr-field">Đối tác
            <select value={draft.partnerId} onChange={e => setDraft({ ...draft, partnerId: e.target.value })}>
              <option value="">Tất cả</option>
              {partner.data?.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
        </>}
      </div>
      <div className="tr-row">
        <button className="primary" type="submit">Tìm</button>
        <button type="button" onClick={() => update(empty())}>Xóa bộ lọc</button>
        {partner.error && <span role="alert">Không tải được bộ lọc đối tác.</span>}
      </div>
    </form>
    {data ? <>
      <Stats entries={[['Số người phù hợp', data.total], ['Số ghi danh phù hợp', data.enrollmentTotal]]} />
      <Table rows={data.rows} open={open} paged empty="Không có học viên phù hợp." columns={[
        ['Học viên', r => <button className="tr-link" onClick={() => open(r)}>{name(r)} <small>#{r.id}</small></button>, r => name(r)],
        ...(staff(host) ? [['Điện thoại', (r: Person) => r.phone] as [string, (r: Person) => string]] : []),
        ['Giai đoạn', r => stage(host, r.stage)],
        ['Dịch vụ', r => r.services.join(', ')],
        ['Ghi danh (toàn hồ sơ)', r => r.enrollments, r => r.enrollments],
        ['Đang hoạt động / Chờ', r => r.active + ' / ' + r.pending, r => r.active],
      ]} />
      <Pager data={data} onPage={page => update({ ...filter, page })} />
    </> : <State error={error} reload={reload} />}
  </Section>
}

export function EnrollmentWorkspace({ host, id }: { host: Host; id: string }) {
  // Resolve the *enrollment* through the established scoped endpoint before selecting the person.
  const { data, error, reload } = useData<{ id: number; contact: { id: number } }>(host, '/enrollments/' + id)
  if (!data) return <State error={error} reload={reload} />
  return <PersonWorkspace host={host} id={String(data.contact.id)} requested={data.id} />
}

export function PersonWorkspace({ host, id, requested }: { host: Host; id: string; requested?: number }) {
  const { data, error, reload } = useData<Profile>(host, '/v3/student-workspace/' + id)
  const [selection, selectEnrollment] = useState<number>()
  const [tab, selectTab] = useState<StudentPanel>('service')
  const [adding, add] = useState(false)
  const [editing, setEditing] = useState(false)
  if (!data) return <State error={error} reload={reload} />
  if (adding) return <EnrollmentForm host={host} contactId={data.id} onCancel={() => add(false)} />
  const selectedId = defaultStudentEnrollment(data.enrollments, selection ?? requested)
  const row = data.enrollments.find(r => r.id === selectedId)
  const isStaff = staff(host) && host.menu.includes('students')
  const hasHistory = ['Admin', 'Advisor'].includes(host.role)
  const open = (id: number) => selectEnrollment(id)
  const has = (module: string) => host.modules.includes(module)
  return <>
    {!editing && <Section title={name(data)} actions={<>
      <button onClick={() => host.go(host.menu.includes('students') ? 'students' : 'hoc-vien')}>Danh sách</button>
      {host.menu.includes('contacts') && <button onClick={() => host.go('contacts/' + data.id)}>Hồ sơ khách</button>}
      {staff(host) && <button className="primary" onClick={() => add(true)}>+ Thêm dịch vụ</button>}
    </>}>
      <Stats entries={[
        ['Mã người', '#' + data.id], ['Điện thoại', data.phone], ['Số lần ghi danh', data.enrollmentTotal],
        ...(['Admin', 'Advisor'].includes(host.role) ? [['Số nhu cầu', data.leadTotal] as [string, number]] : []),
      ]} />
      {data.money ? <>
        <h3>Tổng tiền các lần ghi danh</h3>
        <Stats entries={[
          ['Thỏa thuận còn hiệu lực', money(data.money.agreed)], ['Đã thu ròng (cả lịch sử)', money(data.money.net)],
          ['Còn phải thu', money(data.money.outstanding)], ['Thu thừa', money(data.money.overpaid)],
        ]} />
        <small>Chỉ tính các hồ sơ được phép xem. Không bù trừ dư/nợ giữa các lần ghi danh; hồ sơ đã hủy chỉ còn lịch sử thu và hoàn.</small>
      </> : <small>Tổng tiền toàn người chỉ hiển thị với quyền tài chính hoặc học viên của chính hồ sơ.</small>}
      <h3>Chọn lần ghi danh ({data.enrollmentTotal})</h3>
      {data.enrollments.length ? <div className="tr-enrollment-cards" aria-label="Các lần ghi danh">
        {data.enrollments.map(r => <button type="button" key={r.id} aria-pressed={row?.id === r.id} onClick={() => open(r.id)}>
          <strong>{r.service}</strong>
          <span>HV-{String(r.id).padStart(6, '0')} · {label(host, r.status)}</span>
          <span>{host.date(r.createdAt)}</span>
          {data.serviceHistory.filter(x => x.enrollmentId === r.id && x.isAddon).map(x => <small key={x.instanceKey || x.serviceLabel}>+ {x.serviceLabel}</small>)}
        </button>)}
      </div> : <p>Chưa có ghi danh trong phạm vi tài khoản. Đây là hồ sơ khách; có thể ghi danh từ hồ sơ này nếu được phép.</p>}
      {selectedId === undefined && (selection !== undefined || requested !== undefined) && <p role="alert">Không tìm thấy lần ghi danh đã chọn trong hồ sơ hoặc không còn quyền xem.</p>}
      <div className="tr-row" aria-label="Các mục hồ sơ học viên">
        {tabs.map(([key, title]) => <button type="button" key={key} aria-pressed={tab === key} onClick={() => selectTab(key)}>{title}</button>)}
      </div>
    </Section>}
    {row ? <>
      {isStaff && <StudentDetail key={row.id} host={host} id={String(row.id)} panel={tab} embedded onUpdated={reload} onEditing={setEditing} />}
      {!isStaff && tab === 'service' && <Section title={'Ghi danh #' + row.id}>
        <Stats entries={[['Dịch vụ', row.service], ['Trạng thái', label(host, row.status)], ['Tiến độ', row.totalSteps == null ? '-' : row.completedSteps + '/' + row.totalSteps]]} />
      </Section>}
      {!editing && tab === 'service' && <>
        {has('Operations') && <ProgressView key={'progress-' + row.id} host={host} id={row.id} />}
        {has('Exams') && <ExamView key={'exam-' + row.id} host={host} id={row.id} />}
      </>}
      {!editing && tab === 'documents' && (has('Documents')
        ? <Documents key={'docs-' + row.id} host={host} id={row.id} active={false} block={() => {}} />
        : !isStaff && <Section title="Hồ sơ giấy tờ"><p>Tài khoản này không có quyền xem giấy tờ.</p></Section>)}
      {!editing && !isStaff && tab==='money' && host.menu.includes('finance') && <button type="button" onClick={()=>host.go('finance/'+row.id)}>Mở nghiệp vụ tài chính</button>}
      {!editing && tab === 'money' && (has('Finance')
        ? <Ledger key={'money-' + row.id} host={host} id={row.id} />
        : <Section title="Tiền"><p>Chỉ hiển thị thao tác ghi nhận được cấp quyền; không có quyền xem sổ tài chính toàn người.</p></Section>)}
    </> : null}
    {!editing && tab === 'history' && <>
      {hasHistory ? <Timeline host={host} id={id} /> : <Section title="Lịch sử"><p>Lịch sử dịch vụ trong các thẻ phía trên; lịch sử chăm sóc chỉ dành cho vai trò được cấp quyền.</p></Section>}
      {!!data.leads.length && host.menu.includes('leads') && <Section title="Nhu cầu của người này">
        <Table rows={data.leads} open={r => host.go('leads/' + r.id)} columns={[
          ['Mã', r => <button className="tr-link" onClick={() => host.go('leads/' + r.id)}>#{r.id}</button>],
          ['Dịch vụ', r => r.service], ['Nguồn', r => r.source], ['Trạng thái', r => label(host, r.status)], ['Hẹn', r => host.date(r.followUpAt)],
        ]} />
      </Section>}
    </>}
  </>
}
