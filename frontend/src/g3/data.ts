import { useEffect, useState } from 'react'
import type { Host } from '../contract.ts'
import { RequestError } from '../contract.ts'

export type Named = { id: number; name: string }
export interface Partner extends Named {
  phone: string
  address: string
  active: boolean
  notes: string
  courses: number
  enrolled: number
  pendingHandover: number
}
export interface Course extends Named {
  service: string
  partnerId: number
  partner: string
  startAt: string
  endAt: string | null
  capacity: number
  active: boolean
  enrolled: number
}
export interface Teacher extends Named {
  specialty: string
  active: boolean
}
export interface Session {
  id: number
  courseId: number
  course: string
  title: string
  location: string
  format: string
  instructorId: number | null
  instructor: string
  startAt: string
  endAt: string
}
export interface Template extends Named {
  version: number
  service: string
  active: boolean
  available?: boolean
  isDefault?: boolean
  steps: { position: number; title: string; dueDays: number | null }[]
}
export type User = { id: string; displayName: string; role: string; disabled: boolean }
export type Page<T> = { rows: T[]; total: number; page: number; size: number }
export type Options = readonly (readonly [string | number, string])[]
export type Values = Record<string, string>
export const staff = (host: Host) => ['Admin', 'Advisor', 'Coordinator'].includes(host.role)
export const coord = (host: Host) => ['Admin', 'Coordinator'].includes(host.role)
export const admin = (host: Host) => host.role === 'Admin'
export const finance = (host: Host) => ['Admin', 'Finance'].includes(host.role)
export const pairs = (items: Named[]): Options => items.map((r) => [r.id, r.name])
export const metaList = (host: Host, name: string) =>
  Array.isArray(host.meta[name]) ? (host.meta[name] as string[]) : []
const vi: Record<string, string> = {
  InPerson: 'Trực tiếp',
  Phone: 'Điện thoại',
  Paper: 'Văn bản',
  Missing: 'Còn thiếu',
  Received: 'Đã nhận',
  Verified: 'Đã xác minh',
  Rejected: 'Từ chối',
  Expired: 'Hết hạn',
  NotApplicable: 'Không áp dụng',
  LegacyRecorded: 'Đã ghi theo V2',
  Unverified: 'Chờ xác minh',
  Superseded: 'Đã thay thế',
  Unknown: 'Chưa xác định',
  Manual: 'Nội bộ',
  Partner: 'Đối tác',
  Live: 'TikTok LIVE',
  Message: 'Tin nhắn',
  Activity: 'Công việc',
  Care: 'Chăm sóc',
  Assignment: 'Phân công',
  Planned: 'Dự kiến',
  Confirmed: 'Đã xác nhận',
  Closed: 'Đã chốt',
  Draft: 'Bản nháp',
  Published: 'Đã công bố',
  Registered: 'Đã đăng ký',
  Passed: 'Đạt',
  Failed: 'Chưa đạt',
  Absent: 'Vắng',
  Withdrawn: 'Hủy đăng ký',
  Reviewed: 'Đã đối soát',
  Issued: 'Đã cấp',
  Theory: 'Lý thuyết',
  Practice: 'Thực hành',
  Present: 'Có mặt',
  Excused: 'Vắng có phép',
  Cabin: 'Cabin',
  PracticeYard: 'Thực hành sân',
  PracticeRoad: 'Thực hành đường',
  InternalExam: 'Kiểm tra nội bộ',
  Open: 'Đang mở',
  Waiting: 'Đang chờ',
  Overdue: 'Quá hạn',
  Closing: 'Cần chốt',
  Unassigned: 'Cần phân công',
  Granted: 'Đã đồng ý',
  Revoked: 'Đã rút quyền',
  Sent: 'Đã gửi',
  Error: 'Lỗi',
}
export const label = (host: Host, value?: string | null) => (value ? (vi[value] ?? host.label(value)) : '—')
export const options = (host: Host, items: string[]): Options => items.map((x) => [x, label(host, x)])
export const money = (n?: number | null) =>
  n == null || !Number.isSafeInteger(n) ? 'Chưa xác định' : n.toLocaleString('vi-VN') + ' ₫'
export const millis = (s: string) => Date.parse(/Z$|[+-]\d\d:\d\d$/.test(s) ? s : s + 'Z')
export function local(s?: string | null) {
  return s ? new Date(millis(s) + 7 * 3600000).toISOString().slice(0, 16) : ''
}
export const now = (delta = 0) => local(new Date(Date.now() + delta).toISOString())
// A datetime-local input has minute precision; do not truncate unchanged UTC values on save.
export const iso = (s?: string, previous?: string | null) =>
  s
    ? previous && local(previous) === s
      ? /Z$|[+-]\d\d:\d\d$/.test(previous)
        ? previous
        : previous + 'Z'
      : new Date(s + '+07:00').toISOString()
    : null
export const day = (s?: string | null) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '—')
export const number = (s?: string) => (s == null || !s.trim() ? null : Number(s))
export const params = (obj: Record<string, string | number>) =>
  new URLSearchParams(
    Object.entries(obj)
      .filter(([, v]) => v !== '')
      .map(([k, v]) => [k, String(v)]),
  ).toString()
export class InputError extends Error {}
export const explain = (e: unknown) =>
  e instanceof InputError || e instanceof RequestError ? e.message : 'Mất kết nối. Vui lòng kiểm tra lại.'
export async function request<T>(
  host: Host,
  path: string,
  signal: AbortSignal,
  method: 'GET' | 'POST' | 'PUT' = 'GET',
  body?: unknown,
): Promise<T> {
  if (!/^\/[a-z][a-z0-9/-]*(\?.*)?$/i.test(path)) throw new InputError('Đường dẫn không hợp lệ.')
  signal.throwIfAborted()
  if (method !== 'GET' && !host.csrf) throw new RequestError(400)
  const r = await fetch('/api' + path, {
    method,
    signal,
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      ...(method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': host.csrf }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  signal.throwIfAborted()
  if (r.status === 401) host.expired()
  if (!r.ok) {
    if (r.status === 400 || r.status === 409) {
      const data = (await r.json().catch(() => null)) as { error?: unknown } | null
      if (typeof data?.error === 'string' && data.error.length <= 500)
        throw new InputError(
          data.error + (r.status === 409 ? ' Bản nháp vẫn còn; đối chiếu trước khi thử lại.' : ''),
        )
    }
    throw new RequestError(r.status)
  }
  const raw = await r.text()
  signal.throwIfAborted()
  return raw ? (JSON.parse(raw) as T) : (undefined as T)
}
export function useData<T>(host: Host, path: string | null, revision = 0) {
  const [retry, refetch] = useState(0)
  const key = JSON.stringify([path, revision, retry, host.userId, host.role])
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>({ key: '' })
  useEffect(() => {
    if (!path) return
    const c = new AbortController()
    request<T>(host, path, c.signal)
      .then((data) => {
        if (!c.signal.aborted) setResult({ key, data })
      })
      .catch((e) => {
        if (!c.signal.aborted) setResult({ key, error: explain(e) })
      })
    return () => c.abort()
  }, [host, path, key])
  return {
    data: result.key === key ? result.data : undefined,
    error: result.key === key ? result.error : undefined,
    reload: () => refetch((x) => x + 1),
  }
}
