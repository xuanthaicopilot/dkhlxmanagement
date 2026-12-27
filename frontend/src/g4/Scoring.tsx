import { useState } from 'react'
import { RequestError } from '../contract.ts'
import {
  Action,
  api,
  Choices,
  Grid,
  LocalError,
  Metrics,
  number,
  Pager,
  Panel,
  query,
  useHost,
  useRead,
  value,
} from './ui.tsx'
import { AIStatus } from './Session.tsx'

const grades: Record<string, string> = {
  HOT: 'Nóng',
  WARM: 'Ấm',
  POTENTIAL: 'Tiềm năng',
  COLD: 'Lạnh',
  UNQUALIFIED: 'Chưa đủ điểm',
}
const eligibility: Record<string, string> = {
  ELIGIBLE: 'Đủ vùng phục vụ',
  SERVICE_UNSUPPORTED: 'Dịch vụ chưa hỗ trợ',
  LOCATION_UNKNOWN: 'Chưa rõ khu vực',
  OUT_OF_SERVICE_AREA: 'Ngoài vùng',
  TRAVEL_CONFIRMATION_REQUIRED: 'Cần xác nhận đi lại',
}
const care: Record<string, string> = {
  OVERDUE: 'Có việc quá hạn',
  OPEN: 'Có việc đang mở',
  NONE: 'Chưa có việc đang mở',
}
const weights: Record<string, string> = {
  intent: 'Ý định',
  fit: 'Khả năng phục vụ',
  readiness: 'Mức sẵn sàng',
  contact: 'Khả năng liên hệ',
  recency: 'Tương tác gần',
}
const thresholds: Record<string, string> = { hot: 'Nóng', warm: 'Ấm', potential: 'Tiềm năng', cold: 'Lạnh' }
const path = 'lead-intelligence'
type Values = Record<string, number>
type Policy = { version: string; weights: Values; thresholds: Values }
type Change = Omit<Policy, 'version'> & { reason: string; expectedVersion: string }
type Proposal = {
  scale: { total: number; current: string; proposed: string }[]
  examples: {
    leadId: number
    current: number
    currentGrade: string
    proposed: number
    proposedGrade: string
  }[]
}
type LeadScore = {
  leadId: number
  name: string
  service: string
  total: number
  grade: string
  eligibility: string
  permission: string
  hasPhone: boolean
  care: string
  sessionId: number
  createdAtUtc: string
}
type Result = {
  total: number
  grade: string
  model: string
  eligibility: string
  purchaseIntent: number
  serviceFit: number
  readiness: number
  contactability: number
  recency: number
  doNotContact: boolean
  phonePermission: boolean
}
type Evidence = {
  candidateEvidence: { id: number; content: string }[]
  history: { id: number; evidenceId: number; createdAtUtc: string; score: Result; total: number }[]
  conversation: {
    occurredAt: string
    customerComment: string
    hostReply: string
    liveSessionId: number
    commentId: number
  }[]
  insights: { sessionId: number; createdAtUtc: string; result: { tags: string[]; evidenceIds: number[] } }[]
  postLiveAIEnabled: boolean
  matchingEnabled: boolean
}
type Batch = { model: string; results: { leadId: number; status: string; total: number; grade: string }[] }

