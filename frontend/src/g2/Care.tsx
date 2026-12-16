import { useState } from 'react'
import type { Lead } from '../contract.ts'
import { useWork, Form, Read, Rows, Pager, choice, field, note } from './Ui.tsx'
import { call } from './api.ts'
import { usePane } from './panes.tsx'

export const providers = ['TikTok', 'Zalo OA', 'Website', 'SMS', 'Email', 'Điện thoại']
export const grades = ['Unqualified', 'Cold', 'Warm', 'Hot', 'ReadyToRegister', 'NotInterested']
type Log = { at: string; source: string; actorName: string; detail: string }
type ContactRight = { channel: string; purpose: string; state: string; changedAt: string }
type CareSummary = {
  grade: string
  score: number
  lastInteractionAt: string | null
  profile?: { username: string }
  comments: number
  sessions: number
  permissions: ContactRight[]
  conversations: { id: number; provider: string }[]
}
type Reminders = {
  enabled: boolean
  channels: string[]
  templates: Record<string, string>
  permissions: ContactRight[]
  rows: { id: number; channel: string; state: string; content: string; result: string; createdAt: string }[]
}
const noticeNames: Record<string, string> = {
  FollowUp: 'Nhắc tư vấn',
  Tuition: 'Nhắc học phí',
  Lesson: 'Nhắc lịch học',
  Exam: 'Nhắc lịch thi',
  Draft: 'Bản nháp',
  Submitting: 'Đang chuyển',
  Submitted: 'Cổng đã nhận',
  NeedsReview: 'Cần kiểm tra',
  Cancelled: 'Đã hủy',
}
export function Notices({ id, scope }: { id: number; scope: 'Enrollment' | 'Lead' }) {
  const { host, saved, open } = useWork()
  const path = '/notices/' + scope + '/' + id
  return (
    <Read<Reminders> path={path}>
      {(data) => {
        const channel = choice('channel', 'Kênh', data.channels, data.channels[0])
        return (
          <>
            <h2 id="g2-title">Lịch sử nhắc khách</h2>
            <p>
              {data.enabled
                ? 'Mỗi lần gửi kiểm tra lại quyền tư vấn trên kênh.'
                : 'Cổng gửi chưa cấu hình. Chỉ soạn nháp khi đã có quyền tư vấn.'}
            </p>
            <div className="g2-row">
              <button
                onClick={() =>
                  open(
                    <Form
                      title="Quyền tư vấn"
                      fields={[
                        channel,
                        choice('state', 'Quyết định', [
                          ['Granted', 'Đã đồng ý tư vấn'],
                          ['Withdrawn', 'Rút quyền tư vấn'],
                        ]),
                        note('evidence', 'Căn cứ đồng ý hoặc rút quyền'),
                      ]}
                      submit={async (v, s) => {
                        await call(host, s, path + '/permission', 'PUT', {
                          channel: v.channel,
                          granted: v.state === 'Granted',
                          evidence: v.evidence,
                        })
                        saved('Đã ghi nhận quyền tư vấn.')
                      }}
                    >
                      <p>Rút quyền sẽ hủy các nháp chưa gửi trên kênh đã chọn.</p>
                    </Form>,
                  )
                }
              >
                Quyền tư vấn theo kênh
              </button>
              <button
                onClick={() =>
                  open(
                    <Form
                      title="Soạn nhắc khách"
                      label="Lưu nháp"
                      fields={[
                        channel,
                        choice(
                          'template',
                          'Mẫu',
                          Object.keys(data.templates).map((k) => [k, noticeNames[k] || k]),
                          'FollowUp',
                        ),
                        note('detail', 'Thời gian và nội dung cụ thể', true, '', 600),
                      ]}
                      submit={async (v, s) => {
                        await call(host, s, '/notices', 'POST', { ...v, scope, recordId: id })
                        saved('Đã lưu nháp nhắc khách. Chưa gửi.')
                      }}
                    />,
                  )
                }
              >
                + Soạn nhắc khách
              </button>
            </div>
            <Rows
              rows={data.permissions}
              cols={{
                Kênh: (p) => p.channel,
                'Quyền tư vấn': (p) => host.label(p.state),
                'Cập nhật': (p) => host.date(p.changedAt),
              }}
            />
            <Rows
              rows={data.rows}
              cols={{
                'Thời gian': (p) => host.date(p.createdAt),
                Kênh: (p) => p.channel,
                'Nội dung': (p) => p.content,
                'Trạng thái': (p) => noticeNames[p.state] || p.state,
                'Kết quả': (p) => p.result,
                'Thao tác': (p) =>
                  host.role === 'Admin' && data.enabled && p.state === 'Draft' ? (
                    <button
                      onClick={() =>
                        open(
                          <Form
                            title="Xác nhận gửi"
                            label="Gửi"
                            fields={[]}
                            confirmText={'Gửi nội dung đã soạn qua ' + p.channel + '?'}
                            submit={async (_, s) => {
                              await call(host, s, '/notices/' + p.id + '/send', 'POST')
                              saved('Đã xử lý yêu cầu. Kiểm tra kết quả trong lịch sử nhắc khách.')
                            }}
                          >
                            <p>
                              {p.channel} · {p.content}
                            </p>
                          </Form>,
                        )
                      }
                    >
                      Gửi
                    </button>
                  ) : null,
              }}
            />
          </>
        )
      }}
    </Read>
  )
}
export function Timeline({ scope, id }: { scope: 'contacts' | 'leads'; id: number }) {
  const { host } = useWork()
  const [source, filter] = useState('')
  const [page, go] = useState(1)
  const label = (v: string) => (v === 'LeadEvent' ? 'Lịch sử Lead' : host.label(v))
  function detail(r: Log) {
    const states = r.source === 'LeadEvent' ? r.detail?.match(/^([A-Za-z]+) → ([A-Za-z]+)$/) : null
    return states ? host.label(states[1]!) + ' → ' + host.label(states[2]!) : r.detail
  }
  return (
    <section className="dk-box">
      <h3>Lịch sử tương tác</h3>
      <div className="g2-row">
        {['', 'LeadEvent', 'LIVE', 'Message', 'Activity', 'Care', 'Automation', 'Enrollment'].map((v) => (
          <button
            key={v}
            aria-pressed={source === v}
            className={source === v ? 'primary' : ''}
            onClick={() => {
              filter(v)
              go(1)
            }}
          >
            {v ? label(v) : 'Tất cả'}
          </button>
        ))}
      </div>
      <Read<Log[]> path={'/' + scope + '/' + id + '/interactions?page=' + page + '&source=' + source}>
        {(events) => (
          <>
            <Rows
              rows={events}
              cols={{
                'Thời điểm': (r) => host.date(r.at),
                Nguồn: (r) => label(r.source),
                'Nội dung': detail,
                'Người thao tác': (r) => r.actorName,
              }}
            />
            <Pager page={page} next={events.length === 50} go={go} />
          </>
        )}
      </Read>
    </section>
  )
}
export function Care({ lead }: { lead: Lead }) {
  const { host, open, saved } = useWork()
  const pane = usePane()
  const path = '/leads/' + lead.id
  return (
    <>
      <Read<CareSummary> path={path + '/care'}>
        {(c) => {
          const profile = c.profile?.username
          return (
            <section className="dk-box">
              <h3>Chăm sóc · {lead.contact.name}</h3>
              <dl>
                <div>
                  <dt>Phân loại</dt>
                  <dd>
                    {host.label(c.grade)} · {c.score}
                  </dd>
                </div>
                <div>
                  <dt>TikTok</dt>
                  <dd>
                    {profile && /^[A-Za-z0-9._]{1,24}$/.test(profile) ? (
                      <a target="_blank" rel="noreferrer" href={'https://www.tiktok.com/@' + profile}>
                        @{profile}
                      </a>
                    ) : (
                      '—'
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Tương tác</dt>
                  <dd>
                    {c.sessions} phiên · {c.comments} bình luận
                  </dd>
                </div>
                <div>
                  <dt>Tương tác gần nhất</dt>
                  <dd>{host.date(c.lastInteractionAt)}</dd>
                </div>
              </dl>
              <Rows
                rows={c.permissions}
                cols={{
                  Kênh: (r) => r.channel,
                  'Mục đích': (r) => host.label(r.purpose),
                  Quyền: (r) => host.label(r.state),
                  'Cập nhật': (r) => host.date(r.changedAt),
                }}
              />
              <div className="g2-row">
                {host.me.careCopilotEnabled === true && (
                  <button onClick={() => pane({ view: 'queue', leadId: lead.id })}>Trợ lý chăm sóc</button>
                )}
                {host.me.leadScoringEnabled === true && (
                  <button onClick={() => pane({ view: 'intelligence', leadId: lead.id })}>
                    Điểm và dẫn chứng
                  </button>
                )}
                {host.role === 'Admin' && (
                  <button onClick={() => pane({ view: 'bind', leadId: lead.id })}>Liên kết hội thoại</button>
                )}
                {c.conversations.map((t) => (
                  <button key={t.id} onClick={() => pane({ view: 'messages', threadId: t.id })}>
                    Hội thoại {t.provider} #{t.id}
                  </button>
                ))}
                <button
                  onClick={() =>
                    open(
                      <Form
                        title="Ghi nhận quyền liên hệ"
                        fields={[
                          choice('channel', 'Kênh', providers),
                          choice('purpose', 'Mục đích', ['Consultation', 'Marketing'], 'Consultation'),
                          choice('state', 'Quyết định', ['Granted', 'Withdrawn']),
                          note('evidence', 'Bằng chứng'),
                        ]}
                        submit={async (v, s) => {
                          await call(host, s, path + '/permission', 'POST', v)
                          saved('Đã ghi nhận quyền liên hệ.')
                        }}
                      />,
                    )
                  }
                >
                  Quyền liên hệ
                </button>
                {!['Lost', 'Converted'].includes(lead.status) && (
                  <button
                    onClick={() =>
                      open(
                        <Form
                          title="Phân loại Lead"
                          fields={[
                            choice('grade', 'Phân loại', grades, c.grade),
                            field('score', 'Điểm', {
                              type: 'number',
                              required: true,
                              min: 0,
                              max: 100,
                              value: c.score,
                            }),
                          ]}
                          submit={async (v, s) => {
                            await call(host, s, path + '/grade', 'PUT', {
                              grade: v.grade,
                              score: Number(v.score),
                              version: lead.version,
                            })
                            saved('Đã điều chỉnh điểm.')
                          }}
                        />,
                      )
                    }
                  >
                    Điều chỉnh điểm
                  </button>
                )}
              </div>
            </section>
          )
        }}
      </Read>
      <Timeline scope="leads" id={lead.id} />
    </>
  )
}
