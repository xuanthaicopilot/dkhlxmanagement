import { useState } from 'react'
import {
  asMoney as vnd,
  day,
  funds,
  getString,
  kinds,
  optional,
  today,
  type Catalog,
  type Page,
  type Partner,
  type Special,
  type Tariff,
} from './model.ts'
import {
  Amount,
  Editor,
  isFinance,
  Pager,
  Panel,
  Partners,
  Popup,
  Table,
  useHost,
  useRead,
  type Actions,
  type Finish,
} from './ui.tsx'

function Quotes() {
  const { value, fallback } =
    useRead<{ service: string; defaultQuote: number; advisorQuote: number | null }[]>('pricing/quotes')
  if (!value) return fallback
  return (
    <Panel title="Giá báo dịch vụ">
      <Table
        title="Giá báo dịch vụ"
        rows={value}
        columns={[
          ['Dịch vụ', (r) => r.service, (r) => r.service],
          ['Giá chung khi ghi danh', (r) => vnd(r.defaultQuote), (r) => r.defaultQuote],
          [
            'Giá báo riêng tham khảo',
            (r) => (r.advisorQuote == null ? '—' : vnd(r.advisorQuote)),
            (r) => r.advisorQuote,
          ],
        ]}
      />
    </Panel>
  )
}

