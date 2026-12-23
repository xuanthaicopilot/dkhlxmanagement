import { confirmDialog } from '../confirmation.ts'
import { useState } from 'react'
import { Grid, Options, Pager, useRead, useAction, search, type Props, type Page } from './common.tsx'
type Logs = {
  at: string
  actorName: string
  action: string
  entity: string
  recordId: string
  detail: string
}
type Run = { at: string; trigger: string; enrollmentId: number | null; result: string }
type Jobs = { enabled: boolean; triggers: string[]; history: Page<Run> }
type Output = { preview: boolean; count: number; created: number }
const names: Record<string, string> = {
  OverdueTuition: 'Học phí quá hạn',
  MissingDocuments: 'Thiếu giấy tờ',
  UpcomingExam: 'Sắp thi',
  UpcomingCourse: 'Sắp khai giảng',
  BlockedStep: 'Bước bị vướng',
  TaskCreated: 'Đã tạo việc',
  ExistingTask: 'Đã có việc đang mở',
  Error: 'Lỗi',
  Create: 'Tạo',
  Update: 'Cập nhật',
  Convert: 'Ghi danh',
  Append: 'Ghi giao dịch',
  ExportCsv: 'Xuất CSV',
  ExportCalendar: 'Tải lịch',
  Contact: 'Hồ sơ cá nhân',
  Enrollment: 'Ghi danh',
  Payment: 'Giao dịch',
  Session: 'Buổi học',
  Lead: 'Lead',
  DocumentCheck: 'Checklist',
  LicenseDelivery: 'Bàn giao bằng',
  EnrollmentLeave: 'Bảo lưu',
  TuitionInstallments: 'Đợt học phí',
  ExamAttempt: 'Lượt thi',
  ExamRound: 'Đợt thi',
  Attendance: 'Điểm danh',
  ServicePrice: 'Bảng giá',
  AdvisorPrice: 'Giá CTV',
  LiveSessionCost: 'Chi phí LIVE',
  CustomerNotice: 'Nhắc khách',
  GrantNotice: 'Ghi nhận đồng ý tư vấn',
  WithdrawNotice: 'Rút quyền tư vấn',
  SubmitNotice: 'Chuyển tin tới cổng gửi',
}
const readable = (k: string) => (Object.hasOwn(names, k) ? names[k] : k)
function changes(text: string) {
  try {
    const parsed = JSON.parse(text)
    if (parsed && Object.hasOwn(parsed, 'before') && Object.hasOwn(parsed, 'after'))
      return (
        <details>
          <summary>Xem thay đổi</summary>
          <strong>Trước</strong>
          <pre>{JSON.stringify(parsed.before, null, 2)}</pre>
          <strong>Sau</strong>
          <pre>{JSON.stringify(parsed.after, null, 2)}</pre>
        </details>
      )
  } catch {
    /* Most audits are ordinary text. */
  }
  return text
}
export function Audit({ host }: Props) {
  const [filters, set] = useState<Record<string, string>>({})
  const [page, turn] = useState(1)
  const { data, pending } = useRead<Page<Logs>>(host, '/admin/audit' + search({ ...filters, page }))
  return (
    <section>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          set(
            Object.fromEntries(
              ['from', 'to', 'entity', 'action', 'order'].map((k) => [k, String(f.get(k) ?? '').trim()]),
            ),
          )
          turn(1)
        }}
      >
        <div className="g6-form">
          <label>
            Từ ngày (giờ VN)
            <input type="date" name="from" />
          </label>
          <label>
            Đến ngày (giờ VN)
            <input type="date" name="to" />
          </label>
          <label>
            Hành động
            <select name="action">
              <Options
                blank="Tất cả"
                items={['Create', 'Update', 'Convert', 'Append', 'ExportCsv', 'ExportCalendar'].map((k) => [
                  k,
                  readable(k)!,
                ])}
              />
            </select>
          </label>
          <label>
            Đối tượng (mã nghiệp vụ)
            <input name="entity" placeholder="Ví dụ: Lead" />
          </label>
          <label>
            Thứ tự
            <select name="order">
              <Options
                items={[
                  ['newest', 'Gần nhất'],
                  ['oldest', 'Cũ nhất'],
                ]}
              />
            </select>
          </label>
        </div>
        <div className="g6-bar">
          <button className="primary">Lọc nhật ký</button>
          <button
            type="reset"
            onClick={() => {
              set({})
              turn(1)
            }}
          >
            Xóa bộ lọc
          </button>
        </div>
      </form>
      {!data ? (
        pending
      ) : (
        <>
          <Grid
            caption="Nhật ký thao tác"
            rows={data.rows}
            scope="trang này"
            columns={[
              ['Thời gian', (r) => host.date(r.at), (r) => r.at],
              [
                'Người thực hiện',
                (r) => (r.actorName === 'system' ? 'Hệ thống' : r.actorName),
                (r) => r.actorName,
              ],
              ['Hành động', (r) => readable(r.action), (r) => r.action],
              ['Đối tượng', (r) => readable(r.entity), (r) => r.entity],
              ['Mã / số dòng', (r) => r.recordId, (r) => r.recordId],
              ['Lý do / thay đổi', (r) => changes(r.detail)],
            ]}
          />
          <Pager page={data} change={turn} />
        </>
      )}
    </section>
  )
}
export function Backups({ host }: Props) {
  const {
    data: s,
    pending,
    refresh,
  } = useRead<{
    enabled: boolean
    hourVietnam: number
    lastVerifiedAt: string | null
    lastFailure: string | null
  }>(host, '/admin/backups/status')
  if (!s) return pending
  return (
    <section>
      <h3>Trạng thái sao lưu tự động</h3>
      <dl>
        <div>
          <dt>Lịch tự động</dt>
          <dd>{s.enabled ? 'Mỗi ngày lúc ' + s.hourVietnam + ':00 (giờ VN)' : 'Chưa cấu hình'}</dd>
        </div>
        <div>
          <dt>Bản sao xác minh gần nhất</dt>
          <dd>{s.lastVerifiedAt ? host.date(s.lastVerifiedAt) : 'Chưa có'}</dd>
        </div>
        <div>
          <dt>Lỗi gần nhất</dt>
          <dd>{s.lastFailure || '—'}</dd>
        </div>
      </dl>
      <div>
        <button onClick={refresh}>Làm mới</button>
      </div>
    </section>
  )
}
export function Reminders({ host }: Props) {
  const [page, turn] = useState(1)
  const [trigger, set] = useState('')
  const [result, filter] = useState('')
  const [rule, select] = useState('')
  const [verified, preview] = useState('')
  const action = useAction(host)
  const { data, pending, refresh } = useRead<Jobs>(
    host,
    '/office-automation' + search({ page, trigger, result }),
  )
  if (!data) return pending
  const options = data.triggers.map((t) => [t, readable(t) ?? t] as const)
  const current = rule || data.triggers[0] || ''
  const run = async (dry: boolean) => {
    if (
      !data.triggers.includes(current) ||
      (!dry && (verified !== current || !await confirmDialog('Tạo việc cho các hồ sơ hiện thỏa điều kiện?')))
    )
      return
    preview('')
    void action.run<Output>(
      '/office-automation/run',
      'POST',
      { trigger: current, preview: dry },
      (out) => {
        if (dry && out.preview) {
          preview(current)
          action.tell('Khớp ' + out.count + ' hồ sơ hoặc lượt thi. Chưa tạo việc.')
        } else if (!dry && !out.preview) {
          action.tell('Đã tạo ' + out.created + ' việc.')
          turn(1)
          refresh()
        } else action.show('Cần đối chiếu kết quả thực hiện.')
      },
      dry,
    )
  }
  return (
    <>
      <section>
        <p>{data.enabled ? 'Lịch tự động chạy mỗi 10 phút.' : 'Chế độ thao tác thủ công.'}</p>
        <div className="g6-form">
          <label>
            Điều kiện chạy
            <select
              value={current}
              disabled={action.busy}
              onChange={(e) => {
                select(e.target.value)
                preview('')
                action.clear()
              }}
            >
              <Options items={options} />
            </select>
          </label>
          <button className="primary" disabled={action.locked || !current} onClick={() => run(true)}>
            Chạy thử, không lưu
          </button>
          <button disabled={action.locked || !current || verified !== current} onClick={() => run(false)}>
            Tạo việc
          </button>
        </div>
        {action.feedback}
      </section>
      <section>
        <h3>Lịch sử chạy</h3>
        <div className="g6-form">
          <label>
            Điều kiện
            <select
              disabled={action.busy}
              value={trigger}
              onChange={(e) => {
                set(e.target.value)
                turn(1)
              }}
            >
              <Options blank="Tất cả" items={options} />
            </select>
          </label>
          <label>
            Kết quả
            <select
              disabled={action.busy}
              value={result}
              onChange={(e) => {
                filter(e.target.value)
                turn(1)
              }}
            >
              <Options
                blank="Tất cả"
                items={['TaskCreated', 'ExistingTask', 'Error'].map((k) => [k, readable(k)!])}
              />
            </select>
          </label>
        </div>
        <Grid
          caption="Lịch sử chạy"
          rows={data.history.rows}
          scope="trang này"
          columns={[
            ['Thời gian', (r) => host.date(r.at), (r) => r.at],
            ['Điều kiện', (r) => readable(r.trigger), (r) => r.trigger],
            [
              'Hồ sơ',
              (r) =>
                r.enrollmentId && host.menu.includes('students') ? (
                  <button className="g6-link" onClick={() => host.go('students/' + r.enrollmentId)}>
                    #{r.enrollmentId}
                  </button>
                ) : (
                  '—'
                ),
            ],
            ['Kết quả', (r) => readable(r.result), (r) => r.result],
          ]}
        />
        <Pager page={data.history} change={turn} />
      </section>
    </>
  )
}
