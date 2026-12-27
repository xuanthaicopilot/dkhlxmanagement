import { EnrollmentForm } from './EnrollmentForm.tsx'
import { StudentServices, type StudentService } from './ServiceHistory.tsx'
import { lazy, Suspense, useState } from 'react'
import type { ArchiveBlock, Host } from '../contract.ts'
import {
  Editor,
  Section,
  State,
  Stats,
  Table,
  check,
  dateTime,
  field,
  memo,
  required,
  select,
} from './core.tsx'
import {
  admin,
  coord,
  day,
  iso,
  label,
  local,
  metaList,
  money,
  now,
  number,
  options,
  pairs,
  useData,
  type Course,
  type Partner,
} from './data.ts'
import { AttemptList, Registration, Result, type Attempt } from './Exams.tsx'
import { Documents } from './Students.tsx'
const LinkedActions = lazy(async () => ({ default: (await import('../g2/Work.tsx')).LinkedActions }))

type Doc = { id: number; title: string; required: boolean; complete: boolean }
type Step = {
  id: number
  title: string
  position: number
  status: string
  dueAt: string | null
  completedAt: string | null
  notes: string
  version: string
}
type Enrollment = {
  id: number
  contact: { id: number; name: string; phone: string }
  serviceLabel?: string
  serviceHistory?: StudentService[]
  service: string
  status: string
  ownerName: string
  partnerId: number | null
  partner: string | null
  courseId: number | null
  course: string | null
  requestedCourseId: number | null
  leaveUntil: string | null
  leaveReason: string
  handoverStatus: string
  handoverEvidence: string
  handoverAt: string | null
  createdAt: string
  template: string
  templateService?: string
  templateVersion: number
  progress: number
  steps: Step[]
  documents: Doc[]
  version: string
  canArchive?: boolean
  archiveBlock?: ArchiveBlock | null
  activities: { title: string; kind: string; state: string; dueAt: string | null; notes: string }[]
}
type License = {
  licenseNumber: string
  issuedOn: string
  deliveredAt: string | null
  receivedBy: string
  evidence: string
  version: string
}
type Training = {
  attendance: { format: string; state: string; title: string; startAt: string; minutes: number }[]
  exams: Attempt[]
  license: License | null
}
type Action =
  | 'edit'
  | 'receipt'
  | 'repairJourney'
  | 'archive'
  | 'leave'
  | 'license'
  | 'document'
  | 'standard'
  | 'exam'
  | 'verify'
  | { step: Step; workflow?: boolean }
  | { document: Doc }
  | { attempt: Attempt }
