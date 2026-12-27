import { useState } from 'react'
import { asMoney, day, getString, params, today, type Filters } from './model.ts'
import { Editor, Filter, Numbers, Panel, Table, useRead, type Finish } from './ui.tsx'

type Amounts = {
  enrolled: number; cancelled: number; due: number; outstanding: number; receipts: number; refunds: number
  partnerNet: number; knownCost: number; otherCost: number; missingCost: number; missingOtherCost: number
  net: number; profit: number | null
}
type Cash = { receipts: number; refunds: number; partnerNet: number; net: number; transactions: number }
type Group<T> = { key: string; label: string; amounts: T }
type Revenue = {
  from: string; to: string; bucket: string; totals: Amounts; cash: Cash
  owners: { key: string; label: string }[]; services: string[]; sources: string[]
  byDate: Group<Amounts>[]; byOwner: Group<Amounts>[]; byService: Group<Amounts>[]
  cashByDate: Group<Cash>[]; cashByOwner: Group<Cash>[]; cashByService: Group<Cash>[]; cashByActor: Group<Cash>[]
}
type GroupKey = 'date' | 'owner' | 'service'
const dimensions: Record<GroupKey, string> = { date: 'Thời gian', owner: 'Người phụ trách hiện tại', service: 'Dịch vụ' }
const labelPeriod = (label: string, bucket: string) => bucket === 'month'
  ? label.slice(5, 7) + '/' + label.slice(0, 4)
  : (bucket === 'week' ? 'Tuần từ ' : '') + day(label)
const profit = (value: number | null) => value === null ? 'Chưa đủ chi phí' : asMoney(value)
function period(preset: string) {
  const to = today()
  const date = new Date(to + 'T00:00:00Z')
  if (preset === 'week') date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7)
  if (preset === 'month') date.setUTCDate(1)
  return { from: date.toISOString().slice(0, 10), to, bucket: preset || 'day' }
}
function byTime<T>(rows: Group<T>[], bucket: string) {
  return rows.map((r) => ({ ...r, label: labelPeriod(r.label, bucket) }))
}
function withSelected(items: string[], selected?: string) {
  return selected && !items.includes(selected) ? [...items, selected] : items
}
function CashTable({ title, rows, dimension }: { title: string; rows: Group<Cash>[]; dimension: string }) {
  return (
    <Table title={title} rows={rows} columns={[
      [dimension, (r) => r.label, (r) => r.key],
      ['Giao dịch', (r) => r.amounts.transactions, (r) => r.amounts.transactions],
      ['Đã thu DKHLX', (r) => asMoney(r.amounts.receipts), (r) => r.amounts.receipts],
      ['Hoàn DKHLX', (r) => asMoney(r.amounts.refunds), (r) => r.amounts.refunds],
      ['Thu ròng DKHLX', (r) => asMoney(r.amounts.net), (r) => r.amounts.net],
      ['Tiền ròng đối tác', (r) => asMoney(r.amounts.partnerNet), (r) => r.amounts.partnerNet],
    ]} />
  )
}