function ServiceForm({
  services,
  data,
  initial,
  ...events
}: Actions & { services: string[]; data: Catalog; initial?: string }) {
  const [service, set] = useState(initial ?? services[0] ?? '')
  const current = data.services.find((s) => s.service === service)
  return (
    <Editor
      {...events}
      title="Giá dịch vụ"
      prepare={(form) => {
        const baseCost = funds(form, 'baseCost'),
          defaultQuote = funds(form, 'defaultQuote')
        return {
          path: 'pricing/service',
          method: 'PUT',
          payload: {
            service,
            baseCost,
            defaultQuote,
            verifyExisting: true,
            expectedBaseCost: current?.baseCost ?? null,
            expectedDefaultQuote: current?.defaultQuote ?? null,
          },
          confirmation:
            'Lưu giá cho ' +
            service +
            '?\nGiá gốc ' +
            vnd(baseCost) +
            ' · Giá báo ' +
            vnd(defaultQuote) +
            '\nChỉ áp dụng khi ghi danh mới.',
        }
      }}
    >
      <label className="g5-full">
        Dịch vụ
        <select value={service} name="service" onChange={(e) => set(e.target.value)} required>
          {services.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <Amount key={'cost' + service} name="baseCost" label="Giá gốc" value={current?.baseCost} />
      <Amount
        key={'quote' + service}
        name="defaultQuote"
        label="Giá báo mặc định"
        value={current?.defaultQuote}
      />
    </Editor>
  )
}

function AdvisorForm({ data, initial, ...events }: Actions & { data: Catalog; initial?: Special }) {
  const [service, set] = useState(initial?.service ?? data.services[0]?.service ?? '')
  const [id, select] = useState(initial?.advisorId ?? data.advisors[0]?.id ?? '')
  const current = data.quotes.find((r) => r.advisorId === id && r.service === service)
  return (
    <Editor
      {...events}
      title="Giá báo riêng cho CTV"
      prepare={(form) => {
        const quote = funds(form, 'quote')
        return {
          path: 'pricing/advisor',
          method: 'PUT',
          payload: { service, advisorId: id, quote },
          confirmation:
            'Lưu giá tham khảo ' +
            vnd(quote) +
            ' cho ' +
            data.advisors.find((a) => a.id === id)?.displayName +
            ' · ' +
            service +
            '?',
        }
      }}
    >
      <label>
        Dịch vụ
        <select name="service" required value={service} onChange={(e) => set(e.target.value)}>
          {data.services.map((r) => (
            <option key={r.service}>{r.service}</option>
          ))}
        </select>
      </label>
      <label>
        CTV
        <select name="advisorId" required value={id} onChange={(e) => select(e.target.value)}>
          {data.advisors.map((r) => (
            <option key={r.id} value={r.id}>
              {r.displayName}
            </option>
          ))}
        </select>
      </label>
      <Amount key={service + id} name="quote" label="Giá báo" value={current?.quote} />
      <p>Giá này chỉ để tham khảo, không thay giá mặc định khi ghi danh.</p>
    </Editor>
  )
}

function CatalogView({ notify }: { notify: Finish }) {
  const host = useHost()
  const [dialog, set] = useState<{ type: 'service'; key?: string } | { type: 'advisor'; row?: Special }>()
  const { value: data, fallback, reload } = useRead<Catalog>('pricing')
  if (!data) return fallback
  const services = Array.from(new Set([...host.services, 'Cấp mất GPLX']))
  const rows = services.map((s) => ({ service: s, price: data.services.find((r) => r.service === s) }))
  const open = ({ service }: Pick<Tariff, 'service'>) => set({ type: 'service', key: service })
  const active = (r: Special) => !r.disabled && data.advisors.some((a) => a.id === r.advisorId)
  const events: Actions = {
    close: () => set(undefined),
    done: (msg) => {
      set(undefined)
      notify(msg)
      reload()
    },
  }
  return (
    <>
      <Panel title="Giá gốc và giá báo mặc định">
        <p>Áp dụng khi ghi danh mới, chưa gồm phụ phí. Hồ sơ đã ghi danh giữ nguyên giá thỏa thuận.</p>
        <button type="button" onClick={() => set({ type: 'service' })}>
          Thiết lập giá dịch vụ
        </button>
        <Table
          title="Bảng giá dịch vụ"
          rows={rows}
          open={open}
          columns={[
            ['Dịch vụ', (r) => r.service, (r) => r.service],
            [
              'Giá gốc',
              (r) => (r.price ? vnd(r.price.baseCost) : 'Chưa cấu hình'),
              (r) => r.price?.baseCost ?? null,
            ],
            [
              'Giá báo',
              (r) => (r.price ? vnd(r.price.defaultQuote) : 'Chưa cấu hình'),
              (r) => r.price?.defaultQuote ?? null,
            ],
            [
              'Thao tác',
              (r) => (
                <button type="button" onClick={() => open(r)}>
                  {r.price ? 'Sửa' : 'Thiết lập'}
                </button>
              ),
            ],
          ]}
        />
      </Panel>
      <Panel title="Giá báo riêng cho CTV · tham khảo">
        {!!data.advisors.length && !!data.services.length && (
          <button type="button" onClick={() => set({ type: 'advisor' })}>
            Thiết lập giá CTV
          </button>
        )}
        <Table
          title="Giá báo riêng"
          rows={data.quotes}
          columns={[
            ['Dịch vụ', (r) => r.service, (r) => r.service],
            ['CTV', (r) => r.displayName, (r) => r.displayName],
            ['Giá báo', (r) => vnd(r.quote), (r) => r.quote],
            ['Trạng thái', (r) => (active(r) ? 'Đang hoạt động' : 'Không còn hoạt động')],
            [
              'Thao tác',
              (r) =>
                active(r) ? (
                  <button type="button" onClick={() => set({ type: 'advisor', row: r })}>
                    Sửa
                  </button>
                ) : (
                  '—'
                ),
            ],
          ]}
        />
      </Panel>
      {dialog?.type === 'service' && (
        <ServiceForm services={services} initial={dialog.key} data={data} {...events} />
      )}
      {dialog?.type === 'advisor' && <AdvisorForm initial={dialog.row} data={data} {...events} />}
    </>
  )
}

export function Pricing({ notify }: { notify: Finish }) {
  return isFinance(useHost()) ? <CatalogView notify={notify} /> : <Quotes />
}

type Price = {
  id: number
  serviceCode: string
  partnerId: number | null
  startsOn: string
  endsBefore: string | null
  tuition: number
  referral: number
  baseCost: number | null
  termsRef: string
}
type Settlement = { id: number; partnerId: number; from: string; to: string; state: string; version: string }
type Line = { paymentId: number; kind: string; recipient: string; signedAmount: number }
type Service = { code: string; name: string; active: boolean }
const states: Record<string, string> = { Draft: 'Bản nháp', Reviewed: 'Đã đối soát', Closed: 'Đã chốt' }

function Lines({ row, close }: { row: Settlement; close: () => void }) {
  const host = useHost()
  const [page, set] = useState(1)
  const { value, fallback } = useRead<Page<Line>>('v3/finance/settlements/' + row.id + '/lines?page=' + page)
  return (
    <Popup title={'Giao dịch kỳ #' + row.id} close={close}>
      {value ? (
        <>
          <Table
            title="Giao dịch trong kỳ"
            rows={value.rows}
            columns={[
              ['Mã giao dịch', (r) => r.paymentId, (r) => r.paymentId],
              ['Loại', (r) => kinds[r.kind] ?? r.kind, (r) => r.kind],
              ['Bên nhận', (r) => host.label(r.recipient)],
              ['Số tiền', (r) => vnd(r.signedAmount), (r) => r.signedAmount],
            ]}
          />
          <Pager page={value} set={set} />
        </>
      ) : (
        fallback
      )}
    </Popup>
  )
}

function NewPrice({ partners, ...events }: Actions & { partners: Partner[] }) {
  const { value, fallback } = useRead<Service[]>('v3/services')
  if (!value)
    return (
      <Popup title="Công bố bảng giá" close={events.close}>
        {fallback}
      </Popup>
    )
  return (
    <Editor
      {...events}
      title="Công bố bảng giá"
      prepare={(form) => {
        const payload = {
          serviceCode: getString(form, 'serviceCode'),
          partnerId: optional(form, 'partnerId', true),
          siteId: optional(form, 'siteId', true),
          startsOn: getString(form, 'startsOn'),
          endsBefore: getString(form, 'endsBefore') || null,
          tuition: funds(form, 'tuition'),
          referral: funds(form, 'referral'),
          baseCost: optional(form, 'baseCost'),
          termsRef: getString(form, 'termsRef'),
        }
        return {
          path: 'v3/finance/prices',
          method: 'POST',
          payload,
          confirmation:
            'Công bố giá ' +
            payload.serviceCode +
            ' từ ' +
            day(payload.startsOn) +
            '?\nHọc phí ' +
            vnd(payload.tuition) +
            ' · Giới thiệu ' +
            vnd(payload.referral),
        }
      }}
    >
      <label>
        Dịch vụ
        <select required name="serviceCode" defaultValue="">
          <option value="">Chọn dịch vụ</option>
          {value
            .filter((x) => x.active)
            .map((s) => (
              <option value={s.code} key={s.code}>
                {s.name}
              </option>
            ))}
        </select>
      </label>
      <Partners rows={partners} />
      <label>
        Mã địa điểm
        <input name="siteId" inputMode="numeric" />
      </label>
      <label>
        Mã điều khoản
        <input name="termsRef" maxLength={80} placeholder="HS:GIA-01" required />
      </label>
      <label>
        Từ ngày
        <input type="date" name="startsOn" min={today()} defaultValue={today()} required />
      </label>
      <label>
        Đến trước ngày
        <input type="date" name="endsBefore" />
      </label>
      <Amount name="tuition" label="Học phí" />
      <Amount name="referral" label="Phí giới thiệu" value={0} />
      <Amount name="baseCost" label="Giá vốn" optional />
    </Editor>
  )
}

function NewSettlement({ partners, ...events }: Actions & { partners: Partner[] }) {
  return (
    <Editor
      title="Tạo kỳ đối soát"
      {...events}
      prepare={(form) => {
        const from = getString(form, 'from'),
          to = getString(form, 'to'),
          partnerId = optional(form, 'partnerId', true)
        if (from >= to) throw new Error('Ngày kết thúc phải sau ngày bắt đầu.')
        return {
          path: 'v3/finance/settlements',
          method: 'POST',
          payload: { partnerId, from, to },
          confirmation:
            'Tạo kỳ cho ' +
            partners.find((p) => p.id === partnerId)?.name +
            ' từ ' +
            day(from) +
            ' đến trước ' +
            day(to) +
            '?',
        }
      }}
    >
      <Partners rows={partners} required />
      <label>
        Từ ngày
        <input type="date" name="from" min="2000-01-01" defaultValue={today()} required />
      </label>
      <label>
        Đến trước ngày
        <input type="date" name="to" required />
      </label>
    </Editor>
  )
}
type Edit = { row: Settlement; state: 'Reviewed' | 'Closed' | null }
function EditSettlement({ row, state, ...events }: Edit & Actions) {
  const action = state === 'Reviewed' ? 'Xác nhận đối soát' : state === 'Closed' ? 'Chốt kỳ' : 'Thêm nguồn'
  return (
    <Editor
      title={action + ' · Kỳ #' + row.id}
      {...events}
      prepare={(form) => {
        const paymentId = state ? null : optional(form, 'paymentId', true)
        if (!state && !paymentId) throw new Error('Cần mã giao dịch hợp lệ.')
        return {
          path: 'v3/finance/settlements/' + row.id,
          method: 'PUT',
          payload: { paymentId, state, version: row.version },
          confirmation:
            (paymentId ? 'Thêm giao dịch #' + paymentId + ' vào' : action) + ' · Kỳ #' + row.id + '?',
        }
      }}
    >
      <p>
        Đối tác #{row.partnerId} · Từ {day(row.from)} đến trước {day(row.to)}.
      </p>
      {state ? (
        <p>
          {state === 'Closed'
            ? 'Kỳ đã chốt sẽ giữ nguyên giao dịch.'
            : 'Sau đối soát không thể bổ sung giao dịch.'}
        </p>
      ) : (
        <>
          <label>
            Mã giao dịch
            <input name="paymentId" inputMode="numeric" required />
          </label>
          <p>
            Chỉ nhận giao dịch đúng đối tác và kỳ, chưa đưa vào kỳ khác: thu tại đối tác hoặc thu/hoàn phí
            giới thiệu.
          </p>
        </>
      )}
    </Editor>
  )
}

type Dialog = { type: 'new' } | { type: 'lines'; row: Settlement } | ({ type: 'edit' } & Edit)
function Settlements({ partners, notify }: { partners: Partner[]; notify: Finish }) {
  const host = useHost()
  const [page, setPage] = useState(1)
  const [dialog, set] = useState<Dialog>()
  const { value, fallback, reload } = useRead<Page<Settlement>>('v3/finance/settlements?page=' + page)
  const events: Actions = {
    close: () => set(undefined),
    done: (msg) => {
      set(undefined)
      notify(msg)
      reload()
    },
  }
  const open = (row: Settlement) => set({ type: 'lines', row })
  if (!value) return fallback
  return (
    <Panel title="Kỳ đối soát">
      <button type="button" onClick={() => set({ type: 'new' })}>
        Tạo kỳ đối soát
      </button>
      <Table
        title="Kỳ đối soát"
        rows={value.rows}
        open={open}
        columns={[
          ['Kỳ', (r) => '#' + r.id, (r) => r.id],
          [
            'Đối tác',
            (r) => partners.find((p) => p.id === r.partnerId)?.name ?? '#' + r.partnerId,
            (r) => r.partnerId,
          ],
          ['Từ ngày', (r) => day(r.from), (r) => r.from],
          ['Đến trước ngày', (r) => day(r.to), (r) => r.to],
          ['Trạng thái', (r) => states[r.state] ?? r.state, (r) => r.state],
          [
            'Thao tác',
            (r) => (
              <div className="g5-row">
                <button type="button" onClick={() => open(r)}>
                  Xem giao dịch
                </button>
                {r.state === 'Draft' && (
                  <button type="button" onClick={() => set({ type: 'edit', row: r, state: null })}>
                    Thêm nguồn
                  </button>
                )}
                {host.role === 'Admin' && r.state === 'Draft' && (
                  <button type="button" onClick={() => set({ type: 'edit', row: r, state: 'Reviewed' })}>
                    Đối soát
                  </button>
                )}
                {host.role === 'Admin' && r.state === 'Reviewed' && (
                  <button type="button" onClick={() => set({ type: 'edit', row: r, state: 'Closed' })}>
                    Chốt kỳ
                  </button>
                )}
              </div>
            ),
          ],
        ]}
      />
      <Pager page={value} set={setPage} />
      {dialog?.type === 'new' && <NewSettlement partners={partners} {...events} />}
      {dialog?.type === 'lines' && <Lines row={dialog.row} close={events.close} />}
      {dialog?.type === 'edit' && <EditSettlement {...dialog} {...events} />}
    </Panel>
  )
}
function Prices({ partners, notify }: { partners: Partner[]; notify: Finish }) {
  const host = useHost()
  const [page, setPage] = useState(1)
  const [add, set] = useState(false)
  const { value, fallback, reload } = useRead<Page<Price>>('v3/finance/prices?page=' + page)
  if (!value) return fallback
  return (
    <Panel title="Bảng giá theo kỳ hiệu lực">
      <p>Giá V3 theo điều khoản, khác với bảng giá mặc định khi ghi danh.</p>
      {host.role === 'Admin' && (
        <button type="button" onClick={() => set(true)}>
          Công bố bảng giá
        </button>
      )}
      <Table
        title="Bảng giá V3"
        rows={value.rows}
        columns={[
          ['Dịch vụ', (r) => r.serviceCode, (r) => r.serviceCode],
          [
            'Đối tác',
            (r) =>
              r.partnerId ? (partners.find((p) => p.id === r.partnerId)?.name ?? '#' + r.partnerId) : 'Chung',
            (r) => r.partnerId,
          ],
          ['Hiệu lực', (r) => day(r.startsOn), (r) => r.startsOn],
          ['Đến trước ngày', (r) => day(r.endsBefore), (r) => r.endsBefore],
          ['Học phí', (r) => vnd(r.tuition), (r) => r.tuition],
          ['Phí giới thiệu', (r) => vnd(r.referral), (r) => r.referral],
          ['Giá vốn', (r) => vnd(r.baseCost), (r) => r.baseCost],
          ['Mã điều khoản', (r) => r.termsRef],
        ]}
      />
      <Pager page={value} set={setPage} />
      {add && (
        <NewPrice
          partners={partners}
          close={() => set(false)}
          done={(msg) => {
            set(false)
            notify(msg)
            reload()
          }}
        />
      )}
    </Panel>
  )
}
export function Contracts({ notify }: { notify: Finish }) {
  const [prices, set] = useState(true)
  const { value, fallback } = useRead<Partner[]>('finance/partners')
  return (
    <>
      <div className="g5-row">
        <button type="button" aria-pressed={prices} onClick={() => set(true)}>
          Bảng giá
        </button>
        <button type="button" aria-pressed={!prices} onClick={() => set(false)}>
          Kỳ đối soát
        </button>
      </div>
      {!value ? (
        fallback
      ) : prices ? (
        <Prices partners={value} notify={notify} />
      ) : (
        <Settlements partners={value} notify={notify} />
      )}
    </>
  )
}
