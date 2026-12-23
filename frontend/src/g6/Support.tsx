import { useState } from 'react'
import { Grid, Options, Pager, search, useAction, useRead, type Page, type Props } from './common.tsx'

type Topic = {
  id: string
  route?: string
  title: string
  summary: string
  steps?: string[]
  sections?: { title: string; steps: string[] }[]
  screenshot?: string
}
const fold = (s: string) =>
  s.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
const target = (t: Topic) => t.route || t.id
function Steps({ steps }: { steps: string[] }) {
  return (
    <ol>
      {steps.map((step, i) => (
        <li key={i}>{step}</li>
      ))}
    </ol>
  )
}

// Use the same role-filtered body of Vietnamese guidance as the shell, not a second copy.
export function Guide({ host }: Props) {
  const [query, search] = useState('')
  const [current, choose] = useState(host.guide?.initial ?? '')
  if (!host.guide) return <p role="alert">Không tải được hướng dẫn.</p>
  const available = (host.guide.topics as Topic[]).filter((t) => host.menu.includes(target(t)))
  const groups: [string, string[]][] = [
    ['Bắt đầu', ['guide']],
    ...host.guide.groups.filter(([, ids]) => !ids.includes('guide')),
  ]
  const ordered = groups.flatMap(([, keys]) => keys.flatMap((k) => available.filter((t) => target(t) === k)))
  const index = ordered.findIndex((t) => t.id === current)
  const topic = ordered[index]
  const matching = ordered.filter((t) =>
    fold(
      [
        t.title,
        t.summary,
        ...(t.steps ?? []),
        ...(t.sections ?? []).flatMap((s) => [s.title, ...s.steps]),
      ].join(' '),
    ).includes(fold(query.trim())),
  )
  function open(id: string) {
    choose(id)
    const node = document.querySelector<HTMLElement>('.g6')
    if (node) {
      node.tabIndex = -1
      node.focus()
      node.scrollIntoView({ block: 'start' })
    }
  }
  return (
    <>
      <section>
        <label>
          Tìm chức năng hoặc thao tác
          <input
            type="search"
            value={query}
            onChange={(e) => {
              choose('')
              search(e.target.value)
            }}
            placeholder="Có thể gõ không dấu"
          />
        </label>
        {topic ? (
          <div className="g6-bar">
            <button onClick={() => open('')}>Mục lục</button>
            <span>
              Bài {index + 1}/{ordered.length}
            </span>
          </div>
        ) : (
          <p className="g6-muted">{matching.length} bài phù hợp với quyền của bạn.</p>
        )}
      </section>
      {topic ? (
        <section>
          <h3>{topic.title}</h3>
          <p>{topic.summary}</p>
          {topic.id === 'connector' && <a href="/api/integrations/connector-kit">Tải bộ kết nối Windows</a>}
          {topic.sections?.map((s) => (
            <article key={s.title}>
              <strong>{s.title}</strong>
              <Steps steps={s.steps} />
            </article>
          ))}
          {topic.steps && <Steps steps={topic.steps} />}
          {topic.screenshot === '/images/huong-dan-diem-danh.png' && (
            <img
              src={topic.screenshot}
              loading="lazy"
              alt="Màn hình điểm danh trên điện thoại với dữ liệu minh họa"
            />
          )}
          <div className="g6-bar">
            {target(topic) !== 'guide' && (
              <button className="primary" onClick={() => host.go(target(topic))}>
                Mở chức năng
              </button>
            )}
            {index > 0 && <button onClick={() => open(ordered[index - 1]!.id)}>Bài trước</button>}
            {index < ordered.length - 1 && (
              <button onClick={() => open(ordered[index + 1]!.id)}>Bài tiếp theo</button>
            )}
          </div>
        </section>
      ) : (
        <div className="g6-cards">
          {groups.map(([title, keys]) => {
            const topics = matching.filter((t) => keys.includes(target(t)))
            return topics.length ? (
              <section key={title}>
                <h3>{title}</h3>
                {topics.map((t) => (
                  <div key={t.id}>
                    <button className="g6-link" onClick={() => open(t.id)}>
                      {t.title}
                    </button>
                    <p className="g6-muted">{t.summary}</p>
                  </div>
                ))}
              </section>
            ) : null
          })}
          {!matching.length && <p>Không tìm thấy chức năng phù hợp.</p>}
        </div>
      )}
    </>
  )
}

