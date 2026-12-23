import { useState } from 'react'
import { ServiceChecklist } from './ServiceChecklist.tsx'
import type { Host } from '../contract.ts'
import {
  Editor,
  Pager,
  Section,
  State,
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
  InputError,
  iso,
  label,
  now,
  options,
  useData,
  type Page,
  type Partner,
  type Teacher,
  type Template,
} from './data.ts'

export function Catalog({ host, route }: { host: Host; route: string }) {
  if (route === 'calendar') return <Calendar host={host} />
  if (route === 'templates') return <Templates host={host} />
  if (route === 'partners') return <Partners host={host} />
  if (route === 'instructors') return <Teachers host={host} />
  return <VersionList host={host} documents={route === 'mau-ho-so'} />
}
function Calendar({ host }: { host: Host }) {
  const { data, error, reload } = useData<{ configured: boolean }>(host, '/calendar/status')
  const [publish, choose] = useState(false)
  const [msg, show] = useState('')
  if (!data) return <State error={error} reload={reload} />
  return (
    <Section title="Lịch & tích hợp">
      <p>
        Lịch công việc và đào tạo từ 7 ngày trước. Tiêu đề chỉ dùng mã công việc, không gửi tên hay số điện
        thoại.
      </p>
      <div className="tr-row">
        <a className="file-link" href="/api/calendar/export.ics">
          Tải lịch ICS
        </a>
        <button onClick={() => host.go('courses')}>Xem lịch đào tạo</button>
      </div>
      <h3>Google Calendar</h3>
      <p>
        {data.configured
          ? 'Đã có cấu hình OAuth, chưa xác minh kết nối.'
          : 'Chưa cấu hình OAuth; vẫn có thể tải ICS.'}{' '}
        Đồng bộ một chiều thủ công, không tự xóa sự kiện cũ.
      </p>
      {data.configured &&
        admin(host) &&
        (publish ? (
          <Editor
            host={host}
            title="Đẩy lịch đang hoạt động"
            button="Xác nhận đẩy lịch"
            fields={[]}
            submit={() => ({
              path: '/calendar/publish',
              method: 'POST',
              confirm: 'Đẩy lịch đang hoạt động lên Google Calendar đã cấu hình?',
            })}
            onCancel={() => choose(false)}
            onSaved={(r) => {
              const x = r as { published: number; failed: number; message: string }
              show('Đã đẩy ' + x.published + ', lỗi ' + x.failed + '. ' + x.message)
              choose(false)
            }}
          />
        ) : (
          <button onClick={() => choose(true)}>Đẩy lên Google Calendar</button>
        ))}
      {msg && <p role="status">{msg}</p>}
    </Section>
  )
}
export function partnerFields(row?: Partner) {
  return [
    required('name', 'Tên đơn vị', row?.name),
    field('phone', 'Điện thoại', row?.phone, { type: 'tel', max: 40 }),
    field('address', 'Địa chỉ', row?.address, { max: 500 }),
    memo('notes', 'Ghi chú nội bộ', row?.notes, 1000),
    check('active', 'Đang hoạt động', row?.active ?? true),
  ]
}
function Partners({ host }: { host: Host }) {
  const { data, error, reload } = useData<Partner[]>(host, '/partners')
  const [item, edit] = useState<Partner | null>()
  if (!data) return <State error={error} reload={reload} />
  if (item !== undefined && admin(host))
    return (
      <Editor
        host={host}
        title={item ? 'Chỉnh sửa đối tác' : 'Thêm đối tác'}
        fields={partnerFields(item ?? undefined)}
        submit={(v) => ({
          path: item ? '/partners/' + item.id : '/partners',
          method: item ? 'PUT' : 'POST',
          body: { ...v, active: v.active === 'true' },
          confirm: item?.active && v.active !== 'true' ? 'Ngừng hoạt động đối tác này?' : undefined,
        })}
        onSaved={() => {
          edit(undefined)
          reload()
        }}
        onCancel={() => edit(undefined)}
      />
    )
  return (
    <Section
      title="Đơn vị ghi danh / đào tạo"
      actions={
        admin(host) && (
          <button className="primary" onClick={() => edit(null)}>
            + Thêm đối tác
          </button>
        )
      }
    >
      <Table
        rows={data}
        open={admin(host) ? (r) => edit(r) : undefined}
        columns={[
          [
            'Tên',
            (r) =>
              admin(host) ? (
                <button className="tr-link" onClick={() => edit(r)}>
                  {r.name}
                </button>
              ) : (
                r.name
              ),
            (r) => r.name,
          ],
          ['Điện thoại', (r) => r.phone],
          ['Địa chỉ', (r) => r.address, (r) => r.address],
          ['Lớp hoạt động', (r) => r.courses, (r) => r.courses],
          ['Ghi danh', (r) => r.enrolled, (r) => r.enrolled],
          ['Chờ bàn giao', (r) => r.pendingHandover, (r) => r.pendingHandover],
          ['Trạng thái', (r) => (r.active ? 'Đang hoạt động' : 'Ngừng hoạt động'), (r) => Number(r.active)],
          ...(admin(host)
            ? [
                ['Thao tác', (r: Partner) => <button onClick={() => edit(r)}>Sửa</button>] as [
                  string,
                  (r: Partner) => React.ReactNode,
                ],
              ]
            : []),
        ]}
      />
    </Section>
  )
}
function Teachers({ host }: { host: Host }) {
  const { data, error, reload } = useData<Teacher[]>(host, '/instructors')
  const [item, edit] = useState<Teacher | null>()
  if (!data) return <State error={error} reload={reload} />
  if (item !== undefined)
    return (
      <Editor
        host={host}
        title={item ? 'Sửa giáo viên' : 'Thêm giáo viên'}
        fields={[
          required('name', 'Họ tên', item?.name),
          field('specialty', 'Chuyên môn', item?.specialty),
          check('active', 'Đang dạy', item?.active ?? true),
        ]}
        submit={(v) => ({
          path: item ? '/instructors/' + item.id : '/instructors',
          method: item ? 'PUT' : 'POST',
          body: { ...v, active: v.active === 'true' },
        })}
        onSaved={() => {
          edit(undefined)
          reload()
        }}
        onCancel={() => edit(undefined)}
      />
    )
  return (
    <Section
      title="Giáo viên"
      actions={
        <button className="primary" onClick={() => edit(null)}>
          + Thêm giáo viên
        </button>
      }
    >
      <Table
        rows={data}
        open={edit}
        columns={[
          [
            'Giáo viên',
            (r) => (
              <button className="tr-link" onClick={() => edit(r)}>
                {r.name}
              </button>
            ),
            (r) => r.name,
          ],
          ['Chuyên môn', (r) => r.specialty, (r) => r.specialty],
          ['Trạng thái', (r) => (r.active ? 'Đang dạy' : 'Ngừng phân lịch'), (r) => Number(r.active)],
          ['Thao tác', (r) => <button onClick={() => edit(r)}>Sửa</button>],
        ]}
      />
    </Section>
  )
}
const journeyHelp: Record<string, string[]> = {
  A1: ['Kiểm tra hồ sơ','Ghi danh','Xếp lớp','Hoàn thành đào tạo','Theo dõi sát hạch','Theo dõi kết quả'],
  'Cấp đổi GPLX': ['Kiểm tra hồ sơ','Ghi danh','Theo dõi kết quả'],
  'Cấp mất GPLX': ['Kiểm tra hồ sơ','Ghi danh','Theo dõi kết quả'],
}

