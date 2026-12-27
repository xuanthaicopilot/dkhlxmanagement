export interface LeadSummary {
  id: number
  name: string
  status: string
  phone: string
  service: string
  source: string
  grade: string
  score: number
  followUpAt: string | null
}
interface Activity {
  id: number
  title: string
  done: boolean
  dueAt: string | null
}
export type ArchiveBlock = { code: string; message: string }

export interface Lead extends Omit<LeadSummary, 'name' | 'phone'> {
  contact: { id: number; name: string; phone: string; email: string; area: string; consentAt: string | null }
  campaign?: string
  canArchive?: boolean
  archiveBlock?: ArchiveBlock | null
  notes: string
  ownerId: string | null
  ownerName: string | null
  version: string
  lostReason: string
  referralSource: string
  nextLinkedFollowUpAt: string | null
  activities: Activity[]
}
export interface Page {
  rows: LeadSummary[]
  stageTotals?: {status:string;count:number}[]
  page: number
  size: number
  total: number
}
export interface Query {
  q: string
  status: string
  page: number
  filters: Record<string, string>
}
export interface Host {
  unified?: boolean
  role: string
  userId: string
  me: Record<string, unknown>
  meta: Record<string, unknown>
  modules: string[]
  menu: string[]
  guide?: { initial: string; groups: [string, string[]][]; topics: unknown[] }
  go: (path: string) => void
  id: number | null
  csrf: string
  states: string[]
  services: string[]
  query: Query
  label: (value: string) => string
  date: (value: string | null) => string
  remember: (query: Query) => void
  open: (id: number) => void
  list: () => void
  legacy: () => void
  expired: () => void
  guard: (value: 'clean' | 'writing' | 'dirty') => void
}

export const sortOptions = {
  '': 'Mới nhất',
  oldest: 'Cũ nhất',
  name: 'Tên A–Z',
  score: 'Điểm cao trước',
  followup: 'Hẹn sớm trước',
} as const

export function queryString(query: Query) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query.filters)) {
    if (value && (key !== 'sort' || Object.hasOwn(sortOptions, value))) params.set(key, value)
  }
  params.set('q', query.q)
  params.set('status', query.status)
  params.set('page', String(query.page))
  params.set('size', '30')
  return params.toString()
}

export function noteBody(lead: Lead, draft: string) {
  if (!lead.version || lead.status === 'Converted' || !draft.trim()) return null
  // PUT normalizes Lost and other states; do not silently alter legacy inconsistent data.
  if (lead.status === 'Lost' ? !lead.lostReason?.trim() || lead.followUpAt : lead.lostReason) return null
  const { status, service, source, ownerId, followUpAt, version, referralSource, lostReason } = lead
  const notes = (lead.notes ? `${lead.notes}\n` : '') + draft.trim()
  if (notes.length > 3000) return null
  return { status, service, source, notes, ownerId, followUpAt, version, referralSource, lostReason }
}

export class RequestError extends Error {
  status: number
  constructor(status: number) {
    const messages: Record<number, string> = {
      400: 'Dữ liệu không hợp lệ hoặc phiên đã đổi. Vui lòng kiểm tra lại.',
      401: 'Phiên đăng nhập đã hết hạn.',
      403: 'Không tìm thấy hồ sơ hoặc anh/chị không có quyền truy cập.',
      404: 'Không tìm thấy hồ sơ hoặc anh/chị không có quyền truy cập.',
      409: 'Hồ sơ đã thay đổi. Bản nháp vẫn còn. Hãy tải bản mới để đối chiếu.',
      429: 'Thao tác quá nhanh. Vui lòng đợi trước khi thử lại.',
    }
    super(messages[status] ?? 'Không thể xác nhận kết quả từ máy chủ.')
    this.status = status
  }
}

// Only the two established lead endpoints. Never retry writes, follow redirects or persist records.
export function client(host: Host, signal: AbortSignal) {
  async function request<T>(path: string, payload?: NonNullable<ReturnType<typeof noteBody>>): Promise<T> {
    if (payload && !host.csrf) throw new RequestError(400)
    const response = await fetch(`/api/leads${path}`, {
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      method: payload ? 'PUT' : 'GET',
      headers: {
        Accept: 'application/json',
        ...(payload ? { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': host.csrf } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
    })
    signal.throwIfAborted()
    if (response.status === 401) host.expired()
    if (!response.ok) throw new RequestError(response.status)
    if (payload) return undefined as T
    const data: T = await response.json()
    signal.throwIfAborted()
    return data
  }
  return {
    page: (query: Query) => request<Page>(`?${queryString(query)}`),
    detail: (id: number) => request<Lead>(`/${id}`),
    save: (id: number, body: NonNullable<ReturnType<typeof noteBody>>) => request<void>(`/${id}`, body),
  }
}

export const failure = (error: unknown) => (error instanceof RequestError ? error : new RequestError(0))
