import { confirmDialog } from '../confirmation.ts'
import { useEffect, useState } from 'react'
import type { Host } from '../contract.ts'
import { Grid, Options, useAction, useRead, type Props } from './common.tsx'

type Summary = {
  id: number
  name: string
  service: string
  course: string | null
  status: string
  handoverStatus?: string
  progress: number
}
type Step = {
  id: number
  title: string
  status: string
  dueAt: string | null
  completedAt: string | null
  position: number
  version: string
}
type Details = Summary & {
  steps: Step[]
  partner?: string | null
  version?: string
  phone?: string
  sessions: {
    id: number
    title: string
    location: string
    format: string
    instructor: string | null
    startAt: string
    endAt: string
  }[]
  documents: { id: number; title: string; complete: boolean }[]
  tuitionAgreed?: number
  tuitionPaid?: number
  scheduleNeedsReview?: boolean
  payments?: { paidAt: string; recipient: string; kind: string; amount: number }[]
  installments?: { number: number; dueOn: string; amount: number; paid: number; remaining: number }[]
}
const money = (v: number) => (Number.isSafeInteger(v) ? v.toLocaleString('vi-VN') + ' ₫' : 'Chưa xác định')
function Tuition({ x, host }: { x: Details; host: Host }) {
  const { tuitionAgreed, tuitionPaid } = x
  if (tuitionAgreed === undefined || tuitionPaid === undefined) return <p>Không có dữ liệu học phí.</p>
  const delta = tuitionAgreed - tuitionPaid
  return (
    <section>
      <h3>Học phí</h3>
      <dl>
        <div>
          <dt>Thỏa thuận</dt>
          <dd>{money(tuitionAgreed)}</dd>
        </div>
        <div>
          <dt>Đã đóng ròng</dt>
          <dd>{money(tuitionPaid)}</dd>
        </div>
        <div>
          <dt>{x.status === 'Cancelled' ? 'Đã hủy' : delta < 0 ? 'Thu thừa' : 'Còn lại'}</dt>
          <dd>{money(x.status === 'Cancelled' ? 0 : Math.abs(delta))}</dd>
        </div>
      </dl>
      <Grid
        caption="Các lần thu và hoàn"
        rows={(x.payments ?? []).filter((p) => ['TuitionReceipt', 'TuitionRefund'].includes(p.kind))}
        columns={[
          ['Loại', (p) => host.label(p.kind), (p) => p.kind],
          ['Bên nhận', (p) => host.label(p.recipient), (p) => p.recipient],
          ['Số tiền', (p) => money(p.amount), (p) => p.amount],
          ['Ngày', (p) => host.date(p.paidAt), (p) => p.paidAt],
        ]}
      />
      <h3>Các đợt học phí</h3>
      {x.scheduleNeedsReview ? (
        <p>Lịch đóng đang được rà soát.</p>
      ) : (
        <Grid
          caption="Các đợt học phí"
          rows={x.installments ?? []}
          columns={[
            ['Đợt', (p) => p.number, (p) => p.number],
            ['Hạn đóng', (p) => p.dueOn.split('-').reverse().join('/'), (p) => p.dueOn],
            ['Phải đóng', (p) => money(p.amount), (p) => p.amount],
            ['Đã phân bổ', (p) => money(p.paid), (p) => p.paid],
            ['Còn lại', (p) => money(p.remaining), (p) => p.remaining],
          ]}
        />
      )}
    </section>
  )
}
function Progress({ value }: { value: number }) {
  return (
    <div>
      <p>{value}% công đoạn đã xử lý</p>
      <progress value={value} max="100" aria-label="Tiến độ xử lý" />
    </div>
  )
}
export function Portal(props: Props) {
  return props.id ? <RecordView {...props} /> : <Portfolio {...props} />
}
function Portfolio({ host }: Props) {
  const { data, pending } = useRead<Summary[]>(host, '/portal/enrollments')
  const partner = host.role === 'Partner'
  return (
    <section>
      <h3>{partner ? 'Học viên đã bàn giao' : 'Các lần ghi danh của tôi'}</h3>
      {!data ? (
        pending
      ) : !data.length ? (
        <p>Chưa có hồ sơ được liên kết hoặc bàn giao hợp lệ.</p>
      ) : (
        <div className="g6-cards">
          {data.map((r) => (
            <article key={r.id}>
              <strong>
                #{r.id} · {r.name}
              </strong>
              <p>
                {r.service} · {r.course || 'Chưa có lớp'}
              </p>
              <p>
                {host.label(r.status)}
                {partner && r.handoverStatus ? ' · ' + host.label(r.handoverStatus) : ''}
              </p>
              <Progress value={r.progress} />
              <button className="primary" onClick={() => host.go('portal/' + r.id)}>
                Xem chi tiết
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
function RecordView({ host, id }: Props) {
  const path = '/portal/enrollments/' + id
  const detail = useRead<Details>(host, path)
  const action = useAction(host)
  const [editing, edit] = useState<Step>()
  const [rejected, reject] = useState(false)
  const x = detail.data
  const partner = host.role === 'Partner'
  const back = <button onClick={() => host.go('portal')}>Về danh sách</button>
  if (rejected)
    return (
      <section>
        <p role="status">Đã từ chối bàn giao.</p>
        {back}
      </section>
    )
  if (!x)
    return (
      <section>
        {back}
        {detail.pending}
      </section>
    )
  const open = partner && ['Pending', 'Active'].includes(x.status)
  async function decide(status: 'Accepted' | 'Rejected') {
    if (
      !x?.version ||
      !await confirmDialog((status === 'Accepted' ? 'Tiếp nhận' : 'Từ chối') + ' hồ sơ #' + id + '?')
    )
      return
    void action.run(path + '/handover', 'PUT', { status, version: x.version }, () => {
      if (status === 'Rejected') reject(true)
      else {
        action.tell('Đã tiếp nhận hồ sơ.')
        detail.refresh()
      }
    })
  }
  return (
    <>
      <section>
        <div className="g6-bar">
          {back}
          <h3>
            HV #{id} · {x.name}
          </h3>
        </div>
        <p>{x.service}</p>
        <dl>
          <div>
            <dt>Trạng thái</dt>
            <dd>{host.label(x.status)}</dd>
          </div>
          <div>
            <dt>Lớp</dt>
            <dd>{x.course || 'Chưa có lớp'}</dd>
          </div>
          {partner ? (
            <>
              <div>
                <dt>Điện thoại</dt>
                <dd>{x.phone}</dd>
              </div>
              <div>
                <dt>Bàn giao</dt>
                <dd>{host.label(x.handoverStatus ?? '')}</dd>
              </div>
            </>
          ) : (
            <div>
              <dt>Đối tác</dt>
              <dd>{x.partner || '—'}</dd>
            </div>
          )}
        </dl>
        <Progress value={x.progress} />
        {open && x.handoverStatus === 'Sent' && x.version && (
          <div className="g6-bar">
            <button disabled={action.locked} className="primary" onClick={() => decide('Accepted')}>
              Tiếp nhận
            </button>
            <button disabled={action.locked} onClick={() => decide('Rejected')}>
              Từ chối
            </button>
          </div>
        )}
        {!editing && action.feedback}
      </section>
      <section>
        <h3>Lộ trình</h3>
        {x.steps.map((s) => (
          <article key={s.id}>
            <strong>
              {s.position}. {s.title} · {host.label(s.status)}
            </strong>
            <small>
              Dự kiến: {host.date(s.dueAt)} · Hoàn thành: {host.date(s.completedAt)}
            </small>
            {open &&
              x.handoverStatus === 'Accepted' &&
              s.version &&
              (editing?.id === s.id ? (
                <form
                  onChange={() => action.dirty()}
                  onSubmit={(e) => {
                    e.preventDefault()
                    const status = new FormData(e.currentTarget).get('status')
                    void action.run(path + '/steps/' + s.id, 'PUT', { status, version: s.version }, () => {
                      edit(undefined)
                      action.tell('Đã cập nhật công đoạn.')
                      detail.refresh()
                    })
                  }}
                >
                  <label>
                    Trạng thái
                    <select
                      disabled={action.busy}
                      name="status"
                      defaultValue={s.status === 'Skipped' ? '' : s.status}
                      required
                    >
                      <Options
                        blank="Chọn trạng thái"
                        items={['Pending', 'InProgress', 'Done', 'Blocked'].map((k) => [k, host.label(k)])}
                      />
                    </select>
                  </label>
                  {action.feedback}
                  <div className="g6-bar">
                    <button className="primary" disabled={action.locked}>
                      Lưu
                    </button>
                    <button
                      type="button"
                      disabled={action.busy}
                      onClick={async () => {
                        if (await action.discard()) edit(undefined)
                      }}
                    >
                      Hủy
                    </button>
                  </div>
                </form>
              ) : (
                <div>
                  <button
                    disabled={action.locked || !!editing}
                    onClick={() => {
                      action.clear()
                      edit(s)
                    }}
                  >
                    Cập nhật
                  </button>
                </div>
              ))}
          </article>
        ))}
        {!x.steps.length && <p>Chưa có công đoạn.</p>}
      </section>
      <section>
        <h3>Checklist hồ sơ</h3>
        <Grid
          caption="Giấy tờ"
          rows={x.documents}
          columns={[
            ['Giấy tờ', (d) => d.title, (d) => d.title],
            ['Trạng thái', (d) => host.label(d.complete ? 'Done' : 'Pending'), (d) => Number(d.complete)],
          ]}
        />
      </section>
      <section>
        <h3>Lịch đào tạo</h3>
        <Grid
          caption="Lịch đào tạo"
          rows={x.sessions}
          columns={[
            ['Nội dung', (s) => s.title, (s) => s.title],
            ['Bắt đầu', (s) => host.date(s.startAt), (s) => s.startAt],
            ['Kết thúc', (s) => host.date(s.endAt), (s) => s.endAt],
            ['Địa điểm', (s) => s.location, (s) => s.location],
            [
              'Loại',
              (s) =>
                s.format === 'Theory'
                  ? 'Lý thuyết'
                  : s.format === 'Practice'
                    ? 'Thực hành'
                    : host.label(s.format),
              (s) => s.format,
            ],
            ['Giáo viên', (s) => s.instructor, (s) => s.instructor],
          ]}
        />
      </section>
      {!partner && <Tuition host={host} x={x} />}
    </>
  )
}

// Keep the nonce out of component output, reports and persisted settings. A GET never marks attendance.
export function CheckIn({ host, id }: Props) {
  const action = useAction(host)
  const [done, finish] = useState(false)
  useEffect(() => {
    if (done) window.history.replaceState(null, '', '#/portal')
  }, [done])
  return (
    <section>
      {done ? (
        <>
          <p role="status">Đã nhận xác nhận điểm danh. Giáo viên sẽ xác nhận số phút.</p>
          <div>
            <button onClick={() => host.go('portal')}>Về cổng thông tin</button>
          </div>
        </>
      ) : (
        <>
          <p>Chỉ xác nhận khi bạn có mặt tại buổi học.</p>
          <div>
            <button
              className="primary"
              disabled={action.locked}
              onClick={() => {
                void action.run('/portal/attendance', 'POST', { token: id }, () => finish(true))
              }}
            >
              Xác nhận có mặt
            </button>
          </div>
          {action.feedback}
        </>
      )}
    </section>
  )
}
