import { useState, type ReactNode } from 'react'
import type { ArchiveBlock, Host } from '../contract.ts'
import { Form, Read, Rows, Workspace, useWork, field, choice, note, timing } from './Ui.tsx'
import { call, utc } from './api.ts'
import { Notices } from './Care.tsx'
import { EditContact } from './Intake.tsx'
import { ArchiveAction } from './Archive.tsx'
import './work.css'

const words: Record<string, string> = {
  Open: 'Đang mở',
  Waiting: 'Đang chờ',
  Overdue: 'Quá hạn',
  Closing: 'Cần chốt',
  Unassigned: 'Cần phân công',
  Met: 'Đã gặp',
  NoShow: 'Khách không đến',
  Rescheduled: 'Dời lịch',
  Appointment: 'Cuộc hẹn đã đặt',
  Call: 'Gọi đặt lịch',
  Document: 'Xác minh checklist',
  Enrolled: 'Ghi danh',
  Reschedule: 'Dời hạn',
  Assign: 'Giao việc',
  Transfer: 'Bàn giao',
  Complete: 'Hoàn thành',
  Cancel: 'Hủy việc',
  Wait: 'Đưa vào chờ',
  Resume: 'Tiếp tục',
  ConversionTransfer: 'Chuyển khi ghi danh',
  ConversionCancel: 'Đóng khi ghi danh',
  EnrollmentCancelled: 'Hủy theo hồ sơ',
  Create: 'Tạo việc',
  Reopen: 'Mở lại',
}
type User = { id: string; role: string; disabled: boolean; displayName: string }
export function Staff({ children }: { children: (users: User[]) => ReactNode }) {
  const { host } = useWork()
  return host.role === 'Admin' ? (
    <Read<User[]> path="/admin/users">{(users) => children(users.filter((x) => !x.disabled))}</Read>
  ) : (
    children([])
  )
}
export const staff = (users: User[], roles: string[]) =>
  users.filter((x) => roles.includes(x.role)).map((x) => [x.id, x.displayName] as const)
type Link = { scope: 'Enrollment' | 'Lead'; id: number }
type Item = {
  id: number
  state: string
  title: string
  notes: string
  reason: string
  dueAt: string | null
  originalDueAt: string | null
  reviewAt: string | null
  actualAt: string | null
  completedAt: string | null
  canArchive?: boolean
  archiveBlock?: ArchiveBlock | null
  canOpenLead: boolean
  canOpenEnrollment: boolean
  leadId?: number
  enrollmentId?: number
  createdByName: string
  performerName?: string
  closerName?: string
  outcome: string
  kind: string
  ownerName: string
  ownerId: string
  version: string
  done: boolean
  nextStep: string
  previousActivityId?: number
  requiresOutcome: boolean
  needsAssignment: boolean
  overdue: boolean
}
type Change = {
  action: string
  at: string
  previousDueAt: string | null
  dueAt: string | null
  reason: string
}
type Transfer = {
  ownerId: string
  ownerName: string
  version: string
  items: Item[]
  retained: Item[]
  history: { at: string; previousName: string; ownerName: string; legacyBaseline: boolean; reason: string }[]
}

