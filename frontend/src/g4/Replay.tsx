import { useState } from 'react'
import { RequestError } from '../contract.ts'
import { Action, api, Grid, LocalError, number, Panel, useHost, useRead, value } from './ui.tsx'

type Audio = { id: number; offsetMs: number; durationMs: number }
type Segment = { id: number; startMs: number; endMs: number; text: string }
type Candidate = { id: number; occurredAt: string; content: string }
type Link = { commentId: number; status: string; revision: string; reason: string }
type Turn = {
  text: string
  offsetMs: number
  endMs: number
  proposals: Candidate[]
  nearby: Candidate[]
  reviews: Link[]
}
type Jobs = {
  configured: boolean
  workerStatus: string
  jobs: { replayId: number; status: string; nextOffsetMs: number; errorCode: string }[]
}
function Match({ path, id, record }: { path: string; id: number; record: Audio }) {
  const host = useHost()
  const target = path + '/conversation/' + id
  const { data: d, status, reload } = useRead<Turn>(target)
  if (!d) return status
  const rows = Array.from(new Map([...d.proposals, ...d.nearby].map((r) => [r.id, r])).values())
  const edit = (commentId: number) => {
    const r = d.reviews.find((x) => x.commentId === commentId)
    return (
      <Action
        text={r?.status ?? 'Duyệt'}
        title={'Đối chiếu bình luận #' + commentId}
        run={async (f, s) => {
          await api(host, s, target + '/' + commentId, 'PUT', {
            status: value(f, 'status'),
            reason: value(f, 'reason'),
            revision: r?.revision ?? null,
          })
          if (!s.aborted) reload()
        }}
      >
        <label>
          Quyết định
          <select name="status" defaultValue={r?.status ?? 'CONFIRMED'}>
            <option value="CONFIRMED">Xác nhận</option>
            <option value="REJECTED">Bỏ liên kết</option>
          </select>
        </label>
        <label>
          Căn cứ
          <textarea required name="reason" maxLength={500} defaultValue={r?.reason} />
        </label>
      </Action>
    )
  }
  return (
    <Panel title="Đối chiếu lời tư vấn">
      <audio
        controls
        preload="none"
        src={
          '/api/' +
          path +
          '/replays/' +
          record.id +
          '#t=' +
          Math.max(0, (d.offsetMs - record.offsetMs) / 1000) +
          ',' +
          Math.max(0, (d.endMs - record.offsetMs) / 1000)
        }
      />
      <p>{d.text}</p>
      <Grid
        rows={rows}
        rowKey={(r) => r.id}
        cols={[
          ['Bình luận', (r) => r.content],
          ['Thời điểm', (r) => host.date(r.occurredAt)],
          ['Duyệt', (r) => edit(r.id)],
        ]}
      />
      <Grid
        rows={d.reviews}
        rowKey={(r) => r.commentId}
        cols={[
          ['Bình luận', (r) => r.commentId],
          ['Căn cứ', (r) => r.reason],
          ['Quyết định', (r) => edit(r.commentId)],
        ]}
      />
    </Panel>
  )
}
function Transcript({ path, record, matching }: { path: string; record: Audio; matching: boolean }) {
  const [after, move] = useState(0)
  const [turn, choose] = useState(0)
  const { data: d, status } = useRead<Segment[]>(
    path + '/transcription/' + record.id + '/segments?after=' + after,
  )
  if (turn)
    return (
      <>
        <button onClick={() => choose(0)}>Về bản chép lời</button>
        <Match path={path} id={turn} record={record} />
      </>
    )
  if (!d) return status
  return (
    <Panel title={'Bản chép lời #' + record.id}>
      <Grid
        rows={d}
        rowKey={(r) => r.id}
        cols={[
          ['Từ (giây)', (r) => r.startMs / 1000],
          ['Đến (giây)', (r) => r.endMs / 1000],
          ['Lời người LIVE', (r) => r.text],
          [
            'Hội thoại',
            (r) => (matching ? <button onClick={() => choose(r.id)}>Đối chiếu bình luận</button> : '—'),
          ],
        ]}
      />
      <div className="lc-row">
        {after > 0 && <button onClick={() => move(0)}>Trang đầu</button>}
        {d.length === 100 && <button onClick={() => move(d[d.length - 1]!.id)}>Trang tiếp theo</button>}
      </div>
    </Panel>
  )
}
function Processing({ path, records, matching }: { path: string; records: Audio[]; matching: boolean }) {
  const host = useHost()
  const target = path + '/transcription'
  const { data: d, status, reload } = useRead<Jobs>(target)
  const [id, set] = useState(0)
  const record = records.find((r) => r.id === id)
  if (!d) return status
  if (record)
    return (
      <>
        <button onClick={() => set(0)}>Về danh sách bản ghi</button>
        <Transcript path={path} record={record} matching={matching} />
      </>
    )
  const act = (name: string, replayId: number, suffix: string) => (
    <Action
      key={replayId}
      text={name}
      run={async (_, s) => {
        await api(host, s, target + '/' + replayId + suffix, 'POST')
        if (!s.aborted) reload()
      }}
    >
      {name} cho bản ghi #{replayId}?
    </Action>
  )
  return (
    <Panel title="Xử lý bản ghi">
      <div className="lc-row">
        Trạng thái bộ nhận dạng: {d.workerStatus}
        <button onClick={reload}>Làm mới</button>
      </div>
      <Grid
        rows={d.jobs}
        rowKey={(r) => r.replayId}
        cols={[
          ['Bản ghi', (r) => r.replayId],
          ['Trạng thái', (r) => r.status],
          ['Đã xử lý (giây)', (r) => r.nextOffsetMs / 1000],
          ['Lỗi', (r) => r.errorCode],
          [
            'Thao tác',
            (r) =>
              r.status === 'COMPLETED' ? (
                <button onClick={() => set(r.replayId)}>Xem bản chép lời</button>
              ) : ['RUNNING', 'QUEUED'].includes(r.status) ? (
                act('Dừng', r.replayId, '/cancel')
              ) : ['CANCELLED', 'DEAD_LETTER'].includes(r.status) ? (
                act('Tiếp tục', r.replayId, '/resume')
              ) : null,
          ],
        ]}
      />
      {d.configured && (
        <div className="lc-row">
          {records
            .filter((r) => !d.jobs.some((j) => j.replayId === r.id))
            .map((r) => act('Chuyển giọng nói #' + r.id, r.id, ''))}
        </div>
      )}
    </Panel>
  )
}
export function Replay({
  path,
  session,
  refresh,
  transcription,
  matching,
}: {
  path: string
  session: { externalRoomId: string; endedAt: string | null }
  refresh: () => void
  transcription: boolean
  matching: boolean
}) {
  const host = useHost()
  const target = path + '/replays'
  const { data: d, status, reload } = useRead<Audio[]>(target)
  if (!d) return status
  return (
    <>
      <Panel title="Bản ghi âm">
        <Grid
          rows={d}
          rowKey={(r) => r.id}
          cols={[
            ['Vị trí (giây)', (r) => r.offsetMs / 1000],
            ['Thời lượng (giây)', (r) => r.durationMs / 1000],
            ['Phát', (r) => <audio controls preload="none" src={'/api/' + target + '/' + r.id} />],
          ]}
        />
        {!session.endedAt ? (
          <Action
            text="Xác nhận phiên đã kết thúc"
            run={async (f, s) => {
              if (value(f, 'room') !== session.externalRoomId || !value(f, 'reason'))
                throw new LocalError('Nhập đúng mã phòng và căn cứ.')
              await api(host, s, path + '/confirm-end', 'POST', {
                roomId: value(f, 'room'),
                endedAt: new Date(value(f, 'time') + '+07:00').toISOString(),
                evidence: value(f, 'reason'),
              })
              if (!s.aborted) refresh()
            }}
          >
            <p>Chỉ xác nhận sau khi dừng bộ thu và xác minh TikTok đã kết thúc.</p>
            <label>
              Nhập lại mã phòng {session.externalRoomId}
              <input required name="room" />
            </label>
            <label>
              Thời điểm kết thúc (giờ Việt Nam)
              <input type="datetime-local" required step="1" name="time" />
            </label>
            <label>
              Căn cứ xác nhận
              <textarea required name="reason" />
            </label>
          </Action>
        ) : (
          <Action
            text="Nhập bản ghi"
            run={async (f, s) => {
              const file = f.get('file')
              if (
                !(file instanceof File) ||
                !file.size ||
                file.size > 128 * 1024 * 1024 ||
                !/[.](mp4|m4a|wav)$/i.test(file.name)
              )
                throw new LocalError('Chọn WAV, MP4 hoặc M4A tối đa 128 MiB.')
              if (!host.csrf) throw new RequestError(400)
              const mime = /[.]mp4$/i.test(file.name)
                ? 'video/mp4'
                : /[.]m4a$/i.test(file.name)
                  ? 'audio/mp4'
                  : 'audio/wav'
              const res = await fetch(
                '/api/' + target + '?offsetMs=' + Math.round(number(f, 'offset') * 1000),
                {
                  method: 'POST',
                  headers: { 'Content-Type': mime, 'X-CSRF-TOKEN': host.csrf },
                  body: file,
                  signal: s,
                  redirect: 'error',
                  credentials: 'same-origin',
                },
              )
              if (s.aborted) return
              if (res.status === 401) host.expired()
              if (!res.ok) throw new RequestError(res.status)
              reload()
            }}
          >
            <label>
              Tệp WAV, MP4 hoặc M4A
              <input type="file" required name="file" accept=".wav,.mp4,.m4a" />
            </label>
            <label>
              Vị trí bắt đầu trong phiên (giây)
              <input type="number" min="0" step=".001" name="offset" defaultValue="0" required />
            </label>
          </Action>
        )}
      </Panel>
      {transcription && <Processing path={path} records={d} matching={matching} />}
    </>
  )
}

