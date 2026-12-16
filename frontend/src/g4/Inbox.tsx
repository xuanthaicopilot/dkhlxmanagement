import { useState } from 'react'
import {
  Action,
  api,
  Choices,
  Grid,
  LocalError,
  number,
  Pager,
  Panel,
  query,
  useHost,
  useRead,
  value,
} from './ui.tsx'

type Thread = {
  id: number
  leadId: number
  provider: string
  paused: boolean
  unread: boolean
  name: string
  lastMessageAt: string
}
type Message = {
  id: number
  direction: string
  at: string
  content: string
  state: string
  phoneReview: string
}
type Messages = Omit<Thread, 'name' | 'lastMessageAt'> & { rows: Message[] }
type Rule = {
  id: number
  name: string
  trigger: string
  condition: string
  mode: string
  enabled: boolean
  revision: number
}
type Execution = { id: number; at: string; leadId: number; ruleId: number; result: string }
type QueueRow = {
  leadId: number
  name: string
  service: string
  ownerName: string
  grade: string
  score: number
  eligibility: string
  channel: string
  hasPhone: boolean
  permission: string
  state: string
  taskTitle: string | null
  dueAt: string | null
  lastInbound: string | null
  lastOutboundState: string | null
  threadId: number | null
  inboundId: number | null
}
type Draft = {
  status: string
  answer: string
  itemId: string
  version: string
  proof: string
  documentNumber: string
  provision: string
  sourceUrl: string
}
const providers = ['TikTok', 'Zalo OA', 'Website', 'SMS', 'Email', 'Điện thoại']
const delivery: Record<string, string> = {
  Draft: 'Nháp nội bộ',
  Cancelled: 'Đã hủy',
  AwaitingApproval: 'Nháp chờ duyệt',
  Approved: 'Đã duyệt, chưa gửi',
  Delivered: 'Đã giao',
  Sent: 'Đã gửi',
  Failed: 'Gửi lỗi',
}
const states: Record<string, string> = {
  WAIT_TIKTOK: 'Chờ khách inbox TikTok / xác nhận quyền',
  VERIFY_ZALO: 'Chờ kết nối hoặc xác nhận Zalo',
  READY: 'Có hội thoại và quyền tư vấn',
  HANDOFF: 'Cần nhân viên xử lý',
  CHECK_FIT: 'Cần xác minh khu vực hoặc dịch vụ',
  BLOCKED: 'Khách đã rút quyền kênh này',
  BOOKED: 'Đã đặt lịch',
  CLOSED: 'Đã ghi danh / đã đóng',
}

