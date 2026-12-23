import { confirmDialog } from '../confirmation.ts'
import {
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from 'react'
import { type Host, RequestError } from '../contract.ts'
import { call, local } from './api.ts'

type Scope = {
  host: Host
  open: (form: ReactNode) => void
  close: () => void
  saved: (message?: string) => void
}
const WorkContext = createContext<Scope | null>(null)
export function useWork() {
  const scope = useContext(WorkContext)
  if (!scope) throw Error('Missing workspace')
  return scope
}
export function Workspace({
  host,
  children,
  onReload,
}: {
  host: Host
  children: ReactNode
  onReload?: () => void
}) {
  const [panel, set] = useState<ReactNode>(null)
  const [success, setSuccess] = useState('')
  const [refresh, setRefresh] = useState(0)
  const modal = useRef<HTMLDialogElement>(null)
  const state = useRef<'dirty' | 'writing' | 'clean'>('clean')
  const active = useRef<Element | null>(null)
  function guard(next: 'dirty' | 'writing' | 'clean') {
    if (next === 'dirty' && !modal.current?.open) return
    state.current = next
    host.guard(next)
  }
  async function dismiss() {
    if (state.current === 'writing') return
    if (state.current === 'dirty' && !await confirmDialog('Bỏ dữ liệu chưa lưu và đóng biểu mẫu?')) return
    finishDismiss()
  }
  function finishDismiss() {
    guard('clean')
    modal.current?.close()
    set(null)
    if (active.current instanceof HTMLElement && active.current.isConnected) active.current.focus()
  }
  const shown = !!panel
  useEffect(() => {
    const m = modal.current
    if (m && shown) {
      m.showModal()
      m.scrollTop = 0
      m.querySelector<HTMLElement>('.g2-focus')?.focus()
    }
  }, [shown, panel])
  return (
    <WorkContext.Provider
      value={{
        host,
        open(node) {
          if (!panel) active.current = document.activeElement
          setSuccess('')
          set(node)
        },
        close: dismiss,
        saved(message = 'Đã lưu.') {
          finishDismiss()
          setSuccess(message)
          setRefresh((n) => n + 1)
          onReload?.()
        },
      }}
    >
      {success && (
        <p role="status" className="dk-confirm">
          {success}
        </p>
      )}
      <div className="g2-view" key={refresh}>
        {children}
      </div>
      {shown && (
        <dialog
          className="g2-dialog"
          aria-labelledby="g2-title"
          ref={modal}
          onCancel={(e) => {
            e.preventDefault()
            dismiss()
          }}
        >
          <header className="g2-row">
            <button type="button" className="g2-focus" onClick={dismiss}>
              Đóng
            </button>
            {host.menu.includes('bug-reports') && (
              <button
                type="button"
                onClick={() => document.querySelector<HTMLButtonElement>('#bug-report-open')?.click()}
              >
                Báo lỗi
              </button>
            )}
          </header>
          <WorkContext.Provider
            value={{
              host: { ...host, guard },
              open: set,
              close: dismiss,
              saved(message = 'Đã lưu.') {
                guard('clean')
                dismiss()
                setSuccess(message)
                setRefresh((n) => n + 1)
                onReload?.()
              },
            }}
          >
            {panel}
          </WorkContext.Provider>
        </dialog>
      )}
    </WorkContext.Provider>
  )
}
export function Read<T>({
  path,
  children,
  onError,
}: {
  path: string
  children: (data: T) => ReactNode
  onError?: (error: RequestError) => ReactNode
}) {
  const { host } = useWork()
  const [tries, retry] = useState(0)
  const [value, set] = useState<{ path: string; data: T } | { path: string; error: RequestError }>()
  useEffect(() => {
    const ctrl = new AbortController()
    set(undefined)
    call<T>(host, ctrl.signal, path).then(
      (data) => {
        if (!ctrl.signal.aborted) set({ path, data })
      },
      (e) => {
        if (!ctrl.signal.aborted) set({ path, error: e instanceof RequestError ? e : new RequestError(0) })
      },
    )
    return () => ctrl.abort()
  }, [host, path, tries])
  if (!value || value.path !== path) return <p role="status">Đang tải…</p>
  if ('error' in value)
    return (
      <>
        <p role="alert">
          {value.error.message}{' '}
          <button type="button" onClick={() => retry((n) => n + 1)}>
            Tải lại
          </button>
        </p>
        {onError?.(value.error)}
      </>
    )
  return children(value.data)
}

export type Values = Record<string, string>
type Choice = string | readonly [string, string]
type Field = {
  name: string
  title: string
  type?: 'textarea' | 'email' | 'number' | 'tel' | 'password' | 'check' | 'date' | 'datetime-local' | 'url'
  value?: string | number | boolean | null
  options?: readonly Choice[]
  required?: boolean
  wide?: boolean
  min?: number
  max?: number
  show?: (v: Values) => boolean
}
export const field = (name: string, title: string, opts: Omit<Field, 'name' | 'title'> = {}): Field => ({
  name,
  title,
  ...opts,
})
export const choice = (
  name: string,
  title: string,
  options: readonly Choice[],
  value = '',
  required = true,
) => field(name, title, { options, value, required })
export const note = (name: string, title: string, required = true, value = '', max = 500) =>
  field(name, title, { type: 'textarea', value, required, wide: true, max })
export const timing = (name: string, title: string, required = false, value?: string | null) =>
  field(name, title + ' (giờ VN)', { type: 'datetime-local', required, value: local(value) })
type Submit = (data: Values, signal: AbortSignal, action: string) => Promise<ReactNode | void>
type FormProps = {
  title: string
  fields: Field[]
  submit: Submit
  label?: string
  children?: ReactNode
  checks?: Record<string, string>
  confirmText?: string
  readOnly?: boolean
}
export function Form({
  title,
  fields,
  submit,
  label = 'Lưu',
  children,
  checks,
  confirmText,
  readOnly = false,
}: FormProps) {
  const { host, close } = useWork()
  const [v, set] = useState<Values>(() =>
    Object.fromEntries(
      fields.map((f) => [f.name, f.type === 'check' ? (f.value ? 'yes' : '') : String(f.value ?? '')]),
    ),
  )
  const [busy, mark] = useState(false)
  const [locked, lock] = useState(false)
  const [message, setMessage] = useState('')
  const [info, display] = useState<ReactNode>()
  const task = useRef<AbortController | null>(null)
  const dirty = useRef(false)
  const notice = useRef<HTMLDivElement>(null)
  useEffect(
    () => () => {
      task.current?.abort()
    },
    [],
  )
  useEffect(() => {
    if (info || message) notice.current?.scrollIntoView({ block: 'nearest' })
  }, [info, message])
  function edit(name: string, value: string) {
    if (task.current) return
    set({ ...v, [name]: value })
    dirty.current = !readOnly
    if (!readOnly) host.guard('dirty')
    display(null)
    if (!locked) setMessage('')
  }
  const visible = fields.filter((f) => !f.show || f.show(v))
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (task.current || locked) return
    const action = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value || 'save'
    if (action === 'save') {
      const missing = visible.find((f) => f.required && !v[f.name]?.trim())
      if (missing) {
        setMessage('Vui lòng nhập ' + missing.title.toLowerCase() + '.')
        return
      }
    }
    const ctrl = (task.current = new AbortController())
    try {
      if (action === 'save' && confirmText && !await confirmDialog(confirmText, ctrl.signal)) return
      if (ctrl.signal.aborted) return
      mark(true)
      host.guard('writing')
      setMessage('')
      display(null)
      const result = await submit(
        Object.fromEntries(visible.map((f) => [f.name, v[f.name]?.trim() ?? ''])),
        ctrl.signal,
        action,
      )
      if (!ctrl.signal.aborted) display(result || null)
    } catch (err) {
      if (ctrl.signal.aborted) return
      const unknown = err instanceof RequestError && (err.status === 0 || err.status >= 500)
      if (
        err instanceof RequestError &&
        ([401, 403, 404, 409].includes(err.status) || unknown) &&
        action === 'save' &&
        !readOnly
      )
        lock(true)
      setMessage(
        unknown
          ? 'Chưa xác nhận kết quả. Hãy kiểm tra lại hồ sơ trước khi thao tác tiếp.'
          : err instanceof Error
            ? err.message
            : 'Không thể xử lý yêu cầu.',
      )
    } finally {
      task.current = null
      if (!ctrl.signal.aborted) {
        mark(false)
        host.guard(dirty.current ? 'dirty' : 'clean')
      }
    }
  }
  return (
    <form className="g2-stack" onSubmit={save}>
      <h2 id="g2-title">{title}</h2>
      {children}
      <fieldset className="g2-fields" disabled={busy || locked}>
        {visible.map((f) => {
          const value = v[f.name] || ''
          const props = {
            name: f.name,
            required: f.required,
            value,
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
              edit(f.name, e.target.value),
          }
          return (
            <label key={f.name} className={f.type === 'check' ? 'g2-check' : f.wide ? 'g2-wide' : ''}>
              {f.type === 'check' ? (
                <input
                  type="checkbox"
                  name={f.name}
                  checked={!!value}
                  onChange={(e) => edit(f.name, e.target.checked ? 'yes' : '')}
                />
              ) : null}
              {f.title}
              {f.required ? ' *' : ''}
              {f.options ? (
                <select {...props}>
                  <option value="">{f.required ? 'Chọn…' : 'Tất cả / để trống'}</option>
                  {f.options.map((c) => {
                    const [key, name] = typeof c === 'string' ? [c, host.label(c)] : c
                    return (
                      <option value={key} key={key}>
                        {name}
                      </option>
                    )
                  })}
                </select>
              ) : f.type === 'textarea' ? (
                <textarea {...props} maxLength={f.max} rows={f.max && f.max > 3000 ? 7 : 3} />
              ) : f.type !== 'check' ? (
                <input
                  {...props}
                  type={f.type || 'text'}
                  min={f.min}
                  max={f.type === 'number' ? f.max : undefined}
                  maxLength={f.type === 'number' ? undefined : f.max}
                  autoComplete="off"
                  inputMode={f.type === 'password' ? 'numeric' : undefined}
                />
              ) : null}
            </label>
          )
        })}
      </fieldset>
      <div ref={notice} aria-live="polite">
        {message && <p role="alert">{message}</p>}
        {info}
      </div>
      <footer className="g2-row">
        <button type="button" disabled={busy} onClick={close}>
          Hủy
        </button>
        <button type="submit" className="primary" value="save" disabled={busy || locked}>
          {busy ? 'Đang xử lý…' : label}
        </button>
        {Object.entries(checks || {}).map(([key, s]) => (
          <button type="submit" key={key} value={key} disabled={busy || locked} formNoValidate>
            {s}
          </button>
        ))}
      </footer>
    </form>
  )
}