type Summary = {
  id: number
  title: string
  area: string
  severity: string
  status: string
  updatedAt: string
}
type Fields = {
  rootCause: string
  impact: string
  progress: string
  nextDecision: string
  fixRef: string
  verification: string
}
type Detail = Fields & {
  report: Summary & {
    createdAt: string
    caseRef: string
    evidenceRef: string
    steps: string
    expected: string
    actual: string
  }
  version?: string
  reporter?: string
  nextStatuses?: string[]
  history?: {
    actor: string
    createdAt: string
    status: string
    severity: string
    note: string
    progress: string
    fixRef: string
  }[]
}
const internal: [keyof Fields, string][] = [
  ['rootCause', 'Nguyên nhân gốc'],
  ['impact', 'Ảnh hưởng'],
  ['progress', 'Tiến độ sửa'],
  ['nextDecision', 'Việc cần bàn'],
  ['fixRef', 'Mã bản sửa'],
  ['verification', 'Kết quả kiểm thử lại'],
]
const states: Record<string, string> = {
  New: 'Mới tiếp nhận',
  Investigating: 'Đang xác minh',
  NeedsDiscussion: 'Cần bàn',
  Fixing: 'Đang sửa',
  ReadyForRetest: 'Chờ kiểm thử lại',
  Closed: 'Đã đóng',
  Reopened: 'Mở lại',
}
const priority = {
  P0: 'P0 · Ngừng việc hoặc mất/sai dữ liệu nghiêm trọng',
  P1: 'P1 · Chặn nghiệp vụ chính',
  P2: 'P2 · Có cách làm khác',
  P3: 'P3 · Lỗi nhỏ',
}
const areas: Record<string, string> = {
  dashboard: 'Tổng quan và công việc',
  leads: 'Lead và ghi danh',
  live: 'TikTok LIVE',
  care: 'Hộp thư và chăm sóc',
  students: 'Học viên và hồ sơ',
  training: 'Lớp và đào tạo',
  finance: 'Tài chính và bảng giá',
  exams: 'Thi và cấp bằng',
  portal: 'Cổng thông tin',
  reports: 'Báo cáo',
  admin: 'Quản trị',
  other: 'Khác',
}
const code = (id: number) => 'BUG-' + String(id).padStart(6, '0')