function Scales({ labels, values }: { labels: Record<string, string>; values: Values }) {
  return <Metrics items={Object.entries(labels).map(([k, title]) => [title, values[k]])} />
}
function Config() {
  const host = useHost()
  const url = path + '/configuration'
  const {
    data: d,
    status,
    reload,
  } = useRead<{
    ready: boolean
    active: Policy
    history: { policy: Policy; createdAtUtc: string; reason: string }[]
  }>(url)
  const [preview, show] = useState<{ input: Change; output: Proposal } | null>(null)
  if (!d) return status
  const p = d.active
  const field = (labels: Record<string, string>, values: Values, min: number) =>
    Object.entries(labels).map(([k, name]) => (
      <label key={k}>
        {name}
        <input type="number" name={k} min={min} max={100} required defaultValue={values[k]} />
      </label>
    ))
  return (
    <>
      <Panel title="Cấu hình điểm Lead">
        <p>Phiên bản hiện tại: {p.version}</p>
        <Scales labels={weights} values={p.weights} />
        <Scales labels={thresholds} values={p.thresholds} />
        {!d.ready ? (
          <p>Chỉ xem. Chưa có bảng cấu hình trên máy chủ.</p>
        ) : (
          <div className="lc-row">
            <Action
              text="Sửa cấu hình"
              confirm="Xem trước thay đổi"
              run={async (f, s) => {
                const numbers = (labels: Record<string, string>) =>
                  Object.fromEntries(Object.keys(labels).map((k) => [k, number(f, k)]))
                const input = {
                  weights: numbers(weights),
                  thresholds: numbers(thresholds),
                  reason: value(f, 'reason'),
                  expectedVersion: p.version,
                }
                if (Object.values(input.weights).reduce((a, b) => a + b, 0) !== 100)
                  throw new LocalError('Tổng 5 trọng số phải bằng 100.')
                if (Object.values(input.thresholds).some((v, i, all) => i > 0 && v >= all[i - 1]!))
                  throw new LocalError('Ngưỡng phải theo thứ tự Lạnh < Tiềm năng < Ấm < Nóng.')
                const output = await api<Proposal>(host, s, url + '/preview', 'POST', input)
                if (!s.aborted) show({ input, output })
              }}
            >
              <strong>Trọng số · tổng bằng 100</strong>
              {field(weights, preview?.input.weights ?? p.weights, 0)}
              <strong>Ngưỡng tối thiểu</strong>
              {field(thresholds, preview?.input.thresholds ?? p.thresholds, 1)}
              <label>
                Lý do thay đổi
                <textarea required name="reason" defaultValue={preview?.input.reason} maxLength={300} />
              </label>
            </Action>
            <button
              onClick={() => {
                show(null)
                reload()
              }}
            >
              Tải lại cấu hình
            </button>
          </div>
        )}
      </Panel>
      {preview && (
        <Panel title="Xem trước cấu hình điểm">
          <p>Chưa lưu. {preview.input.reason}</p>
          <Scales labels={weights} values={preview.input.weights} />
          <Scales labels={thresholds} values={preview.input.thresholds} />
          <Grid
            rows={preview.output.scale}
            cols={[
              ['Điểm', (r) => r.total],
              ['Hiện tại', (r) => grades[r.current]],
              ['Đề xuất', (r) => grades[r.proposed]],
            ]}
          />
          <Grid
            rows={preview.output.examples}
            empty="Chưa có Lead đủ dữ kiện tính mẫu."
            cols={[
              ['Lead', (r) => '#' + r.leadId],
              ['Hiện tại', (r) => r.current + ' · ' + grades[r.currentGrade]],
              ['Đề xuất', (r) => r.proposed + ' · ' + grades[r.proposedGrade]],
            ]}
          />
          <div className="lc-row">
            <Action
              text="Áp dụng cấu hình"
              primary
              run={async (_, s) => {
                await api(host, s, url, 'POST', preview.input)
                if (!s.aborted) {
                  show(null)
                  reload()
                }
              }}
            >
              Chỉ áp dụng cho lần chấm mới. Không ghi đè lịch sử điểm.
            </Action>
            <button onClick={() => show(null)}>Bỏ đề xuất</button>
          </div>
        </Panel>
      )}
      <Panel title="Lịch sử phiên bản">
        <Grid
          rows={d.history}
          cols={[
            ['Phiên bản', (r) => r.policy.version],
            ['Thời điểm', (r) => host.date(r.createdAtUtc), (r) => r.createdAtUtc],
            ['Lý do', (r) => r.reason],
            [
              'Trọng số',
              (r) =>
                Object.keys(weights)
                  .map((k) => r.policy.weights[k])
                  .join(' / '),
            ],
            [
              'Ngưỡng',
              (r) =>
                Object.keys(thresholds)
                  .map((k) => r.policy.thresholds[k])
                  .join(' / '),
            ],
          ]}
        />
      </Panel>
    </>
  )
}

