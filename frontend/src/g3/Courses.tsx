import { useEffect, useRef, useState } from 'react'
import type { Host } from '../contract.ts'
import { Section, State, Table, Editor, check, dateTime, field, num, required, select } from './core.tsx'
import {
  coord,
  day,
  InputError,
  iso,
  label,
  local,
  millis,
  now,
  number,
  options,
  pairs,
  useData,
  type Course,
  type Partner,
  type Session,
  type Teacher,
} from './data.ts'
import { clearCourse, courseName } from './filters.ts'

export function interval(day: string, mode: string, offset: number) {
  const start = new Date(day + 'T00:00:00Z')
  if (mode === 'week') start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7) + offset * 7)
  else if (mode === 'month') {
    start.setUTCDate(1)
    start.setUTCMonth(start.getUTCMonth() + offset)
  } else start.setUTCDate(start.getUTCDate() + offset)
  const end = new Date(start)
  if (mode === 'month') end.setUTCMonth(end.getUTCMonth() + 1)
  else end.setUTCDate(end.getUTCDate() + (mode === 'week' ? 7 : 1))
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
    last: new Date(end.getTime() - 86400000).toISOString().slice(0, 10),
  }
}
type Panel =
  | { type: 'course'; course?: Course }
  | { type: 'session'; session?: Session; courseId?: number }
  | { type: 'roll'; id: number }
