import { useState } from 'react'
import type { Host } from '../contract.ts'
import { EnrollmentForm } from './EnrollmentForm.tsx'
import { getFilter, remember, empty, type Filter } from './filters.ts'
import { Editor, Pager, Section, State, Stats, Table, field, select } from './core.tsx'
import {
  coord,
  day,
  finance,
  label,
  metaList,
  money,
  options,
  params,
  staff,
  useData,
  type Page,
  type Partner,
} from './data.ts'

type Summary = {
  id: number
  name: string | null
  phone: string
  serviceLabel: string
  service: string
  partner: string
  course: string
  status: string
  done: number
  steps: number
  missingDocuments: number
  enrollments: number
  leads: number
}
type Link = {
  id: number
  service: string
  status: string
  source: string
  followUpAt: string | null
  completedSteps: number | null
  totalSteps: number | null
}
type StudentService = { enrollmentId: number; serviceLabel: string; status: string; createdAt: string }

function StudentServices({ host, history = [] }: { host: Host; history?: StudentService[] }) {
  const current = history.filter((r) => ['Active', 'Pending'].includes(r.status))
  return (
    <Section title="Dịch vụ của học viên">
      <p><strong>Đang sử dụng:</strong> {current.length ? [...new Set(current.map((r) => r.serviceLabel))].join(' · ') : 'Không có ghi danh đang mở'}</p>
      <h3>Lịch sử dịch vụ</h3>
      {history.length ? <ul>{history.map((r) => <li key={r.enrollmentId}>{r.serviceLabel} · {label(host, r.status)} · {host.date(r.createdAt)} · #{r.enrollmentId}</li>)}</ul> : <p>Chưa ghi danh dịch vụ.</p>}
    </Section>
  )
}
type Profile = {
  id: number
  name: string | null
  consentAt: string | null
  page: number
  size: number
  serviceHistory?: StudentService[]
  enrollmentTotal: number
  leadTotal: number
  enrollments: Link[]
  leads: Link[]
}
type Interaction = {
  occurredAt: string
  source: string
  contextId: number | null
  content: string
  state: string
}
type Doc = {
  id: number
  title: string
  required: boolean
  status: string
  expiresOn: string | null
  version: string | null
}
type Progress = { operationalComplete: number; operationalTotal: number; legalEligibility: string } & Page<{
  id: number
  category: string
  source: string
  minutes: number
  verification: string
  occurredAt: string
}>
type Exams = { license: string } & Page<{
  attemptNo: number
  title: string
  startsAt: string
  result: string
  verified: boolean
}>
type Account = {
  tuitionAgreed: number
  tuitionNet: number
  adjustment: number
  signedBalance: number
  dueOn: string | null
  cancelled: boolean
  scheduleNeedsReview: boolean
  plan: { number: number; dueOn: string; amount: number; paid: number; remaining: number }[]
  entries: { kind: string; recipient: string; amount: number }[]
}
const fullName = (r: { id: number; name: string | null }) => r.name ?? 'Hồ sơ ' + r.id

export function Students({ host, route }: { host: Host; route: string }) {
  const profile = route === 'hoc-vien'
  const [filter, setFilter] = useState(() => getFilter(host, route))
  const [draft, setDraft] = useState(filter)
  const [creating, create] = useState(false)
  const partner = useData<Partner[]>(host, profile ? null : '/partners')
  const { data, error, reload } = useData<Page<Summary>>(
    host,
    (profile ? '/v3/students?' : '/enrollments?') + params({ ...filter }),
  )
  const update = (f: Filter) => {
    remember(host, route, f)
    setFilter(f)
    setDraft(f)
  }
  const open = (r: Summary) => host.go(route + '/' + r.id)
  if (creating) return <EnrollmentForm host={host} onCancel={() => create(false)} />
  return (
    <Section
      title={profile ? 'Học viên 360' : 'Danh sách học viên'}
      actions={
        staff(host) && (
          <>
            <button onClick={() => host.go('contacts')}>Ghi danh từ hồ sơ</button>
            <button className="primary" onClick={() => create(true)}>
              + Thêm học viên
            </button>
          </>
        )
      }
    >
      <form
        className="tr-section"
        onSubmit={(e) => {
          e.preventDefault()
          update({ ...draft, page: 1 })
        }}
      >
        <div className="tr-fields">
          <label className="tr-field">
            Tìm học viên
            <input
              type="search"
              maxLength={100}
              value={draft.q}
              placeholder={
                profile
                  ? host.role === 'Finance'
                    ? 'Mã hồ sơ'
                    : 'Tên hoặc mã hồ sơ'
                  : 'Tên, điện thoại, dịch vụ'
              }
              onChange={(e) => setDraft({ ...draft, q: e.target.value })}
            />
          </label>
          <label className="tr-field">
            Sắp xếp toàn bộ
            <select value={draft.sort} onChange={(e) => setDraft({ ...draft, sort: e.target.value })}>
              <option value="newest">Mới nhất</option>
              <option value="oldest">Cũ nhất</option>
              {host.role !== 'Finance' && <option value="name">Tên A–Z</option>}
              {!profile && <option value="progress">Số công đoạn đã xong</option>}
            </select>
          </label>
          {!profile && (
            <>
              <label className="tr-field">
                Trạng thái
                <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
                  <option value="">Tất cả</option>
                  {metaList(host, 'enrollmentStates').map((s) => (
                    <option key={s} value={s}>
                      {label(host, s)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="tr-field">
                Dịch vụ
                <select
                  value={draft.service}
                  onChange={(e) => setDraft({ ...draft, service: e.target.value })}
                >
                  <option value="">Tất cả</option>
                  {host.services.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label className="tr-field">
                Giấy tờ
                <select value={draft.docs} onChange={(e) => setDraft({ ...draft, docs: e.target.value })}>
                  <option value="">Tất cả</option>
                  <option value="missing">Còn thiếu</option>
                  <option value="ready">Đã đủ</option>
                </select>
              </label>
              <label className="tr-field">
                Đối tác
                <select
                  value={draft.partnerId}
                  onChange={(e) => setDraft({ ...draft, partnerId: e.target.value })}
                >
                  <option value="">Tất cả</option>
                  {partner.data?.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </div>
        <div className="tr-row">
          <button className="primary" type="submit">
            Tìm
          </button>
          <button type="button" onClick={() => update(empty())}>
            Xóa bộ lọc
          </button>
          {partner.error && <span role="alert">Không tải được bộ lọc đối tác.</span>}
        </div>
      </form>
      {data ? (
        <>
          <Table
            rows={data.rows}
            paged
            open={open}
            empty="Không có học viên phù hợp."
            columns={[
              [
                'Học viên',
                (r) => (
                  <button className="tr-link" onClick={() => open(r)}>
                    {fullName(r)}
                  </button>
                ),
                (r) => fullName(r),
              ],
              ...summaryColumns(host, profile),
            ]}
          />
          <Pager data={data} onPage={(page) => update({ ...filter, page })} />
        </>
      ) : (
        <State error={error} reload={reload} />
      )}
    </Section>
  )
}

function summaryColumns(
  host: Host,
  profile: boolean,
): [string, (row: Summary) => React.ReactNode, ((row: Summary) => string | number)?][] {
  return profile
    ? [
        ['Ghi danh', (r) => r.enrollments, (r) => r.enrollments],
        ['Nhu cầu', (r) => r.leads, (r) => r.leads],
      ]
    : [
        ['Điện thoại', (r) => r.phone],
        ['Dịch vụ / hạng bằng', (r) => r.serviceLabel ?? r.service, (r) => r.serviceLabel ?? r.service],
        ['Đối tác', (r) => r.partner, (r) => r.partner],
        ['Lớp', (r) => r.course, (r) => r.course],
        ['Trạng thái', (r) => label(host, r.status), (r) => r.status],
        ['Tiến độ', (r) => r.done + '/' + r.steps, (r) => r.done],
        ['Thiếu giấy tờ', (r) => r.missingDocuments, (r) => r.missingDocuments],
      ]
}
export function ProfileView({ host, id }: { host: Host; id: string }) {
  const [page, change] = useState(1)
  const [timeline, show] = useState(false)
  const [selected, open] = useState<Link>()
  const { data, error, reload } = useData<Profile>(host, '/v3/students/' + id + '?page=' + page)
  if (!data) return <State error={error} reload={reload} />
  if (selected) return <EnrollmentTabs host={host} row={selected} back={() => open(undefined)} />
  return (
    <>
      <Section
        title={fullName(data)}
        actions={<button onClick={() => host.go('hoc-vien')}>Danh sách</button>}
      >
        <Stats
          entries={[
            ['Hồ sơ', data.id],
            ['Ghi danh', data.enrollmentTotal],
            ['Nhu cầu', data.leadTotal],
            ...(data.consentAt
              ? [['Đã ghi nhận đồng ý', host.date(data.consentAt)] as [string, string]]
              : []),
          ]}
        />
        {['Admin', 'Advisor'].includes(host.role) && (
          <div className="tr-row">
            <button aria-pressed={!timeline} onClick={() => show(false)}>
              Ghi danh và nhu cầu
            </button>
            <button aria-pressed={timeline} onClick={() => show(true)}>
              Lịch sử tương tác
            </button>
          </div>
        )}
      </Section>
      {timeline ? (
        <Timeline host={host} id={id} />
      ) : (
        <>
          <StudentServices host={host} history={data.serviceHistory} />
          <Section title="Ghi danh">
            <Table
              rows={data.enrollments}
              open={open}
              paged
              columns={[
                [
                  'Mã',
                  (r) => (
                    <button className="tr-link" onClick={() => open(r)}>
                      #{r.id}
                    </button>
                  ),
                  (r) => r.id,
                ],
                ['Dịch vụ', (r) => r.service, (r) => r.service],
                ['Trạng thái', (r) => label(host, r.status), (r) => r.status],
                [
                  'Thao tác',
                  (r) => (
                    <div className="tr-row">
                      <button onClick={() => open(r)}>Xem hồ sơ</button>
                      {staff(host) && <button onClick={() => host.go('students/' + r.id)}>Lộ trình</button>}
                      {finance(host) && <button onClick={() => host.go('finance/' + r.id)}>Tài chính</button>}
                    </div>
                  ),
                ],
              ]}
            />
          </Section>
          {!!data.leads.length && host.menu.includes('leads') && (
            <Section title="Nhu cầu">
              <Table
                rows={data.leads}
                open={(r) => host.go('leads/' + r.id)}
                paged
                columns={[
                  [
                    'Mã',
                    (r) => (
                      <button className="tr-link" onClick={() => host.go('leads/' + r.id)}>
                        #{r.id}
                      </button>
                    ),
                    (r) => r.id,
                  ],
                  ['Dịch vụ', (r) => r.service, (r) => r.service],
                  ['Nguồn', (r) => r.source],
                  ['Trạng thái', (r) => label(host, r.status)],
                  ['Hẹn lại', (r) => host.date(r.followUpAt)],
                ]}
              />
            </Section>
          )}
          <Pager
            data={{ page: data.page, size: data.size, total: Math.max(data.enrollmentTotal, data.leadTotal) }}
            onPage={change}
          />
        </>
      )}
    </>
  )
}
function Timeline({ host, id }: { host: Host; id: string }) {
  const [query, apply] = useState({ source: '', sessionId: '', cursor: '' })
  const [previous, set] = useState<Interaction[]>([])
  const { data, error, reload } = useData<{ next: string | null; rows: Interaction[] }>(
    host,
    '/v3/students/' + id + '/timeline?' + params(query),
  )
  const rows = [...previous, ...(data?.rows ?? [])]
  return (
    <Section title="Lịch sử tương tác">
      <form
        className="tr-row"
        onSubmit={(e) => {
          e.preventDefault()
          const v = new FormData(e.currentTarget)
          set([])
          apply({ source: String(v.get('source')), sessionId: String(v.get('sessionId')), cursor: '' })
        }}
      >
        <label className="tr-field">
          Nguồn tương tác
          <select name="source">
            <option value="">Tất cả</option>
            {['Live', 'Message', 'Activity', 'Care', 'Assignment'].map((key) => (
              <option key={key} value={key}>
                {label(host, key)}
              </option>
            ))}
          </select>
        </label>
        <label className="tr-field">
          Mã phiên LIVE
          <input name="sessionId" type="number" min="1" />
        </label>
        <button>Áp dụng</button>
      </form>
      <Table
        rows={rows}
        paged
        columns={[
          ['Thời điểm', (r) => host.date(r.occurredAt), (r) => r.occurredAt],
          ['Nguồn', (r) => label(host, r.source)],
          ['Phiên', (r) => (r.source === 'Live' ? r.contextId : null)],
          ['Nội dung', (r) => r.content || label(host, r.state)],
        ]}
      />
      {!data ? (
        <State error={error} reload={reload} />
      ) : (
        data.next &&
        rows.length < 300 && (
          <button
            onClick={() => {
              set(rows)
              apply({ ...query, cursor: data.next! })
            }}
          >
            Tải thêm
          </button>
        )
      )}
    </Section>
  )
}
function EnrollmentTabs({ host, row, back }: { host: Host; row: Link; back: () => void }) {
  const choices = [
    ['Documents', 'Giấy tờ'],
    ['Operations', 'Tiến độ'],
    ['Exams', 'Sát hạch'],
    ['Finance', 'Học phí'],
  ].filter(([key]) => host.modules.includes(key!))
  const [tab, select] = useState(choices[0]?.[0])
  const [editing, block] = useState(false)
  return (
    <>
      {!editing && (
        <Section
          title={'Ghi danh #' + row.id}
          actions={<button onClick={back}>Về danh sách ghi danh</button>}
        >
          <Stats
            entries={[
              ['Dịch vụ', row.service],
              ['Trạng thái', label(host, row.status)],
              ['Tiến độ', row.totalSteps === null ? '—' : row.completedSteps + '/' + row.totalSteps],
            ]}
          />
          <div className="tr-row">
            {choices.map(([key, name]) => (
              <button key={key} aria-pressed={tab === key} onClick={() => select(key)}>
                {name}
              </button>
            ))}
          </div>
        </Section>
      )}
      {tab === 'Documents' && (
        <Documents
          host={host}
          id={row.id}
          active={['Pending', 'Active'].includes(row.status)}
          block={block}
        />
      )}
      {tab === 'Operations' && <ProgressView host={host} id={row.id} />}
      {tab === 'Exams' && <ExamView host={host} id={row.id} />}
      {tab === 'Finance' && <Ledger host={host} id={row.id} />}
    </>
  )
}
type Line = { host: Host; id: number }
export function Documents({
  host,
  id,
  active,
  block,
}: { active: boolean; block: (v: boolean) => void } & Line) {
  const [page, move] = useState(1)
  const [item, edit] = useState<Doc>()
  const { data, error, reload } = useData<Page<Doc>>(
    host,
    '/v3/enrollments/' + id + '/documents?page=' + page,
  )
  const cancel = () => {
    edit(undefined)
    block(false)
  }
  if (item && coord(host) && active)
    return (
      <Editor
        host={host}
        title={'Xác minh ' + item.title}
        initial={{ status: item.status === 'LegacyRecorded' ? 'Received' : item.status }}
        fields={(v) => [
          select(
            'status',
            'Trạng thái',
            options(host, [
              'Missing',
              'Received',
              'Verified',
              'Rejected',
              'Expired',
              ...(!item.required ? ['NotApplicable'] : []),
            ]),
            item.status,
            true,
          ),
          field('expiresOn', 'Hạn sử dụng', item.expiresOn, { type: 'date' }),
          field('evidenceRef', 'Mã tham chiếu nội bộ', '', {
            placeholder: 'HS:ABC-123',
            required: v.status === 'Verified',
            max: 80,
          }),
          select(
            'reason',
            'Lý do',
            [
              ['Unreadable', 'Không đọc được'],
              ['Incorrect', 'Sai thông tin'],
              ['Outdated', 'Hết hạn'],
              ['NotRequired', 'Không bắt buộc'],
              ['Other', 'Khác'],
            ],
            '',
            ['Rejected', 'Expired', 'NotApplicable'].includes(v.status!),
          ),
        ]}
        submit={(v) => ({
          path: '/v3/enrollments/' + id + '/documents/' + item.id,
          method: 'PUT',
          body: { ...v, expiresOn: v.expiresOn || null, version: item.version },
        })}
        onCancel={cancel}
        onSaved={() => {
          cancel()
          reload()
        }}
      />
    )
  if (!data) return <State error={error} reload={reload} />
  return (
    <Section title="Giấy tờ">
      <Table
        paged
        rows={data.rows}
        columns={[
          ['Giấy tờ', (r) => r.title, (r) => r.title],
          ['Bắt buộc', (r) => (r.required ? 'Có' : 'Không')],
          ['Trạng thái', (r) => label(host, r.status), (r) => r.status],
          ['Hạn', (r) => day(r.expiresOn), (r) => r.expiresOn],
          [
            'Thao tác',
            (r) =>
              coord(host) && active ? (
                <button
                  onClick={() => {
                    block(true)
                    edit(r)
                  }}
                >
                  Cập nhật
                </button>
              ) : (
                '—'
              ),
          ],
        ]}
      />
      <Pager data={data} onPage={move} />
    </Section>
  )
}
function ProgressView({ host, id }: Line) {
  const [page, move] = useState(1)
  const { data, error, reload } = useData<Progress>(host, '/v3/enrollments/' + id + '/progress?page=' + page)
  if (!data) return <State error={error} reload={reload} />
  return (
    <Section title="Tiến độ">
      <Stats
        entries={[
          ['Bước đã xử lý', data.operationalComplete + '/' + data.operationalTotal],
          ['Điều kiện pháp lý', label(host, data.legalEligibility)],
        ]}
      />
      <Table
        rows={data.rows}
        paged
        columns={[
          ['Hạng mục', (r) => label(host, r.category)],
          ['Nguồn', (r) => label(host, r.source)],
          ['Số phút', (r) => r.minutes, (r) => r.minutes],
          ['Xác minh', (r) => label(host, r.verification)],
          ['Thời điểm', (r) => host.date(r.occurredAt), (r) => r.occurredAt],
        ]}
      />
      <Pager data={data} onPage={move} />
    </Section>
  )
}
function ExamView({ host, id }: Line) {
  const [page, move] = useState(1)
  const { data, error, reload } = useData<Exams>(host, '/v3/enrollments/' + id + '/exams?page=' + page)
  if (!data) return <State error={error} reload={reload} />
  return (
    <Section title="Sát hạch">
      <Stats entries={[['GPLX', label(host, data.license)]]} />
      <Table
        rows={data.rows}
        paged
        columns={[
          ['Lượt', (r) => r.attemptNo, (r) => r.attemptNo],
          ['Đợt', (r) => r.title],
          ['Thời điểm', (r) => host.date(r.startsAt), (r) => r.startsAt],
          ['Kết quả', (r) => label(host, r.result)],
          ['Xác minh', (r) => (r.verified ? 'Đã xác minh' : 'Chưa xác minh')],
        ]}
      />
      <Pager data={data} onPage={move} />
    </Section>
  )
}
function Ledger({ host, id }: Line) {
  const { data, error, reload } = useData<Account>(host, '/v3/enrollments/' + id + '/receivable')
  if (!data) return <State error={error} reload={reload} />
  return (
    <Section title="Học phí">
      <Stats
        entries={[
          ['Thỏa thuận', money(data.tuitionAgreed)],
          ['Đã thu ròng', money(data.tuitionNet)],
          ['Điều chỉnh', money(data.adjustment)],
          [data.signedBalance < 0 ? 'Thu thừa' : 'Còn phải thu', money(Math.abs(data.signedBalance))],
          ['Hạn chung', day(data.dueOn)],
        ]}
      />
      {data.cancelled && <p>Hồ sơ đã hủy. Chỉ hiển thị lịch sử thu và hoàn.</p>}
      {data.scheduleNeedsReview && <p>Tổng các đợt cần rà soát sau khi điều chỉnh học phí.</p>}
      <Table
        rows={data.plan}
        columns={[
          ['Đợt', (r) => r.number, (r) => r.number],
          ['Ngày đến hạn', (r) => day(r.dueOn), (r) => r.dueOn],
          ['Số tiền', (r) => money(r.amount), (r) => r.amount],
          ['Đã thu', (r) => money(r.paid), (r) => r.paid],
          ['Còn lại', (r) => money(r.remaining), (r) => r.remaining],
        ]}
      />
      <Table
        rows={data.entries}
        columns={[
          ['Loại giao dịch', (r) => label(host, r.kind)],
          ['Bên nhận', (r) => label(host, r.recipient)],
          ['Số tiền', (r) => money(r.amount), (r) => r.amount],
        ]}
      />
    </Section>
  )
}