type Edit = { host: Host; row: Enrollment; back: () => void; saved: () => void }
function EnrollmentEditor({ host, row, back, saved }: Edit) {
  const partners = useData<Partner[]>(host, '/partners'),
    classes = useData<Course[]>(host, '/courses')
  if (!partners.data || !classes.data)
    return (
      <>
        <State {...(!partners.data ? partners : classes)} />
        <button onClick={back}>Quay lại</button>
      </>
    )
  const active = partners.data.filter((p) => p.active || p.id === row.partnerId)
  return (
    <Editor
      host={host}
      title="Cập nhật hồ sơ"
      hint="Chọn lớp thực tế chỉ sau khi đủ giấy tờ. Bàn giao yêu cầu căn cứ đồng ý còn hiệu lực. Đổi đối tác phải đặt lại chưa bàn giao."
      initial={{
        partnerId: String(row.partnerId ?? ''),
        courseId: String(row.courseId ?? ''),
        handoverStatus: row.handoverStatus,
      }}
      reset={(k, v) =>
        k === 'partnerId' ? { ...v, courseId: '', handoverStatus: 'NotSent', handoverEvidence: '' } : v
      }
      fields={(v) => [
        select('partnerId', 'Đối tác', pairs(active), row.partnerId),
        select(
          'courseId',
          'Lớp học',
          classes
            .data!.filter(
              (r) =>
                (r.active || r.id === row.courseId) &&
                r.service === row.service &&
                r.partnerId === number(v.partnerId),
            )
            .map((c) => [
              c.id,
              c.name +
                ' · ' +
                c.enrolled +
                '/' +
                c.capacity +
                (c.id === row.requestedCourseId ? ' · Dự kiến' : ''),
            ]),
          row.courseId,
        ),
        select('status', 'Trạng thái', options(host, metaList(host, 'enrollmentStates')), row.status, true),
        select(
          'handoverStatus',
          'Bàn giao',
          metaList(host, 'handoverStates').map((s) => [s, host.label(s)]),
          row.handoverStatus,
          true,
        ),
        memo(
          'handoverEvidence',
          'Căn cứ bàn giao / ghi nhận đối tác',
          row.handoverEvidence,
          500,
          v.handoverStatus !== 'NotSent' && v.handoverStatus !== row.handoverStatus,
        ),
      ]}
      submit={(v) => ({
        path: '/enrollments/' + row.id,
        method: 'PUT',
        body: { ...v, partnerId: number(v.partnerId), courseId: number(v.courseId), version: row.version },
        confirm:
          v.status === 'Cancelled' && row.status !== v.status
            ? 'Hủy hồ sơ ghi danh và dừng công việc liên quan?'
            : v.handoverStatus !== row.handoverStatus
              ? 'Xác nhận thay đổi bàn giao đối tác?'
              : v.status === 'Completed' && row.status !== v.status
                ? 'Xác nhận hoàn thành lộ trình học?'
                : undefined,
      })}
      onCancel={back}
      onSaved={saved}
    />
  )
}
function EditAction({
  host,
  row,
  action,
  license,
  back,
  saved,
}: Edit & { action: Exclude<Action, 'receipt' | 'archive' | 'repairJourney'>; license: License | null }) {
  const path = '/enrollments/' + row.id
  const props = { host, onCancel: back, onSaved: saved }
  const [issued] = useState(() => now().slice(0, 10))
  const [editing, block] = useState(false)
  if (action === 'edit') return <EnrollmentEditor {...{ host, row, back, saved }} />
  if (action === 'verify')
    return (
      <>
        {!editing && <button onClick={saved}>Về hồ sơ</button>}
        <Documents host={host} id={row.id} active={true} block={block} />
      </>
    )
  if (action === 'leave')
    return (
      <Editor
        {...props}
        title="Bảo lưu hồ sơ"
        hint="Bỏ ngày hạn để kết thúc bảo lưu."
        fields={[
          field('until', 'Bảo lưu đến hết ngày', row.leaveUntil, { type: 'date' }),
          memo('reason', 'Lý do bảo lưu', row.leaveReason),
        ]}
        submit={(v) => ({
          path: path + '/leave',
          method: 'PUT',
          body: { ...v, until: v.until || null, version: row.version },
        })}
      />
    )
  if (action === 'standard')
    return (
      <Editor
        {...props}
        title="Tạo checklist chuẩn"
        fields={[]}
        button="Tạo checklist"
        submit={() => ({ method: 'POST', path: path + '/documents/standard' })}
      />
    )
  if (action === 'document')
    return (
      <Editor
        {...props}
        title="Thêm mục hồ sơ"
        fields={[required('title', 'Tên mục'), check('complete', 'Đã đầy đủ')]}
        submit={(v) => ({
          method: 'POST',
          path: path + '/documents',
          body: { title: v.title, complete: v.complete === 'true' },
        })}
      />
    )
  if (action === 'exam') return <Registration host={host} student={row} cancel={back} saved={saved} />
  if (action === 'license')
    return (
      <Editor
        {...props}
        title="Cấp và bàn giao bằng"
        fields={[
          required('number', 'Số bằng', license?.licenseNumber, 60),
          field('issuedOn', 'Ngày cấp', license?.issuedOn ?? issued, { type: 'date', required: true }),
          dateTime('deliveredAt', 'Thời điểm ký nhận', local(license?.deliveredAt), false),
          field('receivedBy', 'Họ tên người ký nhận', license?.receivedBy, { max: 120 }),
          memo('evidence', 'Mã phiếu ký nhận hoặc căn cứ bàn giao', license?.evidence),
        ]}
        submit={(v) => ({
          path: path + '/license',
          method: 'PUT',
          body: {
            ...v,
            deliveredAt: iso(v.deliveredAt, license?.deliveredAt),
            version: license?.version ?? null,
          },
          confirm: 'Xác nhận cập nhật thông tin cấp và bàn giao bằng?',
        })}
      />
    )
  if ('document' in action) {
    const item = action.document
    return (
      <Editor
        {...props}
        title={item.title}
        fields={[]}
        button={item.complete ? 'Bỏ xác nhận' : 'Xác nhận'}
        hint="Chỉ ghi trạng thái. Không đính kèm bản chụp giấy tờ."
        submit={() => ({
          path: path + '/documents/' + item.id,
          method: 'PUT',
          body: { title: item.title, complete: !item.complete },
        })}
      />
    )
  }
  if ('attempt' in action) return <Result host={host} row={action.attempt} cancel={back} saved={saved} />
  const { step, workflow } = action
  return (
    <Editor
      {...props}
      title={step.title}
      hint={
        workflow
          ? 'Chỉ áp dụng với lộ trình phiên bản do V3 quản lý. Quyền, điều kiện và bằng chứng được xác nhận trên máy chủ.'
          : undefined
      }
      fields={[
        select('status', 'Trạng thái', options(host, metaList(host, 'stepStates')), step.status, true),
        ...(workflow
          ? [
              field('evidenceRef', 'Mã tham chiếu nội bộ', '', { placeholder: 'HS:STEP-01', max: 80 }),
              select('reasonCode', 'Lý do', [
                ['Incomplete', 'Chưa đủ thông tin'],
                ['Waiting', 'Chờ xử lý'],
                ['Correction', 'Cần điều chỉnh'],
                ['NotApplicable', 'Không áp dụng'],
                ['Other', 'Khác'],
              ]),
            ]
          : [
              dateTime('dueAt', 'Dự kiến', local(step.dueAt), false),
              memo('notes', 'Ghi chú nội bộ', step.notes, 1000),
            ]),
      ]}
      submit={(v) => ({
        path: (workflow ? '/v3' : '') + path + '/steps/' + step.id,
        method: 'PUT',
        body: workflow
          ? { ...v, version: step.version }
          : { ...v, dueAt: iso(v.dueAt, step.dueAt), version: step.version },
      })}
    />
  )
}
function AdvisorReceipt({ host, row, back, saved }: Edit) {
  const [operationId] = useState(() => crypto.randomUUID())
  const options = useData<{ allowsInstallments: boolean; outstanding: number; pendingQuote: boolean }>(
    host, '/finance/' + row.id + '/tuition-receipt-options',
  )
  if (!options.data) return <State error={options.error} reload={options.reload} />
  const { allowsInstallments, outstanding, pendingQuote } = options.data
  if (pendingQuote) return <Section title="Ghi nhận học phí">
    <p role="status">Chờ chốt phí. Nhờ Tài chính chốt học phí trước khi ghi nhận khoản thu.</p>
    <button type="button" onClick={back}>Quay lại</button>
  </Section>
  const full = 'Dịch vụ này không chia đợt. Cần ghi nhận toàn bộ học phí còn lại: ' + money(outstanding) + '.'
  return (
    <Editor
      host={host}
      title="Ghi nhận học phí"
      hint={(allowsInstallments ? '' : full + ' ') +
        'Chỉ ghi khoản đã nhận về DKHLX. Đối chiếu chứng từ trước khi lưu; không dùng để hoàn tiền hoặc sửa mức phí.'}
      fields={() => [
        field('amount', 'Số tiền (₫)', allowsInstallments ? '' : String(outstanding), { type: 'number', min: 1, max: 1000000000000, required: true }),
        select('method', 'Phương thức', [['Cash', 'Tiền mặt'], ['Bank', 'Chuyển khoản']], '', true),
        required('reference', 'Mã chứng từ', '', 150),
        dateTime('paidAt', 'Ngày giờ thực thu', now(), true),
        memo('notes', 'Ghi chú', '', 500),
      ]}
      submit={(v) => {
        if (!allowsInstallments && Number(v.amount) !== outstanding) throw new Error(full)
        return {
          path: '/finance/payments',
          method: 'POST',
          body: {
            enrollmentId: row.id, kind: 'TuitionReceipt', recipient: 'DKHLX',
            amount: Number(v.amount), method: v.method, reference: v.reference?.trim(), notes: v.notes,
            paidAt: iso(v.paidAt), operationId,
          },
          confirm: 'Lưu khoản đã thu vào sổ giao dịch? Bút toán đã lưu không thể sửa hoặc xóa.',
        }
      }}
      onCancel={back}
      onSaved={saved}
    />
  )
}
export type StudentPanel = 'service' | 'documents' | 'money' | 'history'
export function StudentDetail({ host, id, panel, embedded, onUpdated, onEditing }: {
  host: Host; id: string; panel?: StudentPanel; embedded?: boolean;
  onUpdated?: () => void; onEditing?: (editing: boolean) => void
}) {
  const { data: row, error, reload } = useData<Enrollment>(host, '/enrollments/' + id)
  const paper = !!row && ['Cấp đổi GPLX','Cấp mất GPLX','Cấp lại GPLX','Tra cứu GPLX','Cập nhật thông tin GPLX','Gia hạn GPLX','Gia hạn'].includes(row.service)
  const training = useData<Training>(host, row && (!paper || row.courseId) ? '/enrollments/' + id + '/training' : null)
  const [action, setAction] = useState<Action>()
  const open = (next: Action | undefined) => {
    setAction(next)
    onEditing?.(next !== undefined)
  }
  const [receipt, show] = useState(false)
  const [adding, add] = useState<string>()
  const back = () => open(undefined)
  const saved = () => {
    back()
    show(true)
    reload()
    training.reload()
    onUpdated?.()
  }
  if (!row) return <State error={error} reload={reload} />
  if (adding === id) return <EnrollmentForm host={host} contactId={row.contact.id} onCancel={() => add(undefined)} />
  const active = ['Pending', 'Active'].includes(row.status),
    editable = active && coord(host)
  const requiredDocs = row.documents.filter((d) => d.required)
  const count = requiredDocs.filter((d) => d.complete).length
  const hours = (format: string) => {
    const total =
      training.data?.attendance
        .filter((r) => r.format === format && r.state === 'Present')
        .reduce((a, x) => a + x.minutes, 0) ?? 0
    return Math.floor(total / 60) + ' giờ ' + (total % 60) + ' phút'
  }
  const license = training.data?.license
  if (action === 'repairJourney') return <Editor host={host}
    title="Đổi về mẫu đúng dịch vụ"
    hint="Chỉ xử lý hồ sơ chờ chưa phát sinh tiến độ. Giữ nguyên hồ sơ, hoạt động và giao dịch."
    fields={[required('reason','Lý do','',300)]}
    submit={v => ({path:'/enrollments/' + row.id + '/journey-repair',method:'PUT',
      body:{version:row.version,reason:v.reason},confirm:'Dùng mẫu và checklist mặc định đúng dịch vụ cho hồ sơ này?'})}
    onCancel={back} onSaved={saved}
  />
  if (action === 'receipt') return <AdvisorReceipt host={host} row={row} back={back} saved={saved} />
  if (action === 'archive') return (
    <Editor
      host={host}
      title="Đưa ghi danh vào thùng rác"
      hint="Chỉ áp dụng cho ghi danh nháp trực tiếp chưa phát sinh nghiệp vụ. Quản trị có thể khôi phục."
      fields={() => [required('reason', 'Lý do', '', 300)]}
      submit={(v) => ({
        path: '/record-archive/Enrollment/' + row.id, method: 'POST',
        body: { version: row.version, reason: v.reason }, confirm: 'Ẩn hồ sơ này khỏi danh sách đang sử dụng?',
      })}
      onCancel={back}
      onSaved={() => { host.guard('clean'); host.go('students') }}
    />
  )
  if (action) return <EditAction {...{ host, row, action, back, saved }} license={license ?? null} />
  return (
    <>
      <Section
        title={embedded ? 'Ghi danh #' + row.id : row.contact.name}
        actions={
          <>
            {!embedded && <button onClick={() => host.go('students')}>Danh sách</button>}
            {!embedded && host.menu.includes('hoc-vien') && (
              <button onClick={() => host.go('hoc-vien/' + row.contact.id)}>Học viên 360</button>
            )}
            {active && <button onClick={() => open('leave')}>Bảo lưu</button>}
            {host.menu.includes('finance') && (
              <button onClick={() => host.go('finance/' + row.id)}>Tài chính</button>
            )}
            {row.canArchive && row.status === 'Pending' && (
              <button onClick={() => open('archive')}>Xóa (có thể khôi phục)</button>
            )}
            {active && host.role === 'Advisor' && (
              <button onClick={() => open('receipt')}>Ghi nhận học phí</button>
            )}
            {(active || admin(host)) && (
              <button className="primary" onClick={() => open('edit')}>
                Chỉnh sửa
              </button>
            )}
          </>
        }
      >
        <strong>
          HV-{String(row.id).padStart(6, '0')} · {row.serviceLabel ?? row.service}
        </strong>
        {receipt && <p role="status">Đã tải lại hồ sơ.</p>}
        {admin(host) && row.archiveBlock && (
          <div className="tr-muted">
            <p><strong>Không thể xóa:</strong> {row.archiveBlock.message}</p>
            {row.status === 'Cancelled' ? (
              <p>Hồ sơ đã hủy; hệ thống vẫn giữ lịch sử.</p>
            ) : (
              <button type="button" onClick={() => open('edit')}>Mở chỉnh sửa trạng thái để hủy</button>
            )}
            {row.archiveBlock.code === 'EnrollmentLedger' && host.menu.includes('finance') && (
              <button type="button" onClick={() => host.go('finance/' + id)}>Mở Tài chính để đối soát</button>
            )}
          </div>
        )}
        <Stats
          entries={[
            ['Điện thoại', row.contact.phone],
            ['Trạng thái', host.label(row.status)],
            ['CTV phụ trách', row.ownerName],
            ['Đối tác', row.partner],
            ...(!paper || row.courseId || row.requestedCourseId ? [
              ['Lớp', row.course] as [string, string | null],
              ['Lớp dự kiến', row.requestedCourseId ? '#' + row.requestedCourseId : null] as [string, string | null],
            ] : []),
            ['Bảo lưu đến', day(row.leaveUntil)],
            ['Bàn giao', host.label(row.handoverStatus)],
            ['Ngày ghi danh', host.date(row.createdAt)],
            ['Mẫu quy trình', row.template + ' v' + row.templateVersion],
            ['Bàn giao lúc', host.date(row.handoverAt)],
          ]}
        />
        {row.handoverEvidence && <p>{row.handoverEvidence}</p>}
        {row.templateService && row.templateService !== row.service && <p role="alert">
          Dịch vụ: {row.service}. Mẫu hiện tại thuộc {row.templateService}.
          {admin(host) && row.status === 'Pending' && <button onClick={() => open('repairJourney')}>Đổi về mẫu đúng dịch vụ</button>}
        </p>}
        {!paper && row.status === 'Pending' && (
          <p className="tr-hint">Lớp dự kiến chưa giữ chỗ. Xác nhận lớp sau khi đủ giấy tờ bắt buộc.</p>
        )}
        <Suspense fallback={<p>Đang tải thao tác…</p>}>
          <LinkedActions host={host} id={row.id} contactId={row.contact.id} onReload={saved} canAdd={active} />
        </Suspense>
      </Section>
      {!embedded && <StudentServices host={host} history={row.serviceHistory} viewing={row.id} add={() => add(id)} />}
      {(!panel || panel === 'service') && <Section title="Lộ trình học viên">
        <strong>{row.progress}% công đoạn đã hoàn thành hoặc bỏ qua</strong>
        <progress value={row.progress} max={100} />
        <Table
          rows={row.steps}
          columns={[
            ['Công đoạn', (r) => r.position + '. ' + r.title, (r) => r.position],
            ['Trạng thái', (r) => label(host, r.status)],
            ['Dự kiến', (r) => host.date(r.dueAt), (r) => r.dueAt],
            ['Hoàn thành', (r) => host.date(r.completedAt), (r) => r.completedAt],
            ['Ghi chú', (r) => r.notes],
            [
              'Thao tác',
              (r) =>
                active ? (
                  <div className="tr-row">
                    <button onClick={() => open({ step: r })}>Cập nhật</button>
                    {host.modules.includes('Operations') && (
                      <button onClick={() => open({ step: r, workflow: true })}>Bước V3</button>
                    )}
                  </div>
                ) : (
                  '—'
                ),
            ],
          ]}
        />
      </Section>}
      {(!panel || panel === 'documents') && <Section
        title="Checklist hồ sơ"
        actions={
          active && (
            <>
              <button onClick={() => open('document')}>+ Thêm mục</button>
              {!requiredDocs.length && <button onClick={() => open('standard')}>Tạo checklist chuẩn</button>}
              {host.modules.includes('Documents') && coord(host) && (
                <button onClick={() => open('verify')}>Xác minh giấy tờ V3</button>
              )}
            </>
          )
        }
      >
        {!!requiredDocs.length && (
          <strong>
            {count}/{requiredDocs.length} giấy tờ bắt buộc đã xác nhận
          </strong>
        )}
        <Table
          rows={row.documents}
          columns={[
            ['Giấy tờ', (r) => r.title, (r) => r.title],
            ['Yêu cầu', (r) => (r.required ? 'Bắt buộc' : 'Bổ sung')],
            ['Trạng thái', (r) => (r.complete ? 'Hoàn thành' : 'Chờ xử lý')],
            [
              'Thao tác',
              (r) =>
                active ? (
                  <button onClick={() => open({ document: r })}>
                    {r.complete ? 'Bỏ xác nhận' : 'Xác nhận'}
                  </button>
                ) : (
                  '—'
                ),
            ],
          ]}
        />
      </Section>}
      {(!panel || panel === 'service') && (paper && !row.courseId ? null : !training.data ? (
        <State {...training} />
      ) : (
        <>
          <Section title="Điểm danh và giờ học">
            <Stats
              entries={[
                ['Lý thuyết', hours('Theory')],
                ['Thực hành', hours('Practice')],
              ]}
            />
            <Table
              rows={training.data.attendance}
              columns={[
                ['Buổi học', (r) => r.title, (r) => r.title],
                ['Loại', (r) => label(host, r.format)],
                ['Ngày', (r) => host.date(r.startAt), (r) => r.startAt],
                ['Điểm danh', (r) => label(host, r.state)],
                ['Phút học', (r) => r.minutes, (r) => r.minutes],
              ]}
            />
          </Section>
          <Section
            title="Lượt thi"
            actions={editable && <button onClick={() => open('exam')}>Chọn đợt thi</button>}
          >
            <AttemptList
              rows={training.data.exams}
              host={host}
              edit={editable ? (r) => open({ attempt: r }) : undefined}
            />
          </Section>
          <Section title="Cấp và bàn giao bằng">
            {license ? (
              <Stats
                entries={[
                  ['Số bằng', license.licenseNumber],
                  ['Ngày cấp', day(license.issuedOn)],
                  ['Ngày bàn giao', host.date(license.deliveredAt)],
                  ['Người ký nhận', license.receivedBy],
                  ['Căn cứ', license.evidence],
                ]}
              />
            ) : (
              <p>Chờ kết quả thi đạt.</p>
            )}
            {coord(host) &&
              row.status !== 'Cancelled' &&
              (license || training.data.exams.some((x) => x.result === 'Passed')) &&
              (!license?.deliveredAt || admin(host)) && (
                <button onClick={() => open('license')}>
                  {license ? 'Cập nhật bàn giao' : 'Ghi nhận cấp bằng'}
                </button>
              )}
          </Section>
        </>
      ))}
      {(!panel || panel === 'history') && <Section
        title="Công việc"
        actions={<button onClick={() => host.go('tasks')}>Quản lý công việc</button>}
      >
        <Table
          rows={row.activities}
          columns={[
            ['Nội dung', (r) => r.title],
            ['Loại', (r) => label(host, r.kind)],
            ['Hạn', (r) => host.date(r.dueAt), (r) => r.dueAt],
            ['Trạng thái', (r) => label(host, r.state)],
            ['Ghi chú', (r) => r.notes],
          ]}
        />
      </Section>}
    </>
  )
}