export function Bind({ leadId, done }: { leadId?: number; done: (id: number) => void }) {
  const host = useHost()
  const { data, status } = useRead<{ id: number; displayName: string }[]>('live/channels')
  if (!data) return status
  if (!data.length) return <p>Thêm kênh ở TikTok LIVE trước.</p>
  return (
    <Action
      text="Liên kết hội thoại"
      title="Liên kết hội thoại đã xác minh"
      run={async (f, s) => {
        const row = await api<{ id: number }>(host, s, 'conversations', 'POST', {
          leadId: number(f, 'leadId'),
          channelId: number(f, 'channelId'),
          provider: value(f, 'provider'),
          externalId: value(f, 'externalId'),
          evidence: value(f, 'evidence'),
        })
        if (!s.aborted) done(row.id)
      }}
    >
      <label>
        Mã Lead
        <input type="number" required min="1" name="leadId" defaultValue={leadId} readOnly={!!leadId} />
      </label>
      <label>
        Kênh của ứng dụng
        <select name="channelId" required>
          {data.map((c) => (
            <option key={c.id} value={c.id}>
              {c.displayName}
            </option>
          ))}
        </select>
      </label>
      <Choices name="provider" title="Nền tảng" values={providers} initial="TikTok" />
      <label>
        ID hội thoại từ nền tảng
        <input required maxLength={160} name="externalId" />
      </label>
      <label>
        Bằng chứng xác minh đúng khách
        <textarea required maxLength={500} name="evidence" />
      </label>
    </Action>
  )
}
export function ThreadView({
  threadId,
  leadId,
  name,
  back,
}: {
  threadId: number
  leadId?: number
  name?: string
  back: () => void
}) {
  const host = useHost()
  const [page, move] = useState(1)
  const [notice, notify] = useState('')
  const path = 'conversations/' + threadId
  const { data: d, status, reload } = useRead<Messages>(path + '/messages?page=' + page)
  const save = async (s: AbortSignal, action: string, body?: object) => {
    await api(host, s, path + action, 'POST', body)
    if (!s.aborted) {
      notify('Đã cập nhật hội thoại.')
      if (page === 1) reload()
      else move(1)
    }
  }
  if (!d)
    return (
      <>
        <button onClick={back}>Quay lại</button>
        {status}
      </>
    )
  if (d.id !== threadId || (leadId && d.leadId !== leadId))
    return (
      <p role="alert">
        Thông tin hội thoại đã thay đổi. <button onClick={back}>Quay lại</button>
      </p>
    )
  return (
    <Panel title={(name || 'Hội thoại #' + d.id) + ' · ' + d.provider}>
      <div className="lc-row">
        <button onClick={back}>Quay lại</button>
        <button onClick={() => host.go('leads/' + d.leadId)}>Lead #{d.leadId}</button>
        <Action
          text="Soạn nháp"
          confirm="Lưu nháp"
          primary
          run={async (f, s) => {
            const content = value(f, 'content')
            if (!content) throw new LocalError('Nhập nội dung nháp.')
            await save(s, '/messages/draft', { content, idempotencyKey: crypto.randomUUID() })
          }}
        >
          <p>
            {d.provider} · Lead #{d.leadId}. Chỉ lưu nội bộ để duyệt, không gửi cho khách.
          </p>
          <label>
            Nội dung
            <textarea name="content" required maxLength={3000} rows={5} />
          </label>
        </Action>
        {d.unread && (
          <Action text="Đánh dấu đã đọc" run={(_, s) => save(s, '/state/read')}>
            Đánh dấu đã đọc hội thoại #{d.id}?
          </Action>
        )}
        {d.paused ? (
          <span>Nhân viên đang tiếp quản</span>
        ) : (
          <Action text="Nhân viên tiếp quản" run={(_, s) => save(s, '/state/takeover')}>
            Tạm dừng tự động hóa hội thoại #{d.id} để nhân viên xử lý?
          </Action>
        )}
        <button onClick={reload}>Làm mới</button>
      </div>
      {notice && <p role="status">{notice}</p>}
      <p className="lc-hint">Tin mới nhất xếp trước. Duyệt nháp không đồng nghĩa đã gửi tin.</p>
      <Grid
        rows={d.rows}
        rowKey={(r) => r.id}
        empty="Hội thoại chưa có tin nhắn."
        cols={[
          ['Thời gian', (r) => host.date(r.at), (r) => r.at],
          ['Từ', (r) => (r.direction === 'Inbound' ? 'Khách hàng' : 'Nhân viên')],
          ['Nội dung', (r) => <div className="lc-text">{r.content}</div>],
          ['Trạng thái', (r) => delivery[r.state] ?? host.label(r.state)],
          [
            'Thao tác',
            (r) => (
              <div className="lc-row">
                {r.direction === 'Outbound' && r.state === 'Approved' && (
                  <button
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(r.content)
                        notify('Đã sao chép nội dung.')
                      } catch {
                        notify('Không sao chép được. Hãy chọn nội dung thủ công.')
                      }
                    }}
                  >
                    Sao chép
                  </button>
                )}
                {r.direction === 'Outbound' && r.state === 'AwaitingApproval' && (
                  <Action text="Duyệt" run={(_, s) => save(s, '/messages/' + r.id + '/approve')}>
                    <p>
                      Chỉ duyệt nội bộ cho Lead #{d.leadId} trên {d.provider}. Không gửi tin.
                    </p>
                    <p>{r.content}</p>
                  </Action>
                )}
                {r.direction === 'Inbound' && ['Review', 'SelfReported'].includes(r.phoneReview) && (
                  <Action
                    text="Xác minh SĐT"
                    run={(f, s) =>
                      save(s, '/messages/' + r.id + '/phone', {
                        phone: value(f, 'phone'),
                        evidence: value(f, 'evidence'),
                      })
                    }
                  >
                    <p>
                      Lead #{d.leadId} · Tin #{r.id}
                    </p>
                    <label>
                      Số điện thoại
                      <input name="phone" type="tel" required />
                    </label>
                    <label>
                      Căn cứ xác minh
                      <input name="evidence" required maxLength={500} />
                    </label>
                  </Action>
                )}
              </div>
            ),
          ],
        ]}
      />
      <Pager page={page} more={d.rows.length === 50} set={move} />
    </Panel>
  )
}
export function Inbox() {
  const host = useHost()
  const [filters, filter] = useState<Record<string, string>>({})
  const [page, move] = useState(1)
  const [active, open] = useState<{ id: number; leadId?: number; name?: string } | null>(null)
  const { data, status, reload } = useRead<Thread[]>('conversations' + query({ ...filters, page }))
  if (active)
    return (
      <ThreadView
        threadId={active.id}
        leadId={active.leadId}
        name={active.name}
        back={() => {
          open(null)
          reload()
        }}
      />
    )
  return (
    <Panel title="Hội thoại">
      <form
        key={JSON.stringify(filters)}
        className="lc-filters"
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          move(1)
          filter({ q: value(f, 'q'), provider: value(f, 'provider'), state: value(f, 'state') })
        }}
      >
        <label>
          Tìm khách hàng
          <input name="q" type="search" defaultValue={filters.q} />
        </label>
        <Choices name="provider" title="Kênh" all values={providers} initial={filters.provider} />
        <label>
          Trạng thái
          <select name="state" defaultValue={filters.state}>
            <option value="">Tất cả</option>
            <option value="Unread">Chưa đọc</option>
            <option value="Paused">Nhân viên tiếp quản</option>
          </select>
        </label>
        <button className="primary">Lọc hội thoại</button>
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.form?.reset()
            move(1)
            filter({})
          }}
        >
          Xóa bộ lọc
        </button>
      </form>
      <div className="lc-row">
        {host.role === 'Admin' && <Bind done={(id) => open({ id })} />}
        <button onClick={reload}>Làm mới</button>
      </div>
      {status}
      {data && (
        <>
          <Grid
            rows={data}
            rowKey={(r) => r.id}
            open={open}
            empty="Chưa có hội thoại phù hợp."
            cols={[
              ['Khách hàng', (r) => <button onClick={() => open(r)}>{r.name}</button>, (r) => r.name],
              ['Kênh', (r) => r.provider, (r) => r.provider],
              ['Tin gần nhất', (r) => host.date(r.lastMessageAt), (r) => r.lastMessageAt],
              ['Trạng thái', (r) => (r.unread ? 'Chưa đọc' : 'Đã đọc') + (r.paused ? ' · Tiếp quản' : '')],
            ]}
          />
          <Pager page={page} more={data.length === 50} set={move} />
        </>
      )}
    </Panel>
  )
}