function Templates({ host }: { host: Host }) {
  const { data, error, reload } = useData<Template[]>(host, '/templates')
  const [item, edit] = useState<Template | null>()
  const [selected, show] = useState<Template>()
  const [panel, setPanel] = useState<'checklist' | 'default'>()
  const [preset, setPreset] = useState<string>()
  if (panel === 'checklist') return <ServiceChecklist host={host} back={() => setPanel(undefined)} />
  if (panel === 'default' && selected && data) return <Editor
    host={host}
    title="Chọn mẫu mặc định cho ghi danh mới"
    hint={selected.service + ' · ' + selected.name + ' v' + selected.version}
    fields={[]}
    submit={() => ({ path: '/templates/' + selected.id + '/default', method: 'PUT',
      body: { expectedDefaultId: data.find((t) => t.service === selected.service && t.isDefault)?.id ?? 0 },
      confirm: 'Áp dụng mẫu này cho các lần ghi danh mới? Hồ sơ cũ không đổi.' })}
    onCancel={() => setPanel(undefined)}
    onSaved={() => { setPanel(undefined); show(undefined); reload() }}
  />
  if (!data) return <State error={error} reload={reload} />
  if (item !== undefined && admin(host))
    return (
      <Editor
        host={host}
        title={item ? 'Tạo phiên bản mới' : 'Tạo mẫu lộ trình'}
        fields={[
          required('name', 'Tên mẫu', item?.name ?? (preset ? 'Mẫu gợi ý ' + preset : undefined)),
          select(
            'service',
            'Hạng bằng / dịch vụ',
            options(host, item ? [item.service] : preset ? [preset] : host.services),
            item?.service ?? preset ?? 'A1',
            true,
          ),
          memo(
            'steps',
            'Mỗi dòng: tên bước | số ngày dự kiến (tùy chọn)',
            item?.steps.map((s) => s.title + (s.dueDays == null ? '' : ' | ' + s.dueDays)).join('\n') ?? (preset ? journeyHelp[preset]?.join('\n') : undefined),
            12000,
            true,
          ),
        ]}
        hint="Ví dụ: Kiểm tra hồ sơ | 7. Tạo phiên bản mới không thay đổi lộ trình của học viên cũ."
        submit={(v) => {
          const steps = v
            .steps!.split(/\r?\n/)
            .filter((x) => x.trim())
            .map((x) => {
              const [title, days, ...extra] = x.split('|').map((p) => p.trim())
              if (!title || extra.length || (days && !/^\d+$/.test(days)))
                throw new InputError('Mỗi dòng cần tên bước, có thể kèm số ngày nguyên không âm sau dấu |.')
              return { title, dueDays: days ? Number(days) : null }
            })
          return {
            path: '/templates',
            method: 'POST',
            body: { name: v.name, service: v.service, steps, previousId: item?.id ?? null },
            confirm: 'Tạo mẫu lộ trình với ' + steps.length + ' bước?',
          }
        }}
        onSaved={() => {
          edit(undefined)
          setPreset(undefined)
          show(undefined)
          reload()
        }}
        onCancel={() => { edit(undefined); setPreset(undefined) }}
      />
    )
  if (selected)
    return (
      <Section
        title={selected.name + ' · v' + selected.version}
        actions={<button onClick={() => show(undefined)}>Danh sách</button>}
      >
        <p>
          {selected.service} · {selected.steps.length} bước
        </p>
        <ol>
          {selected.steps.map((s) => (
            <li key={s.position}>
              {s.title} · {s.dueDays === null ? 'Không có hạn tự động' : s.dueDays + ' ngày từ ghi danh'}
            </li>
          ))}
        </ol>
        {selected.isDefault && <p>Mẫu mặc định hiện tại</p>}
        {admin(host) && selected.active && <button onClick={() => edit(selected)}>Phiên bản mới</button>}
        {admin(host) && selected.available && !selected.isDefault &&
          <button onClick={() => setPanel('default')}>Đặt làm mặc định</button>}
        {admin(host) && journeyHelp[selected.service] && <button onClick={() => { setPreset(selected.service); edit(null) }}>
          Tạo bản từ mẫu gợi ý
        </button>}
      </Section>
    )
  return (
    <Section
      title="Mẫu lộ trình"
      actions={
        admin(host) && (
          <>
            <button className="primary" onClick={() => edit(null)}>+ Tạo mẫu</button>
            <button onClick={() => setPanel('checklist')}>Checklist theo dịch vụ</button>
          </>
        )
      }
    >
      <p>Tạo phiên bản mới không thay đổi lộ trình học viên cũ.</p>
      <Table
        rows={data}
        open={show}
        columns={[
          [
            'Tên',
            (r) => (
              <button className="tr-link" onClick={() => show(r)}>
                {r.name}
              </button>
            ),
            (r) => r.name,
          ],
          ['Dịch vụ', (r) => r.service, (r) => r.service],
          ['Phiên bản', (r) => r.version, (r) => r.version],
          ['Số bước', (r) => r.steps.length, (r) => r.steps.length],
          ['Mặc định', (r) => r.isDefault ? 'Mặc định' : '—'],
          ['Trạng thái', (r) => (r.active ? 'Đang sử dụng' : 'Đã ngừng sử dụng'), (r) => Number(r.active)],
          [
            'Thao tác',
            (r) => (
              <div className="tr-row">
                <button onClick={() => show(r)}>Xem</button>
                {admin(host) && r.active && <button onClick={() => edit(r)}>Phiên bản mới</button>}
              </div>
            ),
          ],
        ]}
      />
    </Section>
  )
}
type Version = {
  id: number
  name: string
  service: string
  serviceCode: string
  state: string
  version: string
  revision: number
  effectiveAt: string | null
  items: { title: string; required: boolean }[]
}
function VersionList({ host, documents }: { host: Host; documents: boolean }) {
  const [page, change] = useState(1)
  const [item, edit] = useState<Version | null>()
  const { data, error, reload } = useData<Page<Version>>(
    host,
    (documents ? '/v3/document-templates' : '/v3/workflows') + '?page=' + page,
  )
  const services = useData<{ name: string; code: string }[]>(
    host,
    item === null && documents ? '/v3/services' : null,
  )
  const [initialDate, setDate] = useState(now())
  const publish = (row: Version | null) => {
    setDate(now())
    edit(row)
  }
  if (!data) return <State error={error} reload={reload} />
  if (item !== undefined && admin(host)) {
    if (documents && !services.data)
      return (
        <>
          <State {...services} />
          <button onClick={() => edit(undefined)}>Quay lại</button>
        </>
      )
    return (
      <Editor
        host={host}
        title={documents ? 'Công bố mẫu giấy tờ' : 'Công bố ' + item?.name}
        button="Công bố"
        fields={[
          ...(documents
            ? [
                select(
                  'serviceCode',
                  'Dịch vụ',
                  services.data!.map((x) => [x.code, x.name]),
                  '',
                  true,
                ),
                required('policyRef', 'Mã chính sách · HS:POLICY-01'),
                memo('items', 'Mỗi dòng: mã | tên | bắt buộc (1 hoặc 0)', '', 12000, true),
              ]
            : []),
          dateTime('effectiveAt', 'Hiệu lực', initialDate),
        ]}
        submit={(v) => {
          const confirm = 'Công bố phiên bản này từ ' + v.effectiveAt?.replace('T', ' ') + ' (giờ VN)?'
          if (!documents && item)
            return {
              path: '/v3/workflows/' + item.id + '/publish',
              method: 'PUT',
              confirm,
              body: { effectiveAt: iso(v.effectiveAt), version: item.version },
            }
          const items = v
            .items!.split(/\r?\n/)
            .filter((s) => s.trim())
            .map((line) => {
              const [code, title, must, ...extra] = line.split('|').map((x) => x.trim())
              if (!code || !title || !(must === '1' || must === '0') || extra.length)
                throw new InputError('Mỗi dòng cần mã, tên và 1 hoặc 0.')
              return { code, title, required: must === '1' }
            })
          return {
            path: '/v3/document-templates',
            method: 'POST',
            confirm,
            body: { ...v, effectiveAt: iso(v.effectiveAt), items },
          }
        }}
        onCancel={() => edit(undefined)}
        onSaved={() => {
          edit(undefined)
          reload()
        }}
      />
    )
  }
  return (
    <Section
      title={documents ? 'Mẫu giấy tờ' : 'Lộ trình phiên bản'}
      actions={
        documents &&
        admin(host) && (
          <button className="primary" onClick={() => publish(null)}>
            Công bố phiên bản
          </button>
        )
      }
    >
      <Table
        rows={data.rows}
        paged
        columns={
          documents
            ? [
                ['Dịch vụ', (r) => r.serviceCode, (r) => r.serviceCode],
                ['Phiên bản', (r) => r.revision, (r) => r.revision],
                ['Hiệu lực', (r) => host.date(r.effectiveAt), (r) => r.effectiveAt],
                ['Giấy tờ', (r) => r.items.map((t) => t.title + (t.required ? ' *' : '')).join(', ')],
              ]
            : [
                ['Mẫu', (r) => r.name, (r) => r.name],
                ['Dịch vụ', (r) => r.service, (r) => r.service],
                ['Phiên bản', (r) => r.revision, (r) => r.revision],
                ['Trạng thái', (r) => label(host, r.state), (r) => r.state],
                ['Hiệu lực', (r) => host.date(r.effectiveAt), (r) => r.effectiveAt],
                [
                  'Thao tác',
                  (r) =>
                    r.state === 'Draft' && admin(host) ? (
                      <button onClick={() => publish(r)}>Công bố</button>
                    ) : (
                      '—'
                    ),
                ],
              ]
        }
      />
      <Pager data={data} onPage={change} />
    </Section>
  )
}