// For rendered links sort the accessible text, not "[object Object]".
// Convert localized VN date labels to a chronological key, not day-first text.
function sortValue(v: ReactNode): string | null {
  if (v == null) return ''
  if (isValidElement<{ children?: ReactNode }>(v) && v.type === 'button') return sortValue(v.props.children)
  if (Array.isArray(v)) return v.map(sortValue).join('')
  if (typeof v !== 'number' && typeof v !== 'string') return null
  const text = String(v)
  const match = text.match(/^(\d{1,2}):(\d{2})[, ]+?(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
  return match ? [match[5], match[4], match[3], match[1], match[2]].join('-') : text
}
export function Rows<T>({
  rows,
  cols,
  open,
  empty = 'Chưa có dữ liệu.',
}: {
  rows: T[]
  cols: Record<string, (x: T) => ReactNode>
  open?: (x: T) => void
  empty?: string
}) {
  const [sort, setSort] = useState({ key: '', dir: 1 })
  const [hidden, hide] = useState<string[]>([])
  const [compact, toggle] = useState(false)
  const [order, reorder] = useState<string[]>([])
  const keys = Object.keys(cols).sort(
    (a, b) => (order.includes(a) ? order.indexOf(a) : 999) - (order.includes(b) ? order.indexOf(b) : 999),
  )
  function move(i: number, delta: number) {
    const next = keys.slice()
    next.splice(i + delta, 0, ...next.splice(i, 1))
    reorder(next)
  }
  const data = rows.slice()
  const read = cols[sort.key]
  if (read)
    data.sort(
      (a, b) =>
        (sortValue(read(a)) ?? '').localeCompare(sortValue(read(b)) ?? '', 'vi', { numeric: true }) *
        sort.dir,
    )
  if (!rows.length) return <p className="dk-empty">{empty}</p>
  return (
    <div className="g2-results">
      {keys.length >= 4 && (
        <details className="dk-columns">
          <summary>Cột hiển thị</summary>
          <div className="g2-row">
            {keys.slice(1).map((k, i) => (
              <div key={k} className="g2-row">
                <label className="g2-check">
                  <input
                    type="checkbox"
                    checked={!hidden.includes(k)}
                    onChange={() => hide(hidden.includes(k) ? hidden.filter((h) => h !== k) : [...hidden, k])}
                  />
                  {k}
                </label>
                <button
                  type="button"
                  disabled={i === 0}
                  aria-label={'Đưa lên: ' + k}
                  onClick={() => move(i + 1, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={i === keys.length - 2}
                  aria-label={'Đưa xuống: ' + k}
                  onClick={() => move(i + 1, 1)}
                >
                  ↓
                </button>
              </div>
            ))}
            <label className="g2-check">
              <input type="checkbox" checked={compact} onChange={() => toggle(!compact)} />
              Hiển thị gọn
            </label>
            <button
              onClick={() => {
                hide([])
                reorder([])
                toggle(false)
                setSort({ key: '', dir: 1 })
              }}
              type="button"
            >
              Khôi phục
            </button>
          </div>
        </details>
      )}
      <p className="dk-hint">Sắp xếp trong trang hiện tại</p>
      <div className="g2-scroll">
        <table className={compact ? 'g2-compact' : ''}>
          <thead>
            <tr>
              {keys
                .filter((k) => !hidden.includes(k))
                .map((k) => {
                  const canSort = rows.every((r) => {
                    const v = cols[k]!(r)
                    return sortValue(v) !== null
                  })
                  return (
                    <th
                      key={k}
                      aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                    >
                      {canSort ? (
                        <button
                          type="button"
                          onClick={() => setSort({ key: k, dir: sort.key === k ? -sort.dir : 1 })}
                        >
                          {k} {sort.key === k ? (sort.dir === 1 ? '↑' : '↓') : '↕'}
                        </button>
                      ) : (
                        k
                      )}
                    </th>
                  )
                })}
            </tr>
          </thead>
          <tbody>
            {data.map((r, i) => (
              <tr
                key={i}
                onDoubleClick={(e) => {
                  if (
                    e.target instanceof Element &&
                    !e.target.closest('button,a,select,input,label,textarea')
                  )
                    open?.(r)
                }}
              >
                {keys
                  .filter((k) => !hidden.includes(k))
                  .map((k) => (
                    <td key={k}>{cols[k]!(r) ?? '—'}</td>
                  ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
export function Pager({ page, next, go }: { page: number; next: boolean; go: (page: number) => void }) {
  return (
    <nav className="dk-pages" aria-label="Phân trang">
      <button disabled={page <= 1} onClick={() => go(page - 1)}>
        Trước
      </button>
      <span>Trang {page}</span>
      <button disabled={!next} onClick={() => go(page + 1)}>
        Sau
      </button>
    </nav>
  )
}
