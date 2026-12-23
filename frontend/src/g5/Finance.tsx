import { useState } from 'react'
import {
  asMoney as vnd,
  day,
  getString,
  kinds,
  methods,
  optional,
  params,
  sumLedger,
  bases,
  type Account,
  type Exam,
  type Filters,
  type LedgerRow,
  type Overview,
  type Partner,
} from './model.ts'
import {
  Dates,
  Editor,
  Filter,
  Numbers,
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
import { Agreement, Payment, Schedule } from './Forms.tsx'

function ExportLedger({
  partners,
  partnerId,
  ...events
}: Actions & { partners: Partner[]; partnerId?: string }) {
  return (
    <Editor
      title="Xuất sổ giao dịch CSV"
      {...events}
      prepare={(data) => {
        const reason = getString(data, 'reason'),
          from = getString(data, 'from') || null,
          to = getString(data, 'to') || null
        if (!reason) throw new Error('Nhập lý do xuất dữ liệu.')
        if (from && to && from > to) throw new Error('Ngày kết thúc không được trước ngày bắt đầu.')
        const partnerId = optional(data, 'partnerId', true)
        const partner = partners.find((p) => p.id === partnerId)?.name ?? 'tất cả đối tác'
        return {
          path: 'finance/payments.csv',
          method: 'POST',
          csv: 'payments.csv',
          payload: { reason, from, to, partnerId },
          confirmation:
            'Xuất sổ giao dịch: ' +
            partner +
            ' · từ ' +
            (from ? day(from) : 'đầu sổ') +
            ' đến ' +
            (to ? day(to) : 'cuối sổ') +
            '?',
        }
      }}
    >
      <p>
        Chỉ lọc theo ngày giao dịch (giờ Việt Nam) và đối tác. Không theo tên hay ngày ghi danh. Lý do và tài
        khoản xuất được lưu trong nhật ký.
      </p>
      <Partners rows={partners} value={partnerId} />
      <Dates filters={{}} />
      <label className="g5-full">
        Lý do xuất dữ liệu
        <textarea required maxLength={500} name="reason" />
      </label>
    </Editor>
  )
}

export function FinanceList({ notify }: { notify: Finish }) {
  const host = useHost()
  const [filter, setFilter] = useState<Filters>({})
  const [page, setPage] = useState(1)
  const [csv, setCsv] = useState(false)
  const partners = useRead<Partner[]>('finance/partners')
  const { value: data, fallback } = useRead<Overview>('finance' + params(filter, page))
  const apply = (f: Filters) => {
    setPage(1)
    setFilter(f)
  }
  const open = ({ id }: { id: number }) => host.go('finance/' + id)
  const t = data?.totals
  return (
    <>
      <Panel title="Tìm hồ sơ theo ngày ghi danh">
        {partners.value ? (
          <Filter key={params(filter)} apply={apply} reset={() => apply({})}>
            <label>
              Tên học viên hoặc dịch vụ
              <input type="search" name="q" defaultValue={filter.q} />
            </label>
            <Partners rows={partners.value} value={filter.partnerId} />
            <Dates filters={filter} />
            <label>
              Sắp xếp toàn bộ
              <select name="sort" defaultValue={filter.sort ?? 'newest'}>
                <option value="newest">Mới nhất</option>
                <option value="oldest">Cũ nhất</option>
                <option value="name">Tên A–Z</option>
                <option value="debt">Công nợ cao</option>
                <option value="overdue">Quá hạn cao</option>
              </select>
            </label>
          </Filter>
        ) : (
          partners.fallback
        )}
        <div className="g5-row">
          <button type="button" onClick={() => host.go('reconciliation')}>
            Đối soát theo ngày
          </button>
          <button type="button" disabled={!partners.value} onClick={() => setCsv(true)}>
            Xuất sổ giao dịch CSV
          </button>
        </div>
      </Panel>
      {csv && partners.value && (
        <ExportLedger
          partners={partners.value}
          partnerId={filter.partnerId}
          close={() => setCsv(false)}
          done={(msg) => {
            setCsv(false)
            notify(msg)
          }}
        />
      )}
      {!data || !t ? (
        fallback
      ) : (
        <>
          <Panel title={'Số dư hiện tại · ' + data.total + ' hồ sơ trong bộ lọc'}>
            <Numbers
              items={[
                ['Học phí đã thu ròng', vnd(t.tuitionPaid)],
                ['Học phí còn lại', vnd(t.tuitionRemaining)],
                ['Giới thiệu đã thu ròng', vnd(t.referralPaid)],
                ['Giới thiệu còn lại', vnd(t.referralRemaining)],
                ['Quá hạn · ' + t.overdueCount + ' hồ sơ', vnd(t.overdueAmount)],
              ]}
            />
            {!!t.scheduleReviewCount && (
              <p className="g5-warn">{t.scheduleReviewCount} lịch đóng tiền lệch tổng, chưa tính quá hạn.</p>
            )}
            {!!t.overpaid && (
              <p className="g5-warn">Thu thừa: {vnd(t.overpaid)}. Không bù vào nợ hồ sơ khác.</p>
            )}
            <Table
              title="Học phí và đối soát"
              rows={data.rows}
              open={open}
              columns={[
                [
                  'Học viên',
                  (r) => (
                    <button type="button" className="ghost" onClick={() => open(r)}>
                      {r.name} · #{r.id}
                    </button>
                  ),
                  (r) => r.name,
                ],
                ['Dịch vụ / hạng bằng', (r) => r.serviceLabel, (r) => r.serviceLabel],
                ['Nhân viên', (r) => r.employee, (r) => r.employee],
                ['Đối tác', (r) => r.partner, (r) => r.partner],
                [
                  'Phải thu',
                  (r) =>
                    r.status === 'Cancelled'
                      ? 'Đã hủy'
                      : r.pendingQuote
                        ? 'Chờ chốt phí'
                        : vnd(r.adjustedTotal),
                  (r) => r.adjustedTotal,
                ],
                ['Đã thu', (r) => vnd(r.tuitionPaid), (r) => r.tuitionPaid],
                [
                  'Còn lại',
                  (r) =>
                    r.status === 'Cancelled'
                      ? 'Đã hủy'
                      : r.pendingQuote
                        ? 'Chờ chốt phí'
                        : r.overpaid
                          ? 'Thừa ' + vnd(r.overpaid)
                          : vnd(r.tuitionRemaining),
                  (r) => r.tuitionRemaining,
                ],
                [
                  'Đợt còn lại',
                  (r) =>
                    r.status === 'Cancelled' || r.pendingQuote
                      ? '—'
                      : r.scheduleNeedsReview
                        ? 'Rà soát lịch'
                        : (r.installmentsRemaining ?? (r.tuitionRemaining ? 'Chưa lập' : 'Đã đủ')),
                ],
                ['Hạn cuối', (r) => day(r.finalDue), (r) => r.finalDue],
                ['Đợt đến hạn kế tiếp', (r) => day(r.nextDue), (r) => r.nextDue],
                ['Nợ quá hạn', (r) => vnd(r.overdueAmount), (r) => r.overdueAmount],
                ['Tuổi nợ', (r) => (r.overdueDays ? r.overdueDays + ' ngày' : '—'), (r) => r.overdueDays],
                ['Thu DKHLX', (r) => vnd(r.tuitionDkhlx), (r) => r.tuitionDkhlx],
                ['Thu đối tác', (r) => vnd(r.tuitionPartner), (r) => r.tuitionPartner],
                ['Phí giới thiệu còn', (r) => vnd(r.referralRemaining), (r) => r.referralRemaining],
              ]}
            />
            <Pager page={data} set={setPage} />
          </Panel>
          {host.meta.studentFinance === true && data.byEmployee && (
            <Panel title="Lãi gộp dự kiến">
              <Numbers
                items={[
                  ['Dự kiến theo bộ lọc', vnd(t.margin)],
                  ['Đủ dữ liệu', t.priced],
                  ['Chưa tính', t.unpriced],
                ]}
              />
              <p>
                Theo phụ trách lúc ghi danh, không tính hồ sơ hủy. Giá sau điều chỉnh hoặc phí giới thiệu trừ
                giá vốn. Không phải tiền thực thu hay lãi ròng.
              </p>
              <Table
                title="Theo nhân viên"
                rows={data.byEmployee}
                columns={[
                  ['Nhân viên', (r) => r.employee, (r) => r.employee],
                  ['Đủ dữ liệu', (r) => r.priced + '/' + r.count],
                  ['Lãi gộp dự kiến', (r) => vnd(r.margin), (r) => r.margin],
                  ['Còn phải thu', (r) => vnd(r.outstanding), (r) => r.outstanding],
                ]}
              />
            </Panel>
          )}
        </>
      )}
    </>
  )
}

function Receipt({ x, p, close }: { x: Account; p: LedgerRow; close: () => void }) {
  const host = useHost()
  return (
    <Popup title="Biên nhận nội bộ" close={close} receipt>
      <article>
        <h3>Biên nhận DKHLX-{String(p.id).padStart(8, '0')}</h3>
        <Numbers
          items={[
            ['Học viên', x.name],
            ['Mã hồ sơ', '#' + x.id],
            ['Nội dung', kinds[p.kind] ?? p.kind],
            ['Số tiền', vnd(p.amount)],
            ['Ngày giao dịch', host.date(p.paidAt)],
            ['Nhận tại', host.label(p.recipient)],
            ['Phương thức', methods[p.method]],
            ['Tham chiếu', p.reference],
          ]}
        />
        <p>Biên nhận theo sổ giao dịch nội bộ, không thay thế hóa đơn.</p>
      </article>
      <button type="button" className="primary" onClick={() => window.print()}>
        In biên nhận
      </button>
    </Popup>
  )
}

function Breakdown({ x }: { x: Account }) {
  const d = x.deal
  if (!d || d.medical === 'Pending')
    return (
      <p className="g5-warn">
        {d ? 'Chờ xác nhận giá và nơi khám.' : 'Chưa tách chi phí. Không tự cộng phí vào hồ sơ cũ.'}
      </p>
    )
  const parts = [
    { name: 'Giá chốt dịch vụ', amount: d.quotedPrice, cost: d.serviceCost },
    {
      name:
        d.medical === 'Self'
          ? 'Tự khám'
          : d.medical === 'Center'
            ? 'Khám tại trung tâm'
            : 'Chưa chọn nơi khám',
      amount: d.medicalFee,
      cost: d.medicalCost,
    },
  ]
  if (d.lookupFee) parts.push({ name: 'Tra cứu', amount: d.lookupFee, cost: d.lookupCost })
  if (d.correctionFee)
    parts.push({ name: 'Cập nhật thông tin', amount: d.correctionFee, cost: d.correctionCost })
  return (
    <Panel title="Chi tiết giá và chi phí">
      <Table
        title="Giá và chi phí"
        rows={parts}
        columns={[
          ['Hạng mục', (r) => r.name],
          ['Phải thu', (r) => vnd(r.amount)],
          ['Giá vốn', (r) => vnd(r.cost)],
        ]}
      />
      <Numbers
        items={[
          ['Tổng thỏa thuận', vnd(d.total)],
          ['Giá vốn', vnd(d.cost)],
          ['Điều chỉnh ngoài giá chốt', vnd(x.adjustedTotal - d.total)],
          ['Lãi gộp dự kiến', x.status === 'Cancelled' ? '—' : vnd(x.margin)],
        ]}
      />
      <small>Căn cứ: {bases[d.revenueBasis]}</small>
    </Panel>
  )
}

type Dialog =
  | { type: 'agreement' | 'plan' }
  | { type: 'payment'; exam?: Exam }
  | { type: 'receipt'; row: LedgerRow }
export function FinanceDetail({ id, notify }: { id: string; notify: Finish }) {
  const host = useHost()
  const { value: x, fallback, reload } = useRead<Account>('finance/' + id)
  const [dialog, set] = useState<Dialog>()
  const events: Actions = {
    close: () => set(undefined),
    done: (msg) => {
      set(undefined)
      notify(msg)
      reload()
    },
  }
  if (!x) return fallback
  if (String(x.id) !== id) return <p role="alert">Mã hồ sơ trả về không khớp. Không thể tiếp tục.</p>
  const cancelled = x.status === 'Cancelled',
    pending = x.pendingQuote || x.deal?.medical === 'Pending'
  const tuition = sumLedger(x.payments, 'Tuition'),
    referral = sumLedger(x.payments, 'Referral'),
    due = x.adjustedTotal
  const open = x.installments.filter((i) => i.remaining > 0)
  const mismatch = !!x.installments.length && x.installments.reduce((sum, l) => sum + l.amount, 0) !== due
  const ready = !cancelled && !pending && !mismatch
  const view = (row: LedgerRow) => set({ type: 'receipt', row })
  return (
    <>
      <Panel title={x.name + ' · HV #' + x.id}>
        <p>
          {x.serviceLabel} · {x.partner || 'Chưa có đối tác'} · {host.label(x.status)}
        </p>
        <div className="g5-row">
          <button type="button" onClick={() => host.go('finance')}>
            Danh sách tài chính
          </button>
          {host.role === 'Admin' && (
            <button type="button" onClick={() => host.go('students/' + id)}>
              Hồ sơ học viên
            </button>
          )}
          {!cancelled && (
            <button type="button" onClick={() => set({ type: 'agreement' })}>
              Thỏa thuận phí
            </button>
          )}
          {!pending && (
            <button type="button" className="primary" onClick={() => set({ type: 'payment' })}>
              {cancelled ? 'Hoàn tiền' : '+ Giao dịch'}
            </button>
          )}
        </div>
        {cancelled && <p className="g5-warn">Đã hủy. Chỉ đối soát và hoàn trong số đã thu ròng.</p>}
        <Numbers
          items={[
            ['Phải thu sau điều chỉnh', cancelled ? 'Đã hủy' : pending ? 'Chờ chốt phí' : vnd(due)],
            ['Học phí thu ròng', vnd(tuition)],
            [
              !cancelled && due < tuition ? 'Thu thừa' : 'Còn phải thu',
              pending ? '—' : vnd(cancelled ? 0 : Math.abs(due - tuition)),
            ],
            ['Hạn chung', cancelled ? '—' : day(x.tuitionDueOn)],
            ['Phí giới thiệu', vnd(x.referralAgreed)],
            ['Giới thiệu thu ròng', vnd(referral)],
            ['Giới thiệu còn lại', vnd(cancelled ? 0 : x.referralAgreed - referral)],
          ]}
        />
      </Panel>
      {host.meta.studentFinance === true && <Breakdown x={x} />}
      <Panel title={x.allowsInstallments ? 'Các đợt học phí' : 'Thanh toán học phí'}>
        {!x.allowsInstallments && <p>Không chia đợt. Thu đủ số tiền còn lại trong một lần.
          {x.installments.length > 0 ? ' Lịch cũ chỉ để đối chiếu, không thể chỉnh hoặc thay thế.' : ''}</p>}
        <Numbers
          items={[
            [
              'Đợt còn lại',
              !ready
                ? '—'
                : x.installments.length
                  ? open.length + '/' + x.installments.length
                  : tuition >= due
                    ? 'Đã đủ'
                    : !x.allowsInstallments
                      ? 'Thu một lần'
                      : x.tuitionDueOn
                        ? '1/1'
                        : 'Chưa lập',
            ],
            [
              'Hạn kế tiếp',
              ready && tuition < due ? day(x.installments.length ? open[0]?.dueOn : x.tuitionDueOn) : '—',
            ],
            ['Hạn cuối', ready ? day(x.installments.at(-1)?.dueOn ?? x.tuitionDueOn) : '—'],
          ]}
        />
        {ready && due > 0 && (
          <progress aria-label="Tiến độ đóng học phí" value={Math.min(tuition, due)} max={due} />
        )}
        {!cancelled && mismatch && (
          <p className="g5-warn">Lịch cũ khác tổng phải thu. {x.allowsInstallments
            ? 'Đặt lại lịch trước khi theo dõi quá hạn.' : 'Đối chiếu số còn phải thu ở trên; không chỉnh lịch cũ.'}</p>
        )}
        {x.allowsInstallments && !cancelled && !pending && (due > 0 || !!x.installments.length) && (
          <button type="button" onClick={() => set({ type: 'plan' })}>
            Đặt kế hoạch đóng tiền
          </button>
        )}
        {(ready || !x.allowsInstallments) && !!x.installments.length && (
          <Table
            title="Các đợt học phí"
            rows={x.installments}
            columns={[
              ['Đợt', (r) => r.number],
              ['Hạn đóng', (r) => day(r.dueOn)],
              ['Phải đóng', (r) => vnd(r.amount)],
              ['Đã phân bổ', (r) => vnd(r.paid)],
              ['Còn lại', (r) => vnd(r.remaining)],
            ]}
          />
        )}
      </Panel>
      <Panel title="Phí thi lại">
        <Table
          title="Phí thi lại"
          rows={x.examFees}
          columns={[
            ['Lượt', (r) => r.attemptNo],
            ['Đợt thi', (r) => r.title],
            ['Phải thu', (r) => vnd(r.feeAgreed)],
            ['Đã thu ròng', (r) => vnd(r.paid)],
            ['Còn lại', (r) => vnd(r.feeAgreed - r.paid)],
            [
              'Thao tác',
              (r) => (
                <button type="button" onClick={() => set({ type: 'payment', exam: r })}>
                  {cancelled ? 'Hoàn' : 'Thu / hoàn'}
                </button>
              ),
            ],
          ]}
        />
      </Panel>
      <Panel title="Sổ giao dịch">
        <p>Không sửa hoặc xóa giao dịch đã ghi. Nếu có sai lệch, đối chiếu mã chứng từ và dùng luồng
          thu/hoàn hiện có khi có căn cứ và đúng quyền.</p>
        <Table
          title="Sổ giao dịch"
          rows={x.payments}
          open={view}
          columns={[
            ['Mã', (p) => '#' + p.id, (p) => p.id],
            ['Loại', (p) => kinds[p.kind] ?? p.kind, (p) => p.kind],
            ['Bên nhận', (p) => host.label(p.recipient), (p) => p.recipient],
            ['Phương thức', (p) => methods[p.method] ?? p.method, (p) => p.method],
            ['Số tiền', (p) => vnd(p.amount), (p) => p.amount],
            ['Ngày giao dịch', (p) => host.date(p.paidAt), (p) => p.paidAt],
            ['Mã chứng từ', (p) => p.reference, (p) => p.reference],
            ['Ghi chú', (p) => p.notes || '—'],
            [
              'Thao tác',
              (p) => (
                <button type="button" onClick={() => view(p)}>
                  Biên nhận
                </button>
              ),
            ],
          ]}
        />
      </Panel>
      {dialog?.type === 'agreement' && <Agreement x={x} {...events} />}
      {dialog?.type === 'plan' && <Schedule x={x} {...events} />}
      {dialog?.type === 'payment' && <Payment x={x} exam={dialog.exam} {...events} />}
      {dialog?.type === 'receipt' && <Receipt x={x} p={dialog.row} close={events.close} />}
    </>
  )
}
