import { confirmDialog } from './confirmation.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { client, failure, noteBody, type Host, type Lead, type RequestError } from './contract.ts'
import { RecordActions } from './g2/LeadTools.tsx'

export function Detail({ host, id, embedded = false }: { host: Host; id: number; embedded?: boolean }) {
  const [lead, setLead] = useState<Lead | null>(null)
  const [error, setError] = useState<RequestError | null>(null)
  const [draft, setDraft] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [needsReview, setNeedsReview] = useState(false)
  const [revision, reload] = useState(0)
  const pending = useRef(false)
  const attempt = useRef<string | null>(null)
  const controller = useRef<AbortController | null>(null)
  const text = useRef<HTMLTextAreaElement>(null)

  const edit = useCallback(
    (value: string) => {
      setDraft(value)
      host.guard(value ? 'dirty' : 'clean')
    },
    [host],
  )
  const failed = useCallback(
    (reason: unknown) => {
      const issue = failure(reason)
      if ([401, 403, 404].includes(issue.status)) {
        setLead(null)
        edit('')
        attempt.current = null
      }
      setError(issue)
      setNeedsReview(true)
    },
    [edit],
  )

  useEffect(() => {
    const c = new AbortController()
    controller.current = c
    if (revision > 0) setMessage('')
    setBusy(true)
    client(host, c.signal)
      .detail(id)
      .then((record) => {
        if (c.signal.aborted) return
        setLead(record)
        setError(null)
        setNeedsReview(false)
        if (attempt.current !== null) {
          const previous = attempt.current
          if (record.notes === previous || record.notes.startsWith(`${previous}\n`)) {
            edit('')
            setMessage('Ghi chú đã có trên máy chủ. Không cần gửi lại.')
          } else setMessage('Đã tải bản mới nhất. Hãy đối chiếu ghi chú trước khi lưu.')
          attempt.current = null
        }
      })
      .catch((reason) => {
        if (!c.signal.aborted) failed(reason)
      })
      .finally(() => {
        if (!c.signal.aborted) setBusy(false)
      })
    return () => c.abort()
  }, [host, id, revision, edit, failed])

  async function save() {
    const c = controller.current
    if (!lead || !c || c.signal.aborted || pending.current || busy || needsReview) return
    const body = noteBody(lead, draft)
    if (!body) return
    pending.current = true
    setBusy(true)
    host.guard('writing')
    setMessage('')
    setError(null)
    attempt.current = body.notes
    const api = client(host, c.signal)
    try {
      await api.save(id, body)
      const current = await api.detail(id)
      if (c.signal.aborted) return
      setLead(current)
      if (current.notes === body.notes || current.notes.startsWith(`${body.notes}\n`)) {
        setMessage('Đã lưu ghi chú.')
        edit('')
        attempt.current = null
      } else {
        host.guard('dirty')
        setNeedsReview(true)
        setMessage('Máy chủ đã nhận yêu cầu, nhưng hồ sơ vừa thay đổi. Hãy đối chiếu trước khi nhập tiếp.')
      }
    } catch (reason) {
      if (!c.signal.aborted) {
        host.guard('dirty')
        failed(reason)
      }
    } finally {
      pending.current = false
      if (!c.signal.aborted) setBusy(false)
    }
  }
  async function cancel() {
    if (!busy && (!draft || await confirmDialog('Bỏ bản nháp ghi chú này?'))) {
      edit('')
      setMessage('')
      text.current?.focus()
    }
  }
  const canAppend = lead && noteBody({ ...lead, notes: '' }, 'x') !== null
  const max = Math.max(0, 3000 - (lead?.notes.length ?? 0) - (lead?.notes ? 1 : 0))
  return (
    <>
      {!embedded && <header className="dk-head">
        <button type="button" disabled={busy && !!lead} onClick={host.list}>
          ← Danh sách
        </button>
      </header>}
      {error && <p role="alert">{error.message}</p>}
      {needsReview && (
        <button type="button" className="dk-review" disabled={busy} onClick={() => reload((n) => n + 1)}>
          Tải bản mới để đối chiếu
        </button>
      )}
      {!lead && busy && <p role="status">Đang tải hồ sơ…</p>}
      {lead && (
        <>
          <div className="dk-record">
            <div>
              <p className="dk-index">
                Lead #{id} · {host.label(lead.status)}
              </p>
              <h2>{lead.contact.name}</h2>
              <p>
                {lead.service} · {lead.source}
              </p>
            </div>
            <div>
              <span>Người phụ trách</span>
              <strong>{lead.ownerName || 'Chưa phân công'}</strong>
            </div>
          </div>
          <RecordActions lead={lead} blocked={busy || !!draft || needsReview} />
          <div className="dk-split">
            <section className="dk-box">
              <h3>Thông tin liên hệ</h3>
              <dl>
                {[
                  ['Điện thoại', lead.contact.phone],
                  ['Khu vực', lead.contact.area],
                  ['Email', lead.contact.email],
                  [
                    'Đồng ý chia sẻ',
                    lead.contact.consentAt ? host.date(lead.contact.consentAt) : 'Chưa ghi nhận',
                  ],
                  ['Hẹn lại', host.date(lead.followUpAt)],
                  ['Nguồn giới thiệu', lead.referralSource],
                  ['Điểm', String(lead.score ?? '—')],
                  ['Phân loại', host.label(lead.grade)],
                ].map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{value || '—'}</dd>
                  </div>
                ))}
                {lead.nextLinkedFollowUpAt && lead.nextLinkedFollowUpAt !== lead.followUpAt && (
                  <div>
                    <dt>Việc liên hệ sắp tới</dt>
                    <dd>{host.date(lead.nextLinkedFollowUpAt)}</dd>
                  </div>
                )}
                {lead.lostReason && (
                  <div>
                    <dt>Lý do mất Lead</dt>
                    <dd>{lead.lostReason}</dd>
                  </div>
                )}
              </dl>
            </section>
            <section className="dk-box">
              <h3>Ghi chú tư vấn</h3>
              <p className="dk-notes">{lead.notes || 'Chưa có ghi chú.'}</p>
              {message && (
                <p className="dk-confirm" role="status">
                  {message}
                </p>
              )}
              {canAppend || draft ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void save()
                  }}
                >
                  <label>
                    Ghi chú mới
                    <textarea
                      ref={text}
                      value={draft}
                      disabled={busy}
                      maxLength={max}
                      placeholder="Nhập nội dung cần lưu vào cuối ghi chú…"
                      aria-describedby="dk-remaining"
                      onChange={(e) => {
                        edit(e.target.value)
                        setMessage('')
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                          // Do not let the same Escape immediately dismiss the dialog it opens.
                          e.preventDefault()
                          e.stopPropagation()
                          void cancel()
                        }
                      }}
                    />
                  </label>
                  <span className="dk-hint" id="dk-remaining">
                    {!canAppend
                      ? 'Hồ sơ không còn cho phép ghi chú.'
                      : draft.length > max
                        ? 'Bản nháp quá dài sau khi tải lại.'
                        : max === 0
                          ? 'Đã đủ 3.000 ký tự.'
                          : `Còn ${max - draft.length} ký tự`}
                  </span>
                  <div className="dk-actions">
                    <button type="button" disabled={!draft || busy} onClick={cancel}>
                      Hủy
                    </button>
                    <button
                      type="submit"
                      className="primary"
                      disabled={busy || needsReview || !noteBody(lead, draft)}
                    >
                      {pending.current ? 'Đang lưu…' : 'Lưu ghi chú'}
                    </button>
                  </div>
                </form>
              ) : (
                <p className="dk-hint">
                  {lead.status === 'Converted'
                    ? 'Lead đã ghi danh. Chỉ xem ghi chú.'
                    : 'Mở giao diện cũ để kiểm tra thông tin trước khi cập nhật.'}
                </p>
              )}
            </section>
          </div>
          <section className="dk-box">
            <h3>Lịch sử tư vấn &amp; công việc</h3>
            {lead.activities.length === 0 ? (
              <p className="dk-hint">Chưa có công việc.</p>
            ) : (
              <ul>
                {lead.activities.map((a) => (
                  <li key={a.id}>
                    {a.title} · {a.done ? 'Đã xong' : 'Chưa xong'} · {host.date(a.dueAt)}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </>
  )
}
