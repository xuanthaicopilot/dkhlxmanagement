import { confirmDialog } from '../confirmation.ts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Host } from '../contract.ts'
import { RequestError } from '../contract.ts'

export type Props = { host: Host; route: string; id: string }
export type Page<T> = { rows: T[]; total: number; page: number; size: number }
export type Option = readonly [string, string]

export function search(fields: Record<string, string | number>) {
  const q = new URLSearchParams()
  for (const [key, value] of Object.entries(fields)) if (value !== '') q.set(key, String(value))
  return '?' + q.toString()
}

const safeError = (error: unknown) => (error instanceof Error ? error.message : 'Không thể tải dữ liệu.')
class KnownFailure extends Error {}
class Uncertain extends Error {
  constructor() {
    super('Chưa xác nhận được kết quả. Đối chiếu trên hệ thống trước khi gửi lại.')
  }
}

async function api<T>(
  host: Host,
  signal: AbortSignal,
  path: string,
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const writing = method !== 'GET'
  if (writing && !host.csrf) throw new KnownFailure('Phiên làm việc đã thay đổi. Hãy đăng nhập lại.')
  const csv = path.endsWith('.csv')
  try {
    const response = await fetch('/api' + path, {
      signal,
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      headers: {
        Accept: csv ? 'text/csv' : 'application/json',
        ...(writing ? { 'X-CSRF-TOKEN': host.csrf, 'Content-Type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    signal.throwIfAborted()
    if (!response.ok) {
      const code = response.status
      if (code === 401) host.expired()
      if (code >= 500 || code === 408) throw new Uncertain()
      if ([400, 409].includes(code)) {
        const reply = await response.json().catch(() => null)
        if (typeof reply?.error === 'string') throw new KnownFailure(reply.error)
      }
      throw new KnownFailure(new RequestError(code).message)
    }
    if (csv) {
      if (!response.headers.get('content-type')?.startsWith('text/csv')) throw new Uncertain()
      return (await response.blob()) as T
    }
    const text = await response.text()
    return (text ? JSON.parse(text) : null) as T
  } catch (error) {
    if (error instanceof KnownFailure) throw error
    if (writing) throw new Uncertain()
    throw new KnownFailure('Không tải được dữ liệu. Kiểm tra kết nối rồi thử lại.')
  }
}

// A changed query hides previous records immediately, even before effect cleanup.
export function useRead<T>(host: Host, path: string) {
  const [revision, set] = useState(0)
  const [result, finish] = useState<{ key: string; data?: T; error?: string }>()
  const key = revision + ':' + path
  useEffect(() => {
    const control = new AbortController()
    if (path)
      api<T>(host, control.signal, path).then(
        (data) => {
          if (!control.signal.aborted) finish({ key, data })
        },
        (error) => {
          if (!control.signal.aborted) finish({ key, error: safeError(error) })
        },
      )
    return () => control.abort()
  }, [path, host, key])
  const current = result?.key === key ? result : undefined
  const refresh = () => set((x) => x + 1)
  const pending = current?.error ? (
    <aside role="alert">
      {current.error}{' '}
      <button type="button" onClick={refresh}>
        Thử tải lại
      </button>
    </aside>
  ) : (
    <p role="status">Đang tải…</p>
  )
  return { data: current?.data, pending, refresh }
}

// A synchronous lock covers double-clicks. Neither the network nor this hook retries.
export function useAction(host: Host) {
  const running = useRef<AbortController | null>(null)
  const changed = useRef(false)
  const uncertain = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, show] = useState('')
  const [message, tell] = useState('')
  useEffect(
    () => () => {
      running.current?.abort()
    },
    [],
  )
  function dirty(value = true) {
    changed.current = value
    if (!running.current) host.guard(value ? 'dirty' : 'clean')
  }
  function clear() {
    if (!uncertain.current) show('')
    tell('')
  }
  async function discard() {
    if (running.current || (changed.current && !await confirmDialog('Bỏ các thay đổi chưa lưu?'))) return false
    dirty(false)
    clear()
    return true
  }
  async function run<T>(
    path: string,
    method: 'POST' | 'PUT',
    body: unknown,
    success: (reply: T) => void,
    preview = false,
  ) {
    if (running.current || uncertain.current) return
    const control = new AbortController()
    running.current = control
    setBusy(true)
    clear()
    host.guard('writing')
    try {
      const reply = await api<T>(host, control.signal, path, method, body)
      if (control.signal.aborted) return
      dirty(false)
      success(reply)
    } catch (e) {
      if (!control.signal.aborted) {
        if (e instanceof Uncertain && !preview) uncertain.current = true
        show(safeError(e))
      }
    } finally {
      if (!control.signal.aborted) {
        running.current = null
        setBusy(false)
        host.guard(changed.current ? 'dirty' : 'clean')
      }
    }
  }
  const feedback = error ? (
    <aside role="alert">
      {error}
      {uncertain.current && <p>Không tự động thử lại. Hãy tải lại trang để kiểm tra.</p>}
    </aside>
  ) : busy ? (
    <p role="status">Đang xử lý…</p>
  ) : message ? (
    <aside role="status">{message}</aside>
  ) : null
  return { run, busy, locked: busy || uncertain.current, dirty, discard, clear, tell, show, feedback }
}
export function Pager({ page, change }: { page: Page<unknown>; change: (n: number) => void }) {
  const last = Math.max(1, Math.ceil(page.total / page.size))
  return (
    <div className="g6-bar">
      <span>
        {page.total} kết quả · Trang {page.page}/{last}
      </span>
      <button type="button" disabled={page.page <= 1} onClick={() => change(page.page - 1)}>
        Trang trước
      </button>
      <button type="button" disabled={page.page >= last} onClick={() => change(page.page + 1)}>
        Trang sau
      </button>
    </div>
  )
}

export function Options({ items, blank }: { items: readonly Option[]; blank?: string }) {
  return (
    <>
      {blank && <option value="">{blank}</option>}
      {items.map(([key, value]) => (
        <option key={key} value={key}>
          {value}
        </option>
      ))}
    </>
  )
}

const fold = (s: string) =>
  s.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
type Cell<T> = readonly [string, (row: T) => ReactNode, ((row: T) => string | number | null | undefined)?]
type Layout = { order: number[]; hidden: string[]; compact: boolean }
function layout(key: string, titles: string[]): Layout {
  const fallback = { order: titles.map((_, n) => n), hidden: [], compact: false }
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Layout | null
    if (
      !saved ||
      !Array.isArray(saved.order) ||
      !Array.isArray(saved.hidden) ||
      saved.order.length !== titles.length ||
      saved.order[0] !== 0 ||
      !fallback.order.every((n) => saved.order.includes(n))
    )
      return fallback
    return {
      order: saved.order,
      hidden: titles.slice(1).filter((t) => saved.hidden.includes(t)),
      compact: saved.compact === true,
    }
  } catch {
    return fallback
  }
}
export function Grid<T>({
  caption,
  rows,
  columns,
  open,
  scope = 'danh sách',
}: {
  caption: string
  rows: T[]
  columns: Cell<T>[]
  open?: (row: T) => void
  scope?: string
}) {
  const [sort, sortBy] = useState({ index: -1, dir: 1 })
  // Captions are static names, never a record title, user identifier or current URL.
  const key = 'dkhlx.ui.g6.columns.v1.' + caption
  const [{ order, hidden, compact }, update] = useState(() =>
    layout(
      key,
      columns.map((c) => c[0]),
    ),
  )
  const [query, filter] = useState('')
  function configure(change: Partial<Layout>) {
    const next = { order, hidden, compact, ...change }
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      /* private browsers can disable storage */
    }
    update(next)
  }
  function shift(n: number, by: number) {
    const copy = order.slice()
    copy.splice(n + by, 0, ...copy.splice(n, 1))
    configure({ order: copy })
  }
  const visible = order.flatMap((index) => {
    const col = columns[index]
    return !col || hidden.includes(col[0]) ? [] : [{ title: col[0], read: col[1], by: col[2], index }]
  })
  // Read only the values explicitly projected to visible cells, never hidden response fields.
  const terms = fold(query).split(/\s+/).filter(Boolean)
  const filtered = terms.length
    ? rows.filter((row) => {
        const content = fold(
          visible
            .map(({ read, by }) => {
              const value = read(row)
              return typeof value === 'string' || typeof value === 'number' ? value : by?.(row)
            })
            .join(' '),
        )
        return terms.every((term) => content.includes(term))
      })
    : rows
  const compare = columns[sort.index]?.[2]
  const sorted = compare
    ? [...filtered].sort((a, b) => {
        const x = compare(a),
          y = compare(b)
        return (
          sort.dir *
          (typeof x === 'number' && typeof y === 'number'
            ? x - y
            : String(x ?? '').localeCompare(String(y ?? ''), 'vi', { numeric: true }))
        )
      })
    : filtered
  if (!rows.length) return <p className="g6-muted">Chưa có dữ liệu.</p>
  return (
    <>
      <div className="g6-bar g6-muted">
        <input
          type="search"
          className="g6-filter"
          aria-label={'Lọc trong bảng ' + caption}
          placeholder="Lọc trong bảng"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
        <small>
          {filtered.length}/{rows.length} dòng · Lọc và sắp xếp trên {scope}.
        </small>
        <details
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.currentTarget.open = false
              e.currentTarget.querySelector('summary')?.focus()
            }
          }}
        >
          <summary>Hiện / ẩn và sắp xếp cột</summary>
          <label>
            <input type="checkbox" checked={compact} onChange={() => configure({ compact: !compact })} />
            Dòng thu gọn
          </label>
          {order.map((i, n) => {
            const title = columns[i]![0]
            return (
              <div className="g6-bar" key={title}>
                <label>
                  <input
                    type="checkbox"
                    checked={!hidden.includes(title)}
                    disabled={i === 0}
                    onChange={() => {
                      configure({
                        hidden: hidden.includes(title)
                          ? hidden.filter((t) => t !== title)
                          : [...hidden, title],
                      })
                      if (i === sort.index) sortBy({ index: -1, dir: 1 })
                    }}
                  />
                  {title}
                </label>
                <button
                  type="button"
                  disabled={n <= 1}
                  aria-label={'Đưa ' + title + ' sang trái'}
                  onClick={() => shift(n, -1)}
                >
                  ←
                </button>
                <button
                  type="button"
                  disabled={!n || n === order.length - 1}
                  aria-label={'Đưa ' + title + ' sang phải'}
                  onClick={() => shift(n, 1)}
                >
                  →
                </button>
              </div>
            )
          })}
          <button
            type="button"
            onClick={() => {
              configure({ hidden: [], compact: false, order: columns.map((_, n) => n) })
              sortBy({ index: -1, dir: 1 })
              filter('')
            }}
          >
            Đặt lại bảng
          </button>
        </details>
      </div>
      <div className="g6-scroll" tabIndex={0} role="region" aria-label={caption}>
        <table className={compact ? 'g6-compact' : undefined} aria-label={caption}>
          <thead>
            <tr>
              {visible.map(({ title, by, index }) => (
                <th
                  key={title}
                  scope="col"
                  aria-sort={sort.index !== index ? undefined : sort.dir === 1 ? 'ascending' : 'descending'}
                >
                  {by ? (
                    <button
                      type="button"
                      onClick={() => sortBy({ index, dir: sort.index === index ? -sort.dir : 1 })}
                    >
                      {title} {sort.index === index ? (sort.dir === 1 ? '↑' : '↓') : '↕'}
                    </button>
                  ) : (
                    title
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!sorted.length && (
              <tr>
                <td colSpan={visible.length}>Không có dòng khớp bộ lọc.</td>
              </tr>
            )}
            {sorted.map((row, n) => (
              <tr
                key={n}
                onDoubleClick={
                  open
                    ? (event) => {
                        if (
                          !(event.target as Element).closest('button,summary,a,input,select,textarea,label')
                        )
                          open(row)
                      }
                    : undefined
                }
              >
                {visible.map(({ title, read }) => (
                  <td key={title}>{read(row) ?? '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