export function Handover({ scope, id }: Link) {
  const { host, saved } = useWork()
  const path = '/assignments/' + scope + '/' + id
  return (
    <Read<Transfer> path={path}>
      {(d) => (
        <Staff>
          {(users) => (
            <Form
              title="Bàn giao CTV"
              fields={[
                choice(
                  'ownerId',
                  'CTV mới',
                  staff(
                    users.filter((u) => u.id !== d.ownerId),
                    scope === 'Lead' ? ['Admin', 'Advisor'] : ['Admin', 'Advisor', 'Coordinator'],
                  ),
                ),
                note('reason', 'Lý do bàn giao'),
              ]}
              submit={async (v, s) => {
                await call(host, s, path, 'POST', {
                  ...v,
                  version: d.version,
                  items: d.items.map(({ id, version }) => ({ id, version })),
                })
                saved('Đã bàn giao. Kiểm tra người xử lý trong hồ sơ.')
              }}
            >
              <p>
                {scope === 'Lead' ? 'Lead' : 'Ghi danh'} #{id} · CTV hiện tại:{' '}
                {d.ownerName || 'Chưa phân công'}
              </p>
              <h3>Việc sẽ bàn giao</h3>
              <Rows
                rows={d.items}
                cols={{
                  Việc: (r) => r.title,
                  Loại: (r) => words[r.kind] || host.label(r.kind),
                  Hạn: (r) => host.date(r.dueAt),
                }}
              />
              {d.retained.length > 0 && (
                <>
                  <h3>Việc giữ người xử lý</h3>
                  <Rows
                    rows={d.retained}
                    cols={{ Việc: (r) => r.title, 'Người xử lý': (r) => r.ownerName }}
                  />
                </>
              )}
              <details>
                <summary>Lịch sử bàn giao</summary>
                <Rows
                  rows={d.history}
                  cols={{
                    'Hiệu lực': (r) => host.date(r.at),
                    Trước: (r) => r.previousName,
                    Sau: (r) => r.ownerName,
                    'Lý do': (r) => (r.legacyBaseline ? 'Mốc ban đầu cần xác minh' : r.reason),
                  }}
                />
              </details>
            </Form>
          )}
        </Staff>
      )}
    </Read>
  )
}
const eligible = (kind: string) =>
  kind === 'Finance'
    ? ['Finance']
    : ['Admin', 'Advisor', ...(['Document', 'Training', 'Exam'].includes(kind) ? ['Coordinator'] : [])]
export function NewTask({ link }: { link?: Link }) {
  const { host, saved } = useWork()
  const isAdmin = host.role === 'Admin'
  const finance = host.role === 'Finance'
  const kinds = finance
    ? ['Finance']
    : [
        'FollowUp',
        'Call',
        'Appointment',
        'Document',
        'Training',
        'Exam',
        'Other',
        ...(isAdmin ? ['Finance'] : []),
      ]
  return (
    <Staff>
      {(users) => (
        <Form
          title="Ghi nhận công việc"
          label="Tạo công việc"
          fields={[
            field('title', 'Nội dung', { required: true, wide: true, max: 200 }),
            choice(
              'kind',
              'Loại',
              kinds.map((k) => [k, words[k] || host.label(k)]),
              kinds[0],
            ),
            timing('dueAt', 'Hạn hoặc giờ hẹn'),
            ...(!link
              ? [
                  choice(
                    'scope',
                    'Gắn hồ sơ',
                    finance
                      ? [['Enrollment', 'Học viên']]
                      : [
                          ['Lead', 'Lead'],
                          ['Enrollment', 'Học viên'],
                        ],
                    '',
                    false,
                  ),
                  field('recordId', 'Mã hồ sơ', { type: 'number', min: 1 }),
                ]
              : []),
            ...(isAdmin
              ? [
                  choice(
                    'ownerId',
                    'Người xử lý',
                    staff(users, ['Admin', 'Advisor', 'Coordinator', 'Finance']),
                    '',
                    false,
                  ),
                ]
              : []),
            note('notes', 'Ghi chú', false, '', 2000),
          ]}
          submit={async (v, s) => {
            if (!link && !!v.scope !== !!v.recordId) throw Error('Chọn loại hồ sơ và nhập mã hồ sơ.')
            if (v.kind === 'Appointment' && !v.dueAt) throw Error('Cuộc hẹn cần giờ dự kiến.')
            if (v.ownerId && !users.some((x) => x.id === v.ownerId && eligible(v.kind!).includes(x.role)))
              throw Error('Vai trò người xử lý không phù hợp loại việc.')
            const scope = link?.scope ?? v.scope,
              id = link?.id ?? Number(v.recordId)
            const r = await call<{ id: number; duplicate?: boolean }>(host, s, '/activities', 'POST', {
              kind: v.kind,
              title: v.title,
              notes: v.notes,
              dueAt: utc(v.dueAt!),
              ownerId: v.ownerId || null,
              ...(scope === 'Lead' ? { leadId: id } : scope === 'Enrollment' ? { enrollmentId: id } : {}),
            })
            saved(
              r.duplicate ? 'Đã có lịch hẹn cùng giờ, không tạo trùng.' : 'Đã tạo công việc #' + r.id + '.',
            )
          }}
        >
          {link && (
            <strong>
              {link.scope === 'Lead' ? 'Lead' : 'Hồ sơ'} #{link.id}
            </strong>
          )}
          <p>
            Cuộc hẹn cần giờ dự kiến. Để trống người xử lý để dùng CTV của hồ sơ. Việc chưa có người phù hợp
            vào hàng Cần phân công.
          </p>
        </Form>
      )}
    </Staff>
  )
}

