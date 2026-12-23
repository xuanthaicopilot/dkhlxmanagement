import { confirmDialog } from '../confirmation.ts'
import { createContext, useContext, useState, useRef, useEffect, useCallback, type ReactNode } from 'react'
import { RequestError, type Host } from '../contract.ts'

export const Shell = createContext<Host | null>(null)
export function useHost() {
  const host = useContext(Shell)
  if (!host) throw Error()
  return host
}
export const query = (args: Record<string, string | number>) => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(args)) if (value !== '') params.set(key, String(value))
  return '?' + params
}
export const value = (form: FormData, key: string) => String(form.get(key) ?? '').trim()
export const number = (form: FormData, key: string) => Number(value(form, key))
export const pct = (n: number | null) =>
  n == null ? '—' : n.toLocaleString('vi-VN', { style: 'percent', maximumFractionDigits: 1 })
export const num = (n: number | null) =>
  n == null ? '—' : n.toLocaleString('vi-VN', { maximumFractionDigits: 2 })
export function problem(err: unknown, write = false) {
  if (err instanceof RequestError) {
    if (err.status === 409) return 'Dữ liệu đã thay đổi hoặc bị trùng. Hãy tải lại để đối chiếu.'
    if (err.status >= 400 && err.status < 500) return err.message
  }
  if (err instanceof LocalError) return err.message
  return write
    ? 'Chưa thể xác nhận kết quả. Đóng và kiểm tra lại trước khi thao tác tiếp.'
    : 'Không tải được dữ liệu. Vui lòng thử lại.'
}
export class LocalError extends Error {}
export async function api<T>(
  host: Host,
  signal: AbortSignal,
  path: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET',
  payload?: unknown,
): Promise<T> {
  signal.throwIfAborted()
  const write = method !== 'GET'
  if (write && !host.csrf) throw new RequestError(400)
  const res = await fetch('/api/' + path, {
    method,
    signal,
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    headers: {
      Accept: 'application/json',
      ...(write ? { 'X-CSRF-TOKEN': host.csrf } : {}),
      ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  })
  signal.throwIfAborted()
  if (res.status === 401) host.expired()
  if (!res.ok) throw new RequestError(res.status)
  const text = await res.text()
  signal.throwIfAborted()
  if (!text && !write) throw Error()
  return (text ? JSON.parse(text) : undefined) as T
}
export function useRead<T>(path: string, poll: boolean | ((row: T) => boolean) = false) {
  const host = useHost()
  const [revision, bump] = useState(0)
  const reload = useCallback(() => bump((x) => x + 1), [])
  const [result, set] = useState<{ key: string; data?: T; error?: string }>({ key: '' })
  useEffect(() => {
    const c = new AbortController()
    let timer: number | undefined
    const check = async () => {
      if (!document.hidden && !document.querySelector('dialog[open]')) await load()
      else timer = window.setTimeout(check, 10000)
    }
    const load = async () => {
      try {
        const data = await api<T>(host, c.signal, path)
        if (!c.signal.aborted) {
          set({ key: path, data })
          if (typeof poll === 'function' ? poll(data) : poll) timer = window.setTimeout(check, 10000)
        }
      } catch (err) {
        if (!c.signal.aborted) set({ key: path, error: problem(err) })
      }
    }
    void load()
    return () => {
      c.abort()
      clearTimeout(timer)
    }
  }, [host, path, revision, poll])
  const { data, error } = result.key === path ? result : {}
  return {
    data,
    reload,
    status: error ? (
      <div role="alert">
        {error} <button onClick={reload}>Thử lại</button>
      </div>
    ) : !data ? (
      <p role="status">Đang tải…</p>
    ) : null,
  }
}
export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="lc-panel">
      <h3>{title}</h3>
      {children}
    </section>
  )
}
export function Metrics({ items }: { items: [string, ReactNode, string?][] }) {
  return (
    <dl className="lc-stats">
      {items.map(([key, n, note]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{n ?? '—'}</dd>
          {note && <small>{note}</small>}
        </div>
      ))}
    </dl>
  )
}
export function Pager({ page, set, more }: { page: number; set: (v: number) => void; more: boolean }) {
  if (!more && page === 1) return null
  return (
    <div className="lc-row">
      <button disabled={page <= 1} onClick={() => set(page - 1)}>
        Trang trước
      </button>{' '}
      Trang {page}{' '}
      <button disabled={!more} onClick={() => set(page + 1)}>
        Trang sau
      </button>
    </div>
  )
}
type Column<T> = [string, (row: T) => ReactNode, ((row: T) => number | string | null)?]
const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' })
export function Grid<T>({
  rows,
  cols,
  open,
  empty = 'Chưa có dữ liệu.',
  rowKey,
}: {
  rows: T[]
  cols: Column<T>[]
  open?: (r: T) => void
  empty?: string
  rowKey?: (r: T) => string | number
}) {
  const [sort, order] = useState({ key: '', dir: 1 })
  const [hidden, hide] = useState<string[]>([])
  const visible = cols.filter(([key], i) => i === 0 || !hidden.includes(key))
  const field = cols.find(([key]) => key === sort.key)?.[2]
  if (!rows.length) return <p className="lc-empty">{empty}</p>
  const shown = field
    ? [...rows].sort((a, b) => {
        const av = field(a),
          bv = field(b)
        return av == null
          ? Number(bv != null)
          : bv == null
            ? -1
            : sort.dir *
              (typeof av === 'number' && typeof bv === 'number'
                ? av - bv
                : collator.compare(String(av), String(bv)))
      })
    : rows
  return (
    <>
      {cols.length > 2 && (
        <details>
          <summary>Cột hiển thị{field ? ' · Sắp xếp trong trang: ' + sort.key : ''}</summary>
          <div className="lc-row">
            {cols.slice(1).map(([key]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={!hidden.includes(key)}
                  onChange={(e) => {
                    if (!e.target.checked && sort.key === key) order({ key: '', dir: 1 })
                    hide(e.target.checked ? hidden.filter((k) => k !== key) : [...hidden, key])
                  }}
                />
                {key}
              </label>
            ))}
            <button
              onClick={() => {
                hide([])
                order({ key: '', dir: 1 })
              }}
            >
              Mặc định
            </button>
          </div>
        </details>
      )}
      <div className="lc-scroll" tabIndex={0}>
        <table>
          <thead>
            <tr>
              {visible.map(([key, , compare]) => (
                <th
                  key={key}
                  aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                >
                  {compare ? (
                    <button
                      title="Sắp xếp trong trang"
                      onClick={() =>
                        order(
                          sort.key !== key
                            ? { key, dir: 1 }
                            : sort.dir === 1
                              ? { key, dir: -1 }
                              : { key: '', dir: 1 },
                        )
                      }
                    >
                      {key}
                      {sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ' ↕'}
                    </button>
                  ) : (
                    key
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr
                key={rowKey?.(r) ?? i}
                onDoubleClick={(e) => {
                  if (!(e.target as HTMLElement).closest('button,a,input,summary,select,label,textarea'))
                    open?.(r)
                }}
              >
                {visible.map(([key, render]) => (
                  <td key={key}>{render(r) ?? '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
type Submit = (data: FormData, signal: AbortSignal) => Promise<void>
// The native modal owns one pending write at a time. No automatic retries.
export function Action({
  text,
  title = text,
  children,
  run,
  primary = false,
  confirm = 'Xác nhận',
  disabled = false,
}: {
  text: string
  title?: string
  children: ReactNode
  run: Submit
  primary?: boolean
  confirm?: string
  disabled?: boolean
}) {
  const [opened, set] = useState(false)
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        className={primary ? 'primary' : ''}
        onClick={() => set(true)}
      >
        {text}
      </button>
      {opened && (
        <Modal title={title} confirm={confirm} run={run} close={() => set(false)}>
          {children}
        </Modal>
      )}
    </>
  )
}
function Modal({
  title,
  confirm,
  children,
  run,
  close,
}: {
  title: string
  confirm: string
  children: ReactNode
  run: Submit
  close: () => void
}) {
  const host = useHost()
  const dialog = useRef<HTMLDialogElement>(null)
  const pending = useRef<AbortController | null>(null)
  const [busy, lock] = useState(false)
  const [error, report] = useState('')
  const [blocked, block] = useState(false)
  const dirty = useRef(false)
  useEffect(() => {
    dialog.current?.showModal()
    return () => {
      pending.current?.abort()
      host.guard('clean')
    }
  }, [host])
  const cancel = async () => {
    if (pending.current || (dirty.current && !await confirmDialog('Bỏ nội dung chưa lưu?'))) return
    host.guard('clean')
    close()
  }
  return (
    <dialog
      ref={dialog}
      className="lc-dialog"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
    >
      <form
        onChange={() => {
          dirty.current = true
          host.guard('dirty')
        }}
        onSubmit={async (e) => {
          e.preventDefault()
          if (pending.current || blocked) return
          const body = new FormData(e.currentTarget)
          const c = new AbortController()
          pending.current = c
          host.guard('writing')
          lock(true)
          report('')
          try {
            await run(body, c.signal)
            if (!c.signal.aborted) {
              host.guard('clean')
              close()
            }
          } catch (err) {
            if (!c.signal.aborted) {
              block(
                !(err instanceof LocalError) &&
                  (!(err instanceof RequestError) || err.status === 409 || err.status >= 500),
              )
              report(problem(err, true))
              host.guard(dirty.current ? 'dirty' : 'clean')
            }
          } finally {
            pending.current = null
            if (!c.signal.aborted) lock(false)
          }
        }}
      >
        <h3>{title}</h3>
        <fieldset disabled={busy || blocked}>{children}</fieldset>
        {error && <p role="alert">{error}</p>}
        <div className="lc-row">
          <button type="submit" className="primary" disabled={busy || blocked}>
            {busy ? 'Đang xử lý…' : confirm}
          </button>
          <button type="button" disabled={busy} onClick={cancel}>
            {blocked ? 'Đóng' : 'Hủy'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
export function Choices({
  name,
  title,
  values,
  initial = '',
  all = false,
}: {
  name: string
  title: string
  values: string[]
  initial?: string
  all?: boolean
}) {
  const host = useHost()
  return (
    <label>
      {title}
      <select name={name} defaultValue={initial} required={!all}>
        {all && <option value="">Tất cả</option>}
        {values.map((v) => (
          <option key={v} value={v}>
            {host.label(v)}
          </option>
        ))}
      </select>
    </label>
  )
}