export function RevenueProfit({ notify }: { notify: Finish }) {
  const [filter, setFilter] = useState<Filters>(() => period('month'))
  const [group, setGroup] = useState<GroupKey>('date')
  const [file, setFile] = useState<'csv' | 'xlsx'>()
  const { value, fallback } = useRead<Revenue>('reports/revenue' + params(filter))
  const owners = new Map(value?.owners.map((option) => [option.key, option.label]))
  if (filter.owner && !owners.has(filter.owner)) owners.set(filter.owner, 'Đã chọn · không có dữ liệu')
  const groupRows = value && (group === 'date' ? byTime(value.byDate, value.bucket)
    : group === 'owner' ? value.byOwner : value.byService)
  const cashRows = value && (group === 'date' ? byTime(value.cashByDate, value.bucket)
    : group === 'owner' ? value.cashByOwner : value.cashByService)
  return (
    <Panel title="Doanh thu và lợi nhuận">
      <p>Bộ lọc này áp dụng riêng cho báo cáo bên dưới. Kỳ tính theo giờ Việt Nam, gồm cả ngày kết thúc.</p>
      <div className="g5-row" aria-label="Kỳ nhanh">
        {([['day', 'Hôm nay'], ['week', 'Tuần này'], ['month', 'Tháng này']] as const).map(([preset, label]) =>
          <button key={preset} type="button" onClick={() => setFilter({ ...filter, ...period(preset) })}>{label}</button>)}
      </div>
      <Filter key={params(filter)} apply={setFilter} reset={() => setFilter(period('month'))}>
        <label>Từ ngày (báo cáo doanh thu)
          <input type="date" name="from" required min="2000-01-01" defaultValue={filter.from} />
        </label>
        <label>Đến ngày (báo cáo doanh thu)
          <input type="date" name="to" required min="2000-01-01" defaultValue={filter.to} />
        </label>
        <label>Chia thời gian
          <select name="bucket" defaultValue={filter.bucket ?? 'day'}>
            <option value="day">Theo ngày</option><option value="week">Theo tuần</option><option value="month">Theo tháng</option>
          </select>
        </label>
        <label>Nhân viên phụ trách hiện tại
          <select name="owner" defaultValue={filter.owner ?? ''}>
            <option value="">Tất cả nhân viên</option>
            {[...owners].map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        <label>Dịch vụ ghi danh
          <select name="service" defaultValue={filter.service ?? ''}>
            <option value="">Tất cả dịch vụ</option>
            {withSelected(value?.services ?? [], filter.service).map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label>Nguồn ghi danh
          <select name="source" defaultValue={filter.source ?? ''}>
            <option value="">Tất cả nguồn</option>
            {withSelected(value?.sources ?? [], filter.source).map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
      </Filter>
      {value && groupRows && cashRows ? (
        <>
          <p>Kỳ đã áp dụng: {day(value.from)} đến hết {day(value.to)}.</p>
          <div className="g5-row">
            <label>Nhóm kết quả
              <select value={group} onChange={(e) => setGroup(e.target.value as GroupKey)}>
                {Object.entries(dimensions).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
              </select>
            </label>
            <button type="button" onClick={() => setFile('csv')}>Xuất CSV doanh thu</button>
            <button type="button" onClick={() => setFile('xlsx')}>Xuất Excel doanh thu</button>
          </div>
          <h4>Kết quả theo ngày ghi danh</h4>
          <p>
            Ghi danh tạo trong kỳ, cộng tiền đến hết kỳ. Dùng thỏa thuận, giá gốc, trạng thái và người phụ trách hiện tại.
            Phải thu và còn phải thu là học phí, không tính hồ sơ đã hủy. Tiền đối tác nhận được tính khi đối chiếu công nợ,
            không cộng vào thu ròng DKHLX.
          </p>
          <Numbers items={[
            ['Số lượt ghi danh', value.totals.enrolled],
            ['Hồ sơ đã hủy', value.totals.cancelled],
            ['Phải thu học phí', asMoney(value.totals.due)],
            ['Đã thu DKHLX', asMoney(value.totals.receipts)],
            ['Đã hoàn DKHLX', asMoney(value.totals.refunds)],
            ['Thu ròng DKHLX', asMoney(value.totals.net)],
            ['Tiền ròng đối tác', asMoney(value.totals.partnerNet)],
            ['Giá gốc đã biết', asMoney(value.totals.knownCost)],
            ['Chi phí khác đã biết', asMoney(value.totals.otherCost)],
            ['Lợi nhuận quản trị tạm tính', profit(value.totals.profit)],
            ['Còn phải thu học phí', asMoney(value.totals.outstanding)],
          ]} />
          {(value.totals.missingCost > 0 || value.totals.missingOtherCost > 0) && (
            <p role="status">
              Thiếu giá gốc: {value.totals.missingCost} hồ sơ. Thiếu chi phí khác: {value.totals.missingOtherCost} hồ sơ.
              Không coi dữ liệu chưa biết là 0; nhóm thiếu chi phí không hiển thị lợi nhuận.
            </p>
          )}
          <p>
            Lợi nhuận quản trị = thu ròng DKHLX − giá gốc − chi phí khác ghi trên thỏa thuận
            (khám, tra cứu, điều chỉnh nếu có). Chưa phân bổ chi phí chung và không phải lợi nhuận kế toán.
          </p>
          <Table title="Kết quả ghi danh theo nhóm" rows={groupRows} columns={[
            [dimensions[group], (r) => r.label, (r) => r.key],
            ['Ghi danh', (r) => r.amounts.enrolled, (r) => r.amounts.enrolled],
            ['Đã hủy', (r) => r.amounts.cancelled, (r) => r.amounts.cancelled],
            ['Phải thu', (r) => asMoney(r.amounts.due), (r) => r.amounts.due],
            ['Đã thu', (r) => asMoney(r.amounts.receipts), (r) => r.amounts.receipts],
            ['Đã hoàn', (r) => asMoney(r.amounts.refunds), (r) => r.amounts.refunds],
            ['Thu ròng', (r) => asMoney(r.amounts.net), (r) => r.amounts.net],
            ['Giá gốc', (r) => asMoney(r.amounts.knownCost), (r) => r.amounts.knownCost],
            ['Chi phí khác', (r) => asMoney(r.amounts.otherCost), (r) => r.amounts.otherCost],
            ['Thiếu giá gốc', (r) => r.amounts.missingCost, (r) => r.amounts.missingCost],
            ['Thiếu chi phí khác', (r) => r.amounts.missingOtherCost, (r) => r.amounts.missingOtherCost],
            ['Lợi nhuận tạm tính', (r) => profit(r.amounts.profit), (r) => r.amounts.profit],
            ['Còn phải thu', (r) => asMoney(r.amounts.outstanding), (r) => r.amounts.outstanding],
          ]} />
          <h4>Dòng tiền theo ngày giao dịch</h4>
          <p>Kể cả tiền của hồ sơ ghi danh trước kỳ; không trừ lại giá gốc. Người ghi lấy từ sổ, không dùng thay người phụ trách.</p>
          <Numbers items={[
            ['Giao dịch trong kỳ', value.cash.transactions],
            ['Thu DKHLX trong kỳ', asMoney(value.cash.receipts)],
            ['Hoàn DKHLX trong kỳ', asMoney(value.cash.refunds)],
            ['Thu ròng DKHLX trong kỳ', asMoney(value.cash.net)],
            ['Tiền ròng đối tác trong kỳ', asMoney(value.cash.partnerNet)],
          ]} />
          <CashTable title="Dòng tiền theo nhóm" rows={cashRows} dimension={dimensions[group]} />
          <CashTable title="Dòng tiền theo người ghi giao dịch" rows={value.cashByActor} dimension="Người ghi giao dịch" />
          {file && (
            <Editor title={'Xuất báo cáo ' + file.toUpperCase()} close={() => setFile(undefined)}
              done={(msg) => { setFile(undefined); notify(msg) }} inlineConfirm
              reviewLabels={{ start: 'Xem lại', heading: 'Xuất báo cáo theo bộ lọc?', apply: 'Xuất tệp' }}
              prepare={(data) => ({
                path: 'reports/revenue.' + file,
                method: 'POST',
                payload: { filter: { ...filter, from: value.from, to: value.to, bucket: value.bucket }, reason: getString(data, 'reason') },
                confirmation: 'Xuất tất cả các nhóm theo đúng kỳ, phụ trách, dịch vụ và nguồn đã áp dụng.',
                [file]: 'doanh-thu-loi-nhuan.' + file,
              })}>
              <label>Lý do xuất báo cáo<input name="reason" required maxLength={500} /></label>
            </Editor>
          )}
        </>
      ) : fallback}
    </Panel>
  )
}
