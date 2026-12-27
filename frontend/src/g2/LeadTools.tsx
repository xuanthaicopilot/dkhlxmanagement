import { useState } from 'react'
import type { Lead, LeadSummary, Page, Query } from '../contract.ts'
import { sortOptions } from '../contract.ts'
import { useWork, choice, field, note, timing, Form, Read } from './Ui.tsx'
import { call, utc } from './api.ts'
import { Intake, EditLead, EditContact } from './Intake.tsx'
import { Care, grades, Notices, providers } from './Care.tsx'
import { NewTask, selectQueue, Handover } from './Work.tsx'
import { usePane } from './panes.tsx'
import { ArchiveAction, ArchiveList } from './Archive.tsx'

function Advanced({ query, apply }: { query: Query; apply: (q: Query) => void }) {
  const { host, close } = useWork()
  const fields = query.filters
  const select = (key: string, title: string, options: Parameters<typeof choice>[2]) =>
    choice(key, title, options, fields[key], false)
  return (
    <Form
      title="Bộ lọc nâng cao"
      label="Áp dụng"
      readOnly
      fields={[
        select('permission', 'Quyền tư vấn', ['Granted', ['Unknown', 'Chưa xác nhận'], 'Withdrawn']),
        select('provider', 'Kênh xét quyền', providers),
        select('grade', 'Phân loại', grades),
        select('consulted', 'Đã tư vấn', [
          ['yes', 'Có'],
          ['no', 'Chưa'],
        ]),
        select('messaging', 'Tin nhắn', [
          ['sent', 'Đã gửi'],
          ['none', 'Chưa gửi'],
          ['waiting', 'Chờ phản hồi'],
          ['replied', 'Đã phản hồi'],
        ]),
        select('returning', 'Khách quay lại', [['yes', 'Có']]),
        select('enrolled', 'Đã ghi danh', [['yes', 'Có']]),
        field('source', 'Nguồn', { value: fields.source }),
        field('area', 'Khu vực', { value: fields.area }),
        field('session', 'Mã phiên LIVE', { type: 'number', min: 1, max: 2147483647, value: fields.session }),
        field('owner', 'Mã nhân viên', { value: fields.owner }),
        timing('from', 'Tạo từ', false, fields.from),
        timing('to', 'Đến', false, fields.to),
        select('sla', 'Theo dõi SLA', [['overdue', 'Quá hạn theo dõi']]),
        select('due', 'Mốc liên hệ', [['yes', 'Đến hẹn']]),
        select('consent', 'Đồng ý chia sẻ', [['missing', 'Thiếu xác nhận']]),
        select('link', 'Liên kết TikTok', [['unconfirmed', 'Chưa xác minh']]),
      ]}
      submit={async (v) => {
        if (v.from && v.to && v.to < v.from) throw Error('Ngày kết thúc phải từ ngày bắt đầu trở đi.')
        if (v.provider && !v.permission) throw Error('Chọn quyền tư vấn khi lọc theo kênh.')
        const f: Record<string, string> = { ...fields }
        for (const [key, value] of Object.entries(v)) {
          if (value) f[key] = ['from', 'to'].includes(key) ? utc(value, fields[key])! : value
          else delete f[key]
        }
        host.guard('clean')
        close()
        apply({ ...query, page: 1, filters: f })
      }}
    />
  )
}
function Bulk({ rows }: { rows: LeadSummary[] }) {
  const { host, saved } = useWork()
  const [key] = useState(() => crypto.randomUUID())
  return (
    <Form
      title={'Tạo việc cho ' + rows.length + ' Lead'}
      label="Tạo việc"
      fields={[field('title', 'Nội dung công việc', { required: true, max: 160, wide: true })]}
      submit={async (v, s) => {
        const items = rows.map((r) => ({
          id: r.id,
          version: (r as LeadSummary & { version: string }).version,
        }))
        if (items.some((x) => !x.version))
          throw Error('Thiếu phiên bản. Tải lại danh sách trước khi tạo việc.')
        await call(host, s, '/leads/bulk-tasks', 'POST', { ...v, idempotencyKey: key, items })
        saved('Đã tạo việc cho ' + rows.length + ' Lead.')
      }}
    >
      <p>{rows.map((r) => '#' + r.id + ' ' + r.name).join(' · ')}</p>
    </Form>
  )
}
function Export({ query }: { query: Query }) {
  const { host, saved } = useWork()
  return (
    <Form
      title="Xuất dữ liệu CSV"
      label="Xuất CSV"
      fields={[note('reason', 'Lý do xuất dữ liệu')]}
      submit={async (v, s) => {
        const f = new URLSearchParams({ ...query.filters, q: query.q, status: query.status })
        const blob = await call<Blob>(host, s, '/reports/leads.csv?' + f, 'POST', v, true)
        s.throwIfAborted()
        const link = document.createElement('a')
        link.href = URL.createObjectURL(blob)
        link.download = 'leads.csv'
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
        saved('Đã yêu cầu tải CSV.')
      }}
    >
      <p>Xuất tất cả Lead khớp bộ lọc. Tài khoản và lý do được ghi vào nhật ký.</p>
    </Form>
  )
}