export function Reports(props: Props) {
  return props.id ? <Ticket {...props} /> : <Tickets {...props} />
}
function Tickets({ host }: Props) {
  const [page, set] = useState(1)
  const [status, filter] = useState('')
  const [severity, choose] = useState('')
  const { data, pending } = useRead<Page<Summary>>(host, '/bug-reports' + search({ page, status, severity }))
  const open = (r: Summary) => host.go('bug-reports/' + r.id)
  return (
    <section>
      <p className="g6-muted">
        {host.role === 'Admin'
          ? 'Theo dõi báo lỗi của nhân viên, học viên và đối tác. Lọc “Cần bàn” để xem các quyết định còn mở.'
          : 'Bạn chỉ xem được báo lỗi của mình.'}
      </p>
      <div className="g6-form">
        <label>
          Trạng thái
          <select
            value={status}
            onChange={(e) => {
              filter(e.target.value)
              set(1)
            }}
          >
            <Options items={Object.entries(states)} blank="Tất cả" />
          </select>
        </label>
        <label>
          Mức ảnh hưởng
          <select
            value={severity}
            onChange={(e) => {
              choose(e.target.value)
              set(1)
            }}
          >
            <Options items={Object.entries(priority)} blank="Tất cả" />
          </select>
        </label>
        <button className="primary" onClick={() => document.getElementById('bug-report-open')?.click()}>
          + Gửi báo lỗi
        </button>
      </div>
      {!data ? (
        pending
      ) : (
        <>
          <Grid
            caption="Báo lỗi"
            rows={data.rows}
            scope="trang này"
            open={open}
            columns={[
              [
                'Mã',
                (r) => (
                  <button className="g6-link" onClick={() => open(r)}>
                    {code(r.id)}
                  </button>
                ),
                (r) => code(r.id),
              ],
              [
                'Tóm tắt',
                (r) => (
                  <button className="g6-link" onClick={() => open(r)}>
                    {r.title}
                  </button>
                ),
                (r) => r.title,
              ],
              ['Chức năng', (r) => areas[r.area] ?? r.area, (r) => r.area],
              ['Mức', (r) => r.severity, (r) => r.severity],
              ['Trạng thái', (r) => states[r.status] ?? r.status, (r) => r.status],
              ['Cập nhật', (r) => host.date(r.updatedAt), (r) => r.updatedAt],
            ]}
          />
          <Pager page={data} change={set} />
        </>
      )}
    </section>
  )
}
function Ticket({ host, id }: Props) {
  const [editing, edit] = useState(false)
  const action = useAction(host)
  const path = '/bug-reports/' + id
  const { data: x, pending, refresh } = useRead<Detail>(host, path)
  const back = <button onClick={() => host.go('bug-reports')}>Về danh sách</button>
  if (!x)
    return (
      <section>
        {back}
        {pending}
      </section>
    )
  const r = x.report
  const isAdmin = host.role === 'Admin' && !!x.version
  const next = (x.nextStatuses ?? []).filter(
    (k) => (k !== 'Closed' || r.status === 'ReadyForRetest') && (r.status !== 'Closed' || k === 'Reopened'),
  )
  const cancel = async () => {
    if (await action.discard()) edit(false)
  }
  return (
    <>
      <section>
        <div className="g6-bar">
          {back}
          <strong>
            {code(r.id)} · {areas[r.area] ?? r.area}
          </strong>
        </div>
        <h3>{r.title}</h3>
        <dl>
          <div>
            <dt>Trạng thái</dt>
            <dd>{states[r.status] ?? r.status}</dd>
          </div>
          <div>
            <dt>Mức ảnh hưởng</dt>
            <dd>{r.severity}</dd>
          </div>
          <div>
            <dt>Gửi lúc</dt>
            <dd>{host.date(r.createdAt)}</dd>
          </div>
          <div>
            <dt>Cập nhật</dt>
            <dd>{host.date(r.updatedAt)}</dd>
          </div>
          <div>
            <dt>Ca QA</dt>
            <dd>{r.caseRef || '—'}</dd>
          </div>
          <div>
            <dt>Bằng chứng</dt>
            <dd>{r.evidenceRef || '—'}</dd>
          </div>
          {isAdmin && (
            <div>
              <dt>Người gửi</dt>
              <dd>{x.reporter}</dd>
            </div>
          )}
        </dl>
      </section>
      <section>
        <h3>Tái hiện lỗi</h3>
        <dl>
          <div>
            <dt>Thao tác</dt>
            <dd>{r.steps}</dd>
          </div>
          <div>
            <dt>Mong đợi</dt>
            <dd>{r.expected}</dd>
          </div>
          <div>
            <dt>Thực tế</dt>
            <dd>{r.actual}</dd>
          </div>
        </dl>
      </section>
      {isAdmin && (
        <>
          <section>
            <h3>Xử lý nội bộ</h3>
            {editing ? (
              <form
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    e.stopPropagation()
                    void cancel()
                  }
                }}
                onChange={() => action.dirty()}
                onSubmit={(e) => {
                  e.preventDefault()
                  const values = Object.fromEntries(new FormData(e.currentTarget))
                  void action.run(path + '/triage', 'PUT', { ...values, version: x.version }, () => {
                    edit(false)
                    action.tell('Đã cập nhật xử lý.')
                    refresh()
                  })
                }}
              >
                <p>
                  “Cần bàn” cần câu hỏi. “Chờ kiểm thử lại” cần nguyên nhân, ảnh hưởng và mã bản sửa. Chỉ đóng
                  sau khi ghi kết quả kiểm thử lại.
                </p>
                <fieldset disabled={action.busy}>
                  <div className="g6-form">
                    <label>
                      Trạng thái
                      <select
                        name="status"
                        defaultValue={next.includes(r.status) ? r.status : next[0]}
                        required
                      >
                        <Options items={next.map((s) => [s, states[s] ?? s])} />
                      </select>
                    </label>
                    <label>
                      Mức ảnh hưởng
                      <select name="severity" defaultValue={r.severity}>
                        <Options items={Object.entries(priority)} />
                      </select>
                    </label>
                  </div>
                  <div className="g6-form">
                    {internal.map(([key, title]) => (
                      <label key={key}>
                        {title}
                        <textarea name={key} defaultValue={x[key]} maxLength={key === 'fixRef' ? 80 : 1200} />
                      </label>
                    ))}
                  </div>
                  <label>
                    Lý do cập nhật *<textarea name="note" required maxLength={800} />
                  </label>
                  <div className="g6-bar">
                    <button className="primary" disabled={action.locked}>
                      Lưu
                    </button>
                    <button type="button" onClick={cancel}>
                      Hủy
                    </button>
                  </div>
                </fieldset>
              </form>
            ) : (
              <>
                <dl>
                  {internal.map(([key, title]) => (
                    <div key={key}>
                      <dt>{title}</dt>
                      <dd>{x[key] || '—'}</dd>
                    </div>
                  ))}
                </dl>
                <div>
                  <button
                    className="primary"
                    disabled={action.locked || !next.length}
                    onClick={() => {
                      edit(true)
                      action.clear()
                    }}
                  >
                    Cập nhật xử lý
                  </button>
                </div>
              </>
            )}
            {action.feedback}
          </section>
          <section>
            <h3>Nhật ký cập nhật · 50 mục gần nhất</h3>
            {x.history?.map((h, i) => (
              <article key={i}>
                <strong>
                  {h.actor} · {host.date(h.createdAt)} · {states[h.status] ?? h.status} · {h.severity}
                </strong>
                <p className="g6-text">{h.note}</p>
                {h.progress && <p className="g6-text">{h.progress}</p>}
                {h.fixRef && <small>{h.fixRef}</small>}
              </article>
            ))}
          </section>
        </>
      )}
    </>
  )
}
