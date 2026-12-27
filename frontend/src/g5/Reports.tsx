import { useState } from 'react'
import {
  Amount,
  Dates,
  Editor,
  Filter,
  isFinance,
  Numbers,
  Pager,
  Panel,
  Partners,
  Table,
  useHost,
  useRead,
  type Finish,
} from './ui.tsx'
import {
  asMoney as vnd,
  cohortDates,
  day,
  funds,
  getString,
  instant,
  kinds,
  methods,
  params,
  today,
  type Catalog,
  type Filters,
  type Page,
  type Partner,
} from './model.ts'

type Cash = { recipient: string; kind: string; method: string; amount: number; count: number }
function Compare({ net, title }: { net: number; title: string }) {
  const [amount, set] = useState('')
  const valid = /^-?\d+$/.test(amount) && Number.isSafeInteger(Number(amount))
  return (
    <label>
      <input
        aria-label={'Biến động ròng ' + title}
        type="text"
        value={amount}
        autoComplete="off"
        onChange={(e) => set(e.target.value)}
      />
      <small aria-live="polite">
        {!amount ? '' : valid ? 'Lệch ' + vnd(Number(amount) - net) : 'Nhập số nguyên, có thể âm.'}
      </small>
    </label>
  )
}

export function Reconciliation() {
  const host = useHost()
  const [filter, set] = useState<Filters>(() => ({ day: today() }))
  const partners = useRead<Partner[]>('finance/partners')
  const { value, fallback } = useRead<{ day: string; rows: Cash[] }>(
    'finance/reconciliation' + params(filter),
  )
  const groups = ['DKHLX', 'Partner'].flatMap((recipient) =>
    Object.entries(methods).map(([method, title]) => {
      const rows = value?.rows.filter((r) => r.recipient === recipient && r.method === method) ?? []
      const total = (suffix: string) => rows.reduce((v, r) => v + (r.kind.endsWith(suffix) ? r.amount : 0), 0)
      const receipts = total('Receipt'),
        refunds = total('Refund')
      return { recipient, method, title, receipts, refunds, net: receipts - refunds }
    }),
  )
  return (
    <Panel title="Đối soát tiền mặt và ngân hàng">
      {partners.value ? (
        <Filter key={params(filter)} apply={set} reset={() => set({ day: today() })}>
          <label>
            Ngày giao dịch (giờ VN)
            <input type="date" required min="2000-01-01" name="day" defaultValue={filter.day} />
          </label>
          <Partners rows={partners.value} value={filter.partnerId} />
        </Filter>
      ) : (
        partners.fallback
      )}
      {value ? (
        <>
          <p>
            Ngày {day(value.day)}. Nhập biến động ròng thực tế từ quỹ hoặc sao kê. Chỉ đối chiếu trên màn hình
            này, không lưu.
          </p>
          <Table
            title="Quỹ trong ngày"
            rows={groups}
            columns={[
              ['Bên nhận', (r) => host.label(r.recipient)],
              ['Phương thức', (r) => r.title],
              ['Đã thu', (r) => vnd(r.receipts)],
              ['Đã hoàn', (r) => vnd(r.refunds)],
              ['Thu ròng theo sổ', (r) => vnd(r.net)],
              [
                'Biến động ròng thực tế',
                (r) =>
                  r.method !== 'Unclassified' && r.recipient === 'DKHLX' ? (
                    <Compare key={params(filter) + r.method} net={r.net} title={r.title} />
                  ) : (
                    '—'
                  ),
              ],
            ]}
          />
          <Table
            title="Chi tiết theo loại giao dịch"
            rows={value.rows}
            columns={[
              ['Loại', (r) => kinds[r.kind] ?? r.kind, (r) => r.kind],
              ['Bên nhận', (r) => host.label(r.recipient)],
              ['Phương thức', (r) => methods[r.method]],
              ['Số giao dịch', (r) => r.count, (r) => r.count],
              ['Tổng tiền', (r) => vnd(r.amount), (r) => r.amount],
            ]}
          />
        </>
      ) : (
        fallback
      )}
      <button type="button" onClick={() => host.go('finance')}>
        Quay lại Tài chính
      </button>
    </Panel>
  )
}

