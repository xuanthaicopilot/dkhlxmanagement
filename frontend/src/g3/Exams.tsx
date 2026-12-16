import { useState } from 'react'
import type { Host } from '../contract.ts'
import {
  Editor,
  Section,
  Table,
  State,
  Pager,
  dateTime,
  field,
  memo,
  num,
  required,
  select,
} from './core.tsx'
import {
  iso,
  label,
  local,
  millis,
  money,
  now,
  number,
  options,
  pairs,
  useData,
  type Page,
  type Partner,
} from './data.ts'
type Round = {
  id: number
  title: string
  startsAt: string
  service: string
  partnerId?: number
  location: string
  registrations: number
  version: string
}
export type Attempt = {
  id: number
  roundId: number
  round: string
  name: string
  enrollmentId: number
  startsAt: string
  attemptNo: number
  result: string
  feeAgreed: number
  notes: string
  version: string
}
type Event = Round & { state: string; capacity: number | null }
type Actions = { host: Host; cancel: () => void; saved: () => void }
export function AttemptList({
  host,
  rows,
  edit,
  pendingOnly = false,
}: {
  host: Host
  rows: Attempt[]
  pendingOnly?: boolean
  edit?: (r: Attempt) => void
}) {
  const open = (r: Attempt) => host.go('students/' + r.enrollmentId)
  return (
    <Table
      rows={rows}
      open={open}
      columns={[
        ['Đợt thi', (r) => r.round, (r) => r.round],
        [
          'Hồ sơ',
          (r) => (
            <button className="tr-link" onClick={() => open(r)}>
              {r.name}
            </button>
          ),
          (r) => r.name,
        ],
        ['Lịch thi', (r) => host.date(r.startsAt), (r) => r.startsAt],
        ['Lượt', (r) => r.attemptNo, (r) => r.attemptNo],
        ['Kết quả', (r) => label(host, r.result), (r) => r.result],
        ['Phí thi lại', (r) => money(r.feeAgreed), (r) => r.feeAgreed],
        ['Ghi chú', (r) => r.notes],
        [
          'Thao tác',
          (r) =>
            edit && (!pendingOnly || r.result === 'Registered') ? (
              <button onClick={() => edit(r)}>Ghi kết quả</button>
            ) : (
              '—'
            ),
        ],
      ]}
    />
  )
}
export function Result({ host, row, cancel, saved, v3 = false }: Actions & { row: Attempt; v3?: boolean }) {
  return (
    <Editor
      host={host}
      title={'Kết quả lượt thi ' + row.attemptNo + ' · ' + row.name}
      hint={
        v3
          ? 'Chỉ ghi kết quả tổng của lượt chưa xử lý. Không thay thế kết quả phần thi. Nhập mã tham chiếu nội bộ, không nhập số giấy tờ cá nhân.'
          : undefined
      }
      fields={(v) => [
        select(
          'result',
          'Kết quả',
          options(host, ['Passed', 'Failed', 'Absent', 'Withdrawn']),
          row.result === 'Registered' ? '' : row.result,
          true,
        ),
        ...(v3
          ? [
              field('evidenceRef', 'Mã tham chiếu nội bộ', '', {
                required: (v.result || row.result) !== 'Withdrawn',
                placeholder: 'HS:KQ-01',
                max: 80,
              }),
            ]
          : [memo('notes', 'Ghi chú', row.notes, 1000)]),
      ]}
      submit={(v) => ({
        path: (v3 ? '/v3' : '') + '/exam-attempts/' + row.id + (v3 ? '/result' : ''),
        method: 'PUT',
        confirm: 'Xác nhận kết quả: ' + label(host, v.result) + '?',
        body: v3
          ? {
              outcome: v.result,
              evidenceRef: v.result === 'Withdrawn' ? null : v.evidenceRef,
              version: row.version,
              components: [],
            }
          : { ...v, version: row.version },
      })}
      onCancel={cancel}
      onSaved={saved}
    />
  )
}
export function Registration({
  host,
  round,
  student,
  cancel,
  saved,
  v3 = false,
}: Actions & {
  round?: Round
  student?: { id: number; service: string; partnerId: number | null }
  v3?: boolean
}) {
  const [operationId] = useState(() => crypto.randomUUID())
  const query = useData<Round[]>(host, student ? '/exam-rounds' : null)
  const rows = query.data?.filter(
    (r) =>
      r.service === student?.service &&
      (!r.partnerId || r.partnerId === student?.partnerId) &&
      millis(r.startsAt) >= Date.now(),
  )
  if (student && !query.data)
    return (
      <>
        <State {...query} />
        <button onClick={cancel}>Quay lại</button>
      </>
    )
  if (student && !rows?.length)
    return (
      <>
        <p>Chưa có đợt thi phù hợp sắp diễn ra.</p>
        <button onClick={cancel}>Quay lại</button>
      </>
    )
  return (
    <Editor
      host={host}
      title={'Đăng ký dự thi' + (round ? ' · ' + round.title : '')}
      hint="Cần đủ giấy tờ bắt buộc. Chỉ áp dụng phí thi lại từ lần thứ hai. Không ghi nhận thu tiền."
      fields={[
        ...(student
          ? [
              select(
                'roundId',
                'Đợt thi',
                rows!.map((r) => [r.id, r.title + ' · ' + host.date(r.startsAt)]),
                '',
                true,
              ),
            ]
          : [num('enrollmentId', 'Mã hồ sơ ghi danh', '', true, 1)]),
        num('feeAgreed', 'Phí thi lại (VND)', 0),
      ]}
      submit={(v) => ({
        path: (v3 ? '/v3/exam-events/' : '/exam-rounds/') + (round?.id ?? Number(v.roundId)) + '/attempts',
        method: 'POST',
        confirm:
          'Ghi danh hồ sơ #' +
          (student?.id ?? v.enrollmentId) +
          ' với phí thi lại ' +
          money(number(v.feeAgreed)) +
          '?',
        body: {
          enrollmentId: student?.id ?? Number(v.enrollmentId),
          feeAgreed: Number(v.feeAgreed),
          ...(v3 ? { operationId } : {}),
        },
      })}
      onCancel={cancel}
      onSaved={saved}
    />
  )
}
function Roster({ host, round, v3, back }: { host: Host; round: Round; v3: boolean; back: () => void }) {
  const { data, error, reload } = useData<Attempt[]>(host, '/exam-rounds/' + round.id + '/attempts')
  const [item, edit] = useState<Attempt | null>()
  const cancel = () => edit(undefined)
  const saved = () => {
    cancel()
    reload()
  }
  if (item === null) return <Registration {...{ host, cancel, saved, round, v3 }} />
  if (item) return <Result {...{ host, cancel, saved, row: item, v3 }} />
  return (
    <Section
      title={round.title}
      actions={
        <>
          <button onClick={back}>Danh sách đợt</button>
          {(!v3 || (round as Event).state === 'Confirmed') && (
            <button className="primary" onClick={() => edit(null)}>
              + Đăng ký thí sinh
            </button>
          )}
        </>
      }
    >
      <p>
        {host.date(round.startsAt)} · {round.service} · {round.location ?? ''}
      </p>
      {data ? (
        <AttemptList
          host={host}
          rows={data}
          pendingOnly={v3}
          edit={!v3 || (round as Event).state === 'Confirmed' ? edit : undefined}
        />
      ) : (
        <State error={error} reload={reload} />
      )}
    </Section>
  )
}
export function Exams({ host, id }: { host: Host; id: string }) {
  const rounds = useData<Round[]>(host, '/exam-rounds')
  const partners = useData<Partner[]>(host, '/partners')
  const [item, edit] = useState<Round | null>()
  const [date, setDate] = useState(() => now())
  const open = (r: Round) => host.go('exams/' + r.id)
  if (!rounds.data) return <State {...rounds} />
  if (!partners.data) return <State {...partners} />
  if (id) {
    const selected = rounds.data.find((r) => r.id === Number(id))
    if (!selected) return <p role="alert">Không tìm thấy đợt thi.</p>
    return <Roster host={host} round={selected} v3={false} back={() => host.go('exams')} />
  }
  if (item !== undefined)
    return (
      <Editor
        host={host}
        title={item ? 'Sửa đợt thi' : 'Tạo đợt thi'}
        fields={[
          required('title', 'Tên đợt thi', item?.title, 150),
          select('service', 'Hạng bằng / dịch vụ', options(host, host.services), item?.service ?? 'A1', true),
          select(
            'partnerId',
            'Đối tác',
            pairs(partners.data.filter((p) => p.active || p.id === item?.partnerId)),
            item?.partnerId,
          ),
          dateTime('startsAt', 'Thời điểm thi', local(item?.startsAt) || date),
          field('location', 'Địa điểm', item?.location),
        ]}
        submit={(v) => ({
          path: item ? '/exam-rounds/' + item.id : '/exam-rounds',
          method: item ? 'PUT' : 'POST',
          body: {
            ...v,
            startsAt: iso(v.startsAt, item?.startsAt),
            partnerId: number(v.partnerId),
            version: item?.version,
          },
        })}
        onSaved={() => {
          edit(undefined)
          rounds.reload()
        }}
        onCancel={() => edit(undefined)}
      />
    )
  return (
    <Section
      title="Đợt thi"
      actions={
        <button
          className="primary"
          onClick={() => {
            setDate(now())
            edit(null)
          }}
        >
          + Tạo đợt thi
        </button>
      }
    >
      {host.menu.includes('sat-hach') && (
        <p>
          Đợt sát hạch V3:{' '}
          <button className="tr-link" onClick={() => host.go('sat-hach')}>
            Đăng ký và xác minh theo đợt
          </button>
        </p>
      )}
      <Table
        rows={rounds.data}
        open={open}
        columns={[
          [
            'Đợt thi',
            (r) => (
              <button className="tr-link" onClick={() => open(r)}>
                {r.title}
              </button>
            ),
            (r) => r.title,
          ],
          ['Hạng bằng', (r) => r.service, (r) => r.service],
          ['Đối tác', (r) => partners.data?.find((x) => x.id === r.partnerId)?.name ?? 'Tất cả đối tác'],
          ['Lịch thi', (r) => host.date(r.startsAt), (r) => r.startsAt],
          ['Địa điểm', (r) => r.location],
          ['Đã đăng ký', (r) => r.registrations, (r) => r.registrations],
          ['Thao tác', (r) => <button onClick={() => edit(r)}>Sửa</button>],
        ]}
      />
    </Section>
  )
}
export function ExamEvents({ host }: { host: Host }) {
  const [page, move] = useState(1)
  const events = useData<Page<Event>>(host, '/v3/exam-events?page=' + page)
  const [item, show] = useState<Event>()
  if (item)
    return (
      <Roster
        host={host}
        round={item}
        v3
        back={() => {
          show(undefined)
          events.reload()
        }}
      />
    )
  if (!events.data) return <State {...events} />
  return (
    <Section title="Đợt sát hạch">
      <Table
        rows={events.data.rows}
        paged
        open={show}
        columns={[
          [
            'Đợt',
            (r) => (
              <button className="tr-link" onClick={() => show(r)}>
                {r.title}
              </button>
            ),
            (r) => r.title,
          ],
          ['Dịch vụ', (r) => r.service, (r) => r.service],
          ['Đơn vị sát hạch', (r) => r.partnerId, (r) => r.partnerId],
          ['Ngày thi', (r) => host.date(r.startsAt), (r) => r.startsAt],
          ['Chỉ tiêu', (r) => r.capacity, (r) => r.capacity],
          ['Trạng thái', (r) => label(host, r.state), (r) => r.state],
        ]}
      />
      <Pager data={events.data} onPage={move} />
    </Section>
  )
}