function History({ item: x }: { item: Item }) {
  const { host } = useWork()
  return (
    <>
      <h2 id="g2-title">Lịch sử công việc</h2>
      <h3>{x.title}</h3>
      <dl>
        {[
          ['Phụ trách', x.ownerName],
          ['Người tạo', x.createdByName],
          ['Thực hiện', x.performerName],
          ['Người chốt', x.closerName],
          ['Thực tế', host.date(x.actualAt)],
          ['Nhập lúc', host.date(x.completedAt)],
          ['Kết quả', words[x.outcome] || host.label(x.outcome)],
          ['Lịch trước', x.previousActivityId && '#' + x.previousActivityId],
          ['Bước tiếp theo', x.nextStep],
        ].map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v || '—'}</dd>
          </div>
        ))}
      </dl>
      <Read<Change[]> path={'/activities/' + x.id + '/history'}>
        {(changes) => (
          <Rows
            rows={changes}
            cols={{
              'Thao tác': (r) => words[r.action] || host.label(r.action),
              Lúc: (r) => host.date(r.at),
              'Hạn trước': (r) => host.date(r.previousDueAt),
              'Hạn sau': (r) => host.date(r.dueAt),
              'Lý do': (r) => r.reason,
            }}
          />
        )}
      </Read>
    </>
  )
}
function WorkAction({ item, action, title }: { item: Item; action: string; title: string }) {
  const { host, saved } = useWork()
  const appt = item.kind === 'Appointment'
  const completed = action === 'Complete'
  const fields: ReturnType<typeof field>[] = []
  if (action === 'Reschedule') fields.push(timing('dueAt', appt ? 'Giờ hẹn mới' : 'Hạn mới', true))
  if (action === 'Wait') fields.push(timing('reviewAt', 'Ngày rà soát', true))
  if (completed && appt)
    fields.push(
      choice('outcome', 'Kết quả', [
        ['Met', 'Đã gặp'],
        ['NoShow', 'Khách không đến'],
        ['Cancelled', 'Đã hủy'],
      ]),
      timing('actualAt', 'Giờ thực tế'),
    )
  if (completed && host.role === 'Admin' && item.ownerId && item.ownerId !== host.userId)
    fields.push(
      choice(
        'performerId',
        'Người thực hiện',
        [
          [host.userId, String(host.me.displayName || 'Tôi')],
          [item.ownerId, item.ownerName || 'Người được giao'],
        ],
        item.ownerId,
      ),
    )
  fields.push(note('reason', 'Lý do', ['Reschedule', 'Wait', 'Assign', 'Cancel'].includes(action)))
  if (completed || (appt && action === 'Reschedule'))
    fields.push(note('nextStep', 'Bước tiếp theo', appt && completed))
  const form = (users: User[]) => (
    <Form
      title={title}
      label="Xác nhận"
      fields={
        action === 'Assign'
          ? [choice('ownerId', 'Người xử lý', staff(users, eligible(item.kind))), ...fields]
          : fields
      }
      submit={async (v, s) => {
        await call(host, s, '/activities/' + item.id + '/action', 'POST', {
          ...v,
          version: item.version,
          action,
          dueAt: utc(v.dueAt || ''),
          reviewAt: utc(v.reviewAt || ''),
          actualAt:
            utc(v.actualAt || '') ||
            (appt && completed && v.outcome !== 'Cancelled' ? new Date().toISOString() : null),
        })
        saved('Đã cập nhật công việc #' + item.id + '.')
      }}
    >
      <strong>
        {item.title} · {host.date(item.dueAt)}
      </strong>
      {completed && appt && <p>Để trống giờ thực tế nếu sự kiện vừa diễn ra.</p>}
    </Form>
  )
  return action === 'Assign' ? <Staff>{form}</Staff> : form([])
}
function Card({ x }: { x: Item }) {
  const { host, open } = useWork()
  const state =
    x.outcome ||
    (x.needsAssignment ? 'Unassigned' : x.requiresOutcome ? 'Closing' : x.overdue ? 'Overdue' : x.state)
  const appt = x.kind === 'Appointment'
  const action = (name: string, label = words[name]!) => (
    <button
      className={name === 'Complete' ? 'primary' : ''}
      onClick={() => open(<WorkAction item={x} action={name} title={label} />)}
    >
      {label}
    </button>
  )
  return (
    <article>
      <div className="dk-head">
        <h3>{x.title}</h3>
        <span className={'dk-status ' + (x.done ? 'good' : x.overdue ? 'bad' : '')}>
          {words[state] || host.label(state)}
        </span>
      </div>
      <p className="dk-hint">
        {words[x.kind] || host.label(x.kind)} · {x.ownerName || 'Chưa phân công'}
      </p>
      <dl>
        <div>
          <dt>Hạn hiện hành</dt>
          <dd>{host.date(x.dueAt)}</dd>
        </div>
        <div>
          <dt>Hạn gốc</dt>
          <dd>{host.date(x.originalDueAt)}</dd>
        </div>
        {x.reviewAt && (
          <div>
            <dt>Rà soát</dt>
            <dd>{host.date(x.reviewAt)}</dd>
          </div>
        )}
      </dl>
      {x.notes && <p>{x.notes}</p>}
      {x.reason && <p>{x.reason}</p>}
      {host.role === 'Admin' && x.archiveBlock && (
        <p className="dk-hint"><strong>Không thể xóa:</strong> {x.archiveBlock.message}{' '}
          {x.done ? 'Mở Lịch sử để đối chiếu.' : appt
            ? 'Dùng Chốt kết quả nếu buổi hẹn không tiếp tục.' : 'Dùng Hủy việc nếu không còn cần xử lý.'}</p>
      )}
      <div className="g2-row">
        {x.canOpenLead && <button onClick={() => host.go('leads/' + x.leadId)}>Lead #{x.leadId}</button>}
        {x.canOpenEnrollment && (
          <button
            onClick={() => host.go((host.role === 'Finance' ? 'finance/' : 'students/') + x.enrollmentId)}
          >
            Hồ sơ #{x.enrollmentId}
          </button>
        )}
        {!x.done && (
          <>
            {action('Complete', appt ? 'Chốt kết quả' : 'Hoàn thành')}
            {x.state === 'Waiting' && action('Resume')}
            {host.role === 'Admin' && action('Assign')}
            {action('Reschedule', appt ? 'Dời lịch' : 'Dời hạn')}
            {!appt && x.state !== 'Waiting' && action('Wait')}
            {!appt && action('Cancel')}
          </>
        )}
        {x.canArchive && (
          <button onClick={() => open(<ArchiveAction scope="Activity" id={x.id} version={x.version} name={x.title} />)}>
            Xóa (có thể khôi phục)
          </button>
        )}
        <button onClick={() => open(<History item={x} />)}>Lịch sử</button>
      </div>
    </article>
  )
}
let lastQueue = ''
export function selectQueue(host: Host, key: string) {
  lastQueue = key
  host.go('tasks')
}
export function Tasks() {
  const { host, open } = useWork()
  const admin = host.role === 'Admin'
  const [q, change] = useState(!admin && lastQueue === 'unassigned' ? '' : lastQueue)
  const queues: Record<string, string> = {
    '': 'Tất cả',
    today: 'Hôm nay',
    overdue: 'Quá hạn',
    closing: 'Cần chốt',
    waiting: 'Đang chờ',
    ...(admin ? { unassigned: 'Cần phân công' } : {}),
  }
  return (
    <>
      <header className="dk-head">
        <h2>Công việc & lịch sử</h2>
        <button className="primary" onClick={() => open(<NewTask />)}>
          + Tạo công việc
        </button>
      </header>
      <div className="g2-row">
        {Object.entries(queues).map(([value, text]) => (
          <button
            key={value}
            aria-pressed={q === value}
            className={q === value ? 'primary' : ''}
            onClick={() => {
              lastQueue = value
              change(value)
            }}
          >
            {text}
          </button>
        ))}
      </div>
      {q === 'unassigned' && admin && (
        <Read<(Link & { name: string })[]> path="/assignments/unassigned">
          {(data) =>
            data.length ? (
              <section className="dk-box">
                <h3>Hồ sơ cần đổi CTV</h3>
                <Rows
                  rows={data}
                  cols={{
                    'Hồ sơ': (r) => r.name,
                    Loại: (r) => (r.scope === 'Lead' ? 'Lead' : 'Ghi danh'),
                    'Thao tác': (r) => (
                      <button onClick={() => open(<Handover {...r} />)}>Bàn giao CTV</button>
                    ),
                  }}
                />
              </section>
            ) : null
          }
        </Read>
      )}
      <Read<Item[]> path={'/activities?queue=' + q}>
        {(rows) =>
          !rows.length ? (
            <p className="dk-empty">Chưa có công việc trong hàng này.</p>
          ) : (
            <>
              <p className="dk-hint">
                Hiển thị {rows.length} việc{rows.length === 300 ? ' đầu tiên' : ''} · Giờ Việt Nam
              </p>
              <div className="g2-grid">
                {rows.map((x) => (
                  <Card key={x.id} x={x} />
                ))}
              </div>
            </>
          )
        }
      </Read>
    </>
  )
}
function Linked({ id, contactId, canAdd }: { id: number; contactId: number; canAdd: boolean }) {
  const { host, open } = useWork()
  return (
    <div className="g2-row">
      {canAdd && (
        <button type="button" onClick={() => open(<NewTask link={{ id, scope: 'Enrollment' }} />)}>
          + Ghi nhận / nhắc việc
        </button>
      )}
      <button type="button" onClick={() => open(<Notices id={id} scope="Enrollment" />)}>
        Nhắc khách
      </button>
      {host.role === 'Admin' && (
        <>
          <button type="button" onClick={() => open(<EditContact id={contactId} />)}>Sửa hồ sơ cá nhân</button>
          <button type="button" onClick={() => open(<Handover id={id} scope="Enrollment" />)}>
            Bàn giao CTV
          </button>
        </>
      )}
    </div>
  )
}
export function LinkedActions({
  host,
  id,
  contactId,
  onReload,
  canAdd,
}: {
  host: Host
  id: number
  contactId: number
  onReload: () => void
  canAdd: boolean
}) {
  return (
    <Workspace host={host} onReload={onReload}>
      <Linked id={id} contactId={contactId} canAdd={canAdd} />
    </Workspace>
  )
}