function ScoreDetail({ id }: { id: number }) {
  const host = useHost()
  const url = 'leads/' + id + '/intelligence'
  const { data: d, status, reload } = useRead<Evidence>(url)
  const [preview, set] = useState<{ input: Record<string, unknown>; output: Result } | null>(null)
  if (!d) return status
  return (
    <>
      <Panel title={'Điểm và dẫn chứng Lead #' + id}>
        <div className="lc-row">
          <button onClick={() => host.go('leads/' + id)}>Mở Lead</button>
          {!!d.candidateEvidence.length && (
            <Action
              text="Chấm điểm"
              confirm="Xem trước"
              run={async (f, s) => {
                const input = {
                  evidenceId: number(f, 'evidenceId'),
                  intent: number(f, 'intent'),
                  readiness: number(f, 'readiness'),
                  daysUntilService: value(f, 'days') ? number(f, 'days') : null,
                  preferredArea: value(f, 'area'),
                  travelConfirmed: f.has('travelConfirmed'),
                  travelUnavailable: f.has('travelUnavailable'),
                  phoneVerified: f.has('phoneVerified'),
                }
                if (input.travelConfirmed && input.travelUnavailable)
                  throw new LocalError('Không chọn đồng thời có thể và không thể di chuyển.')
                const output = await api<Result>(host, s, url + '/score?preview=true', 'POST', input)
                if (!s.aborted) set({ input, output })
              }}
            >
              <label>
                Bình luận
                <select name="evidenceId" required>
                  {d.candidateEvidence.map((x) => (
                    <option key={x.id} value={x.id}>
                      #{x.id} · {x.content}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Ý định
                <select name="intent">
                  {[
                    'Không có nhu cầu',
                    'Tham khảo',
                    'Xác nhận nhu cầu',
                    'Hỏi cho nhu cầu cá nhân',
                    'Yêu cầu đăng ký hoặc tư vấn',
                  ].map((v, i) => (
                    <option key={i} value={i}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Mức chuẩn bị
                <select name="readiness">
                  {['Chưa rõ', 'Đang chuẩn bị', 'Có thông tin cần xác minh', 'Sẵn sàng'].map((v, i) => (
                    <option key={i} value={i}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Số ngày đến khi cần dịch vụ
                <input name="days" type="number" min="0" max="36500" />
              </label>
              <label>
                Khu vực mong muốn
                <input name="area" maxLength={160} />
              </label>
              <label>
                <input type="checkbox" name="travelConfirmed" />
                Khách xác nhận có thể đến khu vực phục vụ
              </label>
              <label>
                <input type="checkbox" name="travelUnavailable" />
                Khách xác nhận không thể đến khu vực phục vụ
              </label>
              <label>
                <input type="checkbox" name="phoneVerified" />
                Đã xác minh số điện thoại
              </label>
            </Action>
          )}
        </div>
        {preview && (
          <div className="lc-row">
            <span>
              Điểm dự kiến: {preview.output.total} · {grades[preview.output.grade]} · {preview.output.model}
            </span>
            <Action
              text="Lưu điểm"
              run={async (_, s) => {
                await api(host, s, url + '/score', 'POST', preview.input)
                if (!s.aborted) {
                  set(null)
                  reload()
                }
              }}
            >
              Chấm Lead #{id} theo bình luận #{String(preview.input.evidenceId)} và cấu hình tại thời điểm
              lưu?
            </Action>
            <button onClick={() => set(null)}>Bỏ đề xuất</button>
          </div>
        )}
        <Grid
          rows={d.history}
          rowKey={(r) => r.id}
          cols={[
            ['Thời điểm', (r) => host.date(r.createdAtUtc), (r) => r.createdAtUtc],
            ['Điểm', (r) => r.total, (r) => r.total],
            ['Phân loại', (r) => grades[r.score.grade]],
            ['Phục vụ', (r) => eligibility[r.score.eligibility]],
            ['Ý định', (r) => r.score.purchaseIntent],
            ['Dịch vụ và vùng', (r) => r.score.serviceFit],
            ['Sẵn sàng', (r) => r.score.readiness],
            ['Liên hệ', (r) => r.score.contactability],
            ['Tương tác gần', (r) => r.score.recency],
            [
              'Quyền tư vấn',
              (r) =>
                r.score.doNotContact
                  ? 'Đã rút quyền'
                  : r.score.phonePermission
                    ? 'Đã cấp qua điện thoại'
                    : 'Chưa xác nhận qua điện thoại',
            ],
            ['Dẫn chứng', (r) => '#' + r.evidenceId],
            ['Phiên bản', (r) => r.score.model],
          ]}
        />
      </Panel>
      {d.postLiveAIEnabled && <AIStatus path={'leads/' + id} byLead />}
      <Panel title="Hội thoại LIVE đã xác nhận">
        <Grid
          rows={d.conversation}
          cols={[
            ['Thời điểm', (r) => host.date(r.occurredAt)],
            ['Khách hàng', (r) => r.customerComment],
            ['Người LIVE', (r) => r.hostReply],
            [
              'Dẫn chứng',
              (r) =>
                host.role === 'Admin' && d.matchingEnabled ? (
                  <button onClick={() => host.go('live/' + r.liveSessionId)}>Phiên #{r.liveSessionId}</button>
                ) : (
                  '#' + r.commentId
                ),
            ],
          ]}
        />
      </Panel>
      <Panel title="Nhãn Muse đã duyệt">
        <Grid
          rows={d.insights}
          cols={[
            ['Phiên', (r) => '#' + r.sessionId],
            ['Tạo gói', (r) => host.date(r.createdAtUtc)],
            ['Nhãn', (r) => r.result.tags.join(', ')],
            ['Bình luận', (r) => r.result.evidenceIds.join(', ')],
          ]}
        />
      </Panel>
    </>
  )
}
function Filter({ label, name, items }: { label: string; name: string; items: Record<string, string> }) {
  return (
    <label>
      {label}
      <select name={name}>
        <option value="">Tất cả</option>
        {Object.entries(items).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  )
}
function Center({ open, config }: { open: (id: number) => void; config: () => void }) {
  const host = useHost()
  const [page, move] = useState(1)
  const [filters, set] = useState<Record<string, string>>({})
  const [preview, show] = useState<{ leadIds: number[]; batch: Batch } | null>(null)
  const [outcome, notify] = useState('')
  const { data: d, status, reload } = useRead<LeadScore[]>(path + query({ ...filters, page }))
  return (
    <Panel title="Lead Intelligence">
      {host.role === 'Admin' && (
        <div className="lc-row">
          <button onClick={config}>Cấu hình điểm</button>
          <Action
            text="Chấm lại theo lô"
            confirm="Xem trước"
            run={async (f, s) => {
              const leadIds = value(f, 'ids')
                .split(',')
                .map((v) => Number(v.trim()))
              if (
                leadIds.length > 50 ||
                new Set(leadIds).size !== leadIds.length ||
                leadIds.some((id) => !Number.isSafeInteger(id) || id < 1)
              )
                throw new LocalError('Nhập 1–50 mã Lead nguyên dương khác nhau.')
              const batch = await api<Batch>(host, s, path + '/recalculate', 'POST', {
                leadIds,
                preview: true,
              })
              if (!s.aborted) {
                show({ leadIds, batch })
                notify('')
              }
            }}
          >
            <label>
              Mã Lead, cách nhau bằng dấu phẩy
              <input name="ids" required />
            </label>
          </Action>
          <Action
            text="Xuất CSV theo bộ lọc"
            run={async (f, s) => {
              if (!host.csrf) throw new RequestError(400)
              const res = await fetch('/api/' + path + '/scores.csv' + query(filters), {
                method: 'POST',
                credentials: 'same-origin',
                cache: 'no-store',
                redirect: 'error',
                headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': host.csrf },
                body: JSON.stringify({ reason: value(f, 'reason') }),
                signal: s,
              })
              if (s.aborted) return
              if (res.status === 401) host.expired()
              if (!res.ok) throw new RequestError(res.status)
              const file = await res.blob()
              if (s.aborted) return
              const url = URL.createObjectURL(file)
              const anchor = document.createElement('a')
              anchor.href = url
              anchor.download = 'lead-intelligence.csv'
              anchor.click()
              window.setTimeout(() => URL.revokeObjectURL(url), 1000)
            }}
          >
            <label>
              Lý do xuất dữ liệu
              <textarea name="reason" maxLength={500} required />
            </label>
            <small>Xuất theo bộ lọc đã áp dụng. Lý do và tài khoản được ghi vào nhật ký.</small>
          </Action>
        </div>
      )}
      {outcome && <p role="status">{outcome}</p>}
      {preview && host.role === 'Admin' && (
        <Panel title={'Xem trước · ' + preview.batch.model}>
          <Grid
            rows={preview.batch.results}
            cols={[
              ['Lead', (r) => '#' + r.leadId],
              [
                'Đề xuất',
                (r) => (r.status === 'SCORED' ? r.total + ' · ' + grades[r.grade] : 'Thiếu dẫn chứng hợp lệ'),
              ],
            ]}
          />
          <div className="lc-row">
            <Action
              text="Xác nhận chấm lại"
              run={async (_, s) => {
                const result = await api<Batch>(host, s, path + '/recalculate', 'POST', {
                  leadIds: preview.leadIds,
                  preview: false,
                  expectedModel: preview.batch.model,
                })
                if (!s.aborted) {
                  notify(
                    'Đã tính ' +
                      result.results.filter((r) => r.status === 'SCORED').length +
                      '/' +
                      preview.leadIds.length +
                      ' Lead.',
                  )
                  show(null)
                  reload()
                }
              }}
            >
              Chấm lại {preview.leadIds.length} Lead theo phiên bản vừa xem trước?
            </Action>
            <button onClick={() => show(null)}>Bỏ đề xuất</button>
          </div>
        </Panel>
      )}
      <form
        className="lc-filters"
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          set(Object.fromEntries(Array.from(f.keys()).map((k) => [k, value(f, k)])))
          move(1)
        }}
        onReset={() => {
          set({})
          move(1)
        }}
      >
        <Filter name="grade" label="Phân loại" items={grades} />
        <Filter name="eligibility" label="Phạm vi phục vụ" items={eligibility} />
        <Choices name="service" title="Dịch vụ" values={host.services} all />
        <Filter name="phone" label="Điện thoại" items={{ yes: 'Có số', no: 'Chưa có số' }} />
        <Filter
          name="permission"
          label="Quyền tư vấn"
          items={{ Granted: 'Đã cấp', Withdrawn: 'Đã rút', Unknown: 'Chưa xác nhận' }}
        />
        <Filter name="care" label="Công việc" items={care} />
        <label>
          Mã nhân viên
          <input name="owner" />
        </label>
        <label>
          Mã phiên LIVE
          <input type="number" min="1" name="session" />
        </label>
        <Filter name="sort" label="Thứ tự" items={{ recent: 'Chấm gần nhất', score: 'Điểm cao trước' }} />
        <button className="primary">Áp dụng</button>
        <button type="reset">Xóa bộ lọc</button>
      </form>
      {status}
      {d && (
        <>
          {d.length===0 && <p role="status">Chưa có hồ sơ đã chấm điểm phù hợp. Màn hình này không tự chấm Lead mới; mở nhu cầu để xem dẫn chứng và chấm lần đầu nếu đủ điều kiện. <button onClick={()=>host.go('leads')}>Về bảng chăm sóc</button></p>}
          <Grid
            rows={d}
            rowKey={(r) => r.leadId}
            open={(r) => open(r.leadId)}
            cols={[
              ['Lead', (r) => <button onClick={() => open(r.leadId)}>{r.name}</button>, (r) => r.name],
              ['Dịch vụ', (r) => r.service],
              ['Điểm', (r) => r.total, (r) => r.total],
              ['Phân loại', (r) => grades[r.grade]],
              ['Phục vụ', (r) => eligibility[r.eligibility]],
              ['Quyền tư vấn', (r) => host.label(r.permission)],
              ['Điện thoại', (r) => (r.hasPhone ? 'Có' : 'Chưa có')],
              ['Công việc', (r) => care[r.care]],
              ['Phiên LIVE', (r) => '#' + r.sessionId],
              ['Chấm lúc', (r) => host.date(r.createdAtUtc), (r) => r.createdAtUtc],
            ]}
          />
          <Pager page={page} more={d.length === 30} set={move} />
        </>
      )}
    </Panel>
  )
}
export function Intelligence({ leadId }: { leadId?: number }) {
  const [id, open] = useState(leadId ?? 0)
  const [config, edit] = useState(false)
  if (!id && !config) return <Center open={open} config={() => edit(true)} />
  return (
    <>
      {!leadId && (
        <div className="lc-row">
          <button
            onClick={() => {
              edit(false)
              open(0)
            }}
          >
            Về Lead Intelligence
          </button>
        </div>
      )}
      {config ? <Config /> : <ScoreDetail id={id} />}
    </>
  )
}
