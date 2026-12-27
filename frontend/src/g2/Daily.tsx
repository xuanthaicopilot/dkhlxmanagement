import { useState } from 'react'
import { selectStudents, selectCourse } from '../g3/filters.ts'
import { useWork, Read, Rows, Pager } from './Ui.tsx'
import { selectQueue } from './Work.tsx'
import { EditContact, Intake, type Person } from './Intake.tsx'
import { Timeline } from './Care.tsx'
import { usePane } from './panes.tsx'
import { encoded } from './api.ts'
type Count = { name: string; count: number }
type Summary = {
  leads: number
  converted: number
  conversion: number
  students: number
  newLeads: number
  tasks: number
  overdueTasks: number
  overdueSteps: number
  leadMonthFrom: string
  stages: Count[]
  sources: Count[]
}
type SearchPerson = { id: number; name: string; phone: string; demandCount: number; enrollmentCount: number; caringCount: number }
type Result = {
  id: number
  name: string
  status?: string
  service: string
  createdAt: string
  source: string
}
type Overview = { contact: Person; leads: Result[]; enrollments: Result[]; tiktok?: { username:string; displayName:string; externalUserId:string; lastSeenAt:string } | null }
type ContactRow = Person & { demandCount?: number; enrollmentCount?: number; caringCount?: number }
type ContactPage = { total: number; page: number; size: number; rows: ContactRow[] }

let period = 'all'
export function Dashboard() {
  const { host } = useWork()
  const [p, select] = useState(period)
  function leads(status = '', from = '') {
    host.remember({ status, page: 1, q: '', filters: from ? { from } : {} })
    host.list()
  }
  function bars(data: Count[]) {
    const max = Math.max(1, ...data.map((x) => x.count))
    return data.length ? (
      data.map((x) => (
        <div className="g2-bar" key={x.name}>
          <span>{host.label(x.name)}</span>
          <progress aria-label={host.label(x.name)} max={max} value={x.count} />
          <strong>{x.count}</strong>
        </div>
      ))
    ) : (
      <p>Chưa có dữ liệu.</p>
    )
  }
  function metric(name: string, num: number, hint: string, action: () => void, lead = true) {
    const body = (
      <>
        <span>{name}</span>
        <strong>{num.toLocaleString('vi-VN')}</strong>
        <small>{hint}</small>
      </>
    )
    return lead && !host.menu.includes('leads') ? (
      <div className="g2-tile">{body}</div>
    ) : (
      <button className="g2-tile" onClick={action}>
        {body}
      </button>
    )
  }
  return (
    <>
      <header className="dk-head">
        <h2>Tổng quan</h2>
        <span className="dk-hint">Theo phạm vi hồ sơ được phép xem · Giờ Việt Nam</span>
      </header>
      <Read<Summary> path={'/dashboard?leadPeriod=' + p}>
        {(d) => (
          <>
            <section className="g2-kpis">
              {metric('Nhu cầu tháng này', d.leads, 'Từ đầu tháng, mọi trạng thái', () =>
                leads('', d.leadMonthFrom),
              )}
              {metric('Nhu cầu mới toàn kỳ', d.newLeads, 'Đang ở trạng thái Lead mới', () => leads('New'))}
              {metric(
                'Nhu cầu đã ghi danh trong kỳ',
                d.converted,
                d.conversion.toLocaleString('vi-VN') + '% Lead tạo tháng này',
                () => leads('Converted', d.leadMonthFrom),
              )}
              {metric(
                'Ghi danh đang học',
                d.students,
                'Đếm lượt ghi danh Active, không tính hồ sơ chờ',
                () => selectStudents(host, 'Active'),
                false,
              )}
              {metric(
                'Công việc chưa xong',
                d.tasks,
                d.overdueTasks + ' quá hạn',
                () => selectQueue(host, ''),
                false,
              )}
            </section>
            <div className="g2-grid">
              <section className="dk-box">
                <h3>Nguồn Lead tháng này</h3>
                {bars(d.sources)}
              </section>
              <section className="dk-box">
                <h3>Trạng thái Lead</h3>
                <label>
                  Kỳ thống kê trạng thái Lead
                  <select
                    value={p}
                    onChange={(e) => {
                      period = e.target.value
                      select(period)
                    }}
                  >
                    <option value="all">Toàn bộ thời gian</option>
                    <option value="month">Tháng này</option>
                    <option value="week">Tuần này</option>
                    <option value="today">Hôm nay</option>
                  </select>
                </label>
                <p className="dk-hint">
                  Theo ngày tạo Lead và trạng thái hiện tại, không thay đổi KPI tháng.
                </p>
                {bars(d.stages)}
              </section>
            </div>
            <p className={d.overdueSteps ? 'dk-status warn' : 'dk-status good'}>
              {d.overdueSteps} bước lộ trình quá hạn
            </p>
          </>
        )}
      </Read>
      <section className="dk-box">
        <header className="dk-head">
          <h3>Việc cần làm hôm nay</h3>
          <button onClick={() => selectQueue(host, 'today')}>Mở công việc hôm nay</button>
        </header>
        <Read<{ title: string; dueAt: string }[]> path="/activities?queue=today">
          {(data) =>
            data.length ? (
              <ul>
                {data.slice(0, 5).map((r, i) => (
                  <li key={i}>
                    {r.title} · {host.date(r.dueAt)}
                  </li>
                ))}
              </ul>
            ) : (
              <p>Không có công việc đến hạn hôm nay.</p>
            )
          }
        </Read>
      </section>
    </>
  )
}

