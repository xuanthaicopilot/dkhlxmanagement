import { confirmDialog } from '../confirmation.ts'
import { useState, type FormEvent } from 'react'
import { Grid, Options, useRead, useAction, type Props } from './common.tsx'

type User = {
  id: string
  userName: string
  displayName: string
  role: string
  contactId: number | null
  partnerId: number | null
  disabled: boolean
  version: string
}
type Editor = { kind: 'new' } | { kind: 'edit' | 'reset'; user: User }
const roles = ['Advisor', 'Coordinator', 'Finance', 'Student', 'Partner', 'Admin']
const userPath = (row: User) => '/admin/users/' + encodeURIComponent(row.id)
export function Accounts({ host }: Props) {
  const users = useRead<User[]>(host, '/admin/users')
  const [editor, show] = useState<Editor>()
  const [role, setRole] = useState('')
  const partners = useRead<{ id: number; name: string; active: boolean }[]>(
    host,
    role === 'Partner' ? '/partners' : '',
  )
  const action = useAction(host)
  const [filter, choose] = useState('')
  const [q, search] = useState('')
  const row = editor && editor.kind !== 'new' ? editor.user : undefined
  const self = (u: User) => !host.userId || u.id === host.userId
  function start(edit: Editor) {
    if (edit.kind !== 'new' && self(edit.user)) return
    action.clear()
    show(edit)
    setRole(edit.kind === 'new' ? 'Advisor' : edit.user.role)
  }
  function done(message: string) {
    users.refresh()
    show(undefined)
    setRole('')
    action.tell(message)
  }
  async function toggle(user: User) {
    if (self(user)) return
    const op = user.disabled ? 'Kích hoạt lại' : 'Vô hiệu hóa'
    if (!await confirmDialog(op + ' ' + user.userName + '? Hồ sơ và lịch sử vẫn được giữ.')) return
    void action.run(userPath(user) + (user.disabled ? '/enable' : '/disable'), 'POST', undefined, () =>
      done('Đã cập nhật trạng thái.'),
    )
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!editor || (row && self(row))) return
    const form = new FormData(e.currentTarget)
    const password = form.get('password')
    if (editor.kind === 'reset' && row) {
      if (await confirmDialog('Đặt mật khẩu mới cho ' + row.userName + '?'))
        void action.run(userPath(row) + '/reset-password', 'POST', { password }, () =>
          done('Đã đặt mật khẩu mới.'),
        )
      return
    }
    const contactId = role === 'Student' ? Number(form.get('contactId')) : null
    const partnerId = role === 'Partner' ? Number(form.get('partnerId')) : null
    const input = { role, contactId, partnerId, displayName: form.get('displayName') }
    if (row) {
      const changesAccess = row.role !== role || row.contactId !== contactId || row.partnerId !== partnerId
      if (
        !row.version ||
        (changesAccess &&
          !await confirmDialog(
            'Đổi quyền truy cập của ' +
              row.userName +
              '? Phiên đăng nhập cũ sẽ kết thúc. Hồ sơ đang phụ trách không tự chuyển người.',
          ))
      )
        return
      void action.run(userPath(row), 'PUT', { ...input, version: row.version }, () =>
        done('Đã cập nhật tài khoản.'),
      )
    } else {
      void action.run('/admin/users', 'POST', { ...input, username: form.get('username'), password }, () => {
        choose('')
        search('')
        done('Đã tạo tài khoản.')
      })
    }
  }
  const shown = (users.data ?? []).filter(
    (r) =>
      (!filter || r.disabled === (filter === 'disabled')) &&
      (r.userName + ' ' + r.displayName).toLocaleLowerCase('vi').includes(q.trim().toLocaleLowerCase('vi')),
  )
  const close = async () => {
    if (await action.discard()) {
      show(undefined)
      setRole('')
    }
  }
  return (
    <section>
      {editor ? (
        <form
          onSubmit={save}
          onChange={() => action.dirty()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              void close()
            }
          }}
        >
          <h3>
            {editor.kind === 'new'
              ? 'Tạo tài khoản'
              : (editor.kind === 'reset' ? 'Đặt mật khẩu: ' : 'Chỉnh sửa: ') + row?.userName}
          </h3>
          <fieldset disabled={action.busy}>
            {editor.kind !== 'reset' && (
              <>
                <div className="g6-form">
                  <label>
                    Tên đăng nhập *
                    <input
                      name="username"
                      required
                      disabled={!!row}
                      maxLength={100}
                      autoComplete="off"
                      defaultValue={row?.userName}
                    />
                  </label>
                  <label>
                    Tên hiển thị *
                    <input name="displayName" required maxLength={200} defaultValue={row?.displayName} />
                  </label>
                  <label>
                    Vai trò *
                    <select required name="role" value={role} onChange={(e) => setRole(e.target.value)}>
                      <Options items={roles.map((k) => [k, host.label(k)])} blank="Chọn vai trò" />
                    </select>
                  </label>
                  {role === 'Student' && (
                    <label>
                      Mã hồ sơ cá nhân *
                      <input
                        type="number"
                        name="contactId"
                        required
                        min={1}
                        step={1}
                        defaultValue={row?.contactId ?? ''}
                      />
                    </label>
                  )}
                  {role === 'Partner' &&
                    (partners.data ? (
                      <label>
                        Đơn vị *
                        <select required name="partnerId" defaultValue={row?.partnerId ?? ''}>
                          <Options
                            blank="Chọn đơn vị"
                            items={partners.data.filter((p) => p.active).map((p) => [String(p.id), p.name])}
                          />
                        </select>
                      </label>
                    ) : (
                      partners.pending
                    ))}
                </div>
                <p className="g6-muted">
                  {row
                    ? 'Lưu không tự kích hoạt lại tài khoản đã vô hiệu hóa.'
                    : 'Nếu tên đăng nhập đã tồn tại, dùng tài khoản cũ thay vì tạo lại.'}
                </p>
              </>
            )}
            {editor.kind !== 'edit' && (
              <label>
                {row ? 'Mật khẩu mới' : 'Mật khẩu tạm'} (ít nhất 12 ký tự) *
                <input name="password" type="password" minLength={12} required autoComplete="new-password" />
              </label>
            )}
            <div className="g6-bar">
              <button
                className="primary"
                disabled={action.locked || (editor.kind !== 'reset' && role === 'Partner' && !partners.data)}
              >
                Lưu
              </button>
              <button type="button" onClick={close}>
                Hủy
              </button>
            </div>
          </fieldset>
        </form>
      ) : (
        <>
          <div className="g6-form">
            <label>
              Tìm tài khoản
              <input type="search" value={q} onChange={(e) => search(e.target.value)} />
            </label>
            <label>
              Trạng thái
              <select value={filter} onChange={(e) => choose(e.target.value)}>
                <Options
                  blank="Tất cả tài khoản"
                  items={[
                    ['active', 'Đang hoạt động'],
                    ['disabled', 'Đã vô hiệu hóa'],
                  ]}
                />
              </select>
            </label>
            <button className="primary" disabled={action.locked} onClick={() => start({ kind: 'new' })}>
              + Tạo tài khoản
            </button>
            <button disabled={action.busy} onClick={users.refresh}>
              Làm mới
            </button>
          </div>
          <p className="g6-muted">
            Vô hiệu hóa để ngừng quyền truy cập và giữ lịch sử. Đổi vai trò bằng Chỉnh sửa, không cần tạo lại.
          </p>
        </>
      )}
      {action.feedback}
      {!editor &&
        (!users.data ? (
          users.pending
        ) : (
          <Grid
            caption="Tài khoản"
            rows={shown}
            open={(u) => {
              if (!action.locked) start({ kind: 'edit', user: u })
            }}
            columns={[
              [
                'Tài khoản',
                (u) =>
                  self(u) ? (
                    u.userName
                  ) : (
                    <button
                      className="g6-link"
                      disabled={action.locked}
                      onClick={() => start({ kind: 'edit', user: u })}
                    >
                      {u.userName}
                    </button>
                  ),
                (u) => u.userName,
              ],
              ['Tên', (u) => u.displayName, (u) => u.displayName],
              ['Vai trò', (u) => host.label(u.role), (u) => host.label(u.role)],
              [
                'Liên kết',
                (u) =>
                  u.contactId ? 'Cá nhân #' + u.contactId : u.partnerId ? 'Đối tác #' + u.partnerId : '—',
              ],
              [
                'Trạng thái',
                (u) => (u.disabled ? 'Đã vô hiệu hóa' : 'Đang hoạt động'),
                (u) => Number(u.disabled),
              ],
              [
                'Thao tác',
                (u) =>
                  self(u) ? (
                    'Tài khoản hiện tại'
                  ) : (
                    <div className="g6-actions">
                      <button disabled={action.locked} onClick={() => start({ kind: 'edit', user: u })}>
                        Chỉnh sửa
                      </button>
                      <button disabled={action.locked} onClick={() => toggle(u)}>
                        {u.disabled ? 'Kích hoạt lại' : 'Vô hiệu hóa'}
                      </button>
                      <button disabled={action.locked} onClick={() => start({ kind: 'reset', user: u })}>
                        Đặt mật khẩu
                      </button>
                    </div>
                  ),
              ],
            ]}
          />
        ))}
    </section>
  )
}