export function Automation() {
  const host = useHost()
  const { data: d, status, reload } = useRead<{ rules: Rule[]; runs: Execution[] }>('automations')
  if (!d) return status
  const edit = (r?: Rule) => (
    <Action
      text={r?.name ?? 'Tạo quy tắc'}
      title={r ? 'Sửa quy tắc' : 'Tạo quy tắc'}
      primary={!r}
      confirm="Lưu quy tắc"
      run={async (f, s) => {
        const input = {
          name: value(f, 'name'),
          trigger: value(f, 'trigger'),
          condition: value(f, 'condition'),
          mode: value(f, 'mode'),
          enabled: f.has('enabled'),
          revision: r?.revision ?? 0,
        }
        await api(host, s, 'automations' + (r ? '/' + r.id : ''), r ? 'PUT' : 'POST', input)
        if (!s.aborted) reload()
      }}
    >
      <p>
        Quy tắc tạo nhiệm vụ nội bộ cho người phụ trách Lead. Kiểm tra chế độ và trạng thái trước khi lưu.
      </p>
      <label>
        Tên công việc
        <input name="name" required maxLength={120} defaultValue={r?.name} />
      </label>
      <Choices
        title="Kích hoạt"
        name="trigger"
        values={[
          'LeadCreated',
          'LiveCommentReceived',
          'MessageReceived',
          'PhoneNumberCaptured',
          'ConsentGranted',
          'ConsentWithdrawn',
        ]}
        initial={r?.trigger ?? 'LeadCreated'}
      />
      <Choices
        title="Điều kiện"
        name="condition"
        values={['Always', 'MissingPhone', 'HasPhone', 'Hot']}
        initial={r?.condition ?? 'MissingPhone'}
      />
      <Choices
        title="Chế độ tạo công việc"
        name="mode"
        values={['DryRun', 'Manual', 'ApprovalRequired', 'Automatic']}
        initial={r?.mode ?? 'ApprovalRequired'}
      />
      <label>
        <input type="checkbox" name="enabled" defaultChecked={r?.enabled ?? false} />
        Bật quy tắc
      </label>
    </Action>
  )
  return (
    <>
      <Panel title="Quy tắc chăm sóc">
        <div className="lc-row">
          {edit()}
          <button onClick={reload}>Làm mới</button>
        </div>
        <Grid
          rows={d.rules}
          rowKey={(r) => r.id}
          cols={[
            ['Công việc', (r) => edit(r), (r) => r.name],
            ['Kích hoạt', (r) => host.label(r.trigger)],
            ['Điều kiện', (r) => host.label(r.condition)],
            ['Chế độ', (r) => host.label(r.mode)],
            ['Trạng thái', (r) => (r.enabled ? 'Đang bật' : 'Đã tắt')],
          ]}
        />
      </Panel>
      <Panel title="Lịch sử thực thi">
        <Grid
          rows={d.runs}
          rowKey={(r) => r.id}
          cols={[
            ['Thời điểm', (r) => host.date(r.at), (r) => r.at],
            [
              'Lead',
              (r) => <button onClick={() => host.go('leads/' + r.leadId)}>#{r.leadId}</button>,
              (r) => r.leadId,
            ],
            ['Quy tắc', (r) => d.rules.find((x) => x.id === r.ruleId)?.name],
            [
              'Kết quả',
              (r) =>
                r.result === 'AwaitingApproval' ? (
                  <Action
                    text="Duyệt tạo việc"
                    run={async (_, s) => {
                      await api(host, s, 'automations/executions/' + r.id + '/approve', 'POST')
                      if (!s.aborted) reload()
                    }}
                  >
                    Tạo công việc cho Lead #{r.leadId} theo quy tắc #{r.ruleId}?
                  </Action>
                ) : (
                  host.label(r.result)
                ),
            ],
          ]}
        />
      </Panel>
    </>
  )
}