function Find({
  initial = '',
  onFind,
  all = false,
}: {
  initial?: string
  onFind: (v: string) => void
  all?: boolean
}) {
  const [term, set] = useState(initial)
  return (
    <form
      className="g2-row"
      onSubmit={(e) => {
        e.preventDefault()
        onFind(term.trim())
      }}
    >
      <label className="g2-fill">
        {all ? 'Tên, số điện thoại hoặc mã hồ sơ' : 'Tên hoặc số điện thoại'}
        <input
          type="search"
          minLength={all ? 2 : 1}
          maxLength={100}
          value={term}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <button type="submit" className="primary">
        Tìm
      </button>
      <button
        type="button"
        onClick={() => {
          set('')
          onFind('')
        }}
      >
        Xóa
      </button>
    </form>
  )
}
let session = '',
  lastSearch = '',
  lastContact = { q: '', page: 1 }
export function resetSearch(identity: string) {
  if (identity !== session) {
    session = identity
    lastSearch = ''
    lastContact = { q: '', page: 1 }
  }
}
export function Search() {
  const { host } = useWork()
  const [q, set] = useState(lastSearch)
  const group = (title: string, rows: Result[], open: (r: Result) => void) =>
    rows.length ? (
      <section className="dk-box">
        <h3>
          {title} · {rows.length}
        </h3>
        <Rows
          rows={rows}
          cols={{
            Mã: (r) => r.id,
            Tên: (r) => <button onClick={() => open(r)}>{r.name}</button>,
            'Hạng bằng': (r) => r.service,
            'Trạng thái': (r) => (r.status ? host.label(r.status) : '—'),
          }}
          open={open}
        />
      </section>
    ) : null
  return (
    <>
      <h2>Tìm kiếm toàn hệ thống</h2>
      <Find
        all
        initial={q}
        onFind={(v) => {
          lastSearch = v
          set(v)
        }}
      />
      {q.length < 2 ? (
        <p className="dk-hint">
          Nhập ít nhất hai ký tự. Có thể tìm tên không dấu hoặc số điện thoại trong phạm vi được phép.
        </p>
      ) : (
        <Read<{ leads: Result[]; learners: Result[]; classes: Result[]; people?: SearchPerson[] }> path={'/search?q=' + encoded(q)}>
          {(d) =>
            !d.classes.length && (host.unified !== false ? !d.people?.length : !d.learners.length && !d.leads.length) ? (
              <p className="dk-empty">Không tìm thấy hồ sơ phù hợp.</p>
            ) : (
              <>
                <p className="dk-hint">Hiển thị tối đa 12 kết quả trong mỗi nhóm.</p>
                {host.unified !== false ? (
                  <section className="dk-box"><h3>Người trong phạm vi ({d.people?.length ?? 0})</h3>
                  <Rows rows={d.people ?? []} open={(r) => host.go('contacts/' + r.id)} cols={{
                    'Mã người': (r) => r.id, 'Họ tên': (r) => <button onClick={() => host.go('contacts/' + r.id)}>{r.name}</button>,
                    'Điện thoại': (r) => r.phone, 'Giai đoạn': (r) => r.enrollmentCount ? 'Đã ghi danh' : r.caringCount ? 'Đang chăm' : r.demandCount ? 'Có lịch sử nhu cầu' : 'Chưa nối nhu cầu',
                    'Nhu cầu': (r) => r.demandCount, 'Ghi danh': (r) => r.enrollmentCount,
                    'Học viên': (r) => r.enrollmentCount && host.menu.includes('hoc-vien') ? <button onClick={() => host.go('hoc-vien/' + r.id)}>Mở Học viên</button> : '—'
                  }} /></section>
                ) : <>{host.menu.includes('leads') && group('Lead', d.leads, (r) => host.open(r.id))}
                {group('Học viên', d.learners, (r) => host.go('students/' + r.id))}</>}
                {group('Lớp', d.classes, (r) => selectCourse(host, r.name))}
              </>
            )
          }
        </Read>
      )}
    </>
  )
}
export function PersonActions({ person: r }: { person: Person }) {
  const { host, open } = useWork()
  const show = usePane()
  return (
    <div className="g2-row">
      {host.menu.includes('leads') && (
        <button onClick={() => open(<Intake person={r} />)}>Nhu cầu mới</button>
      )}
      <button onClick={() => show({ view: 'enroll', contactId: r.id })}>Ghi danh</button>
      {host.role === 'Admin' && <button onClick={() => open(<EditContact id={r.id} />)}>Sửa</button>}
    </div>
  )
}
export function Contacts({ id }: { id: number }) {
  const { host, open } = useWork()
  const [query, set] = useState(lastContact)
  const update = (q: string, page: number) => {
    lastContact = { q, page }
    set(lastContact)
  }
  const view = (r: Person) => host.go('contacts/' + r.id)
  if (id)
    return (
      <>
        <header className="dk-head">
          <h2>Hồ sơ cá nhân #{id}</h2>
          <button onClick={() => host.go('contacts')}>← Danh sách</button>
        </header>
        <Read<Overview> path={'/contacts/' + id + '/overview'}>
          {(d) => (
            <>
              <div className="dk-record">
                <div>
                  <h3>{d.contact.name}</h3>
                  <p>
                    {d.contact.phone || 'Chưa có số'} · {d.contact.area || 'Chưa có khu vực'}
                  </p>
                  {d.tiktok && <p>TikTok: @{d.tiktok.username} · {d.tiktok.displayName} · ID {d.tiktok.externalUserId}</p>}
                </div>
                <PersonActions person={d.contact} />
              </div>
              {host.menu.includes('leads') && (
                <section className="dk-box">
                  <h3>Nhu cầu</h3>
                  <Rows
                    rows={d.leads}
                    open={(r) => host.open(r.id)}
                    cols={{
                      'Mã Lead': (r) => <button onClick={() => host.open(r.id)}>#{r.id}</button>,
                      'Hạng bằng': (r) => r.service,
                      Nguồn: (r) => r.source,
                      'Trạng thái': (r) => host.label(r.status!),
                    }}
                  />
                </section>
              )}
              <section className="dk-box">
                <h3>Ghi danh</h3>
                <Rows
                  rows={d.enrollments}
                  open={(r) => host.go('students/' + r.id)}
                  cols={{
                    'Mã hồ sơ': (r) => <button onClick={() => host.go('students/' + r.id)}>#{r.id}</button>,
                    'Hạng bằng': (r) => r.service,
                    'Trạng thái': (r) => host.label(r.status!),
                    'Ngày ghi danh': (r) => host.date(r.createdAt),
                  }}
                />
              </section>
              {host.menu.includes('leads') && (host.role === 'Admin' || d.leads.length > 0) && (
                <Timeline id={id} scope="contacts" />
              )}
            </>
          )}
        </Read>
      </>
    )
  return (
    <>
      <header className="dk-head">
        <h2>{host.unified === false ? 'Hồ sơ cá nhân' : 'Danh sách người'}</h2>
        {host.role === 'Admin' && (
          <button className="primary" onClick={() => open(<Intake kind="create" />)}>
            + Thêm hồ sơ cá nhân
          </button>
        )}
      </header>
      <Find initial={query.q} onFind={(q) => update(q, 1)} />
      <Read<ContactPage> path={'/contacts?page=' + query.page + '&q=' + encoded(query.q)}>
        {(d) => (
          <>
            <p className="dk-hint">{d.total} người{host.unified === false ? ' · Để tìm không dấu, dùng Tìm kiếm toàn hệ thống.' : ' · Mỗi mã người là một dòng, không gộp theo tên hay số điện thoại.'}</p>
            <Rows
              rows={d.rows}
              open={view}
              cols={{
                Mã: (r) => r.id,
                'Họ tên': (r) => <button onClick={() => view(r)}>{r.name}</button>,
                'Số điện thoại': (r) => r.phone,
                ...(host.unified !== false ? {'Giai đoạn': (r: ContactRow) => r.enrollmentCount ? 'Đã ghi danh' : r.caringCount ? 'Đang chăm' : r.demandCount ? 'Có lịch sử nhu cầu' : 'Chưa có nhu cầu được nối', 'Nhu cầu': (r: ContactRow) => r.demandCount ?? 0, 'Ghi danh': (r: ContactRow) => r.enrollmentCount ?? 0} : {}),
                ...(host.role === 'Admin' ? { Email: (r: Person) => r.email } : {}),
                'Khu vực': (r) => r.area,
                'Đồng ý': (r) => (r.consentAt ? host.date(r.consentAt) : 'Chưa'),
                'Thao tác': (r) => <PersonActions person={r} />,
              }}
            />
            <Pager page={d.page} go={(p) => update(query.q, p)} next={d.page * d.size < d.total} />
          </>
        )}
      </Read>
    </>
  )
}
