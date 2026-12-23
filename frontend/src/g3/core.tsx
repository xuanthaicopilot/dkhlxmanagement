import { confirmDialog } from '../confirmation.ts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Host } from '../contract.ts'
import { RequestError } from '../contract.ts'
import { InputError, explain, request, type Options, type Values } from './data.ts'
import './training.css'

export function State({ error, reload }: { error?: string; reload?: () => void }) {
  return error ? (
    <p role="alert" className="tr-error">
      {error} {reload && <button onClick={reload}>Tải lại</button>}
    </p>
  ) : (
    <p role="status">Đang tải…</p>
  )
}
export function Section({
  title,
  actions,
  children,
}: {
  title: string
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="panel tr-section">
      <header>
        <h2>{title}</h2>
        <div className="tr-row">{actions}</div>
      </header>
      {children}
    </section>
  )
}
export function Stats({ entries }: { entries: [string, ReactNode][] }) {
  return (
    <dl className="tr-stats">
      {entries.map(([title, v]) => (
        <div key={title}>
          <dt>{title}</dt>
          <dd>{v === '' || v == null ? '—' : v}</dd>
        </div>
      ))}
    </dl>
  )
}
export function Pager({
  data,
  onPage,
}: {
  data: { page: number; size: number; total: number }
  onPage: (p: number) => void
}) {
  const { page, size, total } = data
  const last = Math.max(1, Math.ceil(total / size))
  return (
    <div className="tr-row tr-pager">
      <button disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Trước
      </button>
      <span>
        Trang {page} / {last} · {total} kết quả
      </span>
      <button disabled={page >= last} onClick={() => onPage(page + 1)}>
        Sau
      </button>
    </div>
  )
}
type Column<T> = [string, (row: T) => ReactNode, ((row: T) => string | number | null | undefined)?]
export function Table<T>({
  columns,
  rows,
  open,
  empty = 'Chưa có dữ liệu.',
  paged = false,
}: {
  columns: Column<T>[]
  rows: T[]
  open?: (row: T) => void
  empty?: string
  paged?: boolean
}) {
  const [hidden, hide] = useState<string[]>([])
  const [order, reorder] = useState<string[]>([])
  const [sort, sortBy] = useState({ key: '', dir: 1 })
  const [compact, density] = useState(false)
  if (!rows.length) return <p className="tr-empty">{empty}</p>
  const ordered = columns
    .slice()
    .sort(
      ([a], [b]) =>
        (order.includes(a) ? order.indexOf(a) : 999) - (order.includes(b) ? order.indexOf(b) : 999),
    )
  const visible = ordered.filter(([key]) => key === columns[0]?.[0] || !hidden.includes(key))
  const sortValue = visible.find(([key]) => key === sort.key)?.[2]
  const view = sortValue
    ? [...rows].sort((a, b) => {
        const x = sortValue(a),
          y = sortValue(b)
        return (
          sort.dir *
          (typeof x === 'number' && typeof y === 'number'
            ? x - y
            : String(x ?? '').localeCompare(String(y ?? ''), 'vi', { numeric: true }))
        )
      })
    : rows
  return (
    <div className="tr-grid">
      {columns.length > 2 && (
        <details>
          <summary>Cột hiển thị{sortValue && paged ? ' · Chỉ sắp xếp trang này' : ''}</summary>
          <div className="tr-row">
            {ordered.map(([key], i) => (
              <div key={key} className="tr-row">
                <label>
                  <input
                    type="checkbox"
                    disabled={i === 0}
                    checked={!hidden.includes(key)}
                    onChange={() => hide((h) => (h.includes(key) ? h.filter((x) => x !== key) : [...h, key]))}
                  />
                  {key}
                </label>
                {i > 1 && (
                  <button
                    type="button"
                    aria-label={'Đưa lên: ' + key}
                    onClick={() => {
                      const keys = ordered.map((c) => c[0])
                      keys.splice(i, 1)
                      keys.splice(i - 1, 0, key)
                      reorder(keys)
                    }}
                  >
                    ↑
                  </button>
                )}
              </div>
            ))}
            <label>
              <input type="checkbox" checked={compact} onChange={() => density(!compact)} />
              Gọn
            </label>
            <button
              type="button"
              onClick={() => {
                hide([])
                reorder([])
                density(false)
                sortBy({ key: '', dir: 1 })
              }}
            >
              Mặc định
            </button>
          </div>
        </details>
      )}
      {sortValue && paged && <small>Thứ tự cột chỉ áp dụng trên trang hiện tại.</small>}
      <div className="tr-scroll" tabIndex={0}>
        <table className={compact ? 'tr-compact' : ''}>
          <thead>
            <tr>
              {visible.map(([key, , sorter]) => (
                <th
                  key={key}
                  scope="col"
                  aria-sort={key === sort.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                >
                  {sorter ? (
                    <button
                      type="button"
                      title={paged ? 'Sắp xếp trang này' : 'Sắp xếp'}
                      onClick={() =>
                        sortBy(
                          sort.key === key && sort.dir === -1
                            ? { key: '', dir: 1 }
                            : { key, dir: sort.key === key ? -1 : 1 },
                        )
                      }
                    >
                      {key} {sort.key === key ? (sort.dir === 1 ? '↑' : '↓') : '↕'}
                    </button>
                  ) : (
                    key
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.map((row, i) => (
              <tr
                key={i}
                onDoubleClick={(e) => {
                  if (open && !(e.target as HTMLElement).closest('a,button,input,select,label,summary'))
                    open(row)
                }}
              >
                {visible.map(([key, render]) => (
                  <td key={key}>{render(row) ?? '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
type Field = {
  name: string
  title: string
  type?:
    | 'text'
    | 'date'
    | 'datetime-local'
    | 'checkbox'
    | 'number'
    | 'tel'
    | 'email'
    | 'password'
    | 'textarea'
  value?: number | string | boolean | null
  options?: Options
  required?: boolean
  max?: number
  min?: number
  placeholder?: string
  readonly?: boolean
}
export const field = (
  name: string,
  title: string,
  value?: Field['value'],
  opt: Partial<Field> = {},
): Field => ({ name, title, value, ...opt })
export const select = (
  name: string,
  title: string,
  options: Options,
  value?: Field['value'],
  required = false,
): Field => ({ name, title, options, value, required })
export const check = (name: string, title: string, value = false): Field => ({
  name,
  title,
  type: 'checkbox',
  value,
})
export const num = (
  name: string,
  title: string,
  value?: Field['value'],
  required = true,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
): Field => ({ name, title, value, type: 'number', required, min, max })
export const dateTime = (name: string, title: string, value?: string, required = true): Field => ({
  name,
  title: title + ' (giờ VN)',
  type: 'datetime-local',
  value,
  required,
})
export const memo = (name: string, title: string, value?: string, max = 500, required = false): Field => ({
  name,
  title,
  value,
  max,
  required,
  type: 'textarea',
})
export const required = (name: string, title: string, value?: string, max = 200): Field => ({
  name,
  title,
  value,
  required: true,
  max,
})
export function Inputs({
  fields,
  values,
  onChange,
}: {
  fields: Field[]
  values: Values
  onChange: (name: string, value: string) => void
}) {
  return (
    <div className="tr-fields">
      {fields.map((f) => {
        const v = f.readonly ? String(f.value ?? '') : (values[f.name] ?? String(f.value ?? ''))
        const props = {
          name: f.name,
          value: v,
          required: f.required,
          readOnly: f.readonly,
          onChange: (e: { target: { value: string } }) => onChange(f.name, e.target.value),
        }
        return (
          <label key={f.name} className={'tr-field tr-' + (f.type ?? 'text')}>
            <span>
              {f.title}
              {f.required ? ' *' : ''}
            </span>
            {f.options ? (
              <select {...props}>
                <option value="">{f.required ? 'Chọn…' : 'Không chọn'}</option>
                {f.options.map(([key, title]) => (
                  <option value={key} key={key}>
                    {title}
                  </option>
                ))}
              </select>
            ) : f.type === 'checkbox' ? (
              <input
                name={f.name}
                type="checkbox"
                checked={v === 'true'}
                onChange={(e) => onChange(f.name, String(e.target.checked))}
              />
            ) : f.type === 'textarea' ? (
              <textarea {...props} maxLength={f.max} rows={4} placeholder={f.placeholder} />
            ) : (
              <input
                {...props}
                type={f.type ?? 'text'}
                autoComplete={f.type === 'password' ? 'off' : undefined}
                min={f.min}
                max={f.type === 'number' ? f.max : undefined}
                step={f.type === 'number' ? 1 : undefined}
                maxLength={f.type !== 'number' ? f.max : undefined}
                placeholder={f.placeholder}
              />
            )}
          </label>
        )
      })}
    </div>
  )
}
export type Action = { path: string; method: 'POST' | 'PUT'; body?: unknown; confirm?: string }
type FormSpec = {
  host: Host
  title: string
  fields: Field[] | ((v: Values) => Field[])
  submit?: (v: Values) => Action
  perform?: (v: Values, s: AbortSignal) => Promise<unknown>
  onSaved: (data: unknown, v: Values) => void
  onCancel: () => void
  hint?: ReactNode
  footer?: ReactNode | ((v: Values) => ReactNode)
  initial?: Values
  reset?: (key: string, v: Values) => Values
  button?: string
  dirty?: boolean
  before?: ReactNode
  change?: (key: string) => void
}
export function Editor({
  host,
  title,
  fields,
  submit,
  onSaved,
  onCancel,
  perform,
  hint,
  footer,
  initial,
  reset,
  button = 'Lưu',
  dirty = false,
  before,
  change,
}: FormSpec) {
  const [draft, set] = useState<Values>(initial ?? {})
  const [error, setError] = useState('')
  const [busy, wait] = useState(false)
  const [uncertain, lock] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const changed = useRef(dirty)
  const form = useRef<HTMLFormElement>(null)
  const origin = useRef(document.activeElement)
  useEffect(() => {
    if (changed.current) host.guard('dirty')
    const el = form.current
    el?.focus({ preventScroll: true })
    el?.scrollIntoView({ block: 'nearest' })
    const old = origin.current
    return () => {
      controller.current?.abort()
      host.guard('clean')
      if (old instanceof HTMLElement && old.isConnected) old.focus({ preventScroll: true })
    }
  }, [host])
  const cancel = async () => {
    if (!controller.current && (!changed.current || await confirmDialog('Bỏ thay đổi chưa lưu?'))) {
      host.guard('clean')
      onCancel()
    }
  }
  const entries = typeof fields === 'function' ? fields(draft) : fields
  const values = Object.fromEntries(
    entries.map((f) => [
      f.name,
      f.readonly ? String(f.value ?? '') : (draft[f.name] ?? String(f.value ?? '')),
    ]),
  )
  return (
    <form
      className="tr-edit"
      tabIndex={-1}
      ref={form}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          void cancel()
        }
      }}
      onSubmit={async (e) => {
        e.preventDefault()
        if (controller.current || uncertain) return
        const c = (controller.current = new AbortController())
        try {
          for (const f of entries) {
            const value = values[f.name] ?? ''
            if (f.required && !value.trim()) throw new InputError('Cần nhập ' + f.title + '.')
            if (f.type === 'number' && value && !/^\d+$/.test(value))
              throw new InputError(f.title + ' phải là số nguyên.')
          }
          const action = submit?.(values)
          if (action?.confirm && !await confirmDialog(action.confirm, c.signal)) return
          wait(true)
          setError('')
          host.guard('writing')
          const result = action
            ? await request(host, action.path, c.signal, action.method, action.body)
            : await perform?.(values, c.signal)
          if (!c.signal.aborted) {
            host.guard('clean')
            onSaved(result, values)
          }
        } catch (e) {
          if (c.signal.aborted) return
          const unknown =
            submit && !(e instanceof InputError) && (!(e instanceof RequestError) || e.status >= 500)
          if (unknown) {
            lock(true)
            changed.current = true
          }
          setError(
            unknown ? 'Chưa xác nhận được kết quả. Không gửi lại; hãy đối chiếu hồ sơ trước.' : explain(e),
          )
          host.guard(changed.current ? 'dirty' : 'clean')
        } finally {
          if (!c.signal.aborted) {
            controller.current = null
            wait(false)
          }
        }
      }}
    >
      <h3>{title}</h3>
      {hint && <div className="tr-hint">{hint}</div>}
      {before}
      <fieldset disabled={busy || uncertain}>
        <Inputs
          fields={entries}
          values={values}
          onChange={(k, v) => {
            changed.current = true
            host.guard('dirty')
            setError('')
            change?.(k)
            const next = { ...draft, [k]: v }
            set(reset ? reset(k, next) : next)
          }}
        />
        {typeof footer === 'function' ? footer(values) : footer}
      </fieldset>
      {error && (
        <p role="alert" className="tr-error">
          {error}
        </p>
      )}
      <div className="tr-row">
        <button className="primary" disabled={busy || uncertain} type="submit">
          {busy ? 'Đang xử lý…' : button}
        </button>
        <button disabled={busy} type="button" onClick={cancel}>
          Đóng
        </button>
      </div>
    </form>
  )
}
