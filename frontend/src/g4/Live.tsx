import { useState } from 'react'
import {
  Action,
  api,
  Grid,
  LocalError,
  Metrics,
  number,
  Pager,
  Panel,
  useHost,
  useRead,
  value,
} from './ui.tsx'

type Channel = {
  id: number
  channelExternalId: string
  displayName: string
  username: string
  lastReceivedAt: string | null
  enabled: boolean
  eulerAuto: boolean
  eulerPolicyAvailable: boolean
  eulerAlert?: { ready: boolean; owned: boolean; message: string }
}
type Info = {
  mode: string
  pending: number
  failed: number
  eulerReceiptEnabled: boolean
  eulerAutoEnabled: boolean
  eulerAlertManage: boolean
}
type State = { channelId: number; uniqueId: string; status: string; roomId: string; updatedAt: string }
type Row = {
  id: number
  liveChannelId: number
  externalRoomId: string
  channelName: string
  startedAt: string
  endedAt: string | null
  comments: number
  contacts: number
  newLeads: number
}
type Receipt = {
  configured: boolean
  receipt?: { receivedAt: string; fields: string[]; action: string }
  rejection?: { receivedAt: string; code: string }
}
const status: Record<string, string> = {
  connected: 'Đã kết nối',
  connecting: 'Đang kết nối',
  disconnected: 'Mất kết nối, đang thử lại',
  idle: 'Chưa kết nối',
  error: 'Lỗi kết nối',
}
const actions: Record<string, string> = {
  capture_only: 'Chỉ nhận tín hiệu.',
  intake_disabled: 'Thu bình luận đang tắt.',
  test_ignored: 'Đã bỏ qua tín hiệu Test, không kết nối.',
  room_unconfirmed: 'Chưa xác nhận đúng kênh, phòng và trạng thái.',
  event_unrecognized: 'Thiếu dữ liệu nhận dạng chuyển trạng thái.',
  channel_not_allowed: 'Kênh chưa được phép tự kết nối.',
  channel_not_enabled: 'Kênh chưa bật tiếp nhận.',
  stop_room_missing: 'Tín hiệu kết thúc thiếu mã phòng.',
  stop_requested: 'Đã yêu cầu dừng đúng phiên.',
  stop_no_match: 'Không có phiên tự động tương ứng để ngắt.',
  already_ended: 'Phiên đã kết thúc.',
  already_active: 'Không tạo kết nối trùng.',
  start_requested: 'Đã gửi lệnh kết nối, hãy kiểm tra trạng thái kênh.',
}

