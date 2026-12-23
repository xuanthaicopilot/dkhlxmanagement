import { confirmDialog } from '../confirmation.ts'
import type { Lead } from '../contract.ts'
import { call, encoded, utc } from './api.ts'
import { choice, field, Form, note, Read, timing, useWork, type Values } from './Ui.tsx'
import { Staff, staff } from './Work.tsx'

const sources = ['Website', 'Zalo', 'Facebook', 'TikTok', 'Hotline', 'Giới thiệu', 'Khác']
const channels = [
  ['InPerson', 'Trực tiếp'],
  ['Website', 'Website'],
  ['Phone', 'Điện thoại'],
  ['Zalo', 'Zalo'],
  ['Email', 'Email'],
  ['Paper', 'Văn bản'],
  ['Other', 'Khác'],
] as const
export type Person = {
  id: number
  name: string
  area: string
  phone: string
  email?: string
  consentAt?: string | null
  consentChannel?: string
  consentEvidence?: string
}
type Kind = 'create' | 'edit' | 'lead' | 'quick'
type Match = { count: number; visible: Person[] }
const hasConsent = (v: Values) => !!v.consent

export function Intake({
  kind = 'lead',
  person,
  draft = {},
}: {
  kind?: Kind
  person?: Person
  draft?: Values
}) {
  const { host, saved, open } = useWork()
  const admin = host.role === 'Admin'
  const direct = kind === 'create' || kind === 'edit'
  const editing = kind === 'edit'
  const existing = !!person && !editing
  const identity = admin && host.meta.identityCheckConfigured === true
  const full = kind !== 'quick'
  const verify = !existing && !editing
  const checks: Record<string, string> = {}
  if (verify) {
    checks.phone = 'Kiểm tra số điện thoại'
    if (identity && full) checks.identity = 'Kiểm tra CCCD'
  }
  const personFields = existing
    ? []
    : [
        field('name', 'Họ tên', { required: true, value: person?.name, max: 200 }),
        field('phone', 'Số điện thoại', {
          type: 'tel',
          required: !editing || !!person?.phone,
          value: person?.phone,
        }),
        ...(full
          ? [
              field('email', 'Email', { type: 'email', value: person?.email }),
              field('area', 'Khu vực', { value: person?.area, max: 200 }),
              ...(identity ? [field('cccd', 'CCCD để kiểm tra trùng', { type: 'password' })] : []),
              field('consent', 'Đã ghi nhận đồng ý chia sẻ', { type: 'check', value: !!person?.consentAt }),
              {
                ...choice('consentChannel', 'Kênh ghi nhận', channels, person?.consentChannel),
                show: hasConsent,
              },
              { ...timing('consentAt', 'Thời điểm đồng ý', true, person?.consentAt), show: hasConsent },
              {
                ...note('consentEvidence', 'Căn cứ đồng ý', true, person?.consentEvidence),
                show: hasConsent,
              },
              ...(admin && !direct
                ? [field('confirmSeparateContact', 'Xác nhận là người khác dùng chung số', { type: 'check' })]
                : []),
            ]
          : []),
      ]
  async function submit(v: Values, s: AbortSignal, action: string) {
    const identityCheck = action === 'identity'
    if (verify) {
      if (identityCheck && !v.cccd) throw Error('Nhập CCCD trước.')
      if (!identityCheck && !v.phone) throw Error('Nhập số điện thoại trước.')
      function matches(rows: Person[], label: string) {
        return (
          <div className="g2-stack">
            <strong>Đã có hồ sơ cùng {label}. Đối chiếu trước khi chọn:</strong>
            <div className="g2-row">
              {rows.map((c) => (
                <button
                  type="button"
                  key={c.id}
                  onClick={async () => {
                    if (direct) {
                      if (!await confirmDialog('Bỏ bản nháp và xem hồ sơ này?')) return
                      host.guard('clean')
                      host.go('contacts/' + c.id)
                      return
                    }
                    const { service, source, campaign, referralSource, followUpAt, ownerId, notes } = v
                    host.guard('dirty')
                    open(
                      <Intake
                        key={c.id}
                        person={c}
                        draft={{
                          service: service!,
                          source: source!,
                          campaign: campaign ?? '',
                          referralSource: referralSource ?? '',
                          followUpAt: followUpAt ?? '',
                          ownerId: ownerId ?? '',
                          notes: notes ?? '',
                        }}
                      />,
                    )
                  }}
                >
                  #{c.id} · {c.name} · {c.area || '—'}
                </button>
              ))}
            </div>
          </div>
        )
      }
      if (identity && v.cccd && action !== 'phone') {
        const result = await call<{ match?: Person }>(host, s, '/contacts/check-identity', 'POST', {
          cccd: v.cccd,
        })
        if (result.match) return matches([result.match], 'CCCD')
        if (identityCheck) return 'Chưa tìm thấy hồ sơ cùng CCCD.'
      }
      if (!v.confirmSeparateContact || action === 'phone') {
        const result = await call<Match>(host, s, '/contacts/duplicates?phone=' + encoded(v.phone!))
        if (result.count) return matches(result.visible, 'số điện thoại')
        if (action === 'phone') return 'Chưa tìm thấy hồ sơ cùng số trong phạm vi của bạn.'
      }
      if (v.confirmSeparateContact && !await confirmDialog('Tạo người khác có cùng số điện thoại?', s)) return
    }
    if (
      editing &&
      person?.consentAt &&
      !v.consent &&
      !await confirmDialog('Thu hồi đồng ý chia sẻ sẽ làm đối tác mất quyền xem. Tiếp tục?', s)
    )
      return
    const base = existing
      ? { contactId: person.id }
      : {
          name: v.name,
          phone: v.phone,
          email: v.email,
          area: v.area,
          cccd: v.cccd || null,
          consent: !!v.consent,
          consentAt: v.consent ? utc(v.consentAt!, person?.consentAt) : null,
          consentChannel: v.consent ? v.consentChannel : null,
          consentEvidence: v.consent ? v.consentEvidence : null,
        }
    if (editing) {
      if (!admin || !person) throw Error('Không có quyền cập nhật hồ sơ.')
      await call(host, s, '/contacts/' + person.id, 'PUT', base)
      saved('Đã cập nhật hồ sơ.')
      return
    }
    const result = await call<{ id: number }>(
      host,
      s,
      direct ? '/contacts' : '/leads',
      'POST',
      direct
        ? base
        : {
            ...base,
            service: v.service,
            source: v.source,
            campaign: v.campaign,
            referralSource: v.referralSource,
            notes: v.notes,
            followUpAt: utc(v.followUpAt || ''),
            confirmSeparateContact: !!v.confirmSeparateContact,
            ownerId: v.ownerId || null,
          },
    )
    host.guard('clean')
    host.go((direct ? 'contacts/' : 'leads/') + result.id)
  }
  const form = (owners: readonly (readonly [string, string])[]) => (
    <Form
      title={
        editing
          ? 'Cập nhật hồ sơ'
          : direct
            ? 'Thêm hồ sơ cá nhân'
            : existing
              ? 'Tạo nhu cầu mới'
              : full
                ? 'Thêm Lead'
                : 'Nhập Lead nhanh'
      }
      label={direct ? 'Lưu hồ sơ' : 'Tạo Lead'}
      fields={[
        ...personFields,
        ...(!direct
          ? [
              choice('service', 'Hạng bằng / dịch vụ', host.services, draft.service || 'A1'),
              choice('source', 'Nguồn', sources, draft.source || (full ? 'Website' : 'Hotline')),
              ...(full
                ? [
                    field('campaign', 'Chiến dịch / UTM', { max: 200, value: draft.campaign }),
                    field('referralSource', 'Nguồn giới thiệu / mã tham chiếu', {
                      max: 200,
                      value: draft.referralSource,
                    }),
                    { ...timing('followUpAt', 'Giờ hẹn đã đặt'), value: draft.followUpAt || '' },
                    ...(admin ? [choice('ownerId', 'Người phụ trách', owners, draft.ownerId, false)] : []),
                    note('notes', 'Nội dung tư vấn', false, draft.notes || '', 3000),
                  ]
                : []),
            ]
          : []),
      ]}
      checks={checks}
      submit={submit}
    >
      {existing && (
        <strong>
          #{person.id} · {person.name} · {person.area || '—'}. Không thay đổi thông tin cá nhân.
        </strong>
      )}
      {editing && <p>Bỏ xác nhận đồng ý sẽ thu hồi quyền xem hồ sơ của đối tác.</p>}
      {kind === 'create' && <p>Tạo hồ sơ cá nhân độc lập, không tạo Lead hoặc khoản phải thu.</p>}
    </Form>
  )
  return admin && full && !direct ? (
    <Staff>{(users) => form(staff(users, ['Admin', 'Advisor']))}</Staff>
  ) : (
    form([])
  )
}
export function EditContact({ id }: { id: number }) {
  return <Read<Person> path={'/contacts/' + id}>{(r) => <Intake kind="edit" person={r} />}</Read>
}
export function EditLead({ lead: x, status = x.status }: { lead: Lead; status?: string }) {
  const { host, saved } = useWork()
  const services = host.services.includes(x.service) ? host.services : [x.service, ...host.services]
  return (
    <Form
      title="Cập nhật Lead"
      fields={[
        choice(
          'status',
          'Trạng thái',
          x.status === 'Converted' ? ['Converted'] : host.states.filter((s) => s !== 'Converted'),
          status,
        ),
        choice('service', 'Hạng bằng / dịch vụ', (x.status === 'Converted' ? [x.service] : services).filter(Boolean), x.service, !!x.service),
        field('source', 'Nguồn', { value: x.source, max: 80, required: true }),
        ...(host.role === 'Admin' ? [field('campaign', 'Chiến dịch', { value: x.campaign ?? '', max: 200 })] : []),
        { ...timing('followUpAt', 'Giờ hẹn đã đặt', false, x.followUpAt), show: (v) => v.status !== 'Lost' && x.status !== 'Converted' },
        field('referralSource', 'Nguồn giới thiệu / mã tham chiếu', { max: 200, value: x.referralSource }),
        field('lostReason', 'Lý do mất Lead', {
          value: x.lostReason,
          max: 500,
          required: true,
          show: (v) => v.status === 'Lost',
        }),
        note('notes', 'Ghi chú', false, x.notes, 3000),
      ]}
      submit={async (v, s) => {
        if (
          v.status === 'Lost' &&
          x.status !== 'Lost' &&
          !await confirmDialog(
            'Chuyển ' +
              x.contact.name +
              ' sang Không tiếp tục? Hệ thống bỏ giờ hẹn lại và không thể ghi danh ở trạng thái này.', s,
          )
        )
          return
        await call(host, s, '/leads/' + x.id, 'PUT', {
          ...v,
          followUpAt: x.status === 'Converted' ? x.followUpAt : utc(v.followUpAt || '', x.followUpAt),
          ownerId: x.ownerId,
          version: x.version,
          lostReason: v.lostReason || '',
        })
        saved('Đã cập nhật Lead #' + x.id + '.')
      }}
    >
      <strong>
        {x.contact.name} · #{x.id}
      </strong>
    </Form>
  )
}
