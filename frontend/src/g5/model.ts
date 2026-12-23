// DTOs are intentionally scoped: no browser store of names, costs, IDs or transactions.
export interface Page<T> {
  rows: T[]
  total: number
  page: number
  size: number
}
export type Filters = Record<string, string>
export type Partner = { id: number; name: string }
export type Advisor = { id: string; displayName: string }
export interface Tariff {
  service: string
  defaultQuote: number
  baseCost: number
}
export interface Special {
  service: string
  advisorId: string
  displayName: string
  quote: number
  disabled: boolean
}
export interface Catalog {
  advisors: Advisor[]
  services: Tariff[]
  quotes: Special[]
}
export interface LedgerRow {
  id: number
  kind: string
  recipient: string
  method: string
  amount: number
  reference: string
  paidAt: string
  notes: string
  examAttemptId: number | null
}
export interface Exam {
  id: number
  attemptNo: number
  title: string
  feeAgreed: number
  paid: number
}
export interface PlanLine {
  number: number
  amount: number
  dueOn: string
  paid: number
  remaining: number
}
export interface Deal {
  procedure: string
  licenseClass: string
  fromClass: string
  medical: string
  revenueBasis: string
  quotedPrice: number
  serviceCost: number | null
  medicalFee: number
  medicalCost: number | null
  lookupFee: number
  lookupCost: number | null
  correctionFee: number
  correctionCost: number | null
  total: number
  cost: number | null
}
export interface Account {
  id: number
  name: string
  service: string
  serviceLabel: string
  status: string
  partner: string | null
  partnerId: number | null
  tuitionAgreed: number
  referralAgreed: number
  adjustedTotal: number
  version: string
  locked: boolean
  margin: number | null
  baseCostAgreed: number | null
  tuitionDueOn: string | null
  deal: Deal | null
  allowsInstallments: boolean
  requiresFullPaymentForProcessing: boolean
  pendingQuote: boolean
  installments: PlanLine[]
  examFees: Exam[]
  payments: LedgerRow[]
}
interface Balances {
  tuitionPaid: number
  tuitionRemaining: number
  referralPaid: number
  referralRemaining: number
  overpaid: number
  overdueAmount: number
  margin: number | null
}
export interface Learner extends Balances {
  id: number
  name: string
  serviceLabel: string
  status: string
  employee: string
  partner: string | null
  adjustedTotal: number
  pendingQuote: boolean
  scheduleNeedsReview: boolean
  installmentsRemaining: number | null
  finalDue: string | null
  nextDue: string | null
  overdueDays: number
  tuitionDkhlx: number
  tuitionPartner: number
}
export interface Overview extends Page<Learner> {
  totals: Balances & { scheduleReviewCount: number; overdueCount: number; priced: number; unpriced: number }
  byEmployee: {
    employee: string
    priced: number
    count: number
    margin: number | null
    outstanding: number
  }[]
}
export const methods: Record<string, string> = {
  Cash: 'Tiền mặt',
  Bank: 'Ngân hàng',
  Unclassified: 'Chưa phân loại',
}
export const bases: Record<string, string> = {
  Unconfirmed: 'Chưa xác định',
  Service: 'Trung tâm cung cấp dịch vụ',
  Referral: 'Thu hộ · hưởng phí giới thiệu',
}
export const kinds: Record<string, string> = {
  TuitionReceipt: 'Thu học phí',
  TuitionRefund: 'Hoàn học phí',
  ReferralReceipt: 'Thu phí giới thiệu',
  ReferralRefund: 'Hoàn phí giới thiệu',
  ExamReceipt: 'Thu phí thi lại',
  ExamRefund: 'Hoàn phí thi lại',
}
export function asMoney(n: number | null | undefined) {
  if (n == null) return 'Chưa xác định'
  return Number.isSafeInteger(n) ? n.toLocaleString('vi-VN') + ' ₫' : 'Cần đối chiếu sổ gốc'
}
export const day = (str: string | null | undefined) => (str ? str.split('-').reverse().join('/') : '—')
export function vnTime(ms = Date.now()) {
  return new Date(ms + 7 * 3600000).toISOString().slice(0, 16)
}
export const today = () => vnTime().slice(0, 10)
export function instant(date: string, nextDay = false) {
  return date ? new Date(Date.parse(date + 'T00:00:00+07:00') + (nextDay ? 86400000 : 0)).toISOString() : ''
}
export function getString(data: FormData, name: string) {
  return String(data.get(name) ?? '').trim()
}
export function numberValue(raw: string, min = 0, max = 1_000_000_000_000) {
  const value = Number(raw)
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max)
    throw new Error(
      'Chỉ nhập số nguyên từ ' + min.toLocaleString('vi-VN') + ' đến ' + max.toLocaleString('vi-VN') + '.',
    )
  return value
}
export function optional(data: FormData, name: string, id = false) {
  const v = getString(data, name)
  return v ? numberValue(v, id ? 1 : 0, id ? 2147483647 : undefined) : null
}
export const funds = (data: FormData, name: string, min = 0) => numberValue(getString(data, name), min)
export function sumLedger(rows: LedgerRow[], prefix: string) {
  return rows.reduce(
    (v, p) => v + (p.kind === prefix + 'Receipt' ? p.amount : p.kind === prefix + 'Refund' ? -p.amount : 0),
    0,
  )
}
export function buildPayment(
  data: FormData,
  enrollmentId: number,
  examAttemptId: number | null,
  operationId: string,
) {
  const kind = getString(data, 'kind')
  const paidAt = new Date(getString(data, 'paidAt') + ':00+07:00')
  const reference = getString(data, 'reference')
  if (!reference) throw new Error('Cần mã chứng từ để đối chiếu giao dịch.')
  if (!Number.isFinite(paidAt.getTime())) throw new Error('Kiểm tra ngày và giờ giao dịch.')
  return {
    enrollmentId,
    examAttemptId,
    operationId,
    kind,
    paidAt: paidAt.toISOString(),
    reference,
    recipient: kind.startsWith('Tuition') ? getString(data, 'recipient') : 'DKHLX',
    amount: funds(data, 'amount', 1),
    method: getString(data, 'method'),
    notes: getString(data, 'notes'),
  }
}
export function schedule(data: FormData, total: number) {
  const amounts = data.getAll('amount')
  const lines = data
    .getAll('dueOn')
    .map((d, i) => ({ dueOn: String(d), amount: numberValue(String(amounts[i]), 1) }))
  if (lines.length > 24 || lines.length !== amounts.length)
    throw new Error('Tối đa 24 đợt và cần đủ số tiền.')
  if (lines.some((l, i) => !l.dueOn || l.dueOn <= (lines[i - 1]?.dueOn ?? '')))
    throw new Error('Ngày đến hạn phải tăng dần.')
  if (lines.length && lines.reduce((s, l) => s + l.amount, 0) !== total)
    throw new Error('Tổng các đợt chưa khớp khoản phải thu sau điều chỉnh.')
  return lines
}
export function quote(data: FormData, x: Account) {
  const lost = x.service === 'Cấp mất GPLX',
    paper = x.service === 'Cấp đổi GPLX' || lost,
    upgrade = x.service === 'Nâng hạng'
  const lookup = paper && data.has('lookup'),
    correction = paper && data.has('correction'),
    medical = getString(data, 'medical')
  const procedure = lost ? (x.deal?.procedure === 'Lost' ? 'Lost' : 'Standard') : paper ? getString(data, 'procedure') : upgrade ? 'Upgrade' : 'Standard'
  return {
    version: x.version,
    referralAgreed: x.locked ? x.referralAgreed : funds(data, 'referralAgreed'),
    tuitionDueOn: getString(data, 'tuitionDueOn') || null,
    reasonRef: getString(data, 'reasonRef') || null,
    deal: {
      procedure,
      licenseClass: procedure !== 'Standard' ? getString(data, 'licenseClass') : null,
      fromClass: upgrade ? getString(data, 'fromClass') : null,
      medical,
      lookup,
      correction,
      quotedPrice: funds(data, 'quotedPrice'),
      serviceCost: optional(data, 'serviceCost'),
      medicalCost: medical === 'Center' ? optional(data, 'medicalCost') : null,
      lookupCost: lookup ? optional(data, 'lookupCost') : null,
      correctionCost: correction ? optional(data, 'correctionCost') : null,
      revenueBasis: getString(data, 'revenueBasis'),
      useGeneralPrice: false,
      useCatalogCost: false,
      expectedGeneralQuote: null,
    },
  }
}
export function params(filters: Filters, page?: number) {
  const q = new URLSearchParams(Object.entries(filters).filter(([, value]) => !!value))
  if (page) q.set('page', String(page))
  return q.size ? '?' + q.toString() : ''
}
export function cohortDates(ms = Date.now()) {
  const from = vnTime(ms).slice(0, 7) + '-01',
    to = vnTime(ms + 86400000).slice(0, 10)
  return { from, to }
}