function EulerReceipt() {
  const host = useHost()
  const { data: d, status, reload } = useRead<Receipt>('admin/live/euler-receipt')
  if (!d) return status
  const r = d.receipt
  return (
    <div role="status">
      <p>
        {!d.configured
          ? 'Chưa cấu hình Webhook Secret.'
          : !r
            ? 'Chưa nhận tín hiệu có chữ ký hợp lệ.'
            : 'Đã xác thực chữ ký lúc ' + host.date(r.receivedAt) + '. ' + (actions[r.action] ?? '')}
      </p>
      {r && (
        <details>
          <summary>Trường nhận được</summary>
          {r.fields.join(', ')}
        </details>
      )}
      {d.rejection && (!r || Date.parse(d.rejection.receivedAt) > Date.parse(r.receivedAt)) && (
        <p>
          Lần từ chối gần nhất: {host.date(d.rejection.receivedAt)} · {d.rejection.code}
        </p>
      )}
      <button onClick={reload}>Kiểm tra lại</button>
    </div>
  )
}
function SessionStatus({ row, state }: { row: Row; state?: State }) {
  const host = useHost()
  if (row.endedAt) return <>{host.date(row.endedAt)}</>
  // A connected channel alone is not proof that an older room is still running.
  if (state?.channelId === row.liveChannelId && state.roomId && state.roomId === row.externalRoomId) {
    if (state.status === 'connected') return <>Đang thu bình luận</>
    if (state.status === 'disconnected') return <>Gián đoạn kết nối</>
  }
  return <>Chưa ghi nhận kết thúc</>
}
function duration(row: Row) {
  if (!row.endedAt) return null
  return Math.max(0, Math.floor((Date.parse(row.endedAt) - Date.parse(row.startedAt)) / 60000))
}
export function Live() {
  const host = useHost()
  const [page, set] = useState(1)
  const [notice, notify] = useState('')
  const [showReceipt, show] = useState(false)
  const channels = useRead<Channel[]>('live/channels', true)
  const sessions = useRead<Row[]>('live/sessions?page=' + page, true)
  const info = useRead<Info>('integrations/status', true)
  const direct = useRead<{ channels: State[]; logs: string[] }>('live/direct-status', true)
  const reload = () => {
    channels.reload()
    sessions.reload()
    info.reload()
    direct.reload()
  }
  const list = channels.data,
    d = info.data
  const save = async (s: AbortSignal, path: string, method: 'POST' | 'PUT' | 'DELETE', body?: object) => {
    const result = await api<{ message?: string; eulerAlert?: { message: string } } | undefined>(
      host,
      s,
      'live/' + path,
      method,
      body,
    )
    if (s.aborted) return
    notify(
      result?.eulerAlert?.message ??
        result?.message ??
        (path === 'connect' ? 'Đã yêu cầu kết nối. Kiểm tra trạng thái kênh.' : 'Đã cập nhật.'),
    )
    reload()
  }
  const state = (id: number) => direct.data?.channels.find((x) => x.channelId === id)
  const edit = (r?: Channel) => (
    <Action
      text={r ? 'Sửa kênh' : 'Thêm kênh'}
      primary={!r}
      run={async (f, s) => {
        const data = { username: value(f, 'username'), displayName: value(f, 'displayName') }
        if (r) await save(s, 'channels/' + r.id + '/details', 'PUT', data)
        else await save(s, 'channels', 'POST', { ...data, channelExternalId: value(f, 'externalId') })
      }}
      confirm="Lưu"
    >
      {!r ? (
        <label>
          ID kênh ổn định
          <input name="externalId" required maxLength={160} />
        </label>
      ) : (
        <p>Kênh đã có lịch sử chỉ đổi tên hiển thị. ID kênh giữ nguyên.</p>
      )}
      <label>
        Username
        <input name="username" required defaultValue={r?.username} />
      </label>
      <label>
        Tên hiển thị
        <input name="displayName" required maxLength={160} defaultValue={r?.displayName} />
      </label>
      {!r && d?.eulerAlertManage && <p>Máy chủ sẽ tạo Alert Euler cho kênh mới. Tự kết nối mặc định tắt.</p>}
    </Action>
  )
  const connect = (r?: Channel) => {
    const stop = r && ['connecting', 'connected', 'disconnected'].includes(state(r.id)?.status ?? '')
    return (
      <Action
        text={stop ? 'Ngắt' : 'Kết nối'}
        disabled={!direct.data}
        run={async (f, s) => {
          const uniqueId = r?.username ?? value(f, 'handle')
          if (!uniqueId) throw new LocalError('Nhập username hoặc liên kết kênh.')
          await save(s, stop ? 'disconnect' : 'connect', 'POST', { uniqueId })
        }}
      >
        {r ? (
          <p>
            {stop ? 'Ngắt kết nối' : 'Kết nối'} @{r.username}?
          </p>
        ) : (
          <label>
            Tên kênh TikTok LIVE
            <input name="handle" required placeholder="@username hoặc liên kết kênh" />
          </label>
        )}
        {!stop && <p>Thao tác này có thể thêm hoặc khôi phục kênh và bật nhận bình luận.</p>}
      </Action>
    )
  }
  const open = (r: Row) => host.go('live/' + r.id)
  const enabled = list?.filter((r) => r.enabled) ?? []
  return (
    <>
      {notice && (
        <p role="status" className="lc-note">
          {notice}
        </p>
      )}
      {info.status}
      {channels.status}
      {direct.status}
      {d && list && (
        <>
          <Metrics
            items={[
              ['Kênh nhận sự kiện', enabled.length],
              ['Đang chờ xử lý', d.pending],
              ['Sự kiện lỗi', d.failed],
              ['Nguồn tiếp nhận', host.label(d.mode)],
            ]}
          />
          <Panel title="Kênh TikTok">
            <div className="lc-row">
              {edit()}
              {d.mode !== 'Disabled' && connect()}
              <button onClick={reload}>Làm mới</button>
              {d.mode !== 'Disabled' && enabled.length > 0 && (
                <Action
                  text="Nhập tệp JSON"
                  confirm="Nhập vào hàng đợi"
                  run={async (f, s) => {
                    const file = f.get('file')
                    if (!(file instanceof File) || !file.size || file.size > 512000)
                      throw new LocalError('Chọn tệp JSON không quá 500 KB.')
                    let input: { externalRoomId: string; startedAt: string; events: unknown[] }
                    try {
                      input = JSON.parse(await file.text())
                    } catch {
                      throw new LocalError('Tệp JSON không hợp lệ.')
                    }
                    if (
                      !input?.externalRoomId ||
                      !input.startedAt ||
                      !Array.isArray(input.events) ||
                      input.events.length > 100
                    )
                      throw new LocalError('Kiểm tra mã phòng, thời gian và tối đa 100 sự kiện.')
                    const data = await api<{
                      id: number
                      result: { accepted: number; duplicates: number; ignored: number }
                    }>(host, s, 'live/import', 'POST', {
                      externalRoomId: input.externalRoomId,
                      startedAt: input.startedAt,
                      events: input.events,
                      clientChannelId: number(f, 'channel'),
                    })
                    if (!s.aborted) {
                      notify(
                        'Đã nhận ' +
                          data.result.accepted +
                          ' · Trùng ' +
                          data.result.duplicates +
                          ' · Bỏ qua ' +
                          (data.result.ignored ?? 0) +
                          ' · Phiên #' +
                          data.id,
                      )
                      set(1)
                      reload()
                    }
                  }}
                >
                  <label>
                    Kênh nhận
                    <select name="channel" required>
                      {enabled.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.displayName}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Tệp sự kiện JSON
                    <input type="file" required name="file" accept=".json,application/json" />
                  </label>
                  <small>Chỉ nhập dữ liệu được phép. Tối đa 100 sự kiện mỗi tệp.</small>
                </Action>
              )}
            </div>
            <small>
              {d.mode === 'Disabled' ? 'Máy chủ đang tắt thu bình luận. ' : ''}Trạng thái cập nhật mỗi 10 giây
              khi mở trang. Kết nối không đồng nghĩa đã thu được bình luận.
            </small>
            <Grid
              rows={list}
              rowKey={(r) => r.id}
              empty="Chưa có kênh. Chọn Thêm kênh để bắt đầu."
              cols={[
                [
                  'Kênh',
                  (r) => (
                    <>
                      <strong>{r.displayName}</strong>
                      <br />@{r.username} · #{r.id}
                    </>
                  ),
                  (r) => r.displayName,
                ],
                ['Nhận gần nhất', (r) => host.date(r.lastReceivedAt), (r) => r.lastReceivedAt],
                [
                  'Trạng thái LIVE',
                  (r) =>
                    direct.data
                      ? (status[state(r.id)?.status ?? 'idle'] ?? 'Chưa xác định')
                      : 'Chưa đọc được',
                ],
                [
                  'Tự kết nối',
                  (r) => (
                    <>
                      {!r.eulerPolicyAvailable
                        ? 'Cấu hình không đọc được'
                        : !r.eulerAuto
                          ? 'Đang tắt'
                          : !d.eulerAutoEnabled
                            ? 'Đã chọn · máy chủ đang tắt'
                            : r.enabled
                              ? 'Đã bật'
                              : 'Tạm dừng tiếp nhận'}
                      {d.eulerAlertManage && (
                        <p>
                          <small>{r.eulerAlert?.message || 'Chưa đồng bộ Alert'}</small>
                        </p>
                      )}
                    </>
                  ),
                ],
                [
                  'Tiếp nhận',
                  (r) => (
                    <div className="lc-row">
                      <Action
                        text={r.enabled ? 'Dừng nhận' : 'Cho phép nhận'}
                        run={(_, s) => save(s, 'channels/' + r.id, 'PUT', { enabled: !r.enabled })}
                      >
                        {r.enabled ? 'Dừng nhận và ngắt kết nối' : 'Cho phép nhận bình luận từ'} @{r.username}
                        ?
                      </Action>
                      {d.mode !== 'Disabled' && connect(r)}
                    </div>
                  ),
                ],
                [
                  'Quản lý',
                  (r) => (
                    <div className="lc-row">
                      {edit(r)}
                      {d.eulerAlertManage && !r.eulerAlert?.ready && (
                        <Action
                          text="Đồng bộ Alert"
                          run={(_, s) => save(s, 'channels/' + r.id + '/euler-alert', 'POST', {})}
                        >
                          Đồng bộ Alert trên Euler cho @{r.username}?
                        </Action>
                      )}
                      {r.eulerPolicyAvailable && (r.eulerAuto || (d.eulerAutoEnabled && r.enabled)) && (
                        <Action
                          text={r.eulerAuto ? 'Tắt tự kết nối' : 'Bật tự kết nối'}
                          run={(_, s) =>
                            save(s, 'channels/' + r.id + '/euler', 'PUT', { enabled: !r.eulerAuto })
                          }
                        >
                          {r.eulerAuto ? 'Tắt tự kết nối, dừng phiên tự động' : 'Cho phép tự kết nối'} @
                          {r.username}?
                        </Action>
                      )}
                      <Action text="Xóa kết nối" run={(_, s) => save(s, 'channels/' + r.id, 'DELETE')}>
                        Xóa kết nối @{r.username} và vô hiệu các khóa tích hợp kênh này? Giữ phiên cũ.{' '}
                        {r.eulerAlert?.owned
                          ? 'Alert do DKHLX tạo cũng bị xóa trên Euler.'
                          : 'Alert không do DKHLX tạo được giữ nguyên.'}
                      </Action>
                    </div>
                  ),
                ],
              ]}
            />
            {direct.data?.logs.length ? (
              <details>
                <summary>Nhật ký kết nối</summary>
                {direct.data.logs.slice(-8).map((log, i) => (
                  <p key={i}>{log}</p>
                ))}
              </details>
            ) : null}
            {d.eulerReceiptEnabled && (
              <div>
                <p>
                  {d.eulerAutoEnabled
                    ? 'Euler Stream · Tự kết nối các kênh được phép'
                    : 'Euler Stream · Chỉ nhận tín hiệu'}
                </p>
                {showReceipt ? (
                  <EulerReceipt />
                ) : (
                  <button onClick={() => show(true)}>Kiểm tra tín hiệu Euler</button>
                )}
              </div>
            )}
          </Panel>
        </>
      )}
      <Panel title="Phiên LIVE">
        <div className="lc-row">
          <button onClick={() => host.go('live-performance')}>Xem hiệu quả LIVE</button>
          <button onClick={() => host.go('conversion')}>Báo cáo chăm sóc</button>
        </div>
        {sessions.status}
        {sessions.data && (
          <>
            <Grid
              rows={sessions.data}
              rowKey={(r) => r.id}
              open={open}
              empty="Chưa có phiên LIVE."
              cols={[
                [
                  'Phòng',
                  (r) => <button onClick={() => open(r)}>{r.externalRoomId}</button>,
                  (r) => r.externalRoomId,
                ],
                ['Kênh', (r) => r.channelName, (r) => r.channelName],
                ['Bắt đầu', (r) => host.date(r.startedAt), (r) => r.startedAt],
                [
                  'Kết thúc',
                  (r) => <SessionStatus row={r} state={state(r.liveChannelId)} />,
                  (r) => r.endedAt,
                ],
                ['Thời lượng', (r) => (duration(r) == null ? '—' : duration(r) + ' phút'), duration],
                ['Bình luận', (r) => r.comments, (r) => r.comments],
                ['Khách', (r) => r.contacts, (r) => r.contacts],
                ['Lead mới', (r) => r.newLeads, (r) => r.newLeads],
              ]}
            />
            <Pager page={page} more={sessions.data.length === 30} set={set} />
          </>
        )}
      </Panel>
    </>
  )
}
