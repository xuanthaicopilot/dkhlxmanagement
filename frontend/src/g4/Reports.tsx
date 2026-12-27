import { useState } from 'react'
import { Choices, Grid, Metrics, num, Pager, Panel, pct, query, useHost, useRead, value } from './ui.tsx'

type Stats = {
  comments: number
  commenters: number
  commentsPerMinute: number | null
  repeatRate: number | null
  unidentifiedComments: number
}
type Totals = Stats & { sessions: number; eligibleSessions: number }
type Session = Stats & {
  id: number
  channel: string
  startedAt: string
  durationMinutes: number | null
  quality: string
}
type Performance = {
  from: string
  to: string
  group: string
  channel: number | null
  channels: { id: number; displayName: string; username: string; archived: boolean }[]
  periods: { start: string; end: string; partial: boolean; stats: Totals }[]
  totals: Totals
  total: number
  page: number
  pageCount: number
  viewerCommentRate: number | null
  rows: Session[]
}
const quality: Record<string, string> = {
  measured: 'Đã đóng · đủ mốc giờ',
  open: 'Chưa chốt giờ kết thúc',
  gap: 'Có gián đoạn ghi nhận',
  short: 'Thiếu thời lượng hoặc dưới 1 phút',
}
const day = (s: string) => s.split('-').reverse().join('/')
const metrics = {
  comments: 'Bình luận thu được',
  commenters: 'Lượt tài khoản bình luận',
  commentsPerMinute: 'Bình luận/phút',
}
export function PerformanceReport() {
  const host = useHost()
  const [filters, set] = useState<Record<string, string>>({ group: 'day' })
  const [page, move] = useState(1)
  const { data: d, status } = useRead<Performance>('live/performance' + query({ ...filters, page }))
  const [metric, trend] = useState<keyof typeof metrics>('comments')
  const [selected, choose] = useState<Session[]>([])
  const [error, warn] = useState('')
  const reset = (args: Record<string, string>) => {
    move(1)
    set(args)
    choose([])
    warn('')
  }
  if (!d)
    return (
      <>
        {status}
        <button onClick={() => reset({ group: 'day' })}>Đặt lại bộ lọc</button>
      </>
    )
  const t = d.totals
  const preset = (days: number, group: string) => {
    const start = new Date(d.to + 'T00:00:00Z')
    start.setUTCDate(start.getUTCDate() - days + 1)
    reset({ group, from: start.toISOString().slice(0, 10), to: d.to, channel: String(d.channel ?? '') })
  }
  const max = Math.max(1, ...d.periods.map((p) => p.stats[metric] ?? 0))
  const compare = selected.map((r) => d.rows.find((x) => x.id === r.id) ?? r)
  const open = (s: Session) => host.go('live/' + s.id)
  return (
    <>
      <Panel title="Khoảng thời gian">
        <form
          className="lc-filters"
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            if (value(f, 'from') > value(f, 'to')) {
              warn('Từ ngày phải trước hoặc bằng Đến ngày.')
              return
            }
            reset({
              channel: value(f, 'channel'),
              from: value(f, 'from'),
              to: value(f, 'to'),
              group: value(f, 'group'),
            })
          }}
        >
          <label>
            Kênh LIVE
            <select name="channel" defaultValue={d.channel ?? ''}>
              <option value="">Tất cả kênh</option>
              {d.channels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName || (c.username ? '@' + c.username : '#' + c.id)}
                  {c.archived ? ' (đã lưu trữ)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Từ ngày
            <input type="date" name="from" required defaultValue={d.from} />
          </label>
          <label>
            Đến ngày
            <input type="date" name="to" required defaultValue={d.to} />
          </label>
          <label>
            Gom theo
            <select name="group" defaultValue={d.group}>
              <option value="day">Ngày</option>
              <option value="week">Tuần</option>
              <option value="month">Tháng</option>
            </select>
          </label>
          <button className="primary">Áp dụng</button>
        </form>
        {error && <p role="alert">{error}</p>}
        <div className="lc-row">
          <button onClick={() => preset(14, 'day')}>14 ngày</button>
          <button onClick={() => preset(84, 'week')}>84 ngày</button>
          <button onClick={() => preset(365, 'month')}>365 ngày</button>
          <button onClick={() => reset({ group: 'day' })}>Đặt lại bộ lọc</button>
        </div>
        <small>Tính theo ngày bắt đầu phiên (giờ Việt Nam). Mốc cuối: {day(d.to)}.</small>
      </Panel>
      <Metrics
        items={[
          ['Phiên LIVE', num(t.sessions)],
          ['Bình luận thu được', num(t.comments)],
          ['Lượt tài khoản bình luận', num(t.commenters), 'Mỗi tài khoản một lần mỗi phiên'],
          [
            'Bình luận/phút',
            num(t.commentsPerMinute),
            t.eligibleSessions + '/' + t.sessions + ' phiên đủ điều kiện',
          ],
          ['Tỷ lệ bình luận lặp', pct(t.repeatRate), 'Tài khoản bình luận từ hai lần / tài khoản bình luận'],
          [
            'Tỷ lệ người xem bình luận',
            d.viewerCommentRate == null ? 'Chưa đo được' : pct(d.viewerCommentRate),
            'Cần số người xem duy nhất',
          ],
        ]}
      />
      <p className="lc-note">
        Bình luận/phút = số bình luận có mốc giờ hợp lệ chia cho tổng số phút của các phiên đủ điều kiện. Loại{' '}
        {t.sessions - t.eligibleSessions} phiên chưa đóng, quá ngắn hoặc gián đoạn.{' '}
        {t.unidentifiedComments > 0 &&
          t.unidentifiedComments + ' bình luận không có ID, không cộng vào số tài khoản.'}
      </p>
      <Panel title="Xu hướng theo kỳ">
        <label>
          Chỉ số biểu đồ
          <select value={metric} onChange={(e) => trend(e.target.value as keyof typeof metrics)}>
            {Object.entries(metrics).map(([k, name]) => (
              <option key={k} value={k}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <div className="lc-trend" tabIndex={0}>
          {d.periods.map((p) => (
            <div key={p.start}>
              <span>
                {day(p.start)}
                {p.end !== p.start ? ' – ' + day(p.end) : ''}
                {p.partial ? ' *' : ''}
                <br />
                <small>
                  {p.stats.sessions} phiên
                  {metric === 'commentsPerMinute' ? ' · ' + p.stats.eligibleSessions + ' đủ mốc' : ''}
                </small>
              </span>
              {p.stats[metric] != null ? (
                <meter aria-hidden="true" value={p.stats[metric]} max={max} />
              ) : (
                <small>Thiếu mốc</small>
              )}
              <strong>{num(p.stats[metric])}</strong>
            </div>
          ))}
        </div>
        <small>* Tuần/tháng chỉ nằm một phần trong khoảng lọc.</small>
      </Panel>
      <Panel title="Đặt phiên cạnh nhau">
        <div className="lc-row">
          <span role="status">{compare.length}/4 phiên</span>
          <button onClick={() => choose([])}>Bỏ chọn tất cả</button>
        </div>
        {compare.length < 2 ? (
          <p>Chọn 2–4 phiên trong danh sách bên dưới.</p>
        ) : (
          <Grid
            rows={compare}
            rowKey={(r) => r.id}
            cols={[
              ['Phiên', (r) => '#' + r.id + ' · ' + r.channel + ' · ' + host.date(r.startedAt)],
              ['Bình luận', (r) => num(r.comments)],
              ['Tài khoản', (r) => num(r.commenters)],
              ['Bình luận/phút', (r) => num(r.commentsPerMinute)],
              ['Phút', (r) => num(r.durationMinutes)],
              ['Tỷ lệ lặp', (r) => pct(r.repeatRate)],
              ['Dữ liệu', (r) => quality[r.quality]],
            ]}
          />
        )}
      </Panel>
      <Panel title={'Danh sách phiên LIVE · ' + d.total}>
        <Grid
          rows={d.rows}
          open={open}
          rowKey={(r) => r.id}
          empty="Không có phiên bắt đầu trong khoảng đã chọn."
          cols={[
            [
              'Chọn',
              (r) => {
                const checked = compare.some((x) => x.id === r.id)
                return (
                  <input
                    type="checkbox"
                    aria-label={'So sánh phiên ' + r.id}
                    checked={checked}
                    disabled={!checked && compare.length >= 4}
                    onChange={() => choose(checked ? compare.filter((x) => x.id !== r.id) : [...compare, r])}
                  />
                )
              },
            ],
            [
              'Phiên / kênh',
              (r) => (
                <button onClick={() => open(r)}>
                  #{r.id} · {r.channel}
                </button>
              ),
              (r) => r.channel,
            ],
            ['Bắt đầu (VN)', (r) => host.date(r.startedAt), (r) => r.startedAt],
            ['Phút ghi nhận', (r) => num(r.durationMinutes), (r) => r.durationMinutes],
            ['Bình luận', (r) => num(r.comments), (r) => r.comments],
            ['Tài khoản', (r) => num(r.commenters), (r) => r.commenters],
            ['Bình luận/phút', (r) => num(r.commentsPerMinute), (r) => r.commentsPerMinute],
            ['Tỷ lệ lặp', (r) => pct(r.repeatRate), (r) => r.repeatRate],
            ['Chất lượng dữ liệu', (r) => quality[r.quality]],
          ]}
        />
        <Pager
          page={d.page}
          set={(p) => {
            choose(compare)
            move(p)
          }}
          more={d.page < d.pageCount}
        />
      </Panel>
    </>
  )
}

const labels = {
  sessions: 'Phiên',
  comments: 'Bình luận',
  uniqueContacts: 'Khách duy nhất',
  returning: 'Khách quay lại',
  leads: 'Tổng nhu cầu (Lead)',
  newLeads: 'Nhu cầu mới (Lead)',
  hot: 'Lead nóng',
  withPhone: 'Lead có SĐT',
  withoutPhone: 'Lead thiếu SĐT',
  permitted: 'Khách có quyền tư vấn',
  sent: 'Tin đã giao',
  replies: 'Khách phản hồi',
  phonesCaptured: 'SĐT thu được',
  appointments: 'Lịch tư vấn',
  converted: 'Lượt ghi danh',
}
export function CareReport() {
  const host = useHost()
  const [filters, set] = useState<Record<string, string>>({})
  const { data: d, status } = useRead<Record<keyof typeof labels, number>>('live/analytics' + query(filters))
  return (
    <Panel title="Hiệu quả thu thập và chăm sóc">
      <form
        className="lc-filters"
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          set({
            channel: value(f, 'channel'),
            session: value(f, 'session'),
            service: value(f, 'service'),
            owner: value(f, 'owner'),
          })
        }}
      >
        <label>
          Mã kênh
          <input type="number" name="channel" min={1} />
        </label>
        <label>
          Mã phiên
          <input type="number" name="session" min={1} />
        </label>
        <Choices name="service" title="Hạng bằng" values={host.services} all />
        <label>
          Mã nhân viên
          <input name="owner" />
        </label>
        <button className="primary">Áp dụng</button>
        <button type="reset" onClick={() => set({})}>
          Xóa bộ lọc
        </button>
      </form>
      {status}
      {d && (
        <>
          <Metrics
            items={(Object.keys(labels) as (keyof typeof labels)[]).map((k) => [labels[k], num(d[k])])}
          />
          <p className="lc-note">
            Ghi danh / Lead: {d.leads ? Math.round((100 * d.converted) / d.leads) + '%' : '—'}. Số phiên chỉ
            lọc theo kênh và mã phiên. Tin đã giao chỉ tính trạng thái Delivered.
          </p>
        </>
      )}
    </Panel>
  )
}