export function Queue({ leadId, onTask }: { leadId?: number; onTask?: (id: number) => void }) {
  const host = useHost()
  const [state, filter] = useState('')
  const [page, move] = useState(1)
  const { data, status, reload } = useRead<QueueRow[]>(
    'care-copilot/queue' + query({ page, state, leadId: leadId ?? '' }),
  )
  const [selected, open] = useState<{ thread: number; lead: number } | null>(null)
  const [answer, set] = useState<{ question: string; draft: Draft; row: QueueRow } | null>(null)
  if (selected)
    return (
      <ThreadView
        threadId={selected.thread}
        leadId={selected.lead}
        back={() => {
          open(null)
          reload()
        }}
      />
    )
  if (answer) {
    const { question, draft: x, row: r } = answer
    return (
      <Panel title={'Lead #' + r.leadId + ' · ' + question}>
        {x.status === 'Draft' && r.threadId && x.proof ? (
          <>
            <p className="lc-text">{x.answer}</p>
            <small>
              {x.itemId} · {x.version} · {x.documentNumber} · {x.provision}
            </small>
            {/^https:\/\//i.test(x.sourceUrl) && (
              <a href={x.sourceUrl} target="_blank" rel="noopener noreferrer">
                Mở nguồn chính thức
              </a>
            )}
            <Action
              text="Lưu nháp vào hội thoại"
              run={async (_, s) => {
                await api(host, s, 'care-copilot/' + r.leadId + '/preview', 'POST', {
                  question,
                  save: true,
                  itemId: x.itemId,
                  version: x.version,
                  proof: x.proof,
                  threadId: r.threadId,
                  inboundId: r.inboundId,
                })
                if (!s.aborted && r.threadId) {
                  set(null)
                  open({ thread: r.threadId, lead: r.leadId })
                }
              }}
            >
              Chỉ lưu nháp nội bộ. Không gửi tới khách.
            </Action>
          </>
        ) : (
          <p>Không có câu trả lời đủ căn cứ. Cần nhân viên xử lý.</p>
        )}
        <button onClick={() => set(null)}>Về hàng đợi</button>
      </Panel>
    )
  }
  return (
    <Panel title="Hàng đợi chăm sóc">
      <p>Điểm ưu tiên không phải quyền liên hệ. Trợ lý chỉ tạo nháp nội bộ, không gửi tin.</p>
      <label>
        Bước kế tiếp
        <select
          value={state}
          onChange={(e) => {
            move(1)
            filter(e.target.value)
          }}
        >
          <option value="">Tất cả</option>
          {Object.entries(states).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {status}
      {data && (
        <>
          <Grid
            rows={data}
            rowKey={(r) => r.leadId}
            cols={[
              [
                'Lead / dịch vụ',
                (r) => (
                  <button onClick={() => host.go('leads/' + r.leadId)}>
                    {r.name} · {r.service}
                  </button>
                ),
                (r) => r.name,
              ],
              ['Ưu tiên', (r) => r.score + ' · ' + host.label(r.grade), (r) => r.score],
              ['Phụ trách', (r) => r.ownerName],
              ['Khu vực', (r) => r.eligibility],
              [
                'Kênh',
                (r) => r.channel + (r.hasPhone && r.channel === 'TikTok' ? ' · chưa chuyển sang Zalo' : ''),
              ],
              ['Quyền tư vấn', (r) => host.label(r.permission)],
              ['Bước kế tiếp', (r) => states[r.state]],
              ['Việc / hạn', (r) => (r.taskTitle || 'Chưa lập việc') + ' · ' + host.date(r.dueAt)],
              ['Tin đến', (r) => r.lastInbound],
              [
                'Tin ra',
                (r) =>
                  r.lastOutboundState ? (delivery[r.lastOutboundState] ?? r.lastOutboundState) : 'Chưa có',
              ],
              [
                'Xử lý',
                (r) => (
                  <div className="lc-row">
                    {onTask && !['CLOSED', 'BLOCKED'].includes(r.state) && (
                      <button onClick={() => onTask(r.leadId)}>Giao việc</button>
                    )}
                    {r.threadId && (
                      <button onClick={() => open({ thread: r.threadId!, lead: r.leadId })}>
                        Lịch sử kênh
                      </button>
                    )}
                    {r.state === 'READY' && r.threadId && (
                      <Action
                        text="Tra kho tri thức"
                        confirm="Tra cứu"
                        run={async (f, s) => {
                          const question = value(f, 'question')
                          const draft = await api<Draft>(
                            host,
                            s,
                            'care-copilot/' + r.leadId + '/preview',
                            'POST',
                            { question },
                          )
                          if (!s.aborted) set({ question, draft, row: r })
                        }}
                      >
                        <label>
                          Câu hỏi cần trả lời
                          <textarea
                            name="question"
                            maxLength={512}
                            required
                            defaultValue={r.lastInbound ?? ''}
                          />
                        </label>
                      </Action>
                    )}
                  </div>
                ),
              ],
            ]}
          />
          <Pager page={page} more={data.length === 30} set={move} />
        </>
      )}
    </Panel>
  )
}