type EventRow = {
  attribution: {
    kind: string
    occurredAt: string
    source: string
    referralSource: string
    leadId: number | null
  }
  relatedEnrollmentId: number | null
  assignment: { id: number; at: string; reason: string } | null
  ownerName: string | null
  performerName: string | null
  confirmerName: string | null
  creditedName: string | null
  ledger: { id: number; kind: string; amount: number; reference: string }[]
}
export function Attribution() {
  const host = useHost()
  const [filter, set] = useState<Filters>({})
  const [page, setPage] = useState(1)
  const apply = (f: Filters) => {
    setPage(1)
    set(f)
  }
  const prices = useRead<Catalog>('pricing')
  const { value, fallback } = useRead<Page<EventRow>>(
    'reports/attribution' +
      params({ ...filter, from: instant(filter.from ?? ''), to: instant(filter.to ?? '', true) }, page),
  )
  const names: Record<string, string> = {
    Enrolled: 'Ghi danh',
    Appointment: 'Cuộc hẹn đã đặt',
    Met: 'Đã gặp',
  }
  return (
    <Panel title="Đối soát theo thời điểm quy công">
      <p>
        Giờ Việt Nam. Quy công theo lịch sử phụ trách khi phát sinh sự kiện. Một hồ sơ có thể hiện ở nhiều sự
        kiện, không cộng lại sổ thu/hoàn bên dưới.
      </p>
      {prices.value ? (
        <Filter key={params(filter)} apply={apply} reset={() => apply({})}>
          <Dates filters={filter} />
          <label>
            CTV
            <select name="creditedTo" defaultValue={filter.creditedTo}>
              <option value="">Tất cả</option>
              {prices.value.advisors.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.displayName}
                </option>
              ))}
            </select>
          </label>
          <label>
            Thứ tự toàn bộ
            <select name="sort" defaultValue={filter.sort}>
              <option value="newest">Mới nhất</option>
              <option value="oldest">Cũ nhất</option>
            </select>
          </label>
        </Filter>
      ) : (
        prices.fallback
      )}
      {value ? (
        <>
          <Table
            title="Đối soát cộng tác viên"
            rows={value.rows}
            columns={[
              [
                'Sự kiện',
                (r) =>
                  (names[r.attribution.kind] ?? host.label(r.attribution.kind)) +
                  ' · ' +
                  host.date(r.attribution.occurredAt),
                (r) => r.attribution.occurredAt,
              ],
              [
                'Hồ sơ',
                (r) =>
                  r.relatedEnrollmentId ? (
                    <button type="button" onClick={() => host.go('finance/' + r.relatedEnrollmentId)}>
                      Hồ sơ #{r.relatedEnrollmentId}
                    </button>
                  ) : r.attribution.leadId && host.role === 'Admin' ? (
                    <button type="button" onClick={() => host.go('leads/' + r.attribution.leadId)}>
                      Lead #{r.attribution.leadId}
                    </button>
                  ) : (
                    '—'
                  ),
              ],
              [
                'Nguồn / giới thiệu',
                (r) =>
                  [r.attribution.source, r.attribution.referralSource].filter(Boolean).join(' · ') || '—',
              ],
              [
                'Phân công',
                (r) =>
                  r.assignment ? (
                    <details>
                      <summary>
                        #{r.assignment.id} · {r.ownerName || '—'}
                      </summary>
                      <p>
                        {host.date(r.assignment.at)} · {r.assignment.reason}
                      </p>
                    </details>
                  ) : (
                    'Cần xác minh'
                  ),
              ],
              ['Thực hiện / chốt', (r) => (r.performerName || '—') + ' / ' + (r.confirmerName || '—')],
              ['Quy công', (r) => r.creditedName || 'Cần xác minh', (r) => r.creditedName],
              [
                'Sổ thu / hoàn',
                (r) =>
                  r.ledger.length ? (
                    <ul>
                      {r.ledger.map((p) => (
                        <li key={p.id}>
                          #{p.id} · {kinds[p.kind]} · {vnd(p.amount)} · {p.reference}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    '—'
                  ),
              ],
            ]}
          />
          <Pager page={value} set={setPage} />
        </>
      ) : (
        fallback
      )}
    </Panel>
  )
}

interface CohortData extends Page<{ source: string; service: string; leads: number; converted: number }> {
  leads: number
  converted: number
  enrolled: number
  verifiedPassed: number
  verifiedAttended: number
  cancelled: number
  payments: { kind: string; recipient: string; transactions: number; amount: number }[] | null
}
export function Cohort({ notify }: { notify: Finish }) {
  const host = useHost()
  const [filter, set] = useState<Filters>(() => cohortDates())
  const [page, setPage] = useState(1)
  const [csv, setCsv] = useState(false)
  const apply = (f: Filters) => {
    setPage(1)
    set(f)
  }
  const { value, fallback } = useRead<CohortData>('v3/reports/cohort' + params(filter, page))
  return (
    <Panel title="Kết quả theo kỳ">
      <p>Giờ Việt Nam. Không bao gồm ngày kết thúc. Tối đa 366 ngày.</p>
      <Filter key={params(filter)} apply={apply} exclusive reset={() => apply(cohortDates())}>
        <Dates filters={filter} exclusive required />
        <label>
          Nguồn
          <input name="source" defaultValue={filter.source} maxLength={80} />
        </label>
        <label>
          Dịch vụ
          <input name="service" defaultValue={filter.service} maxLength={80} />
        </label>
        <label>
          Mã đối tác
          <input name="partnerId" inputMode="numeric" pattern="[1-9][0-9]*" defaultValue={filter.partnerId} />
        </label>
        <label>
          Mã lớp
          <input name="courseId" inputMode="numeric" pattern="[1-9][0-9]*" defaultValue={filter.courseId} />
        </label>
        <label>
          Xếp toàn bộ
          <select name="sort" defaultValue={filter.sort}>
            <option value="leads">Nhiều Lead</option>
            <option value="converted">Nhiều chuyển đổi</option>
            <option value="source">Theo nguồn</option>
          </select>
        </label>
      </Filter>
      {value ? (
        <>
          <p>
            Kỳ đã áp dụng: {day(filter.from)} đến trước {day(filter.to)}.
          </p>
          <Numbers
            items={[
              ['Nhu cầu trong kỳ (Lead)', value.leads],
              ['Nhu cầu chuyển đổi trong kỳ', value.converted],
              ['Lượt ghi danh trong kỳ', value.enrolled],
              ['Hồ sơ trong kỳ đã hủy', value.cancelled],
              ['Thi đạt / đã dự thi xác minh', value.verifiedPassed + '/' + value.verifiedAttended],
            ]}
          />
          <button type="button" onClick={() => setCsv(true)}>
            Xuất CSV
          </button>
          <Table
            title="Theo nguồn và dịch vụ"
            rows={value.rows}
            columns={[
              ['Nguồn', (r) => r.source, (r) => r.source],
              ['Dịch vụ', (r) => r.service, (r) => r.service],
              ['Lead', (r) => r.leads, (r) => r.leads],
              ['Đã ghi danh', (r) => r.converted, (r) => r.converted],
            ]}
          />
          <Pager page={value} set={setPage} />
          {value.payments && isFinance(host) && (
            <>
              <h4>Thu và hoàn trong kỳ</h4>
              <Table
                title="Thu và hoàn trong kỳ"
                rows={value.payments}
                columns={[
                  ['Loại giao dịch', (r) => kinds[r.kind] ?? r.kind],
                  ['Bên nhận', (r) => host.label(r.recipient)],
                  ['Giao dịch', (r) => r.transactions],
                  ['Tổng tiền', (r) => vnd(r.amount), (r) => r.amount],
                ]}
              />
            </>
          )}
          {csv && (
            <Editor
              title="Xuất báo cáo theo kỳ"
              close={() => setCsv(false)}
              done={(msg) => {
                setCsv(false)
                notify(msg)
              }}
              prepare={(data) => {
                const payload = {
                  from: filter.from,
                  to: filter.to,
                  source: filter.source || null,
                  service: filter.service || null,
                  partnerId: filter.partnerId ? Number(filter.partnerId) : null,
                  courseId: filter.courseId ? Number(filter.courseId) : null,
                  reasonRef: getString(data, 'reasonRef'),
                }
                return {
                  path: 'v3/reports/cohort/export',
                  method: 'POST',
                  payload,
                  csv: 'dkhlx-cohort-v3.csv',
                  confirmation: 'Xuất số Lead và chuyển đổi theo bộ lọc đã áp dụng?',
                }
              }}
            >
              <p>
                Đang xuất: {day(filter.from)} đến trước {day(filter.to)} · {filter.source || 'Mọi nguồn'} ·{' '}
                {filter.service || 'Mọi dịch vụ'} · Đối tác {filter.partnerId || 'tất cả'} · Lớp{' '}
                {filter.courseId || 'tất cả'}.
              </p>
              <label>
                Mã yêu cầu nội bộ
                <input name="reasonRef" required maxLength={80} placeholder="BC:YEUCAU-01" />
              </label>
            </Editor>
          )}
        </>
      ) : (
        fallback
      )}
    </Panel>
  )
}

type FunnelRow = {
  owner: string
  ownerName: string
  source: string
  partner: string
  leads: number
  enrolled: number
  paying: number
  completed: number
  tuition: number
  revenue: number
  knownCost: number
  unpriced: number
}
export function Funnel() {
  const [filter, set] = useState<Filters>({})
  const partners = useRead<Partner[]>('finance/partners')
  const { value, fallback } = useRead<{
    from: string
    to: string
    rows: FunnelRow[]
    uniqueContacts: number
  }>('reports/funnel' + params(filter))
  const owners = new Map(value?.rows.map((r) => [r.owner, r.ownerName]))
  if (filter.owner && !owners.has(filter.owner)) owners.set(filter.owner, 'Đã chọn · không có dữ liệu')
  const sum = (k: 'leads' | 'enrolled' | 'paying' | 'completed') =>
    value?.rows.reduce((v, r) => v + r[k], 0) ?? 0
  return (
    <Panel title="Phễu ghi danh">
      <p>
        Ngày tạo Lead và ghi danh trực tiếp trong kỳ, tính hết ngày cuối theo giờ VN. Tỷ lệ từng dòng = ghi
        danh / Lead; không tính tỷ lệ khi không có Lead. Hoàn thành và phụ trách theo hồ sơ hiện tại.
      </p>
      {partners.value ? (
        <Filter key={params(filter) + (value?.to ?? '')} apply={set} reset={() => set({})}>
          <Dates filters={value ? { ...filter, from: value.from, to: value.to } : filter} required />
          <label>
            Nguồn
            <input name="source" defaultValue={filter.source} />
          </label>
          <label>
            Người phụ trách
            <select name="owner" defaultValue={filter.owner}>
              <option value="">Tất cả</option>
              {[...owners]
                .filter(([id]) => id)
                .map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
            </select>
          </label>
          <Partners rows={partners.value} value={filter.partnerId} />
        </Filter>
      ) : (
        partners.fallback
      )}
      {value ? (
        <>
          <Numbers
            items={[
              ['Nhu cầu (Lead)', sum('leads')],
              ['Người duy nhất', value.uniqueContacts],
              ['Lượt ghi danh', sum('enrolled')],
              ['Đã đóng', sum('paying')],
              ['Hoàn thành', sum('completed')],
            ]}
          />
          <p>Đếm nhu cầu theo mã Lead, lượt ghi danh theo mã hồ sơ và người duy nhất theo mã Contact. Một người có thể có nhiều nhu cầu và ghi danh; ghi danh trực tiếp cũng được tính.</p>
          <Table
            title="Báo cáo lượt ghi danh"
            rows={value.rows}
            columns={[
              ['Nguồn', (r) => r.source, (r) => r.source],
              ['Phụ trách', (r) => r.ownerName, (r) => r.ownerName],
              ['Đối tác', (r) => r.partner || '—', (r) => r.partner],
              ['Lead', (r) => r.leads, (r) => r.leads],
              ['Ghi danh', (r) => r.enrolled, (r) => r.enrolled],
              ['Tỷ lệ ghi danh', (r) => (r.leads ? Math.round((100 * r.enrolled) / r.leads) + '%' : '—')],
              ['Đã đóng', (r) => r.paying, (r) => r.paying],
              ['Hoàn thành', (r) => r.completed, (r) => r.completed],
              ['Học phí ròng', (r) => vnd(r.tuition), (r) => r.tuition],
              ['Doanh thu phí ròng', (r) => vnd(r.revenue), (r) => r.revenue],
              ['Giá gốc đã biết', (r) => vnd(r.knownCost), (r) => r.knownCost],
              ['Thiếu giá gốc', (r) => r.unpriced, (r) => r.unpriced],
            ]}
          />
        </>
      ) : (
        fallback
      )}
    </Panel>
  )
}

type SessionCost = {
  id: number
  externalRoomId: string
  username: string
  startedAt: string
  leads: number
  enrolled: number
  tuition: number
  revenue: number
  cost: number | null
  afterSessionCost: number | null
}
export function LiveFinance({ notify }: { notify: Finish }) {
  const host = useHost()
  const [filter, set] = useState<Filters>({})
  const [row, edit] = useState<SessionCost>()
  const { value, fallback, reload } = useRead<{ from: string; to: string; rows: SessionCost[] }>(
    'reports/live-finance' + params(filter),
  )
  return (
    <Panel title="Chi phí và doanh thu theo phiên">
      <p>
        Quy Lead về phiên có bình luận đầu tiên. Doanh thu phí không gồm học phí. Số liệu tính hết ngày cuối
        theo giờ VN.
      </p>
      <Filter key={params(filter) + (value?.to ?? '')} apply={set} reset={() => set({})}>
        <Dates filters={value ? { from: value.from, to: value.to } : filter} required />
      </Filter>
      {value ? (
        <Table
          title="Hiệu quả chi phí LIVE"
          rows={value.rows}
          columns={[
            ['Phiên', (r) => r.externalRoomId, (r) => r.externalRoomId],
            ['Kênh', (r) => r.username, (r) => r.username],
            ['Bắt đầu', (r) => host.date(r.startedAt), (r) => r.startedAt],
            ['Lead', (r) => r.leads, (r) => r.leads],
            ['Ghi danh', (r) => r.enrolled, (r) => r.enrolled],
            ['Học phí ròng', (r) => vnd(r.tuition), (r) => r.tuition],
            ['Doanh thu phí ròng', (r) => vnd(r.revenue), (r) => r.revenue],
            ['Chi phí phiên', (r) => (r.cost == null ? 'Chờ nhập' : vnd(r.cost)), (r) => r.cost],
            [
              'Sau chi phí phiên',
              (r) => (r.afterSessionCost == null ? '—' : vnd(r.afterSessionCost)),
              (r) => r.afterSessionCost,
            ],
            [
              'Thao tác',
              (r) => (
                <button type="button" onClick={() => edit(r)}>
                  Nhập chi phí
                </button>
              ),
            ],
          ]}
        />
      ) : (
        fallback
      )}
      {row && (
        <Editor
          title="Chi phí phiên LIVE"
          close={() => edit(undefined)}
          done={(msg) => {
            edit(undefined)
            notify(msg)
            reload()
          }}
          prepare={(form) => {
            const amount = funds(form, 'amount')
            return {
              path: 'reports/live-finance/' + row.id,
              method: 'PUT',
              payload: { amount },
              confirmation:
                'Ghi chi phí ' +
                vnd(amount) +
                ' cho ' +
                row.username +
                ' · phiên ' +
                row.externalRoomId +
                '?',
            }
          }}
        >
          <p>
            {row.username} · {row.externalRoomId} · {host.date(row.startedAt)}
          </p>
          <Amount name="amount" label="Chi phí" value={row.cost} />
        </Editor>
      )}
    </Panel>
  )
}
