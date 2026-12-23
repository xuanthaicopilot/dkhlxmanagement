import { confirmDialog } from '../confirmation.ts'
import { useState } from 'react'
import type { Host } from '../contract.ts'
import { Editor, State, check, dateTime, field, memo, num, required, select } from './core.tsx'
import {
  admin,
  InputError,
  iso,
  metaList,
  money,
  number,
  options,
  pairs,
  request,
  staff,
  useData,
  type Partner,
  type Course,
  type Named,
  type Template,
  type User,
  type Values,
} from './data.ts'

type Props = { host: Host; leadId?: number; contactId?: number; onCancel: () => void }
type LeadRef = { id: number; service: string; status: string; contact: Named }
type ContactDraft = {
  name: string
  phone: string
  email: string
  area: string
  consent: boolean
  consentEvidence: string | null
  consentAt: string | null
  consentChannel: string | null
  cccd?: string
}
type Matches = { count: number; visible: (Named & { area: string })[] }
type Tariff = { service: string; defaultQuote: number; baseCost?: number }
const lost = 'Cấp mất GPLX',
  exchange = 'Cấp đổi GPLX',
  lookupService = 'Tra cứu GPLX',
  renewalService = 'Gia hạn GPLX'
const allowsAddons = (service: string) => [lost, exchange, 'Nâng hạng', renewalService].includes(service)
const chargesCurrentAddonFee = (service: string) => service === lost || service === exchange
const defaultBaseCost = (service: string) => service === lost ? 700_000 : service === lookupService ? 70_000 : null
function priceFor(service: string, prices: Tariff[]) {
  return prices.find((p) => p.service === service)
}
export function EnrollmentForm({ host, leadId, contactId, onCancel }: Props) {
  const [contact, setContact] = useState<ContactDraft>()
  const [existing, choose] = useState(contactId)
  const [matches, setMatches] = useState<Matches>()
  const [draft, saveDraft] = useState<Values>({})
  if (!staff(host) || (leadId && contactId)) return <p role="alert">Không thể ghi danh ở đây.</p>
  if (leadId || existing || contact)
    return (
      <div className="dk-training">
        <Enrollment
          host={host}
          leadId={leadId}
          contactId={existing}
          contact={contact}
          onCancel={onCancel}
          onBack={
            !leadId && !contactId
              ? () => {
                  setContact(undefined)
                  choose(undefined)
                }
              : undefined
          }
        />
      </div>
    )
  if (!host.meta.studentFinance)
    return (
      <div className="dk-training">
        <p>Chưa bật ghi danh trực tiếp. Chọn hồ sơ đã có để tiếp tục.</p>
        <button onClick={() => host.go('contacts')}>Hồ sơ cá nhân</button>
        <button onClick={onCancel}>Đóng</button>
      </div>
    )
  return (
    <div className="dk-training">
      <Editor
        host={host}
        title="1 / 2 · Thêm học viên"
        hint="Nhập người mới hoặc chọn hồ sơ đã có. Chưa lưu cho đến khi xác nhận ghi danh."
        initial={draft}
        dirty={!!draft.name}
        button="Tiếp tục"
        fields={(v) => [
          required('name', 'Họ tên'),
          field('phone', 'Số điện thoại', '', { type: 'tel', required: true }),
          field('area', 'Khu vực', '', { max: 200 }),
          field('email', 'Email', '', { type: 'email' }),
          ...(admin(host) && host.meta.identityCheckConfigured
            ? [field('cccd', 'CCCD để kiểm tra trùng', '', { type: 'password' })]
            : []),
          check('consent', 'Đã ghi nhận đồng ý chia sẻ'),
          ...(v.consent === 'true'
            ? [
                select(
                  'consentChannel',
                  'Kênh ghi nhận',
                  options(host, metaList(host, 'consentChannels')),
                  '',
                  true,
                ),
                dateTime('consentAt', 'Thời điểm đồng ý'),
                memo('consentEvidence', 'Căn cứ đồng ý', '', 500, true),
              ]
            : []),
        ]}
        change={(k) => {
          if (k === 'phone') setMatches(undefined)
        }}
        perform={(v, s) =>
          request<Matches>(host, '/contacts/duplicates?phone=' + encodeURIComponent(v.phone!.trim()), s)
        }
        onSaved={(data, v) => {
          const result = data as Matches
          if (result.count) {
            setMatches(result)
            host.guard('dirty')
            return
          }
          const consent = v.consent === 'true'
          const next = { ...v }
          delete next.cccd
          saveDraft(next)
          setContact({
            name: v.name!,
            phone: v.phone!,
            area: v.area!,
            email: v.email!,
            cccd: v.cccd || undefined,
            consent,
            consentChannel: consent ? v.consentChannel! : null,
            consentAt: consent ? iso(v.consentAt) : null,
            consentEvidence: consent ? v.consentEvidence! : null,
          })
        }}
        onCancel={onCancel}
        footer={
          matches ? (
            <div className="tr-hint">
              Đã có hồ sơ cùng số. Đối chiếu trước khi chọn:
              {matches.visible.map((c) => (
                <button
                  type="button"
                  key={c.id}
                  onClick={async () => {
                    if (await confirmDialog('Dùng hồ sơ có sẵn thay vì lưu thông tin vừa nhập?')) {
                      setMatches(undefined)
                      choose(c.id)
                    }
                  }}
                >
                  #{c.id} · {c.name} · {c.area}
                </button>
              ))}
            </div>
          ) : (
            <button type="button" onClick={() => host.go('contacts')}>
              Chọn hồ sơ đã có
            </button>
          )
        }
      />
    </div>
  )
}