let remembered: { user: string; status: string; filters: Record<string, string> } | null = null
type Props = {
  query: Query
  apply: (q: Query) => void
  board: boolean
  toggle: () => void
  selected: LeadSummary[]
}
export function Tools({ query, apply, board, toggle, selected }: Props) {
  const { host, open } = useWork()
  const show = usePane()
  const [has, set] = useState(remembered?.user === host.userId)
  const [status, msg] = useState('')
  function save() {
    remembered = { user: host.userId, status: query.status, filters: { ...query.filters } }
    set(true)
    msg('Đã lưu bộ lọc trong phiên này, không lưu từ khóa tìm kiếm.')
  }
  return (
    <>
      <div className="g2-row">
        <button onClick={toggle}>{board ? 'Danh sách' : 'Kanban'}</button>
        <button onClick={() => open(<Advanced query={query} apply={apply} />)}>Bộ lọc nâng cao</button>
        <button onClick={save}>Lưu bộ lọc</button>
        {has && (
          <button
            onClick={() => {
              if (remembered?.user === host.userId)
                apply({ ...query, page: 1, status: remembered.status, filters: { ...remembered.filters } })
            }}
          >
            Dùng bộ lọc đã lưu
          </button>
        )}
        {host.role === 'Admin' && (
          <>
            <button onClick={() => open(<Export query={query} />)}>Xuất CSV theo bộ lọc</button>
            <button onClick={() => open(<ArchiveList />)}>Thùng rác</button>
          </>
        )}
        {!board && (
          <button disabled={!selected.length} onClick={() => open(<Bulk rows={selected} />)}>
            Tạo việc cho Lead đã chọn ({selected.length})
          </button>
        )}
        {host.role === 'Admin' && host.me.legalKbEnabled === true && (
          <button onClick={() => show({ view: 'kb' })}>Kho tri thức GPLX</button>
        )}
        {host.me.careCopilotEnabled === true && (
          <button onClick={() => show({ view: 'queue' })}>Hàng đợi chăm sóc</button>
        )}
        {host.me.leadScoringEnabled === true && (
          <button onClick={() => show({ view: 'intelligence' })}>Lead Intelligence</button>
        )}
      </div>
      {status && <p role="status">{status}</p>}
      <p className="dk-hint">
        Sắp xếp: {sortOptions[query.filters.sort as keyof typeof sortOptions] || sortOptions['']} ·{' '}
        {board
          ? 'Kanban chỉ đếm Lead trên trang này. Kéo thả hoặc chọn Đổi trạng thái, sau đó xác nhận.'
          : 'Chọn Lead mở trên trang này để tạo việc hàng loạt.'}
      </p>
    </>
  )
}
export function LeadButtons() {
  const { open } = useWork()
  return (
    <div className="g2-row">
      <button onClick={() => open(<Intake kind="quick" />)}>Nhập Lead nhanh</button>
      <button className="primary" onClick={() => open(<Intake />)}>
        + Thêm Lead
      </button>
    </div>
  )
}
export function Board({ data, status }: { data: Page; status: string }) {
  const { host, open } = useWork()
  const [drag, set] = useState<number | null>(null)
  function change(r: LeadSummary, next?: string) {
    open(
      <Read<Lead> path={'/leads/' + r.id}>
        {(x) =>
          x.status === 'Converted' || x.version !== (r as LeadSummary & { version: string }).version ? (
            <p role="alert">Lead đã thay đổi. Tải lại danh sách.</p>
          ) : (
            <EditLead lead={x} status={next} />
          )
        }
      </Read>,
    )
  }
  return (
    <div className="g2-board">
      {host.states
        .filter((s) => !status || s === status || (status === 'Caring' && !['Converted','Lost'].includes(s)))
        .map((s) => {
          const rows = data.rows.filter((r) => r.status === s)
          const all = data.stageTotals?.find(r=>r.status===s)?.count ?? rows.length
          return (
            <section
              key={s}
              className="g2-stack"
              onDragOver={(e) => {
                if (drag && s !== 'Converted') e.preventDefault()
              }}
              onDrop={(e) => {
                e.preventDefault()
                const r = data.rows.find((r) => r.id === drag)
                set(null)
                if (r && r.status !== s && r.status !== 'Converted' && s !== 'Converted') change(r, s)
              }}
            >
              <header className="dk-head">
                <h3>{host.label(s)}</h3>
                <strong className="dk-status" title="Thẻ trên trang / tổng nhu cầu theo trạng thái">{rows.length} / {all}</strong>
              </header>
              {rows.map((r) => (
                <article
                  key={r.id}
                  draggable={r.status !== 'Converted'}
                  onDragStart={(e) => {
                    set(r.id)
                    e.dataTransfer.setData('text/plain', String(r.id))
                  }}
                  onDragEnd={() => set(null)}
                >
                  <button className="dk-name" onClick={() => host.open(r.id)}>
                    {r.name}
                  </button>
                  <p>
                    {r.service} · {r.source}
                  </p>
                  <p>{r.phone || 'Chưa có số'}</p>
                  <p className="dk-hint">Hẹn: {host.date(r.followUpAt)}</p>
                  {r.status !== 'Converted' && <button onClick={() => change(r)}>Đổi trạng thái</button>}
                </article>
              ))}
            </section>
          )
        })}
    </div>
  )
}
export function RecordActions({ lead: x, blocked }: { lead: Lead; blocked: boolean }) {
  const { host, open } = useWork()
  const show = usePane()
  const [care, reveal] = useState(false)
  const canAdd = !['Lost', 'Converted'].includes(x.status)
  return (
    <>
      <div className="g2-row">
        {(x.status !== 'Converted' || host.role === 'Admin') && (
          <button disabled={blocked} onClick={() => open(<EditLead lead={x} />)}>
            Chỉnh sửa
          </button>
        )}
        {host.role === 'Admin' && x.contact.id && (
          <button disabled={blocked} onClick={() => open(<EditContact id={x.contact.id} />)}>Sửa hồ sơ cá nhân</button>
        )}
        {x.canArchive && x.status !== 'Converted' && (
          <button disabled={blocked} onClick={() => open(<ArchiveAction scope="Lead" id={x.id} version={x.version} name={x.contact.name} />)}>
            Xóa (có thể khôi phục)
          </button>
        )}
        <button disabled={blocked} onClick={() => open(<Notices scope="Lead" id={x.id} />)}>
          Nhắc khách
        </button>
        {host.role === 'Admin' && (
          <button disabled={blocked} onClick={() => open(<Handover scope="Lead" id={x.id} />)}>
            Bàn giao CTV
          </button>
        )}
        {canAdd && (
          <button disabled={blocked} onClick={() => open(<NewTask link={{ scope: 'Lead', id: x.id }} />)}>
            + Ghi nhận / nhắc việc
          </button>
        )}
        <button disabled={blocked} onClick={() => selectQueue(host, '')}>
          Mở hàng công việc
        </button>
        <button disabled={blocked} aria-expanded={care && !blocked} onClick={() => reveal(!care)}>
          Lịch sử & chăm sóc
        </button>
        {canAdd && (
          <button
            className="primary"
            disabled={blocked}
            onClick={() => show({ view: 'enroll', leadId: x.id })}
          >
            Ghi danh
          </button>
        )}
      </div>
      {host.role === 'Admin' && x.archiveBlock && (
        <div className="dk-hint">
          <p><strong>Không thể xóa:</strong> {x.archiveBlock.message}</p>
          {x.archiveBlock.code === 'LeadEnrolled' ? (
            <p>Nếu cần dừng dịch vụ, mở hồ sơ ghi danh liên quan và xử lý ở đó.</p>
          ) : x.status === 'Lost' ? (
            <p>Lead đã ở trạng thái Không tiếp tục.</p>
          ) : x.status !== 'Converted' && (
            <button disabled={blocked} onClick={() => open(<EditLead lead={x} status="Lost" />)}>
              Mở trạng thái Không tiếp tục
            </button>
          )}
        </div>
      )}
      {blocked && (
        <p className="dk-hint">Lưu hoặc hủy ghi chú, đối chiếu thay đổi trước khi thao tác khác.</p>
      )}
      {care && !blocked && <Care lead={x} />}
    </>
  )
}
