import { useEffect, useState } from 'react'
import {
  Action,
  api,
  Grid,
  Metrics,
  num,
  Pager,
  Panel,
  pct,
  problem,
  query,
  useHost,
  useRead,
} from './ui.tsx'
import { Replay, Muse } from './Replay.tsx'
type Comment = {
  id: number
  occurredAt: string
  state: string
  content: string
  reason: string
  displayName: string
  kind?: string
  contactId?: number | null
  identityLinked?: boolean
  leadId: number | null
  answered: boolean
  errorCode: string
}
type SessionInfo = {
  session: { id: number; externalRoomId: string; endedAt: string | null; startedAt: string }
  comments: number
  eventCounts?: {kind:string;count:number}[]
  pending: number
  failed: number
  postLiveAIEnabled: boolean
  replayEnabled: boolean
  transcriptionEnabled: boolean
  matchingEnabled: boolean
  museEnabled: boolean
  rows: Comment[]
  gaps: { startedAt: string; endedAt: string | null }[]
}
type Report = {
  sessionDurationMs: number | null
  audioCoveredMs: number
  processedAudioMs: number
  comments: number
  uniqueCustomers: number
  uniqueLeads: number
  attributedLeads: number
  enrolledLeads: number
  conversionRate: number | null
  jobStatuses: { status: string; count: number }[]
  review: { confirmedCommentCount: number; analyzedLeadCount: number; pendingReviewLeadCount: number }
}
type Fact = { field: string; value: string; commentId: number; quote: string }
type Result = {
  sessionId: number
  leadId: number
  status: string
  reason: string | null
  facts: Fact[]
  score: number | null
  updatedAtUtc: string
}
type Assessment = {
  state: string
  counts?: { status: string; count: number }[]
  pending: number
  failed: number
  unlinked: number
  total?: number
  callsToday: number
  callLimit: number
  apply: boolean
  rows?: Result[]
  next?: number
}
type Proposed = {
  leadId: number
  status: string
  reason: string | null
  tags: string[]
  tagEvidence?: Record<string, number>
  evidenceId: number | null
  proposedScore: number | null
}
type Batch = {
  snapshot: string
  model: string
  unlinkedComments: number
  newerComments: boolean
  total: number
  next: number | null
  rows: Proposed[]
}
const labels: Record<string, string> = {
  PROPOSED: 'Điểm đề xuất',
  REVIEW: 'Cần xác minh',
  APPLIED: 'Đã lưu điểm',
  RETRY: 'Chờ thử lại',
  ERROR: 'Lỗi phân tích',
  PENDING: 'Đang chờ',
  FAILED: 'Lỗi phân tích',
  PROCESSING: 'Đang xử lý',
  ANALYZED: 'Đã phân tích',
  NO_PROCESSED_COMMENT: 'Chưa có bình luận đủ điều kiện',
  NO_EVIDENCE: 'Thiếu dẫn chứng',
  SERVICE_MISMATCH: 'Nhu cầu khác dịch vụ gắn trên Lead',
  AMBIGUOUS: 'Chưa rõ nhu cầu',
  PROVIDER_UNAVAILABLE: 'Chưa kết nối được mô hình',
  UNCLEAR_NEED: 'Nhu cầu chưa đủ rõ',
  VERIFY_TIMING: 'Cần xác minh ngày cần dịch vụ',
  INVALID_EVIDENCE: 'Dẫn chứng AI không khớp',
  PROVIDER_FAILURE: 'Mô hình chưa trả được kết quả hợp lệ',
  EXISTING_SCORE_PRESERVED: 'Giữ nguyên lịch sử điểm',
  VERIFY_SPEAKER: 'Kiểm tra người nói',
  VERIFY_BEFORE_APPLY: 'Chưa đủ dẫn chứng lưu điểm',
  CONTACT_REVIEW: 'Kiểm tra quyền liên hệ',
  CLOSED_LEAD: 'Lead đã đóng',
  EVIDENCE_LIMIT: 'Thiếu dẫn chứng hoặc vượt giới hạn xét',
  NO_VALID_SCORE: 'Chưa đủ dữ kiện tính điểm',
  EXISTING_HUMAN_SCORE: 'Giữ điểm nhân viên',
  STALE_EVIDENCE: 'Dẫn chứng đã thay đổi',
  NO_CLEAR_SIGNAL: 'Chưa thấy nhu cầu rõ',
  VERIFY_SERVICE: 'Xác minh dịch vụ hoặc hạng bằng',
  TOO_MANY_COMMENTS: 'Quá 200 bình luận, cần đối chiếu thủ công',
  LEAD_UNAVAILABLE: 'Lead không còn khả dụng',
  EVIDENCE_CHANGED: 'Dẫn chứng đã thay đổi',
  LOCATION_UNKNOWN: 'Chưa rõ khu vực',
  TRAVEL_CONFIRMATION_REQUIRED: 'Cần xác minh khả năng di chuyển',
  OUT_OF_SERVICE_AREA: 'Ngoài khu vực phục vụ',
  SERVICE_UNSUPPORTED: 'Cần xác minh dịch vụ',
  DO_NOT_CONTACT: 'Yêu cầu ngừng liên hệ',
  PRICE_QUESTION: 'Hỏi chi phí',
  DOCUMENT_QUESTION: 'Hỏi hồ sơ',
  SCHEDULE_QUESTION: 'Hỏi lịch',
  SERVICE_INTEREST: 'Quan tâm dịch vụ',
  LICENSE_LOSS: 'Mất/cấp lại bằng',
  LICENSE_EXCHANGE: 'Cấp đổi bằng',
  service: 'Dịch vụ',
  intent: 'Ý định',
  licenseClass: 'Hạng bằng',
  license_class: 'Hạng bằng',
  preferredArea: 'Khu vực',
  area: 'Khu vực',
  daysUntilService: 'Số ngày dự kiến',
  timing: 'Thời điểm',
  readiness: 'Mức chuẩn bị',
  travel: 'Khả năng đi lại',
  license: 'Hạng bằng',
  location: 'Khu vực',
  training: 'Học lái xe',
  exchange: 'Cấp đổi GPLX',
  loss: 'Cấp lại do mất GPLX',
  asking: 'Hỏi thông tin',
  considering: 'Đang cân nhắc',
  requesting: 'Muốn được tư vấn',
  registering: 'Muốn đăng ký',
  preparing: 'Đang chuẩn bị',
  ready: 'Sẵn sàng',
  documents_ready: 'Đã chuẩn bị giấy tờ',
  unclear: 'Chưa rõ',
}
const translate = (s: string | null) => (s ? (labels[s] ?? s) : '—')
const states: Record<string, string> = {
  needs_migration: 'Chưa có bảng phân tích AI sau LIVE.',
  live_not_ended: 'Phiên chưa kết thúc; AI chưa đọc bình luận.',
  needs_start: 'Chưa cấu hình ngày bắt đầu xử lý.',
  needs_model: 'Chưa cấu hình mô hình AI hợp lệ.',
  before_start: 'Phiên trước mốc xử lý tự động.',
  waiting_comments: 'Đang chờ xử lý hết bình luận.',
  no_linked_leads: 'Chưa có Lead gắn với bình luận đã xử lý.',
  call_limit_reached: 'Đã đạt giới hạn gọi mô hình hôm nay (UTC).',
}
function AfterReport({ path }: { path: string }) {
  const { data: d, status } = useRead<Report>(path + '/intelligence-report')
  if (!d) return status
  return (
    <Panel title="Dữ liệu hậu kỳ theo phiên">
      <Metrics
        items={[
          [
            'Thời lượng (giây)',
            d.sessionDurationMs == null ? 'Chưa kết thúc' : num(d.sessionDurationMs / 1000),
          ],
          ['Âm thanh đã thu (giây)', num(d.audioCoveredMs / 1000)],
          ['Đã xử lý (giây)', num(d.processedAudioMs / 1000)],
          ['Bình luận quan sát được', d.comments],
          ['Tài khoản duy nhất', d.uniqueCustomers],
          ['Lead duy nhất', d.uniqueLeads],
          ['Bình luận có tư vấn đã xác nhận', d.review.confirmedCommentCount],
          ['Lead có bình luận đầu tiên ở phiên này', d.attributedLeads],
          ['Đã ghi danh từ nhóm này', d.enrolledLeads],
          ['Tỷ lệ ghi danh theo phiên đầu tiên', pct(d.conversionRate)],
          ['Lead có kết quả Muse', d.review.analyzedLeadCount],
          ['Lead chờ duyệt Muse', d.review.pendingReviewLeadCount],
        ]}
      />
      <Grid
        rows={d.jobStatuses}
        cols={[
          ['Trạng thái xử lý', (r) => r.status],
          ['Số bản ghi', (r) => r.count],
        ]}
      />
    </Panel>
  )
}
export function AIStatus({ path, byLead = false }: { path: string; byLead?: boolean }) {
  const host = useHost()
  const [after, move] = useState(0)
  const {
    data: d,
    status,
    reload,
  } = useRead<Assessment>(path + '/post-live-ai' + (after ? '?after=' + after : ''))
  const count = (code: string) => d?.counts?.find((x) => x.status === code)?.count ?? 0
  const seen = d?.counts?.reduce((a, b) => a + b.count, 0) ?? 0
  return (
    <Panel title="AI phân tích sau LIVE">
      {status}
      {d && (
        <>
          <div className="lc-row">
            <button onClick={reload}>Làm mới kết quả</button>
            <small>Chỉ đọc kết quả. Không gọi mô hình hay ghi điểm khi mở trang.</small>
          </div>
          <p>
            {states[d.state] ??
              (byLead
                ? ''
                : d.apply
                  ? 'Chỉ lưu tự động khi đủ dẫn chứng và không thay điểm nhân viên.'
                  : 'Chế độ đề xuất; chưa ghi vào lịch sử điểm.')}
          </p>
          {d.total != null && (
            <Metrics
              items={[
                ['Lead có bình luận đã xử lý', d.total],
                ['Chưa có kết quả', Math.max(0, d.total - seen)],
                ['Điểm đề xuất', count('PROPOSED')],
                ['Đã lưu điểm', count('APPLIED')],
                ['Cần xác minh', count('REVIEW')],
                ['Chờ thử lại / lỗi', count('RETRY') + count('ERROR') + count('FAILED')],
                ['Bình luận chờ', d.pending],
                ['Chưa gắn Lead', d.unlinked],
                ['Bình luận lỗi', d.failed],
                ['Lượt gọi hôm nay (UTC)', d.callsToday + ' / ' + d.callLimit],
              ]}
            />
          )}
          {d.rows && (
            <Grid
              rows={d.rows}
              cols={[
                [
                  byLead ? 'Phiên' : 'Lead',
                  (r) =>
                    byLead ? (
                      host.role === 'Admin' ? (
                        <button onClick={() => host.go('live/' + r.sessionId)}>#{r.sessionId}</button>
                      ) : (
                        '#' + r.sessionId
                      )
                    ) : (
                      <button onClick={() => host.go('leads/' + r.leadId)}>#{r.leadId}</button>
                    ),
                ],
                [
                  'Kết quả',
                  (r) => (
                    <>
                      {translate(r.status)}
                      <p>
                        <small>{translate(r.reason)}</small>
                      </p>
                    </>
                  ),
                ],
                [
                  'Điểm',
                  (r) =>
                    r.score == null ? '—' : r.score + (r.status === 'APPLIED' ? ' đã lưu' : ' dự kiến'),
                  (r) => r.score,
                ],
                [
                  'Dữ kiện và dẫn chứng',
                  (r) =>
                    r.facts.length
                      ? r.facts.map((f, i) => (
                          <p key={i}>
                            {translate(f.field)}: {translate(f.value)} · #{f.commentId}{' '}
                            <small>{f.quote}</small>
                          </p>
                        ))
                      : 'Chưa có dữ kiện đủ rõ.',
                ],
                ['Cập nhật', (r) => host.date(r.updatedAtUtc), (r) => r.updatedAtUtc],
              ]}
            />
          )}
          <div className="lc-row">
            {after > 0 && <button onClick={() => move(0)}>Về trang đầu</button>}
            {d.next && d.next > after ? <button onClick={() => move(d.next!)}>Trang sau</button> : null}
          </div>
        </>
      )}
    </Panel>
  )
}
// Only mounted after an explicit click on a closed session; local rules only.
function Analysis({ path }: { path: string }) {
  const host = useHost()
  const [iteration, start] = useState(0)
  const [batch, set] = useState<Batch | null>(null)
  const [error, warn] = useState('')
  const [view, filter] = useState('ALL')
  const [page, move] = useState(1)
  useEffect(() => {
    const c = new AbortController()
    async function analyze() {
      set(null)
      warn('')
      move(1)
      let first: Batch | null = null
      const collected = new Map<number, Proposed>()
      let suffix = '',
        after = 0
      try {
        for (;;) {
          const d: Batch = await api<Batch>(host, c.signal, path + '/analysis' + suffix)
          if (c.signal.aborted) return
          if (!first) first = d
          if (d.total !== first.total || d.snapshot !== first.snapshot || d.model !== first.model)
            throw Error()
          for (const row of d.rows) collected.set(row.leadId, row)
          if (d.next !== null && (!(d.next > after) || !d.rows.length || collected.size >= d.total))
            throw Error()
          if (d.next === null && d.total !== collected.size) throw Error()
          set({
            ...d,
            rows: [...collected.values()].sort(
              (a, b) => (b.proposedScore ?? -1) - (a.proposedScore ?? -1) || a.leadId - b.leadId,
            ),
          })
          if (d.next === null) break
          after = d.next
          suffix = query({ snapshot: d.snapshot, model: d.model, after })
        }
      } catch (err) {
        if (!c.signal.aborted)
          warn('Chưa hoàn thành. ' + problem(err) + ' Hãy kiểm tra lại dữ liệu và cấu hình điểm.')
      }
    }
    void analyze()
    return () => c.abort()
  }, [iteration, host, path])
  const rows =
    batch?.rows.filter(
      (r) => view === 'ALL' || (view === 'CHECK' ? r.status !== 'ANALYZED' : r.status === view),
    ) ?? []
  return (
    <Panel title="Phân tích toàn bộ Lead trong phiên">
      <p className="lc-note">
        Chỉ xem trước theo quy tắc, không lưu điểm hay gọi AI. Giữ trang mở đến khi xử lý xong.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="lc-row">
        <p role="status">
          {error ? 'Đã dừng' : batch?.next === null ? 'Đã hoàn thành' : 'Đang xử lý'} ·{' '}
          {batch?.rows.length ?? 0} / {batch?.total ?? '…'} Lead
        </p>
        {(error || batch?.next === null) && (
          <button onClick={() => start((v) => v + 1)}>Phân tích lại</button>
        )}
      </div>
      {batch && (
        <>
          <Metrics
            items={[
              ['Đã phân tích', batch.rows.filter((r) => r.status === 'ANALYZED').length],
              ['Cần xác minh', batch.rows.filter((r) => r.status === 'REVIEW').length],
              ['Lỗi', batch.rows.filter((r) => r.status === 'ERROR').length],
              ['Bình luận chưa gắn Lead', batch.unlinkedComments],
            ]}
          />
          {batch.newerComments && (
            <p>Có bình luận mới sau khi bắt đầu. Chọn Phân tích lại để tính cả dữ liệu mới.</p>
          )}
          <label>
            Kết quả
            <select
              value={view}
              onChange={(e) => {
                filter(e.target.value)
                move(1)
              }}
            >
              <option value="ALL">Tất cả</option>
              <option value="CHECK">Cần xử lý</option>
              <option value="ERROR">Chỉ lỗi</option>
            </select>
          </label>
          <Grid
            rows={rows.slice((page - 1) * 30, page * 30)}
            rowKey={(r) => r.leadId}
            cols={[
              [
                'Lead',
                (r) => <button onClick={() => host.go('leads/' + r.leadId)}>#{r.leadId}</button>,
                (r) => r.leadId,
              ],
              ['Trạng thái', (r) => translate(r.status)],
              ['Lý do', (r) => translate(r.reason)],
              [
                'Nhãn đề xuất',
                (r) =>
                  r.tags
                    .map((t) => translate(t) + (r.tagEvidence?.[t] ? ' (#' + r.tagEvidence[t] + ')' : ''))
                    .join(', ') || '—',
              ],
              ['Dẫn chứng', (r) => (r.evidenceId ? '#' + r.evidenceId : '—')],
              ['Điểm dự kiến', (r) => r.proposedScore, (r) => r.proposedScore],
            ]}
          />
          <Pager page={page} more={page * 30 < rows.length} set={move} />
        </>
      )}
    </Panel>
  )
}
const pending = (d: SessionInfo) => !d.session.endedAt || d.pending > 0
export function Session({ id }: { id: number }) {
  const host = useHost()
  const [page, move] = useState(1)
  const [tab, select] = useState('comments')
  const path = 'live/sessions/' + id
  const { data: d, status, reload } = useRead<SessionInfo>(path + '?page=' + page, pending)
  if (!d)
    return (
      <>
        <button onClick={() => host.go('live')}>Danh sách phiên</button>
        {status}
      </>
    )
  if (d.session.id !== id) return <p role="alert">Dữ liệu không khớp mã phiên.</p>
  const closed = !!d.session.endedAt
  const controls = [['comments', 'Tương tác']]
  if (d.replayEnabled) {
    controls.push(['report', 'Dữ liệu hậu kỳ'], ['replay', 'Bản ghi âm'])
    if (closed && host.me.leadScoringEnabled === true) controls.push(['analysis', 'Xem trước theo quy tắc'])
  }
  if (d.museEnabled && closed) controls.push(['muse', 'Muse'])
  return (
    <>
      <Panel title={'Phiên ' + d.session.externalRoomId}>
        <p>
          #{id} · {host.date(d.session.startedAt)} ·{' '}
          {closed ? 'Kết thúc ' + host.date(d.session.endedAt) : 'Chưa ghi nhận kết thúc'}
        </p>
        <div className="lc-row">
          <button onClick={() => host.go('live')}>Danh sách phiên</button>
          <button onClick={reload}>Làm mới</button>
          <button
            onClick={() => {
              host.remember({ q: '', status: '', page: 1, filters: { session: String(id) } })
              host.go('leads')
            }}
          >
            Lead trong phiên
          </button>
        </div>
        <Metrics
          items={[
            ['Bình luận', d.comments],
            ['Vào live', d.eventCounts?.find(x=>x.kind==='Join')?.count ?? 0],
            ['Quà tặng', d.eventCounts?.find(x=>x.kind==='Gift')?.count ?? 0],
            ['Theo dõi', d.eventCounts?.find(x=>x.kind==='Follow')?.count ?? 0],
            ['Chia sẻ', d.eventCounts?.find(x=>x.kind==='Share')?.count ?? 0],
            ['Đang chờ', d.pending],
            ['Lỗi', d.failed],
          ]}
        />
        {d.gaps?.length > 0 && (
          <details>
            <summary>Gián đoạn đã ghi nhận ({d.gaps.length})</summary>
            {d.gaps.map((g, i) => (
              <p key={i}>
                {host.date(g.startedAt)} đến {host.date(g.endedAt)}
              </p>
            ))}
          </details>
        )}
        <div className="lc-row">
          {controls.map(([key, name]) => (
            <button
              key={key}
              aria-pressed={tab === key}
              className={tab === key ? 'primary' : ''}
              onClick={() => select(key!)}
            >
              {name}
            </button>
          ))}
        </div>
      </Panel>
      {tab === 'report' && d.replayEnabled && <AfterReport path={path} />}
      {tab === 'analysis' && closed && d.replayEnabled && host.me.leadScoringEnabled === true && (
        <Analysis path={path} />
      )}
      {tab === 'muse' && closed && d.museEnabled && <Muse path={path} />}
      {tab === 'replay' && d.replayEnabled && (
        <Replay
          path={path}
          session={d.session}
          refresh={reload}
          transcription={d.transcriptionEnabled}
          matching={d.matchingEnabled}
        />
      )}
      {tab === 'comments' && (
        <>
          <Panel title="Tương tác theo phiên">
            <Grid
              rows={d.rows}
              rowKey={(r) => r.id}
              empty="Chưa ghi nhận tương tác."
              cols={[
                ['Thời điểm', (r) => host.date(r.occurredAt), (r) => r.occurredAt],
                [
                  'Khách',
                  (r) =>
                    r.leadId ? (
                      <button onClick={() => host.go('leads/' + r.leadId)}>
                        {r.displayName || 'Lead #' + r.leadId}
                      </button>
                    ) : r.contactId ? (
                      <button onClick={() => host.go('contacts/' + r.contactId)}>{r.displayName || 'Khách #' + r.contactId}</button>
                    ) : (
                      r.displayName || 'Chưa nối'
                    ),
                  (r) => r.displayName,
                ],
                ['Loại', (r) => (({Comment:'Bình luận',Join:'Vào live',Gift:'Quà tặng',Follow:'Theo dõi',Share:'Chia sẻ',Like:'Thích'} as Record<string,string>)[r.kind ?? 'Comment'] ?? r.kind ?? '')],
                ['Nội dung', (r) => <div className="lc-text">{r.content}</div>],
                ['Nhận diện nhu cầu', (r) => r.reason],
                [
                  'Xử lý',
                  (r) =>
                    r.state === 'DeadLetter' || ((r.kind ?? 'Comment') === 'Comment' && !r.answered && r.state === 'Processed') ? (
                      <Action
                        text={r.state === 'DeadLetter' ? 'Thử lại' : 'Đánh dấu đã trả lời'}
                        run={async (_, s) => {
                          await api(
                            host,
                            s,
                            'live/interactions/' +
                              r.id +
                              '/' +
                              (r.state === 'DeadLetter' ? 'retry' : 'answered'),
                            'POST',
                          )
                          if (!s.aborted) reload()
                        }}
                      >
                        Tương tác #{r.id} · {r.content} {r.errorCode || ''}
                      </Action>
                    ) : r.answered ? (
                      'Đã trả lời'
                    ) : (
                      host.label(r.state)
                    ),
                ],
              ]}
            />
            <Pager page={page} more={d.rows.length === 50} set={move} />
          </Panel>
          {d.postLiveAIEnabled && <AIStatus key={String(closed) + ':' + d.pending} path={path} />}
        </>
      )}
    </>
  )
}