export function Courses({ host }: { host: Host }) {
  const courses = useData<Course[]>(host, '/courses'),
    sessions = useData<Session[]>(host, '/sessions')
  const [filter, setFilter] = useState<string | number>(() => courseName(host))
  const [panel, set] = useState<Panel>()
  const [mode, choose] = useState('all'),
    [anchor, selectDate] = useState(now().slice(0, 10)),
    [offset, move] = useState(0)
  const dates = interval(anchor, mode, offset)
  const back = () => set(undefined)
  const reload = () => {
    back()
    courses.reload()
    sessions.reload()
  }
  if (!courses.data) return <State {...courses} />
  if (!sessions.data) return <State {...sessions} />
  const rows = courses.data.filter((c) => !filter || c.name === filter || c.id === filter)
  const shown = sessions.data.filter(
    (s) =>
      (!filter || s.course === filter || s.courseId === filter) &&
      (mode === 'all' || (local(s.startAt) < dates.end && local(s.endAt) > dates.start + 'T00:00')),
  )
  if (panel && coord(host)) {
    if (panel.type === 'roll') return <Roll host={host} id={panel.id} back={back} />
    if (panel.type === 'course')
      return <CourseEditor host={host} row={panel.course} cancel={back} saved={reload} />
    return (
      <SessionEditor
        host={host}
        row={panel.session}
        courseId={panel.courseId}
        courses={courses.data}
        cancel={back}
        saved={reload}
      />
    )
  }
  return (
    <>
      <Section
        title="Khóa / lớp đào tạo"
        actions={
          <>
            {filter && (
              <button
                onClick={() => {
                  clearCourse()
                  setFilter('')
                }}
              >
                Hiện tất cả lớp
              </button>
            )}
            {coord(host) && (
              <button className="primary" onClick={() => set({ type: 'course' })}>
                + Tạo lớp
              </button>
            )}
          </>
        }
      >
        <Table
          rows={rows}
          open={coord(host) ? (r) => set({ type: 'course', course: r }) : undefined}
          columns={[
            ['Lớp', (r) => r.name, (r) => r.name],
            ['Hạng bằng', (r) => r.service, (r) => r.service],
            ['Đối tác', (r) => r.partner, (r) => r.partner],
            ['Bắt đầu', (r) => host.date(r.startAt), (r) => r.startAt],
            [
              'Sức chứa',
              (r) => r.enrolled + '/' + r.capacity + (r.enrolled >= r.capacity ? ' · Đủ chỗ' : ''),
              (r) => r.capacity - r.enrolled,
            ],
            ['Nhận học viên', (r) => (r.active ? 'Đang mở' : 'Đã đóng'), (r) => Number(r.active)],
            [
              'Thao tác',
              (r) => (
                <div className="tr-row">
                  <button onClick={() => setFilter(r.id)}>Xem lịch</button>
                  {coord(host) && (
                    <>
                      <button onClick={() => set({ type: 'course', course: r })}>Sửa</button>
                      {r.active && (
                        <button onClick={() => set({ type: 'session', courseId: r.id })}>+ Lịch</button>
                      )}
                    </>
                  )}
                </div>
              ),
            ],
          ]}
        />
      </Section>
      <Section
        title="Lịch đào tạo"
        actions={coord(host) && <button onClick={() => set({ type: 'session' })}>+ Tạo lịch</button>}
      >
        <div className="tr-row">
          <label className="tr-field">
            Khoảng lịch
            <select
              value={mode}
              onChange={(e) => {
                choose(e.target.value)
                move(0)
              }}
            >
              <option value="all">Tất cả</option>
              <option value="day">Theo ngày</option>
              <option value="week">Theo tuần</option>
              <option value="month">Theo tháng</option>
            </select>
          </label>
          {mode !== 'all' && (
            <>
              <label className="tr-field">
                Ngày xem
                <input
                  type="date"
                  value={anchor}
                  onChange={(e) => {
                    if (/^\d{4}-\d\d-\d\d$/.test(e.target.value)) {
                      selectDate(e.target.value)
                      move(0)
                    }
                  }}
                />
              </label>
              <button onClick={() => move((n) => n - 1)}>Trước</button>
              <strong>
                {day(dates.start)}
                {mode !== 'day' && ' – ' + day(dates.last)}
              </strong>
              <button onClick={() => move((n) => n + 1)}>Sau</button>
              <button
                onClick={() => {
                  move(0)
                  selectDate(now().slice(0, 10))
                }}
              >
                Về hiện tại
              </button>
            </>
          )}
        </div>
        <Table
          rows={shown}
          empty="Không có lịch trong khoảng đã chọn."
          columns={[
            ['Lớp', (r) => r.course, (r) => r.course],
            ['Nội dung', (r) => r.title, (r) => r.title],
            ['Bắt đầu', (r) => host.date(r.startAt), (r) => r.startAt],
            ['Kết thúc', (r) => host.date(r.endAt), (r) => r.endAt],
            ['Địa điểm', (r) => r.location, (r) => r.location],
            ['Loại', (r) => label(host, r.format), (r) => r.format],
            ['Giáo viên', (r) => r.instructor, (r) => r.instructor],
            [
              'Thao tác',
              (r) =>
                coord(host) ? (
                  <div className="tr-row">
                    <button onClick={() => set({ type: 'session', session: r })}>Sửa</button>
                    <button onClick={() => set({ type: 'roll', id: r.id })}>Điểm danh</button>
                  </div>
                ) : (
                  '—'
                ),
            ],
          ]}
        />
      </Section>
    </>
  )
}
function CourseEditor({
  host,
  row,
  cancel,
  saved,
}: {
  host: Host
  row?: Course
  cancel: () => void
  saved: () => void
}) {
  const { data, error, reload } = useData<Partner[]>(host, '/partners')
  const [start] = useState(() => local(row?.startAt) || now())
  if (!data)
    return (
      <>
        <State error={error} reload={reload} />
        <button onClick={cancel}>Quay lại</button>
      </>
    )
  const active = data.filter((r) => r.active)
  if (!active.length)
    return (
      <Section title="Thiết lập lớp học">
        <p>Cần có đối tác đang hoạt động trước khi mở lớp.</p>
        <div className="tr-row">
          <button onClick={() => host.go('partners')}>Đối tác</button>
          <button onClick={cancel}>Quay lại</button>
        </div>
      </Section>
    )
  return (
    <Editor
      host={host}
      title={row ? 'Chỉnh sửa lớp' : 'Tạo lớp'}
      fields={[
        required('name', 'Tên lớp / mã lớp', row?.name),
        select('service', 'Hạng bằng / dịch vụ', options(host, host.services), row?.service ?? 'A1', true),
        select('partnerId', 'Đối tác', pairs(active), row?.partnerId ?? active[0]?.id, true),
        num(
          'capacity',
          'Số học viên tối đa',
          row?.capacity ?? 20,
          true,
          Math.max(1, row?.enrolled ?? 0),
          10000,
        ),
        dateTime('startAt', 'Bắt đầu', start),
        dateTime('endAt', 'Kết thúc dự kiến', local(row?.endAt), false),
        check('active', 'Đang nhận học viên', row?.active ?? true),
      ]}
      submit={(v) => {
        if (v.endAt && v.endAt < v.startAt!)
          throw new InputError('Ngày kết thúc không thể trước ngày bắt đầu.')
        return {
          path: row ? '/courses/' + row.id : '/courses',
          method: row ? 'PUT' : 'POST',
          body: {
            ...v,
            capacity: number(v.capacity),
            partnerId: number(v.partnerId),
            active: v.active === 'true',
            startAt: iso(v.startAt, row?.startAt),
            endAt: iso(v.endAt, row?.endAt),
          },
        }
      }}
      onCancel={cancel}
      onSaved={saved}
    />
  )
}
function SessionEditor({
  host,
  row,
  courses,
  courseId,
  cancel,
  saved,
}: {
  host: Host
  row?: Session
  courses: Course[]
  courseId?: number
  cancel: () => void
  saved: () => void
}) {
  const teachers = useData<Teacher[]>(host, '/instructors')
  const [period] = useState(() => [local(row?.startAt) || now(), local(row?.endAt) || now(3600000)])
  const active = courses.filter((c) => c.active || c.id === row?.courseId)
  if (!active.length)
    return (
      <Section title="Thiết lập lịch đào tạo">
        <p>Tạo lớp đang hoạt động trước khi thêm buổi học.</p>
        <button onClick={cancel}>Quay lại</button>
      </Section>
    )
  if (!teachers.data)
    return (
      <>
        <State {...teachers} />
        <button onClick={cancel}>Quay lại</button>
      </>
    )
  return (
    <Editor
      host={host}
      title={row ? 'Sửa lịch đào tạo' : 'Tạo lịch đào tạo'}
      fields={[
        select(
          'courseId',
          'Lớp',
          active.map((c) => [c.id, c.name + ' · ' + c.partner]),
          row?.courseId ?? courseId ?? active[0]?.id,
          true,
        ),
        required('title', 'Nội dung buổi học', row?.title),
        field('location', 'Địa điểm', row?.location),
        select(
          'format',
          'Loại buổi học',
          options(host, ['Theory', 'Practice']),
          row?.format ?? 'Theory',
          true,
        ),
        select(
          'instructorId',
          'Giáo viên',
          pairs(teachers.data.filter((x) => x.active || x.id === row?.instructorId)),
          row?.instructorId,
        ),
        dateTime('startAt', 'Bắt đầu', period[0]),
        dateTime('endAt', 'Kết thúc', period[1]),
      ]}
      submit={(v) => {
        if (v.endAt! <= v.startAt!) throw new InputError('Giờ kết thúc phải sau giờ bắt đầu.')
        return {
          path: row ? '/sessions/' + row.id : '/sessions',
          method: row ? 'PUT' : 'POST',
          body: {
            ...v,
            courseId: number(v.courseId),
            instructorId: number(v.instructorId),
            startAt: iso(v.startAt, row?.startAt),
            endAt: iso(v.endAt, row?.endAt),
          },
        }
      }}
      onCancel={cancel}
      onSaved={saved}
    />
  )
}
type StudentMark = {
  id: number
  name: string
  leaveUntil: string | null
  mark?: { state: string; minutes: number; method: string }
}
type Attendance = { id: number; title: string; startAt: string; endAt: string; roster: StudentMark[] }
type Code = { token: string; expiresAt: string }
function Roll({ host, id, back }: { host: Host; id: number; back: () => void }) {
  const { data, error, reload } = useData<Attendance>(host, '/sessions/' + id + '/attendance')
  const [row, edit] = useState<StudentMark>()
  const [qr, setQr] = useState<Code | null>()
  if (!data)
    return (
      <>
        <State error={error} reload={reload} />
        <button onClick={back}>Quay lại</button>
      </>
    )
  const duration = Math.floor((millis(data.endAt) - millis(data.startAt)) / 60000)
  if (row)
    return (
      <Editor
        host={host}
        title={'Điểm danh · ' + row.name}
        fields={[
          select(
            'state',
            'Điểm danh',
            options(host, ['Present', 'Absent', 'Excused']),
            row.mark?.state ?? 'Present',
            true,
          ),
          num('minutes', 'Số phút được xác nhận', row.mark?.minutes ?? duration, true, 0, duration),
        ]}
        submit={(v) => ({
          method: 'PUT',
          path: '/sessions/' + id + '/attendance/' + row.id,
          body: { state: v.state, minutes: v.state === 'Present' ? number(v.minutes) : 0 },
        })}
        onSaved={() => {
          edit(undefined)
          reload()
        }}
        onCancel={() => edit(undefined)}
      />
    )
  if (qr === null)
    return (
      <Editor
        host={host}
        title="Tạo mã QR điểm danh"
        fields={[]}
        button="Tạo mã"
        hint="Chỉ chia sẻ trực tiếp với học viên của buổi này."
        submit={() => ({ method: 'POST', path: '/sessions/' + id + '/attendance-code' })}
        onSaved={(v) => setQr(v as Code)}
        onCancel={() => setQr(undefined)}
      />
    )
  if (qr) return <Qr host={host} info={qr} close={() => setQr(undefined)} />
  return (
    <Section
      title={'Điểm danh · ' + data.title}
      actions={
        <>
          <button onClick={back}>Lịch đào tạo</button>
          <button
            disabled={Date.now() < millis(data.startAt) - 900000 || Date.now() > millis(data.endAt)}
            onClick={() => setQr(null)}
          >
            Mở mã QR điểm danh
          </button>
        </>
      }
    >
      <p>
        {host.date(data.startAt)} đến {host.date(data.endAt)} · Mở mã từ 15 phút trước giờ học đến hết buổi.
      </p>
      <Table
        rows={data.roster}
        columns={[
          ['Học viên', (r) => r.name, (r) => r.name],
          ['Trạng thái', (r) => (r.mark ? label(host, r.mark.state) : 'Chưa ghi nhận')],
          ['Phút học', (r) => r.mark?.minutes, (r) => r.mark?.minutes],
          ['Phương thức', (r) => (r.mark?.method === 'QR' ? 'QR' : r.mark ? 'Nhân viên' : '—')],
          ['Bảo lưu đến', (r) => day(r.leaveUntil)],
          ['Thao tác', (r) => <button onClick={() => edit(r)}>Ghi điểm danh</button>],
        ]}
      />
    </Section>
  )
}
// Reuse the existing local encoder. Never send attendance URLs to a third-party image generator.
declare function attendanceQr(url: string): HTMLCanvasElement
function Qr({ host, info, close }: { host: Host; info: Code; close: () => void }) {
  const slot = useRef<HTMLDivElement>(null)
  const [message, show] = useState('')
  const link = new URL('/', location.origin)
  link.hash = '/check-in/' + info.token
  const full = link.href
  useEffect(() => {
    const target = slot.current
    try {
      target?.replaceChildren(attendanceQr(full))
    } catch {
      show('Không thể hiển thị mã QR.')
    }
    const t = setTimeout(close, Math.max(0, millis(info.expiresAt) - Date.now()))
    return () => {
      clearTimeout(t)
      target?.replaceChildren()
    }
  }, [full, info.expiresAt, close])
  return (
    <Section title="QR điểm danh" actions={<button onClick={close}>Đóng</button>}>
      <div ref={slot} />
      <p>Mã có hiệu lực đến {host.date(info.expiresAt)}. Học viên đăng nhập để xác nhận.</p>
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(full)
            show('Đã sao chép liên kết.')
          } catch {
            show('Không sao chép được liên kết.')
          }
        }}
      >
        Sao chép liên kết
      </button>
      <span role="status">{message}</span>
    </Section>
  )
}