type Review = {
  expected: number
  received: number
  results: { leadId: number; status: string; data: { tags: string[]; evidenceIds: number[] } }[]
}
function MuseReview({ path }: { path: string }) {
  const host = useHost()
  const { data: d, status, reload } = useRead<Review>(path)
  if (!d) return status
  return (
    <Panel title={'Kết quả Muse · ' + d.received + '/' + d.expected}>
      <Grid
        rows={d.results}
        rowKey={(r) => r.leadId}
        cols={[
          ['Lead', (r) => <button onClick={() => host.go('leads/' + r.leadId)}>#{r.leadId}</button>],
          ['Nhãn', (r) => r.data.tags.join(', ')],
          ['Bình luận', (r) => r.data.evidenceIds.join(', ')],
          ['Trạng thái', (r) => r.status],
          [
            'Duyệt',
            (r) =>
              r.status === 'PENDING' ? (
                <div className="lc-row">
                  {['APPROVED', 'REJECTED'].map((v) => (
                    <Action
                      key={v}
                      text={v === 'APPROVED' ? 'Phê duyệt' : 'Từ chối'}
                      run={async (_, s) => {
                        await api(host, s, path + '/' + r.leadId + '/review', 'PUT', { status: v })
                        if (!s.aborted) reload()
                      }}
                    >
                      Áp dụng cho kết quả Lead #{r.leadId}?
                    </Action>
                  ))}
                </div>
              ) : null,
          ],
        ]}
      />
    </Panel>
  )
}
function batchId(f: FormData) {
  const id = value(f, 'batch')
  if (!/^[0-9a-f]{32}$/i.test(id)) throw new LocalError('Kiểm tra mã lô Muse gồm 32 ký tự.')
  return id
}
export function Muse({ path }: { path: string }) {
  const host = useHost()
  const [batch, select] = useState('')
  const [data, set] = useState('')
  const [preview, check] = useState<{ id: string; body: unknown; count: number; missing: number } | null>(
    null,
  )
  const target = path + '/muse'
  return (
    <Panel title="Muse · Xử lý nội bộ">
      <small>Không gửi dữ liệu sang Muse. Kiểm tra và ẩn thông tin cá nhân còn lại trước khi chia sẻ.</small>
      <div className="lc-row">
        <Action
          text="Tạo gói Muse"
          run={async (f, s) => {
            const leadIds = value(f, 'ids')
              .split(',')
              .map((v) => Number(v.trim()))
            if (
              leadIds.length > 30 ||
              new Set(leadIds).size !== leadIds.length ||
              leadIds.some((id) => !Number.isSafeInteger(id) || id < 1)
            )
              throw new LocalError('Nhập 1–30 mã Lead nguyên dương khác nhau.')
            const result = await api(host, s, target, 'POST', { leadIds })
            if (!s.aborted) {
              set(JSON.stringify(result, null, 2))
              select('')
              check(null)
            }
          }}
        >
          <label>
            Mã Lead, cách nhau bằng dấu phẩy
            <input name="ids" required />
          </label>
        </Action>
        <Action
          text="Nhập kết quả Muse"
          confirm="Xem trước"
          run={async (f, s) => {
            const id = batchId(f)
            let body: unknown
            try {
              body = JSON.parse(value(f, 'payload'))
            } catch {
              throw new LocalError('JSON không hợp lệ.')
            }
            const result = await api<{ results: unknown[]; missing: unknown[] }>(
              host,
              s,
              target + '/' + id + '/preview',
              'POST',
              body,
            )
            if (!s.aborted) {
              check({ id, body, count: result.results.length, missing: result.missing.length })
              select('')
              set('')
            }
          }}
        >
          <label>
            Mã lô
            <input required name="batch" maxLength={32} />
          </label>
          <label>
            JSON kết quả
            <textarea name="payload" required maxLength={100000} />
          </label>
        </Action>
        <Action
          text="Duyệt lô Muse"
          run={async (f) => {
            select(batchId(f))
            check(null)
            set('')
          }}
        >
          <label>
            Mã lô
            <input name="batch" required maxLength={32} />
          </label>
        </Action>
      </div>
      {data && (
        <>
          <label>
            Gói JSON Muse
            <textarea rows={12} readOnly value={data} />
          </label>
          <button onClick={() => set('')}>Đóng gói</button>
        </>
      )}
      {preview && (
        <Action
          text="Xác nhận nhập"
          run={async (_, s) => {
            await api(host, s, target + '/' + preview.id, 'POST', preview.body)
            if (!s.aborted) {
              select(preview.id)
              check(null)
            }
          }}
        >
          Lô {preview.id} có {preview.count} kết quả hợp lệ, thiếu {preview.missing} khách. Lưu kết quả để
          duyệt?
        </Action>
      )}
      {batch && <MuseReview path={target + '/' + batch} />}
    </Panel>
  )
}