function Enrollment({
  host,
  leadId,
  contactId,
  onCancel,
  contact,
  onBack,
}: Props & { contact?: ContactDraft; onBack?: () => void }) {
  const direct = !leadId && !!host.meta.studentFinance
  const [operationId] = useState(() => crypto.randomUUID())
  const leads = useData<LeadRef>(host, leadId ? '/leads/' + leadId : null)
  const prior = useData<{ contact: Named }>(host, contactId ? '/contacts/' + contactId + '/overview' : null)
  const paths = useData<Template[]>(host, '/templates')
  const partners = useData<Partner[]>(host, '/partners')
  const courses = useData<Course[]>(host, '/courses')
  const users = useData<User[]>(host, admin(host) && !leadId ? '/admin/users' : null)
  const tariffs = useData<Tariff[] | { services: Tariff[] }>(
    host,
    direct && admin(host) ? '/pricing' : '/pricing/quotes',
  )
  const error = [leads, prior, paths, partners, courses, users, tariffs].find((x) => x.error)
  const cancel = (
    <button type="button" onClick={onCancel}>
      Đóng
    </button>
  )
  if (
    error ||
    (leadId && !leads.data) ||
    (contactId && !prior.data) ||
    !paths.data ||
    !partners.data ||
    !courses.data ||
    (admin(host) && !leadId && !users.data) ||
    !tariffs.data
  )
    return (
      <div>
        <State error={error?.error} reload={error?.reload} />
        {cancel}
      </div>
    )
  const lead = leads.data
  const ts = paths.data.filter((t) => (t.available ?? t.active) && (!lead || lead.service === t.service))
    .sort((a,b) => Number(!!b.isDefault) - Number(!!a.isDefault))
  const primary = direct && ts.some((t) => t.isDefault) ? ts.filter((t) => t.isDefault) : ts
  if (!ts.length || (lead && ['Lost', 'Converted'].includes(lead.status)))
    return (
      <div>
        <p role="alert">
          {!ts.length ? 'Chưa có mẫu lộ trình phù hợp.' : 'Không thể chuyển Lead này sang ghi danh.'}
        </p>
        {cancel}
      </div>
    )
  const prices = Array.isArray(tariffs.data) ? tariffs.data : tariffs.data.services
  const service = (v: Values) => ts.find((t) => t.id === number(v.templateId))?.service ?? ''
  const extra = Number(host.meta.extraFee)
  const person = lead?.contact ?? prior.data?.contact ?? contact
  const adminPrice = admin(host)
  const identity = metaList(host, 'licenseClasses')
  return (
    <Editor
      host={host}
      title={direct ? (contact ? '2 / 2 · Ghi danh trực tiếp' : 'Ghi danh trực tiếp') : 'Ghi danh học viên'}
      button="Ghi danh"
      dirty={!!contact}
      hint={
        <>
          <strong>{person?.name}</strong> · Chờ xử lý. Lớp dự kiến chưa giữ chỗ. Ghi danh không ghi nhận thu
          tiền. Bàn giao cần căn cứ đồng ý.
        </>
      }
      initial={{
        templateId: direct ? '' : String(ts[0]!.id),
        medical: 'Unspecified',
        revenueBasis: 'Unconfirmed',
      }}
      reset={(key, v) => {
        if (key === 'templateId')
          return {
            templateId: v.templateId!,
            ownerId: v.ownerId ?? host.userId,
            partnerId: v.partnerId ?? '',
            medical: 'Unspecified',
            revenueBasis: 'Unconfirmed',
          }
        if (key === 'partnerId') return { ...v, courseId: '' }
        return v
      }}
      fields={(v) => {
        const current = service(v),
          paper = direct && (current === exchange || current === lost),
          upgrade = direct && current === 'Nâng hạng'
        const tariff = priceFor(current, prices)
        const use = !!tariff && v.manualQuote !== 'true'
        const partner = number(v.partnerId)
        const active = courses.data!.filter(
          (c) => c.active && c.service === current && c.partnerId === partner,
        )
        return [
          select(
            'templateId',
            direct ? 'Dịch vụ / hạng bằng' : 'Mẫu lộ trình',
            primary.map((t) => [
              t.id,
              t.service +
                ' · ' +
                t.name +
                ' v' +
                t.version + (t.isDefault ? ' · Mặc định' : ''),
            ]),
            '',
            true,
          ),
          ...(!leadId && adminPrice
            ? [
                select(
                  'ownerId',
                  'Người phụ trách',
                  (users.data ?? [])
                    .filter((u) => !u.disabled && ['Admin', 'Advisor', 'Coordinator'].includes(u.role))
                    .map((u) => [u.id, u.displayName]),
                  host.userId,
                ),
              ]
            : []),
          select('partnerId', 'Đối tác', pairs(partners.data!.filter((p) => p.active))),
          ...(partner && current
            ? [
                select(
                  'courseId',
                  'Lớp dự kiến',
                  active.map((c) => [c.id, c.name + ' · ' + c.enrolled + '/' + c.capacity]),
                ),
              ]
            : []),
          ...(upgrade ? [select('fromClass', 'Hạng hiện tại', options(host, identity), '', true)] : []),
          ...(paper || upgrade
            ? [select('licenseClass', 'Hạng bằng cần cấp', options(host, identity), '', true)]
            : []),
          ...(allowsAddons(current) ? [
            check('lookup', 'Tra cứu GPLX' + (adminPrice && paper ? ' · +' + money(extra) : ' · dịch vụ kèm theo')),
            check('correction', 'Cập nhật thông tin GPLX' + (adminPrice && paper ? ' · +' + money(extra) : ' · dịch vụ kèm theo')),
          ] : []),
          ...(!adminPrice
            ? []
            : [
                ...(tariff ? [check('manualQuote', 'Nhập giá thỏa thuận khác')] : []),
                {
                  ...num(
                    'quotedPrice',
                    direct ? 'Giá chốt chưa cộng phí (₫)' : 'Học phí thỏa thuận (VND)',
                    use ? tariff.defaultQuote : '',
                  ),
                  readonly: use,
                },
                num('referralAgreed', 'Phí giới thiệu (₫)', 0),
                ...(!direct
                  ? []
                  : [
                      ...(current === lookupService ? [] : [select(
                        'medical',
                        'Khám sức khỏe',
                        [
                          ['Unspecified', 'Chưa chọn nơi khám · chưa thu'],
                          ['Self', 'Tự khám · không thu'],
                          ['Center', 'Tại trung tâm · +' + money(extra)],
                        ],
                        'Unspecified',
                        true,
                      )]),
                      field('tuitionDueOn', 'Hạn chung nếu chưa chia đợt', '', { type: 'date' }),
                      select(
                        'revenueBasis',
                        'Cách tính lãi gộp dự kiến',
                        [
                          ['Unconfirmed', 'Chưa xác định'],
                          ['Service', 'Trung tâm cung cấp dịch vụ'],
                          ['Referral', 'Thu hộ · chỉ hưởng phí giới thiệu'],
                        ],
                        'Unconfirmed',
                        true,
                      ),
                      {
                        ...num('serviceCost', 'Giá gốc dịch vụ (₫)', tariff?.baseCost ?? defaultBaseCost(current) ?? '', false),
                        readonly: !!tariff,
                      },
                      ...(v.medical === 'Center' ? [num('medicalCost', 'Giá vốn khám (₫)', '', false)] : []),
                      ...(paper && v.lookup === 'true'
                        ? [num('lookupCost', 'Giá vốn tra cứu (₫)', '', false)]
                        : []),
                      ...(paper && v.correction === 'true'
                        ? [num('correctionCost', 'Giá vốn cập nhật (₫)', '', false)]
                        : []),
                    ]),
              ]),
        ]
      }}
      footer={(v) => {
        const current = service(v),
          tariff = priceFor(current, prices)
        const total = tariff && v.manualQuote !== 'true' ? tariff.defaultQuote : number(v.quotedPrice)
        const extras = [
          ['medicalCost', current !== lookupService && v.medical === 'Center'],
          ['lookupCost', direct && adminPrice && chargesCurrentAddonFee(current) && v.lookup === 'true'],
          ['correctionCost', direct && adminPrice && chargesCurrentAddonFee(current) && v.correction === 'true'],
        ] as const
        const chargedCosts = extras.filter(([, applies]) => applies)
        const surcharges = chargedCosts.length
        const gross = total == null ? null : total + surcharges * extra
        const base = (tariff ? tariff.baseCost : number(v.serviceCost)) ?? defaultBaseCost(current)
        const cost = chargedCosts.reduce((sum, [key]) => sum + (number(v[key]) ?? NaN), base ?? NaN)
        const margin =
          (v.revenueBasis === 'Referral'
            ? Number(v.referralAgreed)
            : v.revenueBasis === 'Service' && gross != null
              ? gross
              : NaN) - cost
        return (
          <div className="tr-money" aria-live="polite">
            {(() => {
              const template = ts.find((t) => t.id === number(v.templateId))
              return template ? <details><summary>Lộ trình áp dụng khi ghi danh</summary><ol>
                {template.steps.map((s) => <li key={s.position}>{s.title}</li>)}
              </ol></details> : null
            })()}
            {current &&
              (tariff
                ? 'Giá chung: ' +
                  money(tariff.defaultQuote) +
                  (v.manualQuote === 'true' ? ' · Giá riêng đang được áp dụng.' : '')
                : 'Chưa có giá chung cho lựa chọn này.')}
            {adminPrice && current && (
              <p>
                <strong>Tổng học viên phải trả: {money(gross)}</strong>
                {direct && (
                  <>
                    {' '}
                    · Phí cộng thêm: {money(surcharges * extra)} · Lãi gộp dự kiến: {money(margin)}
                  </>
                )}
              </p>
            )}
            {direct && adminPrice && <small>Chưa biết giá vốn thì để trống, không thay bằng 0.</small>}
            {onBack && (
              <button
                type="button"
                onClick={async () => {
                  if (await confirmDialog('Quay lại và bỏ thông tin dịch vụ đã nhập?')) onBack()
                }}
              >
                Quay lại
              </button>
            )}
          </div>
        )
      }}
      submit={(v) => {
        const current = service(v)
        if (!current) throw new InputError('Cần chọn dịch vụ.')
        const common = {
          operationId,
          addons: allowsAddons(current) ? { lookup: v.lookup === 'true', correction: v.correction === 'true' } : null,
          templateId: Number(v.templateId),
          ownerId: v.ownerId || null,
          partnerId: number(v.partnerId),
          courseId: number(v.courseId),
          referralAgreed: number(v.referralAgreed) ?? 0,
        }
        const tariff = priceFor(current, prices)
        const useGeneralPrice = !!tariff && v.manualQuote !== 'true'
        const price = { useGeneralPrice, expectedGeneralQuote: useGeneralPrice ? tariff.defaultQuote : null }
        if (!direct) {
          if (!adminPrice && !tariff)
            throw new InputError('Chưa có giá chung. Nhờ Admin/Tài chính cấu hình bảng giá trước.')
          return {
            path: '/enrollments',
            method: 'POST',
            body: {
              ...common,
              ...price,
              leadId: leadId ?? null,
              contactId: contactId ?? null,
              tuitionAgreed: useGeneralPrice ? 0 : number(v.quotedPrice),
            },
          }
        }
        const procedure =
          current === lost ? 'Lost' : current === exchange ? 'Exchange' : current === 'Nâng hạng' ? 'Upgrade' : 'Standard'
        const deal = {
          ...price,
          procedure,
          licenseClass: v.licenseClass ?? null,
          fromClass: v.fromClass ?? null,
          ...(adminPrice
            ? {
                medical: current === lookupService ? 'Unspecified' : v.medical,
                lookup: chargesCurrentAddonFee(current) && v.lookup === 'true',
                correction: chargesCurrentAddonFee(current) && v.correction === 'true',
                quotedPrice: useGeneralPrice ? null : number(v.quotedPrice),
                serviceCost: tariff ? null : number(v.serviceCost),
                useCatalogCost: !!tariff,
                medicalCost: number(v.medicalCost),
                lookupCost: number(v.lookupCost),
                correctionCost: number(v.correctionCost),
                revenueBasis: v.revenueBasis,
              }
            : { medical: useGeneralPrice ? 'Unspecified' : 'Pending', revenueBasis: 'Unconfirmed' }),
        }
        return {
          path: '/enrollments',
          method: 'POST',
          body: {
            ...common,
            deal,
            tuitionDueOn: v.tuitionDueOn || null,
            newContact: contact ?? null,
            contactId: contactId ?? null,
          },
        }
      }}
      onSaved={(data) => {
        const id = (data as Named).id
        if (!Number.isSafeInteger(id) || id < 1) throw new Error()
        host.go('students/' + id)
      }}
      onCancel={onCancel}
    />
  )
}