type Client = {
  id: string
  name: string
  liveChannelId: number
  scopes: string
  enabled: boolean
  expiresAt: string
  lastUsedAt: string | null
}
type Integration = { mode: string; sendingEnabled: boolean; clients: Client[] }
const scopes = [
  ['live.events.write', 'Ghi sự kiện LIVE'],
  ['messaging.events.write', 'Ghi tin nhắn đến'],
  ['integration.status.read', 'Đọc trạng thái'],
] as const
const modes: Record<string, string> = {
  Disabled: 'Đang tắt',
  Sandbox: 'Thử nghiệm',
  ApprovedImport: 'Nhập đã duyệt',
}
export function Integrations({ host }: Props) {
  const status = useRead<Integration>(host, '/integrations/status')
  const channels = useRead<{ id: number; displayName: string }[]>(host, '/live/channels')
  const action = useAction(host)
  const [form, edit] = useState(false)
  const [token, setToken] = useState('')
  const [copied, show] = useState('')
  const path = '/integrations/clients'
  const reveal = ({ token: secret }: { token: string }) => {
    edit(false)
    show('')
    setToken(secret)
    status.refresh()
  }
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const selected = data.getAll('scope')
    if (!selected.length) {
      action.show('Chọn ít nhất một quyền.')
      return
    }
    if (!await confirmDialog('Tạo khóa mới cho ứng dụng này với các quyền đã chọn?')) return
    void action.run(
      path,
      'POST',
      {
        name: data.get('name'),
        channelId: Number(data.get('channelId')),
        days: Number(data.get('days')),
        scopes: selected,
      },
      reveal,
    )
  }
  async function change(client: Client, kind: 'rotate' | 'revoke') {
    const rotate = kind === 'rotate'
    if (!await confirmDialog((rotate ? 'Đổi và thu hồi khóa cũ của ' : 'Thu hồi khóa của ') + client.name + '?')) return
    void action.run<{ token: string }>(
      path + '/' + encodeURIComponent(client.id) + '/' + kind,
      'POST',
      undefined,
      (result) => {
        if (rotate) reveal(result)
        else {
          action.tell('Đã thu hồi khóa.')
          status.refresh()
        }
      },
    )
  }
  const s = status.data
  const items = channels.data
  const expired = (client: Client) =>
    Date.parse(client.expiresAt.replace(/^(.*T[\d:.]+)$/, '$1Z')) < Date.now()
  return (
    <>
      {token && (
        <section>
          <h3>Khóa mới · chỉ hiển thị lần này</h3>
          <code className="g6-code">{token}</code>
          <div className="g6-bar">
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(token)
                  show('Đã sao chép.')
                } catch {
                  show('Hãy sao chép thủ công.')
                }
              }}
            >
              Sao chép khóa
            </button>
            <button onClick={() => setToken('')}>Đóng</button>
            <span role="status">{copied}</span>
          </div>
        </section>
      )}
      <section>
        {s && (
          <dl>
            <div>
              <dt>Chế độ tiếp nhận</dt>
              <dd>{modes[s.mode] ?? s.mode}</dd>
            </div>
            <div>
              <dt>TikTok Messaging / Zalo OA</dt>
              <dd>{s.sendingEnabled ? 'Gửi tin đang bật' : 'Gửi tin đang tắt'}</dd>
            </div>
          </dl>
        )}
        {form && items ? (
          <form onSubmit={create} onChange={() => action.dirty()}>
            <fieldset disabled={action.busy}>
              <h3>Cấp quyền ứng dụng</h3>
              <div className="g6-form">
                <label>
                  Tên ứng dụng *<input name="name" maxLength={120} required />
                </label>
                <label>
                  Giới hạn kênh *
                  <select name="channelId" required>
                    <Options blank="Chọn kênh" items={items.map((c) => [String(c.id), c.displayName])} />
                  </select>
                </label>
                <label>
                  Thời hạn (ngày) *
                  <input name="days" type="number" defaultValue={30} min={1} max={365} required />
                </label>
              </div>
              <div className="g6-bar">
                {scopes.map(([key, title]) => (
                  <label key={key}>
                    <input type="checkbox" name="scope" value={key} />
                    {title}
                  </label>
                ))}
              </div>
              <div className="g6-bar">
                <button className="primary" disabled={action.locked}>
                  Tạo khóa
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (await action.discard()) edit(false)
                  }}
                >
                  Hủy
                </button>
              </div>
            </fieldset>
          </form>
        ) : (
          <div className="g6-bar">
            <button
              className="primary"
              disabled={!!token || action.locked || !items?.length || !s}
              onClick={() => {
                action.clear()
                edit(true)
              }}
            >
              Tạo ứng dụng
            </button>
            <button
              disabled={action.busy}
              onClick={() => {
                status.refresh()
                channels.refresh()
              }}
            >
              Làm mới
            </button>
            <button onClick={() => host.go('guide')}>Hướng dẫn sử dụng</button>
            <a href="/api/integrations/connector-kit">Tải bộ kết nối Windows</a>
          </div>
        )}
        {!items ? channels.pending : !items.length && <p>Thêm kênh trong TikTok LIVE trước khi cấp quyền.</p>}
        {action.feedback}
        {!s
          ? status.pending
          : !form && (
              <Grid
                caption="Ứng dụng tích hợp"
                rows={s.clients}
                columns={[
                  ['Ứng dụng', (c) => c.name, (c) => c.name],
                  [
                    'Kênh',
                    (c) => items?.find((x) => x.id === c.liveChannelId)?.displayName ?? '#' + c.liveChannelId,
                  ],
                  ['Quyền', (c) => c.scopes],
                  ['Hết hạn', (c) => host.date(c.expiresAt), (c) => c.expiresAt],
                  ['Lần cuối', (c) => host.date(c.lastUsedAt), (c) => c.lastUsedAt],
                  ['Trạng thái', (c) => (!c.enabled ? 'Đã tắt' : expired(c) ? 'Hết hạn' : 'Có hiệu lực')],
                  [
                    'Thao tác',
                    (c) =>
                      c.enabled ? (
                        <div className="g6-actions">
                          <button
                            disabled={!!token || action.locked || expired(c)}
                            onClick={() => change(c, 'rotate')}
                          >
                            Đổi khóa
                          </button>
                          <button disabled={!!token || action.locked} onClick={() => change(c, 'revoke')}>
                            Thu hồi
                          </button>
                        </div>
                      ) : null,
                  ],
                ]}
              />
            )}
      </section>
    </>
  )
}
